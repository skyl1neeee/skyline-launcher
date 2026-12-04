#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::c_void;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, CreateFontW, CreateSolidBrush, DeleteObject, DrawTextW, EndPaint, FillRect,
    SelectObject, SetBkMode, SetTextColor, UpdateWindow, CLEARTYPE_QUALITY, CLIP_DEFAULT_PRECIS,
    DEFAULT_CHARSET, DEFAULT_PITCH, DT_LEFT, DT_SINGLELINE, DT_VCENTER, FF_SWISS, FW_BOLD,
    FW_NORMAL, HBRUSH, HDC, HFONT, OUT_DEFAULT_PRECIS, PAINTSTRUCT, TRANSPARENT,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
    GetSystemMetrics, LoadCursorW, LoadIconW, MessageBoxW, PostQuitMessage, RegisterClassExW,
    SendMessageW, ShowWindow, TranslateMessage, BM_GETCHECK, BS_AUTOCHECKBOX, BS_DEFPUSHBUTTON,
    BS_PUSHBUTTON, IDC_ARROW, MB_ICONINFORMATION, MB_OK, MSG, SM_CXSCREEN, SM_CYSCREEN, SW_SHOW,
    WM_COMMAND, WM_CREATE, WM_CTLCOLORBTN, WM_CTLCOLORSTATIC, WM_DESTROY, WM_PAINT, WM_SETFONT,
    WNDCLASSEXW, WS_CAPTION, WS_CHILD, WS_MINIMIZEBOX, WS_OVERLAPPED, WS_SYSMENU, WS_TABSTOP,
    WS_VISIBLE,
};

const CREATE_NO_WINDOW: u32 = 0x08000000;
const IDC_CHK_WIPE_DATA: isize = 201;
const IDC_UNINSTALL_BTN: isize = 202;
const IDC_CANCEL_BTN: isize = 203;

const COL_BG_DARK: COLORREF = 0x00160E0A;
const COL_SURFACE: COLORREF = 0x00241812;
const COL_RED_ACCENT: COLORREF = 0x005E3FF4; // #F43F5E
const COL_TEXT_LIGHT: COLORREF = 0x00FAF4EE;
const COL_TEXT_MUTED: COLORREF = 0x00B8A89A;

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[derive(Default)]
struct UninstallUiState {
    hwnd_chk_wipe: isize,
    bg_brush: isize,
    surface_brush: isize,
    font_title: isize,
    font_body: isize,
    install_dir_display: String,
}

static STATE: std::sync::OnceLock<std::sync::Mutex<UninstallUiState>> = std::sync::OnceLock::new();

fn ui_state() -> &'static std::sync::Mutex<UninstallUiState> {
    STATE.get_or_init(|| std::sync::Mutex::new(UninstallUiState::default()))
}

fn current_install_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| {
            std::env::var("LOCALAPPDATA")
                .map(|l| PathBuf::from(l).join("Programs").join("Skyline Launcher"))
                .unwrap_or_else(|_| PathBuf::from(r"C:\Skyline Launcher"))
        })
}

fn ps_sq(p: &Path) -> String {
    p.to_string_lossy().replace('\'', "''")
}

