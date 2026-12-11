#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::c_void;
use std::fs::{self, File};
use std::io::{Cursor, Read, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::ptr::{null, null_mut};
use std::sync::{Arc, Mutex};
use std::thread;

use windows_sys::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, CreateFontW, CreateSolidBrush, DeleteObject, DrawTextW, EndPaint, FillRect,
    InvalidateRect, SelectObject, SetBkMode, SetTextColor, UpdateWindow, CLEARTYPE_QUALITY,
    CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, DEFAULT_PITCH, DT_LEFT, DT_SINGLELINE, DT_VCENTER,
    FF_SWISS, FW_BOLD, FW_NORMAL, HBRUSH, HDC, HFONT, OUT_DEFAULT_PRECIS, PAINTSTRUCT, TRANSPARENT,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::EnableWindow;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
    GetSystemMetrics, GetWindowTextLengthW, GetWindowTextW, LoadCursorW, LoadIconW, MessageBoxW,
    PostMessageW, PostQuitMessage, RegisterClassExW, SendMessageW, SetWindowTextW, ShowWindow,
    TranslateMessage, BM_GETCHECK, BM_SETCHECK, BS_AUTOCHECKBOX, BS_DEFPUSHBUTTON,
    BS_PUSHBUTTON, ES_AUTOHSCROLL, IDC_ARROW, MB_ICONERROR, MB_ICONINFORMATION, MB_OK, MSG,
    SM_CXSCREEN, SM_CYSCREEN, SW_SHOW, WM_APP, WM_COMMAND, WM_CREATE, WM_CTLCOLORBTN,
    WM_CTLCOLOREDIT, WM_CTLCOLORSTATIC, WM_DESTROY, WM_PAINT, WM_SETFONT, WNDCLASSEXW, WS_BORDER,
    WS_CAPTION, WS_CHILD, WS_MINIMIZEBOX, WS_OVERLAPPED, WS_SYSMENU, WS_TABSTOP, WS_VISIBLE,
};
use zip::ZipArchive;

static PAYLOAD_ZIP: &[u8] = include_bytes!("../../dist/payload.zip");

const APP_VERSION: &str = "0.5.5";
const CREATE_NO_WINDOW: u32 = 0x08000000;

const IDC_PATH_EDIT: isize = 101;
const IDC_BROWSE_BTN: isize = 102;
const IDC_CHK_DESKTOP: isize = 103;
const IDC_CHK_STARTMENU: isize = 104;
const IDC_CHK_LAUNCH: isize = 105;
const IDC_STATUS_LABEL: isize = 106;
const IDC_INSTALL_BTN: isize = 107;
const IDC_CANCEL_BTN: isize = 108;

const WM_APP_PROGRESS: u32 = WM_APP + 1;
const WM_APP_DONE: u32 = WM_APP + 2;

const COL_BG_DARK: COLORREF = 0x00120D0B; // #0B0D12
const COL_SURFACE: COLORREF = 0x00211814; // #141821
const COL_BORDER: COLORREF = 0x00322722; // #222732
const COL_ACCENT: COLORREF = 0x00FF9C7C; // #7C9CFF
const COL_TEXT_LIGHT: COLORREF = 0x00FAF4EE; // #EEF4FA
const COL_TEXT_MUTED: COLORREF = 0x00B8A89A; // #9AA8B8

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn default_install_dir() -> PathBuf {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local).join("Programs").join("Skyline Launcher")
    } else {
        PathBuf::from(r"C:\Skyline Launcher")
    }
}

#[derive(Clone)]
struct InstallOptions {
    target_dir: PathBuf,
    create_desktop_shortcut: bool,
    create_start_menu: bool,
    launch_after: bool,
}

#[derive(Default)]
struct SharedUiState {
    hwnd_main: isize,
    hwnd_edit: isize,
    hwnd_browse: isize,
    hwnd_chk_desktop: isize,
    hwnd_chk_startmenu: isize,
    hwnd_chk_launch: isize,
    hwnd_status: isize,
    hwnd_install: isize,
    hwnd_cancel: isize,
    bg_brush: isize,
    surface_brush: isize,
    font_title: isize,
    font_body: isize,
    font_mono: isize,
    progress_pct: u32,
    installing: bool,
    finished: bool,
    status_text: String,
    last_error: Option<String>,
    installed_exe: Option<PathBuf>,
}

static STATE: std::sync::OnceLock<Arc<Mutex<SharedUiState>>> = std::sync::OnceLock::new();