fn perform_uninstall(install_dir: &Path, wipe_data: bool, skip_shortcuts_and_reg: bool) {
    let _ = Command::new("taskkill")
        .args(["/F", "/IM", "skyline-launcher.exe"])
        .creation_flags(CREATE_NO_WINDOW)
        .status();

    if !skip_shortcuts_and_reg {
        let script = format!(
            "$ErrorActionPreference = 'SilentlyContinue'\r\n\
             $desktop = [Environment]::GetFolderPath('Desktop')\r\n\
             $programs = [Environment]::GetFolderPath('Programs')\r\n\
             Remove-Item -Force (Join-Path $desktop 'Skyline Launcher.lnk')\r\n\
             Remove-Item -Recurse -Force (Join-Path $programs 'Skyline Launcher')\r\n\
             Remove-Item -Force (Join-Path $programs 'Skyline Launcher.lnk')\r\n\
             Remove-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SkylineLauncher' -Recurse -Force\r\n"
        );
        let tmp_ps = std::env::temp_dir().join(format!("skyline_uninst_{}.ps1", std::process::id()));
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(script.as_bytes());
        if fs::write(&tmp_ps, bytes).is_ok() {
            let _ = Command::new("powershell")
                .args([
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-WindowStyle",
                    "Hidden",
                    "-File",
                ])
                .arg(&tmp_ps)
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            let _ = fs::remove_file(&tmp_ps);
        }
    }

    if wipe_data {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let appdata_p = PathBuf::from(appdata);
            let _ = fs::remove_dir_all(appdata_p.join(".rust-mc-launcher"));
            let _ = fs::remove_dir_all(appdata_p.join("dev.rustmc.RustMcLauncher"));
        }
    }

    // Remove non-locked files immediately, then self-delete install_dir after exit
    if let Ok(entries) = fs::read_dir(install_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let _ = fs::remove_dir_all(&p);
            } else if p.file_name().and_then(|s| s.to_str()) != Some("skyline-uninstall.exe") {
                let _ = fs::remove_file(&p);
            }
        }
    }

    let dir_sq = ps_sq(install_dir);
    let self_del_ps = format!(
        "Start-Sleep -Milliseconds 900; Remove-Item -LiteralPath '{}' -Recurse -Force -ErrorAction SilentlyContinue",
        dir_sq
    );
    let _ = Command::new("powershell")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &self_del_ps,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

unsafe fn add_child(
    class_name: &str,
    text: &str,
    style: u32,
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
            0,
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

unsafe extern "system" fn wnd_proc(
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
                let font_title = CreateFontW(
                    -20,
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
                let bg_brush = CreateSolidBrush(COL_BG_DARK);
                let surface_brush = CreateSolidBrush(COL_SURFACE);

                let install_dir = current_install_dir();
                let dir_str = install_dir.display().to_string();
                let short_dir = if dir_str.chars().count() > 48 {
                    let tail: String = dir_str.chars().rev().take(42).collect::<Vec<_>>().into_iter().rev().collect();
                    format!("...{tail}")
                } else {
                    dir_str
                };
                let dir_text = format!("Папка: {short_dir}");
                add_child(
                    "STATIC",
                    &dir_text,
                    WS_CHILD | WS_VISIBLE,
                    24,
                    98,
                    448,
                    20,
                    hwnd,
                    0,
                    hinst,
                    font_body,
                );

                add_child(
                    "STATIC",
                    "Будут удалены лаунчер, ярлыки и запись в Windows.",
                    WS_CHILD | WS_VISIBLE,
                    24,
                    124,
                    448,
                    20,
                    hwnd,
                    0,
                    hinst,
                    font_body,
                );

                let hwnd_chk = add_child(
                    "BUTTON",
                    "Также удалить сборки, моды и настройки (.rust-mc-launcher)",
                    WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_AUTOCHECKBOX as u32),
                    24,
                    156,
                    440,
                    24,
                    hwnd,
                    IDC_CHK_WIPE_DATA,
                    hinst,
                    font_body,
                );

                add_child(
                    "BUTTON",
                    "Удалить",
                    WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_DEFPUSHBUTTON as u32),
                    246,
                    208,
                    124,
                    32,
                    hwnd,
                    IDC_UNINSTALL_BTN,
                    hinst,
                    font_body,
                );

                add_child(
                    "BUTTON",
                    "Отмена",
                    WS_CHILD | WS_VISIBLE | WS_TABSTOP | (BS_PUSHBUTTON as u32),
                    378,
                    208,
                    86,
                    32,
                    hwnd,
                    IDC_CANCEL_BTN,
                    hinst,
                    font_body,
                );

                let mut st = ui_state().lock().unwrap();
                st.hwnd_chk_wipe = hwnd_chk as isize;
                st.bg_brush = bg_brush as isize;
                st.surface_brush = surface_brush as isize;
                st.font_title = font_title as isize;
                st.font_body = font_body as isize;
                st.install_dir_display = install_dir.display().to_string();
                0
            }
            WM_COMMAND => {
                let id = (wparam & 0xFFFF) as isize;
                let notify = (wparam >> 16) & 0xFFFF;
                if notify == 0 {
                    if id == IDC_UNINSTALL_BTN {
                        let hwnd_chk = ui_state().lock().unwrap().hwnd_chk_wipe as HWND;
                        let wipe = SendMessageW(hwnd_chk, BM_GETCHECK, 0, 0) == 1;
                        let dir = current_install_dir();
                        perform_uninstall(&dir, wipe, false);
                        let cap = to_wide("Удаление Skyline Launcher");
                        let msg = to_wide("Skyline Launcher успешно удалён с компьютера.");
                        MessageBoxW(hwnd, msg.as_ptr(), cap.as_ptr(), MB_OK | MB_ICONINFORMATION);
                        DestroyWindow(hwnd);
                    } else if id == IDC_CANCEL_BTN {
                        DestroyWindow(hwnd);
                    }
                }
                0
            }
            WM_CTLCOLORSTATIC | WM_CTLCOLORBTN => {
                let hdc = wparam as HDC;
                let brush = ui_state().lock().unwrap().bg_brush;
                SetBkMode(hdc, TRANSPARENT as i32);
                SetTextColor(hdc, COL_TEXT_LIGHT);
                brush
            }
            WM_PAINT => {
                let mut ps: PAINTSTRUCT = std::mem::zeroed();
                let hdc = BeginPaint(hwnd, &mut ps);
                let (bg_brush, surface_brush, font_title, font_body) = {
                    let st = ui_state().lock().unwrap();
                    (
                        st.bg_brush as HBRUSH,
                        st.surface_brush as HBRUSH,
                        st.font_title as HFONT,
                        st.font_body as HFONT,
                    )
                };
                let full = RECT {
                    left: 0,
                    top: 0,
                    right: 500,
                    bottom: 290,
                };
                FillRect(hdc, &full, bg_brush);

                let header = RECT {
                    left: 0,
                    top: 0,
                    right: 500,
                    bottom: 80,
                };
                FillRect(hdc, &header, surface_brush);

                let red_brush = CreateSolidBrush(COL_RED_ACCENT);
                let stripe = RECT {
                    left: 0,
                    top: 0,
                    right: 500,
                    bottom: 4,
                };
                FillRect(hdc, &stripe, red_brush);
                DeleteObject(red_brush as *mut c_void);

                SetBkMode(hdc, TRANSPARENT as i32);
                let prev = SelectObject(hdc, font_title as *mut c_void);
                SetTextColor(hdc, COL_TEXT_LIGHT);
                let mut t_rc = RECT {
                    left: 24,
                    top: 14,
                    right: 464,
                    bottom: 44,
                };
                let mut title = to_wide("УДАЛЕНИЕ SKYLINE LAUNCHER");
                DrawTextW(hdc, title.as_mut_ptr(), -1, &mut t_rc, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

                SelectObject(hdc, font_body as *mut c_void);
                SetTextColor(hdc, COL_TEXT_MUTED);
                let mut s_rc = RECT {
                    left: 24,
                    top: 44,
                    right: 464,
                    bottom: 68,
                };
                let mut sub = to_wide("Деинсталлятор программы для Windows");
                DrawTextW(hdc, sub.as_mut_ptr(), -1, &mut s_rc, DT_LEFT | DT_VCENTER | DT_SINGLELINE);
                SelectObject(hdc, prev);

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
                PostQuitMessage(0);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--silent" || a == "-s") {
        let mut dir = current_install_dir();
        let mut wipe = false;
        let mut no_sys = false;
        let mut i = 0;
        while i < args.len() {
            match args[i].as_str() {
                "--dir" if i + 1 < args.len() => {
                    dir = PathBuf::from(&args[i + 1]);
                    i += 2;
                }
                "--wipe-data" => {
                    wipe = true;
                    i += 1;
                }
                "--no-system" => {
                    no_sys = true;
                    i += 1;
                }
                _ => i += 1,
            }
        }
        perform_uninstall(&dir, wipe, no_sys);
        std::process::exit(0);
    }

    unsafe {
        let hinst = GetModuleHandleW(null());
        let cls_name = to_wide("SkylineUninstallWindow");
        let title = to_wide("Удаление Skyline Launcher");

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
            return;
        }
        let win_w = 500;
        let win_h = 296;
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
            return;
        }
        ShowWindow(hwnd, SW_SHOW);
        UpdateWindow(hwnd);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}