fn ui_state() -> &'static Arc<Mutex<SharedUiState>> {
    STATE.get_or_init(|| {
        Arc::new(Mutex::new(SharedUiState {
            status_text: "Готов к установке (~52 МБ на диске)".to_string(),
            ..Default::default()
        }))
    })
}

fn extract_payload<F>(target_dir: &Path, mut on_progress: F) -> Result<PathBuf, String>
where
    F: FnMut(u32, String),
{
    on_progress(5, "Создание каталога установки...".to_string());
    fs::create_dir_all(target_dir)
        .map_err(|e| format!("Не удалось создать папку {}: {e}", target_dir.display()))?;

    let cursor = Cursor::new(PAYLOAD_ZIP);
    let mut archive = ZipArchive::new(cursor)
        .map_err(|e| format!("Повреждённый архив установщика: {e}"))?;

    let total_bytes: u64 = (0..archive.len())
        .filter_map(|i| archive.by_index(i).ok().map(|f| f.size()))
        .sum::<u64>()
        .max(1);
    let mut copied_bytes: u64 = 0;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Ошибка чтения файла в архиве: {e}"))?;
        let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = target_dir.join(&rel_path);
        if entry.is_dir() {
            fs::create_dir_all(&out_path)
                .map_err(|e| format!("Ошибка создания каталога {}: {e}", out_path.display()))?;
            continue;
        }
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Ошибка создания каталога: {e}"))?;
        }

        let name_str = rel_path.display().to_string();
        let pct = ((copied_bytes * 78) / total_bytes).min(80) as u32 + 10;
        on_progress(pct, format!("Распаковка {name_str}..."));

        let mut out_file = File::create(&out_path).map_err(|e| {
            format!(
                "Не удалось записать {} (закройте лаунчер, если он запущен): {e}",
                out_path.display()
            )
        })?;

        let mut buf = [0u8; 65536];
        loop {
            let n = entry
                .read(&mut buf)
                .map_err(|e| format!("Ошибка распаковки {name_str}: {e}"))?;
            if n == 0 {
                break;
            }
            out_file
                .write_all(&buf[..n])
                .map_err(|e| format!("Ошибка записи {name_str}: {e}"))?;
            copied_bytes += n as u64;
        }
        let pct_done = ((copied_bytes * 78) / total_bytes).min(82) as u32 + 10;
        on_progress(pct_done, format!("Распаковано {name_str}"));
    }

    let exe_path = target_dir.join("skyline-launcher.exe");
    if !exe_path.is_file() {
        return Err("В архиве не найден skyline-launcher.exe.".to_string());
    }
    Ok(exe_path)
}

fn run_ps_utf8_bom(script_body: &str) -> Result<(), String> {
    let tmp_dir = std::env::temp_dir();
    let ps_path = tmp_dir.join(format!("skyline_setup_{}.ps1", std::process::id()));
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice(script_body.as_bytes());
    fs::write(&ps_path, bytes).map_err(|e| format!("Не удалось записать сценарий: {e}"))?;

    let mut child = Command::new("powershell")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-File",
        ])
        .arg(&ps_path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Не удалось запустить PowerShell: {e}"))?;

    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(12);
    loop {
        match child.try_wait() {
            Ok(Some(s)) => {
                let _ = fs::remove_file(&ps_path);
                return if s.success() {
                    Ok(())
                } else {
                    Err(format!("PowerShell завершился с кодом {s}"))
                };
            }
            Ok(None) => {
                if std::time::Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = fs::remove_file(&ps_path);
                    return Err("Превышено время ожидания создания ярлыков.".to_string());
                }
                thread::sleep(std::time::Duration::from_millis(80));
            }
            Err(e) => {
                let _ = fs::remove_file(&ps_path);
                return Err(format!("Ошибка ожидания PowerShell: {e}"));
            }
        }
    }
}

fn ps_sq(p: &Path) -> String {
    p.to_string_lossy().replace('\'', "''")
}

fn write_uninstaller_and_register(
    install_dir: &Path,
    exe_path: &Path,
    opts: &InstallOptions,
) -> Result<(), String> {
    let uninstall_ps1 = install_dir.join("uninstall.ps1");
    let uninstall_cmd = install_dir.join("uninstall.cmd");

    let ps1_text = format!(
        "$ErrorActionPreference = 'SilentlyContinue'\r\n\
         Stop-Process -Name 'skyline-launcher' -Force -ErrorAction SilentlyContinue\r\n\
         Start-Sleep -Milliseconds 350\r\n\
         $desktop = [Environment]::GetFolderPath('Desktop')\r\n\
         $programs = [Environment]::GetFolderPath('Programs')\r\n\
         Remove-Item -Force (Join-Path $desktop 'Skyline Launcher.lnk')\r\n\
         Remove-Item -Recurse -Force (Join-Path $programs 'Skyline Launcher')\r\n\
         Remove-Item -Force (Join-Path $programs 'Skyline Launcher.lnk')\r\n\
         Remove-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SkylineLauncher' -Recurse -Force\r\n\
         $dir = '{}'\r\n\
         Start-Process cmd.exe -WindowStyle Hidden -ArgumentList \"/c timeout /t 2 /nobreak >nul & rmdir /s /q `\"$dir`\"\"\r\n",
        ps_sq(install_dir)
    );
    let mut ps_bytes = vec![0xEF, 0xBB, 0xBF];
    ps_bytes.extend_from_slice(ps1_text.as_bytes());
    let _ = fs::write(&uninstall_ps1, ps_bytes);

    let cmd_text = format!(
        "@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"{}\" \r\n",
        uninstall_ps1.display()
    );
    let _ = fs::write(&uninstall_cmd, cmd_text.as_bytes());

    let mut script = String::new();
    script.push_str("$WshShell = New-Object -ComObject WScript.Shell\r\n");
    script.push_str(&format!("$Exe = '{}'\r\n", ps_sq(exe_path)));
    let uninst_exe = install_dir.join("skyline-uninstall.exe");
    script.push_str(&format!("$UninstExe = '{}'\r\n", ps_sq(&uninst_exe)));
    script.push_str(&format!("$WorkDir = '{}'\r\n", ps_sq(install_dir)));

    if opts.create_desktop_shortcut {
        script.push_str(
            "$Desktop = [Environment]::GetFolderPath('Desktop')\r\n\
             $Sc = $WshShell.CreateShortcut((Join-Path $Desktop 'Skyline Launcher.lnk'))\r\n\
             $Sc.TargetPath = $Exe\r\n\
             $Sc.WorkingDirectory = $WorkDir\r\n\
             $Sc.IconLocation = \"$Exe,0\"\r\n\
             $Sc.Description = 'Skyline Launcher — Java + Rust Horizon Minecraft Launcher'\r\n\
             $Sc.Save()\r\n",
        );
    }

    if opts.create_start_menu {
        script.push_str(
            "$Programs = [Environment]::GetFolderPath('Programs')\r\n\
             $MenuDir = Join-Path $Programs 'Skyline Launcher'\r\n\
             New-Item -ItemType Directory -Force -Path $MenuDir | Out-Null\r\n\
             $Sm = $WshShell.CreateShortcut((Join-Path $MenuDir 'Skyline Launcher.lnk'))\r\n\
             $Sm.TargetPath = $Exe\r\n\
             $Sm.WorkingDirectory = $WorkDir\r\n\
             $Sm.IconLocation = \"$Exe,0\"\r\n\
             $Sm.Save()\r\n\
             if (Test-Path $UninstExe) {\r\n\
               $Su = $WshShell.CreateShortcut((Join-Path $MenuDir 'Удалить Skyline Launcher.lnk'))\r\n\
               $Su.TargetPath = $UninstExe\r\n\
               $Su.WorkingDirectory = $WorkDir\r\n\
               $Su.IconLocation = \"$UninstExe,0\"\r\n\
               $Su.Description = 'Удалить Skyline Launcher'\r\n\
               $Su.Save()\r\n\
             }\r\n",
        );
    }

    script.push_str(&format!(
        "$Reg = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SkylineLauncher'\r\n\
         New-Item -Path $Reg -Force | Out-Null\r\n\
         Set-ItemProperty -Path $Reg -Name 'DisplayName' -Value 'Skyline Launcher'\r\n\
         Set-ItemProperty -Path $Reg -Name 'DisplayVersion' -Value '{APP_VERSION}'\r\n\
         Set-ItemProperty -Path $Reg -Name 'Publisher' -Value 'Skyline Launcher'\r\n\
         Set-ItemProperty -Path $Reg -Name 'InstallLocation' -Value $WorkDir\r\n\
         Set-ItemProperty -Path $Reg -Name 'DisplayIcon' -Value \"$Exe,0\"\r\n\
         if (Test-Path $UninstExe) {{\r\n\
           Set-ItemProperty -Path $Reg -Name 'UninstallString' -Value \"`\"$UninstExe`\"\"\r\n\
           Set-ItemProperty -Path $Reg -Name 'QuietUninstallString' -Value \"`\"$UninstExe`\" --silent\"\r\n\
         }} else {{\r\n\
           Set-ItemProperty -Path $Reg -Name 'UninstallString' -Value 'cmd.exe /c \"\"'{}\\uninstall.cmd'\"\"'\r\n\
         }}\r\n\
         Set-ItemProperty -Path $Reg -Name 'NoModify' -Type DWord -Value 1\r\n\
         Set-ItemProperty -Path $Reg -Name 'NoRepair' -Type DWord -Value 1\r\n",
        ps_sq(install_dir)
    ));

    run_ps_utf8_bom(&script)
}

fn perform_install<F>(opts: &InstallOptions, mut on_progress: F) -> Result<PathBuf, String>
where
    F: FnMut(u32, String),
{
    on_progress(2, "Закрытие запущенного лаунчера...".to_string());
    let _ = Command::new("taskkill")
        .args(["/F", "/IM", "skyline-launcher.exe"])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    thread::sleep(std::time::Duration::from_millis(350));

    let exe_path = extract_payload(&opts.target_dir, &mut on_progress)?;
    on_progress(92, "Создание ярлыков и регистрация в Windows...".to_string());
    if opts.create_desktop_shortcut || opts.create_start_menu {
        write_uninstaller_and_register(&opts.target_dir, &exe_path, opts)?;
    } else {
        // Still generate local uninstall helpers unless silent no-registry needed
        let _ = write_uninstaller_and_register(&opts.target_dir, &exe_path, opts);
    }
    on_progress(100, "Установка успешно завершена!".to_string());
    Ok(exe_path)
}

fn launch_installed_exe(exe_path: &Path) {
    if let Some(dir) = exe_path.parent() {
        let _ = Command::new(exe_path).current_dir(dir).spawn();
    } else {
        let _ = Command::new(exe_path).spawn();
    }
}

fn get_edit_text(hwnd: HWND) -> String {
    unsafe {
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return String::new();
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let copied = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        String::from_utf16_lossy(&buf[..copied.max(0) as usize])
    }
}

fn is_checked(hwnd: HWND) -> bool {
    unsafe { SendMessageW(hwnd, BM_GETCHECK, 0, 0) == 1 }
}

unsafe fn set_font_and_child(
    class_name: &str,
    text: &str,
    style: u32,
    ex_style: u32,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    parent: HWND,
    id: isize,
    hinst: HINSTANCE,
    font: HFONT,
) -> HWND {
    let cls = to_wide(class_name);
    let txt = to_wide(text);
    unsafe {
        let hwnd = CreateWindowExW(
            ex_style,
            cls.as_ptr(),
            txt.as_ptr(),
            style,
            x,
            y,
            w,
            h,
            parent,
            id as *mut c_void,
            hinst,
            null(),
        );
        if !font.is_null() && !hwnd.is_null() {
            SendMessageW(hwnd, WM_SETFONT, font as usize, 1);
        }
        hwnd
    }
}

fn begin_gui_install(hwnd_main: HWND) {
    let (
        installing,
        finished,
        installed_exe,
        hwnd_edit,
        hwnd_install,
        hwnd_browse,
        hwnd_chk_desktop,
        hwnd_chk_startmenu,
        hwnd_chk_launch,
    ) = {
        let st = ui_state().lock().unwrap();
        (
            st.installing,
            st.finished,
            st.installed_exe.clone(),
            st.hwnd_edit as HWND,
            st.hwnd_install as HWND,
            st.hwnd_browse as HWND,
            st.hwnd_chk_desktop as HWND,
            st.hwnd_chk_startmenu as HWND,
            st.hwnd_chk_launch as HWND,
        )
    };

    if installing {
        return;
    }

    if finished {
        if let Some(exe) = installed_exe {
            if is_checked(hwnd_chk_launch) {
                launch_installed_exe(&exe);
            }
        }
        unsafe {
            DestroyWindow(hwnd_main);
        }
        return;
    }

    let path_raw = get_edit_text(hwnd_edit).trim().to_string();
    if path_raw.is_empty() {
        let msg = to_wide("Укажите папку установки.");
        let cap = to_wide("Skyline Launcher Setup");
        unsafe {
            MessageBoxW(hwnd_main, msg.as_ptr(), cap.as_ptr(), MB_OK | MB_ICONERROR);
        }
        return;
    }

    let opts = InstallOptions {
        target_dir: PathBuf::from(path_raw),
        create_desktop_shortcut: is_checked(hwnd_chk_desktop),
        create_start_menu: is_checked(hwnd_chk_startmenu),
        launch_after: is_checked(hwnd_chk_launch),
    };

    {
        let mut st = ui_state().lock().unwrap();
        st.installing = true;
        st.progress_pct = 2;
        st.status_text = "Подготовка к установке...".to_string();
        st.last_error = None;
    }

    unsafe {
        EnableWindow(hwnd_install, 0);
        EnableWindow(hwnd_browse, 0);
        EnableWindow(hwnd_edit, 0);
        EnableWindow(hwnd_chk_desktop, 0);
        EnableWindow(hwnd_chk_startmenu, 0);
        InvalidateRect(hwnd_main, null(), 0);
    }

    let hwnd_val = hwnd_main as isize;
    thread::spawn(move || {
        let res = perform_install(&opts, |pct, msg| {
            {
                let mut st = ui_state().lock().unwrap();
                st.progress_pct = pct;
                st.status_text = msg;
            }
            unsafe {
                PostMessageW(hwnd_val as HWND, WM_APP_PROGRESS, pct as usize, 0);
            }
        });
        {
            let mut st = ui_state().lock().unwrap();
            st.installing = false;
            match res {
                Ok(exe) => {
                    st.finished = true;
                    st.progress_pct = 100;
                    st.installed_exe = Some(exe);
                    st.status_text = "Установка завершена! Нажмите «Готово».".to_string();
                }
                Err(e) => {
                    st.progress_pct = 0;
                    st.last_error = Some(e.clone());
                    st.status_text = format!("Ошибка: {e}");
                }
            }
        }
        unsafe {
            PostMessageW(hwnd_val as HWND, WM_APP_DONE, 0, 0);
        }
    });
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    unsafe {
        wnd_proc_inner(hwnd, msg, wparam, lparam)
    }
}

unsafe fn wnd_proc_inner(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    unsafe {
        match msg {
        WM_CREATE => {
            let hinst = GetModuleHandleW(null());
            let font_name = to_wide("Segoe UI");
            let font_mono_name = to_wide("Consolas");

            let font_title = CreateFontW(
                -22,
                0,
                0,
                0,
                FW_BOLD as i32,
                0,
                0,
                0,
                DEFAULT_CHARSET as u32,
                OUT_DEFAULT_PRECIS as u32,
                CLIP_DEFAULT_PRECIS as u32,
                CLEARTYPE_QUALITY as u32,
                (DEFAULT_PITCH | FF_SWISS) as u32,
                font_name.as_ptr(),
            );
            let font_body = CreateFontW(
                -14,
                0,
                0,
                0,
                FW_NORMAL as i32,
                0,
                0,
                0,
                DEFAULT_CHARSET as u32,
                OUT_DEFAULT_PRECIS as u32,
                CLIP_DEFAULT_PRECIS as u32,
                CLEARTYPE_QUALITY as u32,
                (DEFAULT_PITCH | FF_SWISS) as u32,
                font_name.as_ptr(),
            );
            let font_mono = CreateFontW(
                -13,
                0,
                0,
                0,
                FW_NORMAL as i32,
                0,
                0,
                0,
                DEFAULT_CHARSET as u32,
                OUT_DEFAULT_PRECIS as u32,
                CLIP_DEFAULT_PRECIS as u32,
                CLEARTYPE_QUALITY as u32,
                (DEFAULT_PITCH | FF_SWISS) as u32,
                font_mono_name.as_ptr(),
            );

            let bg_brush = CreateSolidBrush(COL_BG_DARK);
            let surface_brush = CreateSolidBrush(COL_SURFACE);

            set_font_and_child(
                "STATIC",
                "Папка установки:",
                WS_CHILD | WS_VISIBLE,
                0,
                24,
                104,
                300,
                20,
                hwnd,
                0,
                hinst,
                font_body,
            );

            let default_dir = default_install_dir().display().to_string();
            let hwnd_edit = set_font_and_child(
                "EDIT",
                &default_dir,
                WS_CHILD | WS_VISIBLE | WS_TABSTOP | WS_BORDER | (ES_AUTOHSCROLL as u32),
                0,
                24,
                128,
                396,
                28,
                hwnd,
                IDC_PATH_EDIT,
                hinst,
                font_mono,
            );

            let hwnd_browse = set_font_and_child(
                "BUTTON",
                "Обзор...",
                WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_PUSHBUTTON as u32),
                0,
                428,
                128,
                88,
                28,
                hwnd,
                IDC_BROWSE_BTN,
                hinst,
                font_body,
            );

            let hwnd_chk_desktop = set_font_and_child(
                "BUTTON",
                "Создать ярлык на Рабочем столе",
                WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_AUTOCHECKBOX as u32),
                0,
                24,
                172,
                320,
                22,
                hwnd,
                IDC_CHK_DESKTOP,
                hinst,
                font_body,
            );
            SendMessageW(hwnd_chk_desktop, BM_SETCHECK, 1, 0);

            let hwnd_chk_startmenu = set_font_and_child(
                "BUTTON",
                "Добавить в меню «Пуск» и «Удаление программ»",
                WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_AUTOCHECKBOX as u32),
                0,
                24,
                198,
                420,
                22,
                hwnd,
                IDC_CHK_STARTMENU,
                hinst,
                font_body,
            );
            SendMessageW(hwnd_chk_startmenu, BM_SETCHECK, 1, 0);

            let hwnd_chk_launch = set_font_and_child(
                "BUTTON",
                "Запустить Skyline Launcher после установки",
                WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_AUTOCHECKBOX as u32),
                0,
                24,
                224,
                420,
                22,
                hwnd,
                IDC_CHK_LAUNCH,
                hinst,
                font_body,
            );
            SendMessageW(hwnd_chk_launch, BM_SETCHECK, 1, 0);

            let hwnd_status = set_font_and_child(
                "STATIC",
                "Готов к установке (~52 МБ на диске)",
                WS_CHILD | WS_VISIBLE,
                0,
                24,
                260,
                492,
                20,
                hwnd,
                IDC_STATUS_LABEL,
                hinst,
                font_body,
            );

            let hwnd_install = set_font_and_child(
                "BUTTON",
                "Установить",
                WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_DEFPUSHBUTTON as u32),
                0,
                296,
                314,
                130,
                32,
                hwnd,
                IDC_INSTALL_BTN,
                hinst,
                font_body,
            );

            let hwnd_cancel = set_font_and_child(
                "BUTTON",
                "Отмена",
                WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_PUSHBUTTON as u32),
                0,
                434,
                314,
                82,
                32,
                hwnd,
                IDC_CANCEL_BTN,
                hinst,
                font_body,
            );

            let mut st = ui_state().lock().unwrap();
            st.hwnd_main = hwnd as isize;
            st.hwnd_edit = hwnd_edit as isize;
            st.hwnd_browse = hwnd_browse as isize;
            st.hwnd_chk_desktop = hwnd_chk_desktop as isize;
            st.hwnd_chk_startmenu = hwnd_chk_startmenu as isize;
            st.hwnd_chk_launch = hwnd_chk_launch as isize;
            st.hwnd_status = hwnd_status as isize;
            st.hwnd_install = hwnd_install as isize;
            st.hwnd_cancel = hwnd_cancel as isize;
            st.bg_brush = bg_brush as isize;
            st.surface_brush = surface_brush as isize;
            st.font_title = font_title as isize;
            st.font_body = font_body as isize;
            st.font_mono = font_mono as isize;
            0
        }
        WM_COMMAND => {
            let id = (wparam & 0xFFFF) as isize;
            let notify = (wparam >> 16) & 0xFFFF;
            if notify == 0 {
                match id {
                    IDC_BROWSE_BTN => {
                        if let Some(dir) = rfd::FileDialog::new()
                            .set_title("Выберите папку установки Skyline Launcher")
                            .pick_folder()
                        {
                            let chosen = dir.join("Skyline Launcher");
                            let w = to_wide(&chosen.display().to_string());
                            let hwnd_edit = ui_state().lock().unwrap().hwnd_edit as HWND;
                            SetWindowTextW(hwnd_edit, w.as_ptr());
                        }
                    }
                    IDC_INSTALL_BTN => begin_gui_install(hwnd),
                    IDC_CANCEL_BTN => {
                        let installing = ui_state().lock().unwrap().installing;
                        if !installing {
                            DestroyWindow(hwnd);
                        }
                    }
                    _ => {}
                }
            }
            0
        }
        WM_APP_PROGRESS => {
            let (hwnd_status, msg) = {
                let st = ui_state().lock().unwrap();
                (st.hwnd_status as HWND, st.status_text.clone())
            };
            let w = to_wide(&msg);
            SetWindowTextW(hwnd_status, w.as_ptr());
            let bar_rc = RECT {
                left: 24,
                top: 284,
                right: 516,
                bottom: 300,
            };
            InvalidateRect(hwnd, &bar_rc, 0);
            0
        }
        WM_APP_DONE => {
            let (hwnd_status, hwnd_install, hwnd_cancel, hwnd_browse, hwnd_edit, finished, err, status_text) = {
                let st = ui_state().lock().unwrap();
                (
                    st.hwnd_status as HWND,
                    st.hwnd_install as HWND,
                    st.hwnd_cancel as HWND,
                    st.hwnd_browse as HWND,
                    st.hwnd_edit as HWND,
                    st.finished,
                    st.last_error.clone(),
                    st.status_text.clone(),
                )
            };
            let w_status = to_wide(&status_text);
            SetWindowTextW(hwnd_status, w_status.as_ptr());
            EnableWindow(hwnd_install, 1);

            if finished {
                let done_txt = to_wide("Готово");
                let close_txt = to_wide("Закрыть");
                SetWindowTextW(hwnd_install, done_txt.as_ptr());
                SetWindowTextW(hwnd_cancel, close_txt.as_ptr());
            } else {
                EnableWindow(hwnd_browse, 1);
                EnableWindow(hwnd_edit, 1);
                if let Some(e) = err {
                    let msg = to_wide(&e);
                    let cap = to_wide("Ошибка установки");
                    MessageBoxW(hwnd, msg.as_ptr(), cap.as_ptr(), MB_OK | MB_ICONERROR);
                }
            }
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_CTLCOLORSTATIC | WM_CTLCOLORBTN => {
            let hdc = wparam as HDC;
            let st = ui_state().lock().unwrap();
            SetBkMode(hdc, TRANSPARENT as i32);
            SetTextColor(hdc, COL_TEXT_LIGHT);
            st.bg_brush as isize
        }
        WM_CTLCOLOREDIT => {
            let hdc = wparam as HDC;
            let st = ui_state().lock().unwrap();
            SetBkMode(hdc, TRANSPARENT as i32);
            SetTextColor(hdc, COL_TEXT_LIGHT);
            st.surface_brush as isize
        }
        WM_PAINT => {
            let mut ps: PAINTSTRUCT = std::mem::zeroed();
            let hdc = BeginPaint(hwnd, &mut ps);

            let (bg_brush, surface_brush, font_title, font_body, pct) = {
                let st = ui_state().lock().unwrap();
                (
                    st.bg_brush as HBRUSH,
                    st.surface_brush as HBRUSH,
                    st.font_title as HFONT,
                    st.font_body as HFONT,
                    st.progress_pct,
                )
            };

            let full = RECT {
                left: 0,
                top: 0,
                right: 540,
                bottom: 370,
            };
            FillRect(hdc, &full, bg_brush);

            // Top header panel + acid-lime stripe
            let header = RECT {
                left: 0,
                top: 0,
                right: 540,
                bottom: 84,
            };
            FillRect(hdc, &header, surface_brush);

            let accent_brush = CreateSolidBrush(COL_ACCENT);
            let stripe = RECT {
                left: 0,
                top: 0,
                right: 540,
                bottom: 4,
            };
            FillRect(hdc, &stripe, accent_brush);

            SetBkMode(hdc, TRANSPARENT as i32);

            let prev_font = SelectObject(hdc, font_title as *mut c_void);
            SetTextColor(hdc, COL_ACCENT);
            let mut title_rc = RECT {
                left: 24,
                top: 16,
                right: 516,
                bottom: 46,
            };
            let mut title = to_wide(&format!("SKYLINE LAUNCHER  v{APP_VERSION}"));
            DrawTextW(
                hdc,
                title.as_mut_ptr(),
                -1,
                &mut title_rc,
                DT_LEFT | DT_VCENTER | DT_SINGLELINE,
            );

            SelectObject(hdc, font_body as *mut c_void);
            SetTextColor(hdc, COL_TEXT_MUTED);
            let mut sub_rc = RECT {
                left: 24,
                top: 48,
                right: 516,
                bottom: 72,
            };
            let mut sub = to_wide("Java + Rust Horizon  •  P2P Co-op  •  Supabase Cloud");
            DrawTextW(
                hdc,
                sub.as_mut_ptr(),
                -1,
                &mut sub_rc,
                DT_LEFT | DT_VCENTER | DT_SINGLELINE,
            );
            SelectObject(hdc, prev_font);

            // Progress bar track & fill
            let border_brush = CreateSolidBrush(COL_BORDER);
            let track_outer = RECT {
                left: 24,
                top: 284,
                right: 516,
                bottom: 298,
            };
            FillRect(hdc, &track_outer, border_brush);

            let track_inner = RECT {
                left: 25,
                top: 285,
                right: 515,
                bottom: 297,
            };
            FillRect(hdc, &track_inner, surface_brush);

            if pct > 0 {
                let fill_w = ((490 * pct.min(100)) / 100) as i32;
                let fill_rc = RECT {
                    left: 25,
                    top: 285,
                    right: 25 + fill_w,
                    bottom: 297,
                };
                FillRect(hdc, &fill_rc, accent_brush);
            }

            DeleteObject(accent_brush as *mut c_void);
            DeleteObject(border_brush as *mut c_void);

            EndPaint(hwnd, &ps);
            0
        }
        WM_DESTROY => {
            let st = ui_state().lock().unwrap();
            if st.bg_brush != 0 {
                DeleteObject(st.bg_brush as *mut c_void);
            }
            if st.surface_brush != 0 {
                DeleteObject(st.surface_brush as *mut c_void);
            }
            if st.font_title != 0 {
                DeleteObject(st.font_title as *mut c_void);
            }
            if st.font_body != 0 {
                DeleteObject(st.font_body as *mut c_void);
            }
            if st.font_mono != 0 {
                DeleteObject(st.font_mono as *mut c_void);
            }
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }
}

fn run_gui() -> i32 {
    unsafe {
        let hinst = GetModuleHandleW(null());
        let cls_name = to_wide("SkylineSetupWindow");
        let title = to_wide(&format!("Установка Skyline Launcher v{APP_VERSION}"));

        let wc = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: 0,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinst,
            hIcon: LoadIconW(hinst, 1 as *const u16),
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hbrBackground: null_mut(),
            lpszMenuName: null(),
            lpszClassName: cls_name.as_ptr(),
            hIconSm: LoadIconW(hinst, 1 as *const u16),
        };

        if RegisterClassExW(&wc) == 0 {
            return 1;
        }

        let win_w = 556;
        let win_h = 402;
        let x = (GetSystemMetrics(SM_CXSCREEN) - win_w).max(0) / 2;
        let y = (GetSystemMetrics(SM_CYSCREEN) - win_h).max(0) / 2;

        let hwnd = CreateWindowExW(
            0,
            cls_name.as_ptr(),
            title.as_ptr(),
            WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX,
            x,
            y,
            win_w,
            win_h,
            null_mut(),
            null_mut(),
            hinst,
            null(),
        );
        if hwnd.is_null() {
            return 1;
        }

        ShowWindow(hwnd, SW_SHOW);
        UpdateWindow(hwnd);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        0
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let silent = args.iter().any(|a| a == "--silent" || a == "-s");
    if silent {
        let mut dir = default_install_dir();
        let mut shortcuts = true;
        let mut launch = false;
        let mut i = 0;
        while i < args.len() {
            match args[i].as_str() {
                "--dir" if i + 1 < args.len() => {
                    dir = PathBuf::from(&args[i + 1]);
                    i += 2;
                }
                "--no-shortcuts" => {
                    shortcuts = false;
                    i += 1;
                }
                "--launch" => {
                    launch = true;
                    i += 1;
                }
                "--no-launch" => {
                    launch = false;
                    i += 1;
                }
                _ => i += 1,
            }
        }
        let opts = InstallOptions {
            target_dir: dir,
            create_desktop_shortcut: shortcuts,
            create_start_menu: shortcuts,
            launch_after: launch,
        };
        let res = if shortcuts {
            perform_install(&opts, |_, _| {})
        } else {
            extract_payload(&opts.target_dir, |_, _| {})
        };
        match res {
            Ok(exe) => {
                if opts.launch_after {
                    launch_installed_exe(&exe);
                }
                std::process::exit(0);
            }
            Err(e) => {
                eprintln!("{e}");
                let cap = to_wide("Skyline Launcher Setup");
                let msg = to_wide(&e);
                unsafe {
                    MessageBoxW(null_mut(), msg.as_ptr(), cap.as_ptr(), MB_OK | MB_ICONERROR);
                }
                std::process::exit(1);
            }
        }
    }

    let code = run_gui();
    if code != 0 {
        let cap = to_wide("Skyline Launcher Setup");
        let msg = to_wide("Не удалось открыть окно установщика.");
        unsafe {
            MessageBoxW(null_mut(), msg.as_ptr(), cap.as_ptr(), MB_OK | MB_ICONINFORMATION);
        }
    }
}
