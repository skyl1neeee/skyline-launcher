#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod auth;
mod cloud_auth;
mod config;
mod coop;
mod discovery;
mod horizon;
mod java;
mod minecraft;
mod models;
mod modpacks;
mod mods;
mod server;
mod skins;
mod splash;

use crate::auth::{
    ms_exchange_auth_code, ms_live_authorize_url, ms_validate_or_refresh, parse_ms_redirect_url,
    upload_or_save_minecraft_skin,
};
use tauri::Manager;
use crate::skins::{
    clear_local_skin_file, collect_skin_data_urls, fetch_remote_skin_by_nickname,
    fetch_skin_for_account, normalize_skin_variant, search_online_skin_catalog, skins_dir,
    validate_skin_png, SkinCatalogPage,
};

use auth::{
    create_offline_account, ely_authenticate, ely_invalidate, ely_validate_or_refresh, AuthError,
};
use cloud_auth::{
    account_cloud_jwt, account_cloud_tag, account_has_cloud_session,
    clear_account_avatar as cloud_clear_avatar, cloud_friends_list as supa_friends_list,
    cloud_friends_lookup as supa_friends_lookup, cloud_friends_remove as supa_friends_remove,
    cloud_friends_respond_request as supa_friends_respond,
    cloud_friends_search as supa_friends_search,
    cloud_friends_send_request as supa_friends_send, cloud_link_provider as supa_link_provider,
    cloud_list_linked as supa_list_linked, cloud_login as supa_login,
    cloud_oauth_complete as supa_oauth_complete, cloud_oauth_resolve as supa_oauth_resolve,
    cloud_refresh_session as supa_refresh, cloud_register as supa_register,
    cloud_set_lobby_status as supa_set_lobby_status,
    cloud_unlink_provider as supa_unlink_provider, collect_avatar_data_urls,
    provider_key_for_account, set_account_avatar as cloud_set_avatar, CloudFriendItem,
    CloudFriendsDto, CloudLookupProfile, LinkedAccountDto, LobbyStatusPayload,
    RealtimeSessionDto, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL,
};
use config::{
    create_instance_record, instance_dir, instance_mods_dir, load_config, open_in_explorer,
    save_config,
};
use coop::{
    decode_coop_ticket, fetch_host_sync_manifest,
    probe_local_minecraft_ports, sync_host_files_to_instance, CoopHostStatus, CoopJoinStatus,
    CoopManager, CoopStateDto, CoopSyncManifest, CoopTicket,
};
use server::{CustomServerCommand, LocalServerStatus, ServerManager, StartServerRequest};
use discovery::{
    import_build_folders, import_version_into_data_dir, scan_pc_minecraft, DiscoveredBuild,
    DiscoveredMinecraftDto, DiscoveredVersion,
};
use futures::stream::{FuturesUnordered, StreamExt};
use horizon::{
    download_and_prepare_horizon, fetch_horizon_releases, get_horizon_mods_state,
    import_horizon_hmod_files, install_remote_hmod, launch_horizon_instance,
    remove_horizon_hmod, save_horizon_extras, scan_horizon_as_installed_mods,
    sync_migrated_horizon_mods, toggle_horizon_hmod, HorizonBuildInfo, HorizonExtrasSettings,
    HorizonModsState,
};
use java::{discover_java_installations, download_adoptium_jre};
use minecraft::{
    download_instance_files, fetch_loader_versions, fetch_mc_versions, prepare_and_launch,
    McVersionEntry,
};
use models::{
    Account, AccountKind, GameEngine, InstalledMod, JavaInstallation,
    LaunchProgress, LauncherConfig, ModLoader, ThemeSettings,
};
use mods::{
    default_vanilla_mods_dir, delete_mod, get_project_versions, import_local_mods,
    install_modrinth_project, scan_all_instance_addons, search_modrinth, toggle_mod_enabled,
    ModrinthProjectType, ModrinthSearchResponse, ModrinthSort, ModrinthVersion,
};
use reqwest::Client;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use tauri::{Emitter, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct AppState {
    http: Client,
    config: Arc<Mutex<LauncherConfig>>,
    java_cache: Arc<Mutex<Option<Vec<JavaInstallation>>>>,
    is_launching: Arc<AtomicBool>,
    active_games: Arc<AtomicUsize>,
    pending_deep_link: Arc<Mutex<Option<String>>>,
    coop: Arc<CoopManager>,
    server: Arc<ServerManager>,
}

#[derive(Serialize)]
struct InitialStateDto {
    config: LauncherConfig,
    java_installations: Vec<JavaInstallation>,
    vanilla_mods_dir: Option<String>,
    is_launching: bool,
    active_games: usize,
    initial_tab: Option<String>,
    pending_deep_link: Option<String>,
    custom_bg_data_url: Option<String>,
    horizon_local_available: bool,
    horizon_local_mc_version: Option<String>,
    coop_state: CoopStateDto,
    server_state: LocalServerStatus,
    avatar_data_urls: HashMap<String, String>,
    skin_data_urls: HashMap<String, String>,
}

fn get_or_scan_java_cached(
    java_cache: &Arc<Mutex<Option<Vec<JavaInstallation>>>>,
    data_dir: &std::path::Path,
    force_refresh: bool,
) -> Vec<JavaInstallation> {
    if !force_refresh {
        if let Ok(guard) = java_cache.lock() {
            if let Some(ref cached) = *guard {
                return cached.clone();
            }
        }
    }
    let installs = discover_java_installations(data_dir);
    if let Ok(mut guard) = java_cache.lock() {
        *guard = Some(installs.clone());
    }
    installs
}

fn build_initial_state_dto(
    cfg: LauncherConfig,
    state: &AppState,
    initial_tab: Option<String>,
) -> InitialStateDto {
    let java_installations = get_or_scan_java_cached(&state.java_cache, &cfg.data_dir, false);
    let vanilla_mods_dir = default_vanilla_mods_dir().map(|p| p.display().to_string());
    let is_launching = state.is_launching.load(Ordering::Relaxed);
    let active_games = state.active_games.load(Ordering::Relaxed);
    let custom_bg_data_url = cfg
        .theme
        .custom_bg_path
        .as_deref()
        .and_then(|p| encode_image_data_url(std::path::Path::new(p)));
    let horizon_root = horizon::detect_local_horizon_root();
    let horizon_local_available = horizon_root.is_some();
    let horizon_local_mc_version = horizon_root.as_ref().map(|r| {
        std::fs::read_to_string(r.join("research-lock.json"))
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.pointer("/minecraft/version").and_then(|x| x.as_str()).map(str::to_string))
            .unwrap_or_else(|| "26.3".to_string())
    });
    let coop_state = state.coop.snapshot();
    let server_state = state.server.snapshot();
    let avatar_data_urls = collect_avatar_data_urls(&cfg.accounts);
    let skin_data_urls = collect_skin_data_urls(&cfg.accounts);

    let pending_deep_link = state
        .pending_deep_link
        .lock()
        .ok()
        .and_then(|mut g| g.take());

    InitialStateDto {
        config: cfg,
        java_installations,
        vanilla_mods_dir,
        is_launching,
        active_games,
        initial_tab,
        pending_deep_link,
        custom_bg_data_url,
        horizon_local_available,
        horizon_local_mc_version,
        coop_state,
        server_state,
        avatar_data_urls,
        skin_data_urls,
    }
}

fn encode_image_data_url(path: &std::path::Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => "image/png",
    };
    use base64::Engine;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:{mime};base64,{b64}"))
}

#[derive(Serialize)]
struct AccountsMutationDto {
    config: LauncherConfig,
    avatar_data_urls: HashMap<String, String>,
    skin_data_urls: HashMap<String, String>,
}

fn accounts_mutation_dto(cfg: &LauncherConfig) -> AccountsMutationDto {
    AccountsMutationDto {
        avatar_data_urls: collect_avatar_data_urls(&cfg.accounts),
        skin_data_urls: collect_skin_data_urls(&cfg.accounts),
        config: cfg.clone(),
    }
}

#[derive(Serialize)]
struct ElyLoginDto {
    ok: bool,
    needs_two_factor: bool,
    error: Option<String>,
    config: Option<LauncherConfig>,
    avatar_data_urls: Option<HashMap<String, String>>,
    skin_data_urls: Option<HashMap<String, String>>,
}

#[derive(Serialize)]
struct InstallModResultDto {
    installed_files: Vec<String>,
    installed_mods: Vec<InstalledMod>,
}

#[derive(Serialize)]
struct ImportModsDto {
    imported_count: usize,
    installed_mods: Vec<InstalledMod>,
}

#[derive(Serialize, Clone)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum LaunchEventDto {
    Stage {
        stage: String,
    },
    Progress {
        label: String,
        current: usize,
        total: usize,
    },
    Log {
        line: String,
    },
    Finished {
        ok: bool,
        message: String,
    },
    GameState {
        running: bool,
        active_count: usize,
    },
}

fn find_instance(cfg: &LauncherConfig, instance_id: &str) -> Result<models::Instance, String> {
    cfg.instances
        .iter()
        .find(|i| i.id == instance_id)
        .cloned()
        .ok_or_else(|| "Выбранный профиль не найден.".to_string())
}

#[tauri::command]
async fn get_initial_state(state: State<'_, AppState>) -> Result<InitialStateDto, String> {
    let cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки конфигурации".to_string())?
        .clone();
    let initial_tab = std::env::args()
        .skip_while(|a| a != "--tab")
        .nth(1);
    let http = state.http.clone();
    let config_arc = state.config.clone();
    let java_cache = state.java_cache.clone();
    let is_launching = state.is_launching.clone();
    let active_games = state.active_games.clone();
    let pending_deep_link = state.pending_deep_link.clone();
    let coop = state.coop.clone();
    let server = state.server.clone();
    tokio::task::spawn_blocking(move || {
        let tmp_state = AppState {
            http,
            config: config_arc,
            java_cache,
            is_launching,
            active_games,
            pending_deep_link,
            coop,
            server,
        };
        build_initial_state_dto(cfg, &tmp_state, initial_tab)
    })
    .await
    .map_err(|e| format!("Ошибка инициализации: {e}"))
}

#[tauri::command]
fn window_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window) -> Result<bool, String> {
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    if maximized {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn window_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    open_in_explorer(std::path::Path::new(&path));
    Ok(())
}

#[tauri::command]
fn open_instance_folder(state: State<'_, AppState>, instance_id: String) -> Result<(), String> {
    let cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let inst = find_instance(&cfg, &instance_id)?;
    let dir = instance_dir(&cfg.data_dir, &inst);
    open_in_explorer(&dir);
    Ok(())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let clean_url = url.trim();
    if !(clean_url.starts_with("https://")
        || clean_url.starts_with("http://")
        || clean_url.starts_with("skyline://")
        || clean_url.starts_with("mailto:"))
    {
        return Err("Недопустимый URL.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            "Start-Process -FilePath $env:SKYLINE_OPEN_URL",
        ])
        .env("SKYLINE_OPEN_URL", clean_url)
        .creation_flags(CREATE_NO_WINDOW);
        cmd.spawn()
            .map_err(|e| format!("Не удалось открыть ссылку: {e}"))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = clean_url;
    }
    Ok(())
}

#[tauri::command]
fn save_settings(
    state: State<'_, AppState>,
    default_memory_mb: u32,
    close_on_launch: bool,
    show_snapshots: bool,
    custom_cursor: bool,
    reduced_motion: bool,
) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    cfg.default_memory_mb = default_memory_mb.clamp(1024, 32768);
    cfg.close_on_launch = close_on_launch;
    cfg.show_snapshots = show_snapshots;
    cfg.custom_cursor = custom_cursor;
    cfg.reduced_motion = reduced_motion;
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
async fn pick_data_dir(state: State<'_, AppState>) -> Result<Option<InitialStateDto>, String> {
    let picked = tokio::task::spawn_blocking(|| rfd::FileDialog::new().pick_folder())
        .await
        .map_err(|e| e.to_string())?;
    let Some(dir) = picked else {
        return Ok(None);
    };
    let cfg_clone = {
        let mut cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        cfg.data_dir = dir;
        save_config(&cfg)?;
        cfg.clone()
    };
    let http = state.http.clone();
    let config_arc = state.config.clone();
    let java_cache = state.java_cache.clone();
    let is_launching = state.is_launching.clone();
    let active_games = state.active_games.clone();
    let coop = state.coop.clone();
    let server = state.server.clone();
    let dto = tokio::task::spawn_blocking(move || {
        if let Ok(mut g) = java_cache.lock() {
            *g = None;
        }
        let tmp_state = AppState {
            http,
            config: config_arc,
            java_cache,
            is_launching,
            active_games,
            pending_deep_link: Arc::new(Mutex::new(None)),
            coop,
            server,
        };
        build_initial_state_dto(cfg_clone, &tmp_state, None)
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(Some(dto))
}

#[tauri::command]
fn save_theme(state: State<'_, AppState>, theme: ThemeSettings) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    cfg.theme = theme;
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[derive(Serialize)]
struct PickedBackgroundDto {
    config: LauncherConfig,
    data_url: String,
}

#[tauri::command]
async fn pick_background_image(
    state: State<'_, AppState>,
) -> Result<Option<PickedBackgroundDto>, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Изображения", &["png", "jpg", "jpeg", "webp"])
            .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(src) = picked else {
        return Ok(None);
    };

    let data_dir = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        cfg.data_dir.clone()
    };
    let ext = src
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();
    let dest = data_dir.join(format!("custom-backdrop.{ext}"));
    let _ = std::fs::create_dir_all(&data_dir);
    std::fs::copy(&src, &dest).map_err(|e| format!("Не удалось скопировать фон: {e}"))?;

    let data_url = encode_image_data_url(&dest)
        .ok_or_else(|| "Не удалось прочитать изображение.".to_string())?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    cfg.theme.custom_bg_path = Some(dest.display().to_string());
    cfg.theme.backdrop_style = "custom-image".to_string();
    save_config(&cfg)?;

    Ok(Some(PickedBackgroundDto {
        config: cfg.clone(),
        data_url,
    }))
}

#[tauri::command]
async fn pick_java_exe() -> Result<Option<String>, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Java Executable", &["exe"])
            .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(picked.map(|p| p.display().to_string()))
}

#[tauri::command]
fn create_offline(
    state: State<'_, AppState>,
    username: String,
) -> Result<AccountsMutationDto, String> {
    let acc = create_offline_account(&username)?;
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let id = acc.id.clone();
    cfg.accounts.push(acc);
    cfg.selected_account_id = Some(id);
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn login_ely(
    state: State<'_, AppState>,
    login: String,
    password: String,
    totp_code: Option<String>,
) -> Result<ElyLoginDto, String> {
    let client = state.http.clone();
    match ely_authenticate(&client, &login, &password, totp_code.as_deref(), None).await {
        Ok(mut acc) => {
            // Best-effort download of Ely.by skin immediately upon login so avatar & skin appear right away
            let sdir = {
                state
                    .config
                    .lock()
                    .map(|c| skins_dir(&c.data_dir))
                    .ok()
            };
            if let Some(sdir) = sdir {
                if let Ok((bytes, variant)) = fetch_skin_for_account(&client, &acc).await {
                    if validate_skin_png(&bytes).is_ok() && std::fs::create_dir_all(&sdir).is_ok() {
                        let dest = sdir.join(format!("{}.png", acc.id));
                        if std::fs::write(&dest, &bytes).is_ok() {
                            acc.skin_path = Some(dest.to_string_lossy().to_string());
                            acc.skin_variant = Some(variant);
                        }
                    }
                }
            }

            let mut cfg = state
                .config
                .lock()
                .map_err(|_| "Ошибка блокировки".to_string())?;
            if let Some(prev) = cfg
                .accounts
                .iter()
                .find(|a| a.kind == AccountKind::ElyBy && a.uuid == acc.uuid)
            {
                acc.avatar_path = prev.avatar_path.clone();
                acc.remote_user_id = prev.remote_user_id.clone();
                acc.cloud_username = prev.cloud_username.clone();
                acc.cloud_access_token = prev.cloud_access_token.clone();
                acc.cloud_refresh_token = prev.cloud_refresh_token.clone();
                if acc.skin_path.is_none() {
                    acc.skin_path = prev.skin_path.clone();
                    acc.skin_variant = prev.skin_variant.clone();
                }
            }
            cfg.accounts
                .retain(|a| !(a.kind == AccountKind::ElyBy && a.uuid == acc.uuid));
            let id = acc.id.clone();
            cfg.accounts.push(acc);
            cfg.selected_account_id = Some(id);
            save_config(&cfg)?;
            Ok(ElyLoginDto {
                ok: true,
                needs_two_factor: false,
                error: None,
                avatar_data_urls: Some(collect_avatar_data_urls(&cfg.accounts)),
                skin_data_urls: Some(collect_skin_data_urls(&cfg.accounts)),
                config: Some(cfg.clone()),
            })
        }
        Err(AuthError::TwoFactorRequired) => Ok(ElyLoginDto {
            ok: false,
            needs_two_factor: true,
            error: Some(AuthError::TwoFactorRequired.to_string()),
            config: None,
            avatar_data_urls: None,
            skin_data_urls: None,
        }),
        Err(e) => Ok(ElyLoginDto {
            ok: false,
            needs_two_factor: false,
            error: Some(e.to_string()),
            config: None,
            avatar_data_urls: None,
            skin_data_urls: None,
        }),
    }
}

#[tauri::command]
async fn cloud_register(
    state: State<'_, AppState>,
    username: String,
    password: String,
    email: Option<String>,
) -> Result<AccountsMutationDto, String> {
    let client = state.http.clone();
    let acc = supa_register(&client, &username, &password, email.as_deref()).await?;
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    cfg.accounts.retain(|a| {
        !(a.kind == AccountKind::SkylineCloud && a.remote_user_id == acc.remote_user_id)
    });
    let id = acc.id.clone();
    cfg.accounts.push(acc);
    cfg.selected_account_id = Some(id);
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn cloud_login(
    state: State<'_, AppState>,
    login: String,
    password: String,
) -> Result<AccountsMutationDto, String> {
    let (client, data_dir) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (state.http.clone(), cfg.data_dir.clone())
    };
    let acc = supa_login(&client, &data_dir, &login, &password).await?;
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    cfg.accounts.retain(|a| {
        !(a.kind == AccountKind::SkylineCloud && a.remote_user_id == acc.remote_user_id)
    });
    let id = acc.id.clone();
    cfg.accounts.push(acc);
    cfg.selected_account_id = Some(id);
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
fn select_account(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountsMutationDto, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if !cfg.accounts.iter().any(|a| a.id == account_id) {
        return Err("Аккаунт не найден.".to_string());
    }
    cfg.selected_account_id = Some(account_id);
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn delete_account(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountsMutationDto, String> {
    let removed: Option<Account>;
    let dto: AccountsMutationDto;
    {
        let mut cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        removed = cfg.accounts.iter().find(|a| a.id == account_id).cloned();
        cfg.accounts.retain(|a| a.id != account_id);
        if cfg.selected_account_id.as_deref() == Some(&account_id) {
            cfg.selected_account_id = cfg.accounts.first().map(|a| a.id.clone());
        }
        save_config(&cfg)?;
        dto = accounts_mutation_dto(&cfg);
    }
    if let Some(acc) = removed {
        if let Some(ref p) = acc.avatar_path {
            let _ = std::fs::remove_file(p);
        }
        if let Some(ref sp) = acc.skin_path {
            let _ = std::fs::remove_file(sp);
        }
        if acc.kind == AccountKind::ElyBy {
            let client = state.http.clone();
            tokio::spawn(async move {
                ely_invalidate(&client, &acc).await;
            });
        }
    }
    Ok(dto)
}

#[tauri::command]
async fn pick_account_avatar(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<Option<AccountsMutationDto>, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Изображения (*.png, *.jpg, *.webp)", &["png", "jpg", "jpeg", "webp"])
            .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(src) = picked else {
        return Ok(None);
    };

    let (client, data_dir, mut acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let found = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), cfg.data_dir.clone(), found)
    };

    cloud_set_avatar(&client, &data_dir, &mut acc, &src).await?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        *slot = acc;
    }
    save_config(&cfg)?;
    Ok(Some(accounts_mutation_dto(&cfg)))
}

#[tauri::command]
async fn fetch_skin_by_nickname(
    state: State<'_, AppState>,
    account_id: String,
    nickname: String,
) -> Result<AccountsMutationDto, String> {
    let (client, sdir, mut acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let found = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), skins_dir(&cfg.data_dir), found)
    };

    let (png_bytes, variant) = fetch_remote_skin_by_nickname(&client, &nickname).await?;
    upload_or_save_minecraft_skin(&client, &mut acc, png_bytes, &variant, &sdir).await?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        *slot = acc;
    }
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn set_skin_from_data_url(
    state: State<'_, AppState>,
    account_id: String,
    data_url: String,
    variant: String,
) -> Result<AccountsMutationDto, String> {
    use base64::Engine;
    let b64 = data_url
        .split_once(',')
        .map(|(_, rhs)| rhs)
        .unwrap_or(&data_url);
    let png_bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("Некорректные данные PNG скина: {e}"))?;

    let (client, sdir, mut acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let found = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), skins_dir(&cfg.data_dir), found)
    };

    upload_or_save_minecraft_skin(&client, &mut acc, png_bytes, &variant, &sdir).await?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        *slot = acc;
    }
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn set_skin_variant(
    state: State<'_, AppState>,
    account_id: String,
    variant: String,
) -> Result<AccountsMutationDto, String> {
    let norm = normalize_skin_variant(&variant).to_string();
    let (client, sdir, mut acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let found = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), skins_dir(&cfg.data_dir), found)
    };

    acc.skin_variant = Some(norm.clone());
    if acc.kind == AccountKind::Microsoft {
        if let Some(ref sp) = acc.skin_path {
            if let Ok(png_bytes) = tokio::fs::read(sp).await {
                upload_or_save_minecraft_skin(&client, &mut acc, png_bytes, &norm, &sdir).await?;
            }
        }
    }

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        *slot = acc;
    }
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
fn clear_account_skin(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountsMutationDto, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let sdir = skins_dir(&cfg.data_dir);
    let slot = cfg
        .accounts
        .iter_mut()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Аккаунт не найден.".to_string())?;
    clear_local_skin_file(&sdir, slot);
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn ms_interactive_login(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<AccountsMutationDto, String> {
    // Close any leftover login popup windows first
    for (lbl, win) in app.webview_windows() {
        if lbl.starts_with("ms-login-") {
            let _ = win.close();
        }
    }

    let auth_url = tauri::Url::parse(&ms_live_authorize_url())
        .map_err(|e| format!("Некорректный URL Microsoft OAuth: {e}"))?;
    let label = format!("ms-login-{}", uuid::Uuid::new_v4().simple());

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();
    let tx_slot = Arc::new(Mutex::new(Some(tx)));

    let tx_nav = tx_slot.clone();
    let app_nav = app.clone();
    let label_nav = label.clone();

    let win = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::External(auth_url))
        .title("Вход в Mojang / Microsoft")
        .inner_size(500.0, 680.0)
        .center()
        .resizable(true)
        .on_navigation(move |u| {
            if let Some(res) = parse_ms_redirect_url(u.as_str()) {
                if let Ok(mut guard) = tx_nav.lock() {
                    if let Some(sender) = guard.take() {
                        let _ = sender.send(res);
                    }
                }
                let app_c = app_nav.clone();
                let lbl_c = label_nav.clone();
                std::thread::spawn(move || {
                    if let Some(w) = app_c.get_webview_window(&lbl_c) {
                        let _ = w.close();
                    }
                });
                return false;
            }
            true
        })
        .build()
        .map_err(|e| format!("Не удалось открыть окно входа Microsoft: {e}"))?;

    let tx_close = tx_slot.clone();
    win.on_window_event(move |ev| {
        if matches!(ev, tauri::WindowEvent::Destroyed) {
            if let Ok(mut guard) = tx_close.lock() {
                if let Some(sender) = guard.take() {
                    let _ = sender.send(Err("Окно входа Microsoft было закрыто.".to_string()));
                }
            }
        }
    });

    // Fallback URL poll every 350ms in case client-side redirect skips on_navigation
    let tx_poll = tx_slot.clone();
    let app_poll = app.clone();
    let label_poll = label.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
            let done = tx_poll.lock().map(|g| g.is_none()).unwrap_or(true);
            if done {
                break;
            }
            if let Some(w) = app_poll.get_webview_window(&label_poll) {
                if let Ok(cur) = w.url() {
                    if let Some(res) = parse_ms_redirect_url(cur.as_str()) {
                        if let Ok(mut guard) = tx_poll.lock() {
                            if let Some(sender) = guard.take() {
                                let _ = sender.send(res);
                            }
                        }
                        let _ = w.close();
                        break;
                    }
                }
            } else {
                break;
            }
        }
    });

    let code = tokio::time::timeout(std::time::Duration::from_secs(300), rx)
        .await
        .map_err(|_| "Время ожидания входа Microsoft истекло (5 мин).".to_string())?
        .map_err(|_| "Вход Microsoft прерван.".to_string())??;

    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.close();
    }

    let (client, sdir) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (state.http.clone(), skins_dir(&cfg.data_dir))
    };

    let mut acc = ms_exchange_auth_code(&client, &code, &sdir).await?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(prev) = cfg
        .accounts
        .iter()
        .find(|a| a.kind == AccountKind::Microsoft && a.uuid == acc.uuid)
    {
        acc.avatar_path = prev.avatar_path.clone();
        acc.remote_user_id = prev.remote_user_id.clone();
        acc.cloud_username = prev.cloud_username.clone();
        acc.cloud_access_token = prev.cloud_access_token.clone();
        acc.cloud_refresh_token = prev.cloud_refresh_token.clone();
        if acc.skin_path.is_none() {
            acc.skin_path = prev.skin_path.clone();
            acc.skin_variant = prev.skin_variant.clone();
        }
    }
    cfg.accounts
        .retain(|a| !(a.kind == AccountKind::Microsoft && a.uuid == acc.uuid));
    cfg.selected_account_id = Some(acc.id.clone());
    cfg.accounts.push(acc);
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn sync_account_skin(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<Option<AccountsMutationDto>, String> {
    let (client, sdir, mut acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let found = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), skins_dir(&cfg.data_dir), found)
    };

    let (png_bytes, variant) = fetch_skin_for_account(&client, &acc).await?;
    validate_skin_png(&png_bytes)?;
    std::fs::create_dir_all(&sdir).map_err(|e| e.to_string())?;
    let dest = sdir.join(format!("{}.png", acc.id));
    std::fs::write(&dest, &png_bytes).map_err(|e| e.to_string())?;
    acc.skin_path = Some(dest.to_string_lossy().to_string());
    acc.skin_variant = Some(variant);

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        *slot = acc;
    }
    save_config(&cfg)?;
    Ok(Some(accounts_mutation_dto(&cfg)))
}

#[tauri::command]
async fn pick_and_set_skin(
    state: State<'_, AppState>,
    account_id: String,
    variant: String,
) -> Result<Option<AccountsMutationDto>, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Скин Minecraft (*.png)", &["png"])
            .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(src) = picked else {
        return Ok(None);
    };

    let png_bytes = tokio::fs::read(&src)
        .await
        .map_err(|e| format!("Не удалось прочитать файл скина: {e}"))?;

    let (client, skins_dir, mut acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let found = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), cfg.data_dir.join("skins"), found)
    };

    upload_or_save_minecraft_skin(&client, &mut acc, png_bytes, &variant, &skins_dir)
        .await
        .map_err(|e| e.to_string())?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        *slot = acc;
    }
    save_config(&cfg)?;
    Ok(Some(accounts_mutation_dto(&cfg)))
}

#[tauri::command]
async fn search_skin_catalog(
    state: State<'_, AppState>,
    query: Option<String>,
    cursor: Option<String>,
    size: Option<usize>,
) -> Result<SkinCatalogPage, String> {
    search_online_skin_catalog(
        &state.http,
        query.as_deref(),
        cursor.as_deref(),
        size.unwrap_or(16),
    )
    .await
}

#[tauri::command]
async fn clear_account_avatar_cmd(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountsMutationDto, String> {
    let (client, data_dir, mut acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let found = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), cfg.data_dir.clone(), found)
    };

    cloud_clear_avatar(&client, &data_dir, &mut acc).await?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        *slot = acc;
    }
    save_config(&cfg)?;
    Ok(accounts_mutation_dto(&cfg))
}

#[tauri::command]
async fn fetch_versions(state: State<'_, AppState>) -> Result<Vec<McVersionEntry>, String> {
    let data_dir = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?
        .data_dir
        .clone();
    fetch_mc_versions(&state.http, &data_dir).await
}

#[tauri::command]
async fn fetch_loaders(
    state: State<'_, AppState>,
    loader: ModLoader,
    mc_version: String,
) -> Result<Vec<String>, String> {
    fetch_loader_versions(&state.http, loader, &mc_version).await
}

#[tauri::command]
fn create_instance(
    state: State<'_, AppState>,
    name: String,
    mc_version: String,
    loader: ModLoader,
    loader_version: Option<String>,
    memory_mb: u32,
    engine: Option<GameEngine>,
    horizon_channel: Option<String>,
) -> Result<LauncherConfig, String> {
    let eng = engine.unwrap_or(GameEngine::Java);
    let inst = create_instance_record(
        name,
        mc_version,
        loader,
        loader_version,
        memory_mb,
        eng,
        horizon_channel,
    );
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let id = inst.id.clone();
    cfg.instances.push(inst);
    cfg.selected_instance_id = Some(id);
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
fn update_instance(
    state: State<'_, AppState>,
    id: String,
    name: String,
    memory_mb: u32,
    java_path: Option<String>,
    jvm_args: String,
    window_width: Option<u32>,
    window_height: Option<u32>,
    horizon_channel: Option<String>,
    horizon_render_distance: Option<u32>,
    horizon_creative: Option<bool>,
    horizon_world: Option<String>,
    auto_server: Option<String>,
) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let inst = cfg
        .instances
        .iter_mut()
        .find(|i| i.id == id)
        .ok_or_else(|| "Профиль не найден.".to_string())?;
    if !name.trim().is_empty() {
        inst.name = name.trim().to_string();
    }
    inst.memory_mb = memory_mb.clamp(512, 32768);
    inst.java_path = java_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    inst.jvm_args = jvm_args.trim().to_string();
    inst.window_width = window_width;
    inst.window_height = window_height;
    if horizon_channel.is_some() {
        inst.horizon_channel = horizon_channel.filter(|s| !s.trim().is_empty());
    }
    if horizon_render_distance.is_some() {
        inst.horizon_render_distance = horizon_render_distance.map(|d| d.clamp(2, 64));
    }
    if let Some(hc) = horizon_creative {
        inst.horizon_creative = hc;
    }
    if horizon_world.is_some() {
        inst.horizon_world = horizon_world
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
    }
    if auto_server.is_some() {
        inst.auto_server = auto_server
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
    }
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
fn select_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if !cfg.instances.iter().any(|i| i.id == instance_id) {
        return Err("Профиль не найден.".to_string());
    }
    cfg.selected_instance_id = Some(instance_id);
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
fn delete_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if cfg.instances.len() <= 1 {
        return Err("Нельзя удалить единственный профиль.".to_string());
    }
    cfg.instances.retain(|i| i.id != instance_id);
    if cfg.selected_instance_id.as_deref() == Some(&instance_id) {
        cfg.selected_instance_id = cfg.instances.first().map(|i| i.id.clone());
    }
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
async fn rescan_java(state: State<'_, AppState>) -> Result<Vec<JavaInstallation>, String> {
    let data_dir = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?
        .data_dir
        .clone();
    let java_cache = state.java_cache.clone();
    tokio::task::spawn_blocking(move || get_or_scan_java_cached(&java_cache, &data_dir, true))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn install_adoptium_java(
    state: State<'_, AppState>,
    major_version: u32,
) -> Result<Vec<JavaInstallation>, String> {
    let data_dir = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?
        .data_dir
        .clone();
    download_adoptium_jre(&state.http, &data_dir, major_version).await?;
    let java_cache = state.java_cache.clone();
    tokio::task::spawn_blocking(move || get_or_scan_java_cached(&java_cache, &data_dir, true))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_mods(
    state: State<'_, AppState>,
    query: String,
    mc_version: String,
    loader: ModLoader,
    project_type: String,
    sort: String,
    offset: usize,
    limit: usize,
) -> Result<ModrinthSearchResponse, String> {
    search_modrinth(
        &state.http,
        &query,
        &mc_version,
        loader,
        ModrinthProjectType::from_slug(&project_type),
        ModrinthSort::from_slug(&sort),
        offset,
        limit,
    )
    .await
}

#[tauri::command]
async fn get_mod_versions(
    state: State<'_, AppState>,
    project_id: String,
    mc_version: String,
    loader: ModLoader,
    project_type: String,
) -> Result<Vec<ModrinthVersion>, String> {
    get_project_versions(
        &state.http,
        &project_id,
        &mc_version,
        loader,
        ModrinthProjectType::from_slug(&project_type),
    )
    .await
}

#[tauri::command]
async fn install_mod(
    state: State<'_, AppState>,
    instance_id: String,
    project_id: String,
    explicit_version_id: Option<String>,
    project_type: String,
) -> Result<InstallModResultDto, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };

    let pt = ModrinthProjectType::from_slug(&project_type);
    let inst_dir = instance_dir(&data_dir, &inst);
    let target_dir = inst_dir.join(pt.target_subdir());
    let installed_files = install_modrinth_project(
        &state.http,
        &project_id,
        explicit_version_id.as_deref(),
        &inst.mc_version,
        inst.loader,
        pt,
        &target_dir,
    )
    .await?;

    let installed_mods = if inst.engine == GameEngine::RustHorizon {
        scan_horizon_as_installed_mods(&inst_dir)
    } else {
        scan_all_instance_addons(&inst_dir)
    };
    Ok(InstallModResultDto {
        installed_files,
        installed_mods,
    })
}

#[tauri::command]
async fn list_installed_mods(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<Vec<InstalledMod>, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    let is_horizon = inst.engine == GameEngine::RustHorizon;
    tokio::task::spawn_blocking(move || {
        if is_horizon {
            scan_horizon_as_installed_mods(&inst_dir)
        } else {
            scan_all_instance_addons(&inst_dir)
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn toggle_mod(
    state: State<'_, AppState>,
    instance_id: String,
    file_name: String,
) -> Result<Vec<InstalledMod>, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    tokio::task::spawn_blocking(move || {
        let list = scan_all_instance_addons(&inst_dir);
        let entry = list
            .iter()
            .find(|m| m.file_name == file_name)
            .ok_or_else(|| "Файл мода не найден.".to_string())?;
        toggle_mod_enabled(entry)?;
        Ok(scan_all_instance_addons(&inst_dir))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn remove_mod(
    state: State<'_, AppState>,
    instance_id: String,
    file_name: String,
) -> Result<Vec<InstalledMod>, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    tokio::task::spawn_blocking(move || {
        let list = scan_all_instance_addons(&inst_dir);
        let entry = list
            .iter()
            .find(|m| m.file_name == file_name)
            .ok_or_else(|| "Файл мода не найден.".to_string())?;
        delete_mod(entry)?;
        Ok(scan_all_instance_addons(&inst_dir))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_and_import_mods(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<ImportModsDto, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let files = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Minecraft Mods (*.jar)", &["jar"])
            .pick_files()
    })
    .await
    .map_err(|e| e.to_string())?;

    let inst_dir = instance_dir(&data_dir, &inst);
    let mods_dir = instance_mods_dir(&data_dir, &inst);
    let Some(paths) = files else {
        return Ok(ImportModsDto {
            imported_count: 0,
            installed_mods: scan_all_instance_addons(&inst_dir),
        });
    };
    let imported_count = import_local_mods(&paths, &mods_dir)?;
    Ok(ImportModsDto {
        imported_count,
        installed_mods: scan_all_instance_addons(&inst_dir),
    })
}

#[tauri::command]
fn import_from_vanilla_mods(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<ImportModsDto, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let vanilla_dir = default_vanilla_mods_dir()
        .ok_or_else(|| "Папка .minecraft/mods не найдена.".to_string())?;
    let jars: Vec<PathBuf> = std::fs::read_dir(&vanilla_dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().and_then(|x| x.to_str()) == Some("jar"))
        .collect();
    let inst_dir = instance_dir(&data_dir, &inst);
    let mods_dir = instance_mods_dir(&data_dir, &inst);
    let imported_count = import_local_mods(&jars, &mods_dir)?;
    Ok(ImportModsDto {
        imported_count,
        installed_mods: scan_all_instance_addons(&inst_dir),
    })
}

#[derive(Serialize)]
struct ModUpdateInfo {
    latest_version_id: String,
    latest_version_number: String,
}

#[tauri::command]
async fn check_mod_updates(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<HashMap<String, ModUpdateInfo>, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    let installed = scan_all_instance_addons(&inst_dir);
    let mut futs = FuturesUnordered::new();

    for m in installed {
        if let (Some(pid), Some(cur_vid)) = (m.modrinth_project_id, m.modrinth_version_id) {
            let client = state.http.clone();
            let mc_ver = inst.mc_version.clone();
            let loader = inst.loader;
            let pt = match m.loader_hint.as_str() {
                "Shader" => ModrinthProjectType::Shader,
                "ResourcePack" => ModrinthProjectType::ResourcePack,
                _ => ModrinthProjectType::Mod,
            };
            futs.push(async move {
                if let Ok(vers) = get_project_versions(
                    &client,
                    &pid,
                    &mc_ver,
                    loader,
                    pt,
                )
                .await
                {
                    let best = vers
                        .iter()
                        .find(|v| v.version_type == "release")
                        .or_else(|| vers.first());
                    if let Some(b) = best {
                        if b.id != cur_vid {
                            return Some((
                                pid,
                                ModUpdateInfo {
                                    latest_version_id: b.id.clone(),
                                    latest_version_number: b.version_number.clone(),
                                },
                            ));
                        }
                    }
                }
                None
            });
        }
    }

    let mut updates = HashMap::new();
    while let Some(item) = futs.next().await {
        if let Some((pid, info)) = item {
            updates.insert(pid, info);
        }
    }
    Ok(updates)
}

#[tauri::command]
async fn launch_instance(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
    server_override: Option<String>,
) -> Result<(), String> {
    if state
        .is_launching
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Игра уже запускается или запущена.".to_string());
    }

    let (data_dir, mut instance, account) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let inst = find_instance(&cfg, &instance_id)?;
        let acc = cfg
            .selected_account_id
            .as_ref()
            .and_then(|id| cfg.accounts.iter().find(|a| &a.id == id))
            .or_else(|| cfg.accounts.first())
            .cloned()
            .ok_or_else(|| {
                state.is_launching.store(false, Ordering::SeqCst);
                "Нет выбранного аккаунта! Войдите в Skyline Cloud или создайте оффлайн-аккаунт."
                    .to_string()
            })?;
        (cfg.data_dir.clone(), inst, acc)
    };
    if let Some(srv) = server_override.filter(|s| !s.trim().is_empty()) {
        instance.auto_server = Some(srv);
    }

    let client = state.http.clone();
    let launching_flag = state.is_launching.clone();
    let active_games_arc = state.active_games.clone();
    let config_arc = state.config.clone();

    tauri::async_runtime::spawn(async move {
        let emit_ev = |ev: LaunchEventDto| {
            let _ = app.emit("launch-event", ev);
        };

        let active_account = if account.kind == AccountKind::ElyBy && instance.engine == GameEngine::Java {
            emit_ev(LaunchEventDto::Stage {
                stage: "Проверка сессии Ely.by...".to_string(),
            });
            match ely_validate_or_refresh(&client, &account).await {
                Ok(updated) => {
                    if let Ok(mut cfg) = config_arc.lock() {
                        if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == updated.id) {
                            *slot = updated.clone();
                            let _ = save_config(&cfg);
                        }
                    }
                    let _ = app.emit("account-updated", &updated);
                    updated
                }
                Err(e) => {
                    emit_ev(LaunchEventDto::Finished {
                        ok: false,
                        message: e.to_string(),
                    });
                    launching_flag.store(false, Ordering::SeqCst);
                    return;
                }
            }
        } else if account.kind == AccountKind::Microsoft {
            emit_ev(LaunchEventDto::Stage {
                stage: "Проверка сессии Mojang...".to_string(),
            });
            match ms_validate_or_refresh(&client, &account).await {
                Ok(updated) => {
                    if let Ok(mut cfg) = config_arc.lock() {
                        if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == updated.id) {
                            *slot = updated.clone();
                            let _ = save_config(&cfg);
                        }
                    }
                    let _ = app.emit("account-updated", &updated);
                    updated
                }
                Err(e) => {
                    emit_ev(LaunchEventDto::Finished {
                        ok: false,
                        message: e,
                    });
                    launching_flag.store(false, Ordering::SeqCst);
                    return;
                }
            }
        } else if account.kind == AccountKind::SkylineCloud {
            let client_bg = client.clone();
            let data_dir_bg = data_dir.clone();
            let account_bg = account.clone();
            let config_bg = config_arc.clone();
            let app_bg = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(updated) = supa_refresh(&client_bg, &data_dir_bg, &account_bg).await {
                    if let Ok(mut cfg) = config_bg.lock() {
                        if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == updated.id) {
                            *slot = updated.clone();
                            let _ = save_config(&cfg);
                        }
                    }
                    let _ = app_bg.emit("account-updated", &updated);
                }
            });
            account
        } else {
            account
        };

        let (ltx, lrx) = mpsc::channel::<LaunchProgress>();
        let app_fwd = app.clone();
        let flag_fwd = launching_flag.clone();
        let active_games_fwd = active_games_arc.clone();
        let started_announced = Arc::new(AtomicBool::new(false));
        let started_fwd = started_announced.clone();
        std::thread::spawn(move || {
            while let Ok(msg) = lrx.recv() {
                match msg {
                    LaunchProgress::Stage(stage) => {
                        let _ = app_fwd.emit("launch-event", LaunchEventDto::Stage { stage });
                    }
                    LaunchProgress::Progress {
                        label,
                        current,
                        total,
                    } => {
                        let _ = app_fwd.emit(
                            "launch-event",
                            LaunchEventDto::Progress {
                                label,
                                current,
                                total,
                            },
                        );
                    }
                    LaunchProgress::Log(line) => {
                        let _ = app_fwd.emit("launch-event", LaunchEventDto::Log { line });
                    }
                    LaunchProgress::Started => {
                        if !started_fwd.swap(true, Ordering::SeqCst) {
                            flag_fwd.store(false, Ordering::SeqCst);
                            let count = active_games_fwd.fetch_add(1, Ordering::SeqCst) + 1;
                            let _ = app_fwd.emit(
                                "launch-event",
                                LaunchEventDto::GameState {
                                    running: true,
                                    active_count: count,
                                },
                            );
                            let _ = app_fwd.emit(
                                "launch-event",
                                LaunchEventDto::Finished {
                                    ok: true,
                                    message: "Игра запущена! При необходимости можно запустить ещё окно.".to_string(),
                                },
                            );
                        }
                    }
                }
            }
        });

        let res = match instance.engine {
            GameEngine::RustHorizon => {
                launch_horizon_instance(&client, data_dir, instance, active_account, ltx).await
            }
            GameEngine::Java => {
                prepare_and_launch(client, data_dir, instance, active_account, ltx).await
            }
        };
        let was_started = started_announced.load(Ordering::SeqCst);
        if was_started {
            let prev = active_games_arc
                .try_update(Ordering::SeqCst, Ordering::SeqCst, |v| Some(v.saturating_sub(1)))
                .unwrap_or(0);
            let remaining = prev.saturating_sub(1);
            emit_ev(LaunchEventDto::GameState {
                running: remaining > 0,
                active_count: remaining,
            });
        }
        match res {
            Ok(()) => {
                if was_started {
                    emit_ev(LaunchEventDto::Log {
                        line: "[Лаунчер] Окно игры закрыто.".to_string(),
                    });
                } else {
                    emit_ev(LaunchEventDto::Finished {
                        ok: true,
                        message: "Игра завершилась корректно.".to_string(),
                    });
                }
            }
            Err(e) => emit_ev(LaunchEventDto::Finished {
                ok: false,
                message: e,
            }),
        }
        launching_flag.store(false, Ordering::SeqCst);
    });

    Ok(())
}

// ==========================================
// Horizon (Rust) & Version Downloader
// ==========================================

#[tauri::command]
async fn fetch_horizon_releases_cmd(
    state: State<'_, AppState>,
) -> Result<Vec<HorizonBuildInfo>, String> {
    let data_dir = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?
        .data_dir
        .clone();
    fetch_horizon_releases(&state.http, &data_dir).await
}

#[tauri::command]
async fn download_horizon_build_cmd(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    channel: String,
    download_url: String,
) -> Result<Vec<HorizonBuildInfo>, String> {
    let data_dir = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?
        .data_dir
        .clone();

    let (ltx, lrx) = mpsc::channel::<LaunchProgress>();
    let app_fwd = app.clone();
    std::thread::spawn(move || {
        while let Ok(msg) = lrx.recv() {
            let ev = match msg {
                LaunchProgress::Stage(stage) => LaunchEventDto::Stage { stage },
                LaunchProgress::Progress { label, current, total } => {
                    LaunchEventDto::Progress { label, current, total }
                }
                LaunchProgress::Log(line) => LaunchEventDto::Log { line },
                LaunchProgress::Started => continue,
            };
            let _ = app_fwd.emit("launch-event", ev);
        }
    });

    let _ = download_and_prepare_horizon(&state.http, &data_dir, &channel, &download_url, Some(&ltx)).await?;
    fetch_horizon_releases(&state.http, &data_dir).await
}

#[tauri::command]
async fn download_java_version_files(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<(), String> {
    let (data_dir, instance) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    if instance.engine == GameEngine::RustHorizon {
        let releases = fetch_horizon_releases(&state.http, &data_dir).await?;
        let ch = instance.horizon_channel.as_deref().unwrap_or("nightly");
        if let Some(rel) = releases.iter().find(|r| r.channel == ch && r.download_url.is_some()) {
            let _ = download_and_prepare_horizon(
                &state.http,
                &data_dir,
                &rel.channel,
                rel.download_url.as_deref().unwrap_or(""),
                None,
            )
            .await?;
        }
        return Ok(());
    }

    let (ltx, lrx) = mpsc::channel::<LaunchProgress>();
    let app_fwd = app.clone();
    std::thread::spawn(move || {
        while let Ok(msg) = lrx.recv() {
            let ev = match msg {
                LaunchProgress::Stage(stage) => LaunchEventDto::Stage { stage },
                LaunchProgress::Progress { label, current, total } => {
                    LaunchEventDto::Progress { label, current, total }
                }
                LaunchProgress::Log(line) => LaunchEventDto::Log { line },
                LaunchProgress::Started => continue,
            };
            let _ = app_fwd.emit("launch-event", ev);
        }
    });

    download_instance_files(state.http.clone(), data_dir, instance, ltx).await
}

#[tauri::command]
async fn get_horizon_mods(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<HorizonModsState, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    Ok(get_horizon_mods_state(&state.http, &inst_dir).await)
}

#[tauri::command]
async fn save_horizon_extras_cmd(
    state: State<'_, AppState>,
    instance_id: String,
    extras: HorizonExtrasSettings,
) -> Result<HorizonModsState, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    save_horizon_extras(&inst_dir, &extras)?;
    sync_migrated_horizon_mods(&state.http, &inst_dir, &extras, None).await;
    Ok(get_horizon_mods_state(&state.http, &inst_dir).await)
}

#[tauri::command]
async fn toggle_horizon_mod_cmd(
    state: State<'_, AppState>,
    instance_id: String,
    mod_id: String,
    enabled: bool,
) -> Result<HorizonModsState, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    toggle_horizon_hmod(&inst_dir, &mod_id, enabled)?;
    Ok(get_horizon_mods_state(&state.http, &inst_dir).await)
}

#[tauri::command]
async fn pick_and_import_horizon_mods(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<HorizonModsState, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let files = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Horizon Mods (*.hmod)", &["hmod"])
            .pick_files()
    })
    .await
    .map_err(|e| e.to_string())?;
    let inst_dir = instance_dir(&data_dir, &inst);
    if let Some(paths) = files {
        let _ = import_horizon_hmod_files(&inst_dir, &paths)?;
    }
    Ok(get_horizon_mods_state(&state.http, &inst_dir).await)
}

#[tauri::command]
async fn remove_horizon_mod_cmd(
    state: State<'_, AppState>,
    instance_id: String,
    file_name: String,
    mod_id: String,
) -> Result<HorizonModsState, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    remove_horizon_hmod(&inst_dir, &file_name, &mod_id)?;
    Ok(get_horizon_mods_state(&state.http, &inst_dir).await)
}

#[tauri::command]
async fn install_horizon_remote_mod(
    state: State<'_, AppState>,
    instance_id: String,
    mod_id: String,
    download_url: String,
    kind: Option<String>,
    file_name: Option<String>,
) -> Result<HorizonModsState, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let inst_dir = instance_dir(&data_dir, &inst);
    install_remote_hmod(
        &state.http,
        &inst_dir,
        &mod_id,
        &download_url,
        kind.as_deref(),
        file_name.as_deref(),
    )
    .await?;
    Ok(get_horizon_mods_state(&state.http, &inst_dir).await)
}

// ==========================================
// Build Import / Export (.zip & .mrpack)
// ==========================================

#[derive(Serialize)]
struct ExportPackDto {
    exported: bool,
    path: Option<String>,
    file_count: usize,
}

#[tauri::command]
async fn export_instance_pack(
    state: State<'_, AppState>,
    instance_id: String,
    include_worlds: Option<bool>,
) -> Result<ExportPackDto, String> {
    let (data_dir, inst) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), find_instance(&cfg, &instance_id)?)
    };
    let default_name = format!("{}.skyline.zip", config::sanitize_slug(&inst.name));
    let dest = tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_file_name(&default_name)
            .add_filter("Сборка Minecraft (*.zip)", &["zip"])
            .add_filter("Modrinth Modpack (*.mrpack)", &["mrpack"])
            .save_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(dest_path) = dest else {
        return Ok(ExportPackDto {
            exported: false,
            path: None,
            file_count: 0,
        });
    };

    let dest_clone = dest_path.clone();
    let with_saves = include_worlds.unwrap_or(false);
    let count = tokio::task::spawn_blocking(move || {
        modpacks::export_instance_archive(&data_dir, &inst, &dest_clone, with_saves)
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(ExportPackDto {
        exported: true,
        path: Some(dest_path.display().to_string()),
        file_count: count,
    })
}

#[derive(Serialize)]
struct ImportPackDto {
    imported: bool,
    config: LauncherConfig,
    new_instance_name: Option<String>,
}

#[tauri::command]
async fn import_instance_pack(state: State<'_, AppState>) -> Result<ImportPackDto, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Сборки (*.mrpack, *.zip)", &["mrpack", "zip"])
            .pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let (data_dir, default_ram, cur_cfg) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (cfg.data_dir.clone(), cfg.default_memory_mb, cfg.clone())
    };

    let Some(archive_path) = picked else {
        return Ok(ImportPackDto {
            imported: false,
            config: cur_cfg,
            new_instance_name: None,
        });
    };

    let inst =
        modpacks::import_build_archive(&state.http, &data_dir, &archive_path, default_ram).await?;
    let name = inst.name.clone();
    let id = inst.id.clone();

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    cfg.instances.push(inst);
    cfg.selected_instance_id = Some(id);
    save_config(&cfg)?;

    Ok(ImportPackDto {
        imported: true,
        config: cfg.clone(),
        new_instance_name: Some(name),
    })
}

// ==========================================
// Friends (Supabase Cloud Requests) & Co-op Play Without VPN / Hamachi
// ==========================================

#[derive(Serialize)]
struct CloudFriendsStateDto {
    requires_cloud_auth: bool,
    cloud_username: Option<String>,
    friends: Vec<CloudFriendItem>,
    incoming: Vec<CloudFriendItem>,
    outgoing: Vec<CloudFriendItem>,
    message: Option<String>,
}

fn active_cloud_account_for_friends(cfg: &LauncherConfig) -> Option<Account> {
    let selected = cfg
        .selected_account_id
        .as_ref()
        .and_then(|id| cfg.accounts.iter().find(|a| &a.id == id))
        .or_else(|| cfg.accounts.first());
    selected
        .filter(|a| account_has_cloud_session(a))
        .cloned()
}

fn persist_refreshed_account(
    app: &tauri::AppHandle,
    state: &State<'_, AppState>,
    updated: &Account,
) {
    if let Ok(mut cfg) = state.config.lock() {
        let uid = updated.remote_user_id.clone();
        for slot in &mut cfg.accounts {
            if slot.id == updated.id {
                *slot = updated.clone();
            } else if uid.is_some() && slot.remote_user_id == uid {
                slot.cloud_username = updated.cloud_username.clone();
                slot.cloud_access_token = updated.cloud_access_token.clone();
                slot.cloud_refresh_token = updated.cloud_refresh_token.clone();
            }
        }
        let _ = save_config(&cfg);
    }
    let _ = app.emit("account-updated", updated);
}

#[derive(Serialize)]
struct OAuthResolveCmdDto {
    needs_nickname: bool,
    suggested_username: Option<String>,
    config: Option<LauncherConfig>,
    avatar_data_urls: Option<HashMap<String, String>>,
    skin_data_urls: Option<HashMap<String, String>>,
    linked_accounts: Vec<LinkedAccountDto>,
}

#[derive(Serialize)]
struct OAuthCompleteCmdDto {
    config: LauncherConfig,
    avatar_data_urls: HashMap<String, String>,
    skin_data_urls: HashMap<String, String>,
    linked_accounts: Vec<LinkedAccountDto>,
}

fn apply_cloud_identity_to_account(
    slot: &mut Account,
    user_id: String,
    username: String,
    access_token: String,
    refresh_token: String,
    avatar_url: Option<String>,
) {
    slot.remote_user_id = Some(user_id);
    slot.cloud_username = Some(username.clone());
    slot.cloud_access_token = Some(access_token.clone());
    slot.cloud_refresh_token = Some(refresh_token.clone());
    if slot.kind == AccountKind::SkylineCloud {
        slot.username = username;
        slot.access_token = Some(access_token);
        slot.client_token = Some(refresh_token);
    }
    if slot.avatar_url.is_none() {
        slot.avatar_url = avatar_url;
    }
}

#[tauri::command]
async fn cloud_oauth_resolve_cmd(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<OAuthResolveCmdDto, String> {
    let (client, target) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let acc = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), acc)
    };

    let resolved = supa_oauth_resolve(&client, &target).await?;
    if resolved.needs_nickname {
        return Ok(OAuthResolveCmdDto {
            needs_nickname: true,
            suggested_username: resolved.suggested_username,
            config: None,
            avatar_data_urls: None,
            skin_data_urls: None,
            linked_accounts: Vec::new(),
        });
    }

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let user_id = resolved
        .user_id
        .ok_or_else(|| "Сервер не вернул user_id.".to_string())?;
    let username = resolved
        .username
        .ok_or_else(|| "Сервер не вернул username.".to_string())?;
    let access_token = resolved
        .access_token
        .ok_or_else(|| "Сервер не вернул access_token.".to_string())?;
    let refresh_token = resolved
        .refresh_token
        .ok_or_else(|| "Сервер не вернул refresh_token.".to_string())?;

    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        apply_cloud_identity_to_account(
            slot,
            user_id.clone(),
            username.clone(),
            access_token.clone(),
            refresh_token.clone(),
            resolved.avatar_url.clone(),
        );
    }
    save_config(&cfg)?;
    let mut mut_dto = accounts_mutation_dto(&cfg);
    Ok(OAuthResolveCmdDto {
        needs_nickname: false,
        suggested_username: None,
        config: Some(mut_dto.config),
        avatar_data_urls: Some(std::mem::take(&mut mut_dto.avatar_data_urls)),
        skin_data_urls: Some(std::mem::take(&mut mut_dto.skin_data_urls)),
        linked_accounts: resolved.linked_accounts,
    })
}

#[tauri::command]
async fn cloud_oauth_complete_cmd(
    state: State<'_, AppState>,
    account_id: String,
    nickname: String,
) -> Result<OAuthCompleteCmdDto, String> {
    let (client, target) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let acc = cfg
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "Аккаунт не найден.".to_string())?;
        (state.http.clone(), acc)
    };

    let resolved = supa_oauth_complete(&client, &target, &nickname).await?;
    let user_id = resolved
        .user_id
        .ok_or_else(|| "Сервер не вернул user_id.".to_string())?;
    let username = resolved
        .username
        .ok_or_else(|| "Сервер не вернул username.".to_string())?;
    let access_token = resolved
        .access_token
        .ok_or_else(|| "Сервер не вернул access_token.".to_string())?;
    let refresh_token = resolved
        .refresh_token
        .ok_or_else(|| "Сервер не вернул refresh_token.".to_string())?;

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == account_id) {
        apply_cloud_identity_to_account(
            slot,
            user_id,
            username,
            access_token,
            refresh_token,
            resolved.avatar_url,
        );
    }
    save_config(&cfg)?;
    let dto = accounts_mutation_dto(&cfg);
    Ok(OAuthCompleteCmdDto {
        config: dto.config,
        avatar_data_urls: dto.avatar_data_urls,
        skin_data_urls: dto.skin_data_urls,
        linked_accounts: resolved.linked_accounts,
    })
}

#[tauri::command]
async fn cloud_list_linked_cmd(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<LinkedAccountDto>, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let Some(mut acc) = acc_opt else {
        return Ok(Vec::new());
    };
    let (list, refreshed) = supa_list_linked(&client, &data_dir, &mut acc).await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &acc);
    }
    Ok(list)
}

#[tauri::command]
async fn cloud_link_account_cmd(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    target_account_id: String,
) -> Result<OAuthCompleteCmdDto, String> {
    let (client, data_dir, primary_opt, target_acc) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let target = cfg
            .accounts
            .iter()
            .find(|a| a.id == target_account_id)
            .cloned()
            .ok_or_else(|| "Привязываемый аккаунт не найден.".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
            target,
        )
    };
    let mut primary = primary_opt.ok_or_else(|| {
        "Сначала войдите в единый профиль БД (или задайте тег для активного аккаунта).".to_string()
    })?;

    let (linked_accounts, refreshed) =
        supa_link_provider(&client, &data_dir, &mut primary, &target_acc).await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &primary);
    }

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let uid = primary.remote_user_id.clone().unwrap_or_default();
    let tag = account_cloud_tag(&primary);
    let jwt = account_cloud_jwt(&primary).unwrap_or_default().to_string();
    let rt = primary
        .cloud_refresh_token
        .clone()
        .or_else(|| primary.client_token.clone())
        .unwrap_or_default();

    if let Some(slot) = cfg.accounts.iter_mut().find(|a| a.id == target_account_id) {
        apply_cloud_identity_to_account(slot, uid, tag, jwt, rt, primary.avatar_url.clone());
    }
    save_config(&cfg)?;
    let dto = accounts_mutation_dto(&cfg);
    Ok(OAuthCompleteCmdDto {
        config: dto.config,
        avatar_data_urls: dto.avatar_data_urls,
        skin_data_urls: dto.skin_data_urls,
        linked_accounts,
    })
}

#[tauri::command]
async fn cloud_unlink_account_cmd(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    provider: String,
    provider_account_id: String,
) -> Result<OAuthCompleteCmdDto, String> {
    let (client, data_dir, primary_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let mut primary = primary_opt
        .ok_or_else(|| "Требуется авторизация в едином профиле БД.".to_string())?;

    let (linked_accounts, refreshed) = supa_unlink_provider(
        &client,
        &data_dir,
        &mut primary,
        &provider,
        &provider_account_id,
    )
    .await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &primary);
    }

    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    for slot in &mut cfg.accounts {
        let (p, pid) = provider_key_for_account(slot);
        if p == provider && pid == provider_account_id {
            slot.remote_user_id = None;
            slot.cloud_username = None;
            slot.cloud_access_token = None;
            slot.cloud_refresh_token = None;
        }
    }
    save_config(&cfg)?;
    let dto = accounts_mutation_dto(&cfg);
    Ok(OAuthCompleteCmdDto {
        config: dto.config,
        avatar_data_urls: dto.avatar_data_urls,
        skin_data_urls: dto.skin_data_urls,
        linked_accounts,
    })
}

#[tauri::command]
async fn cloud_get_realtime_session_cmd(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<RealtimeSessionDto>, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let Some(mut acc) = acc_opt else {
        return Ok(None);
    };
    if let Ok(refreshed_acc) = supa_refresh(&client, &data_dir, &acc).await {
        acc = refreshed_acc;
        persist_refreshed_account(&app, &state, &acc);
    }
    let Some(user_id) = acc.remote_user_id.clone() else {
        return Ok(None);
    };
    let Some(access_token) = account_cloud_jwt(&acc).map(str::to_string) else {
        return Ok(None);
    };
    Ok(Some(RealtimeSessionDto {
        supabase_url: SUPABASE_URL.to_string(),
        publishable_key: SUPABASE_PUBLISHABLE_KEY.to_string(),
        access_token,
        user_id,
        username: account_cloud_tag(&acc),
    }))
}

#[tauri::command]
async fn cloud_friends_search_cmd(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<CloudLookupProfile>, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let mut acc = acc_opt.ok_or_else(|| {
        "Войдите в единый профиль во вкладке «Аккаунты», чтобы искать игроков.".to_string()
    })?;
    let (list, refreshed) = supa_friends_search(&client, &data_dir, &mut acc, &query).await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &acc);
    }
    Ok(list)
}

#[tauri::command]
async fn cloud_set_lobby_status_cmd(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    payload: LobbyStatusPayload,
) -> Result<(), String> {
    sync_lobby_status_best_effort(&app, &state, payload).await;
    Ok(())
}

async fn sync_lobby_status_best_effort(
    app: &tauri::AppHandle,
    state: &State<'_, AppState>,
    payload: LobbyStatusPayload,
) {
    let (client, data_dir, acc_opt) = {
        let Ok(cfg) = state.config.lock() else {
            return;
        };
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let Some(mut acc) = acc_opt else {
        return;
    };
    if let Ok(refreshed) = supa_set_lobby_status(&client, &data_dir, &mut acc, &payload).await {
        if refreshed {
            persist_refreshed_account(app, state, &acc);
        }
    }
}

fn to_friends_state_dto(username: String, dto: CloudFriendsDto) -> CloudFriendsStateDto {
    CloudFriendsStateDto {
        requires_cloud_auth: false,
        cloud_username: Some(username),
        friends: dto.friends,
        incoming: dto.incoming,
        outgoing: dto.outgoing,
        message: dto.message,
    }
}

#[tauri::command]
async fn cloud_friends_list(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<CloudFriendsStateDto, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };

    let Some(mut acc) = acc_opt else {
        return Ok(CloudFriendsStateDto {
            requires_cloud_auth: true,
            cloud_username: None,
            friends: Vec::new(),
            incoming: Vec::new(),
            outgoing: Vec::new(),
            message: None,
        });
    };

    let (dto, refreshed) = supa_friends_list(&client, &data_dir, &mut acc).await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &acc);
    }
    Ok(to_friends_state_dto(account_cloud_tag(&acc), dto))
}

#[tauri::command]
async fn cloud_friends_lookup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    username: String,
) -> Result<Option<CloudLookupProfile>, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let mut acc = acc_opt.ok_or_else(|| {
        "Войдите в аккаунт Skyline Cloud во вкладке «Аккаунты», чтобы искать игроков.".to_string()
    })?;
    let (prof, refreshed) = supa_friends_lookup(&client, &data_dir, &mut acc, &username).await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &acc);
    }
    Ok(prof)
}

#[tauri::command]
async fn cloud_friend_send(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    target_username: String,
    note: String,
    room_code: Option<String>,
) -> Result<CloudFriendsStateDto, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let mut acc = acc_opt.ok_or_else(|| {
        "Чтобы отправлять заявки в друзья, войдите в аккаунт Skyline Cloud во вкладке «Аккаунты»."
            .to_string()
    })?;

    let (dto, refreshed) = supa_friends_send(
        &client,
        &data_dir,
        &mut acc,
        &target_username,
        &note,
        room_code.as_deref(),
    )
    .await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &acc);
    }
    Ok(to_friends_state_dto(account_cloud_tag(&acc), dto))
}

#[tauri::command]
async fn cloud_friend_respond(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    friendship_id: String,
    accept: bool,
) -> Result<CloudFriendsStateDto, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let mut acc = acc_opt.ok_or_else(|| {
        "Войдите в аккаунт Skyline Cloud во вкладке «Аккаунты».".to_string()
    })?;

    let (dto, refreshed) =
        supa_friends_respond(&client, &data_dir, &mut acc, &friendship_id, accept).await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &acc);
    }
    Ok(to_friends_state_dto(account_cloud_tag(&acc), dto))
}

#[tauri::command]
async fn cloud_friend_remove(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    friendship_id: String,
) -> Result<CloudFriendsStateDto, String> {
    let (client, data_dir, acc_opt) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        (
            state.http.clone(),
            cfg.data_dir.clone(),
            active_cloud_account_for_friends(&cfg),
        )
    };
    let mut acc = acc_opt.ok_or_else(|| {
        "Войдите в аккаунт Skyline Cloud во вкладке «Аккаунты».".to_string()
    })?;

    let (dto, refreshed) =
        supa_friends_remove(&client, &data_dir, &mut acc, &friendship_id).await?;
    if refreshed {
        persist_refreshed_account(&app, &state, &acc);
    }
    Ok(to_friends_state_dto(account_cloud_tag(&acc), dto))
}

#[tauri::command]
fn toggle_friend_favorite(
    state: State<'_, AppState>,
    user_id: String,
) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    if let Some(pos) = cfg.favorite_friend_ids.iter().position(|x| x == &user_id) {
        cfg.favorite_friend_ids.remove(pos);
    } else {
        cfg.favorite_friend_ids.push(user_id);
    }
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
fn coop_get_state(state: State<'_, AppState>) -> CoopStateDto {
    state.coop.snapshot()
}

#[tauri::command]
async fn coop_probe_ports() -> Vec<u16> {
    probe_local_minecraft_ports().await
}

#[tauri::command]
fn coop_decode_ticket(room_code: String) -> Result<CoopTicket, String> {
    decode_coop_ticket(&room_code)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn coop_start_host(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    local_port: u16,
    room_name: String,
    try_upnp: bool,
    mc_version: Option<String>,
    engine: Option<String>,
    loader: Option<String>,
    instance_id: Option<String>,
) -> Result<CoopHostStatus, String> {
    let (host_nick, sync_source) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let selected_acc = cfg
            .selected_account_id
            .as_ref()
            .and_then(|id| cfg.accounts.iter().find(|a| &a.id == id))
            .cloned();
        let nick = selected_acc
            .as_ref()
            .map(|a| account_cloud_tag(a))
            .unwrap_or_else(|| "SkylinePlayer".to_string());
        let target_inst = instance_id
            .as_deref()
            .and_then(|id| cfg.instances.iter().find(|i| i.id == id))
            .or_else(|| {
                cfg.selected_instance_id
                    .as_deref()
                    .and_then(|id| cfg.instances.iter().find(|i| i.id == id))
            });
        let sync = target_inst.map(|inst| {
            let dir = instance_dir(&cfg.data_dir, inst);
            let host_mc_username = selected_acc.as_ref().map(|a| a.username.clone());
            let host_skin_png = selected_acc
                .as_ref()
                .and_then(|a| a.skin_path.as_deref())
                .and_then(|p| std::fs::read(p).ok())
                .or_else(|| std::fs::read(dir.join("skin.png")).ok());
            (
                crate::coop::build_coop_sync_manifest_with_skin(
                    inst,
                    &dir,
                    host_mc_username,
                    host_skin_png.as_deref(),
                ),
                dir,
            )
        });
        (nick, sync)
    };
    let status = state
        .coop
        .start_host_with_sync(
            local_port,
            room_name.clone(),
            host_nick,
            try_upnp,
            mc_version.clone(),
            engine.clone(),
            loader.clone(),
            true,
            sync_source,
        )
        .await?;

    if status.active && status.room_code.is_some() {
        sync_lobby_status_best_effort(
            &app,
            &state,
            LobbyStatusPayload {
                status: "hosting".to_string(),
                room_name: Some(room_name),
                room_code: status.room_code.clone(),
                mc_version,
                engine,
                loader,
                players_count: Some(1),
                max_players: Some(20),
            },
        )
        .await;
    }
    Ok(status)
}

#[derive(Serialize)]
struct ServerAndCoopDto {
    server: LocalServerStatus,
    coop: CoopStateDto,
}

#[tauri::command]
fn server_get_state(state: State<'_, AppState>) -> LocalServerStatus {
    state.server.snapshot()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn server_start_and_host(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    engine: GameEngine,
    mc_version: String,
    loader: ModLoader,
    loader_version: Option<String>,
    horizon_channel: Option<String>,
    room_name: String,
    world_name: String,
    port: u16,
    memory_mb: u32,
    online_mode: bool,
    try_upnp: bool,
    source_instance_id: Option<String>,
    copy_mods: bool,
    gamemode: Option<String>,
    difficulty: Option<String>,
    pvp: Option<bool>,
    max_players: Option<u32>,
    view_distance: Option<u32>,
    custom_commands: Option<Vec<CustomServerCommand>>,
) -> Result<ServerAndCoopDto, String> {
    let (data_dir, host_nick, mods_source_dir, source_instance) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let nick = cfg
            .selected_account_id
            .as_ref()
            .and_then(|id| cfg.accounts.iter().find(|a| &a.id == id))
            .map(|a| account_cloud_tag(a))
            .unwrap_or_else(|| "SkylinePlayer".to_string());
        let found_inst = source_instance_id
            .as_deref()
            .and_then(|id| cfg.instances.iter().find(|i| i.id == id))
            .or_else(|| {
                cfg.selected_instance_id
                    .as_deref()
                    .and_then(|id| cfg.instances.iter().find(|i| i.id == id))
                    .filter(|i| i.engine == engine && i.mc_version == mc_version)
            })
            .cloned();
        let mods_dir = found_inst
            .as_ref()
            .map(|inst| instance_mods_dir(&cfg.data_dir, inst));
        let src_pair = found_inst.map(|inst| {
            let dir = instance_dir(&cfg.data_dir, &inst);
            (inst, dir)
        });
        (cfg.data_dir.clone(), nick, mods_dir, src_pair)
    };

    let req = StartServerRequest {
        engine,
        mc_version: mc_version.clone(),
        loader,
        loader_version,
        horizon_channel,
        room_name: room_name.clone(),
        world_name,
        port,
        memory_mb,
        online_mode,
        try_upnp,
        mods_source_dir,
        copy_mods,
        gamemode,
        difficulty,
        pvp,
        max_players,
        view_distance,
        custom_commands,
        source_instance,
    };

    let (server, host) = state
        .server
        .start_and_host(&state.http, &data_dir, &state.coop, req, host_nick)
        .await?;

    if host.active && host.room_code.is_some() {
        sync_lobby_status_best_effort(
            &app,
            &state,
            LobbyStatusPayload {
                status: "hosting".to_string(),
                room_name: Some(room_name),
                room_code: host.room_code.clone(),
                mc_version: Some(mc_version),
                engine: Some(
                    match engine {
                        GameEngine::Java => "Java",
                        GameEngine::RustHorizon => "RustHorizon",
                    }
                    .to_string(),
                ),
                loader: Some(loader.short_name().to_string()),
                players_count: Some(1),
                max_players,
            },
        )
        .await;
    }

    Ok(ServerAndCoopDto {
        server,
        coop: state.coop.snapshot(),
    })
}

#[tauri::command]
async fn server_stop(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<ServerAndCoopDto, String> {
    state.server.stop_server();
    state.coop.stop_host();
    sync_lobby_status_best_effort(
        &app,
        &state,
        LobbyStatusPayload {
            status: "online".to_string(),
            room_name: None,
            room_code: None,
            mc_version: None,
            engine: None,
            loader: None,
            players_count: Some(1),
            max_players: None,
        },
    )
    .await;
    Ok(ServerAndCoopDto {
        server: state.server.snapshot(),
        coop: state.coop.snapshot(),
    })
}

#[tauri::command]
fn server_send_command(state: State<'_, AppState>, command: String) -> Result<LocalServerStatus, String> {
    state.server.send_command(&command)?;
    Ok(state.server.snapshot())
}

#[tauri::command]
fn server_get_custom_commands(state: State<'_, AppState>) -> Vec<CustomServerCommand> {
    state.server.get_custom_commands()
}

#[tauri::command]
fn server_set_custom_commands(
    state: State<'_, AppState>,
    commands: Vec<CustomServerCommand>,
) -> Vec<CustomServerCommand> {
    state.server.set_custom_commands(commands);
    state.server.get_custom_commands()
}

#[tauri::command]
async fn coop_stop_host(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<CoopStateDto, String> {
    state.coop.stop_host();
    sync_lobby_status_best_effort(
        &app,
        &state,
        LobbyStatusPayload {
            status: "online".to_string(),
            room_name: None,
            room_code: None,
            mc_version: None,
            engine: None,
            loader: None,
            players_count: Some(1),
            max_players: None,
        },
    )
    .await;
    Ok(state.coop.snapshot())
}

#[derive(Serialize)]
struct CoopPreparedInstanceDto {
    config: LauncherConfig,
    instance_id: String,
    synced_files: usize,
    skipped_files: usize,
    total_files: usize,
    manifest: CoopSyncManifest,
}

#[tauri::command]
async fn coop_fetch_host_manifest(room_code: String) -> Result<CoopSyncManifest, String> {
    fetch_host_sync_manifest(&room_code).await
}

#[tauri::command]
async fn coop_prepare_host_instance(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    room_code: String,
    manifest: Option<CoopSyncManifest>,
) -> Result<CoopPreparedInstanceDto, String> {
    let ticket = decode_coop_ticket(&room_code)?;
    let resolved_manifest = match manifest {
        Some(m) => m,
        None => match fetch_host_sync_manifest(&room_code).await {
            Ok(m) => m,
            Err(_) => CoopSyncManifest {
                instance_name: ticket
                    .instance_name
                    .clone()
                    .unwrap_or_else(|| format!("Сборка {}", ticket.host_nick)),
                engine: ticket
                    .engine
                    .clone()
                    .unwrap_or_else(|| "Java".to_string()),
                mc_version: ticket
                    .mc_version
                    .clone()
                    .unwrap_or_else(|| "1.21.4".to_string()),
                loader: ticket
                    .loader
                    .clone()
                    .unwrap_or_else(|| "Vanilla".to_string()),
                loader_version: ticket.loader_version.clone(),
                horizon_channel: ticket.horizon_channel.clone(),
                files: Vec::new(),
                enabled_resourcepacks: Vec::new(),
                horizon_mods_txt: None,
                host_mc_username: None,
                host_skin_b64: None,
            },
        },
    };

    let target_engine = if resolved_manifest.engine == "RustHorizon" {
        GameEngine::RustHorizon
    } else {
        GameEngine::Java
    };
    let target_loader = match resolved_manifest.loader.to_lowercase().as_str() {
        "fabric" => ModLoader::Fabric,
        "forge" => ModLoader::Forge,
        "neoforge" => ModLoader::NeoForge,
        _ => ModLoader::Vanilla,
    };

    let (target_inst_dir, instance_id, next_cfg) = {
        let mut cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let existing_idx = cfg.instances.iter().position(|i| {
            i.engine == target_engine
                && i.mc_version == resolved_manifest.mc_version
                && (target_engine == GameEngine::RustHorizon || i.loader == target_loader)
        });
        let inst_id = if let Some(idx) = existing_idx {
            cfg.instances[idx].id.clone()
        } else {
            let label = if resolved_manifest.instance_name.trim().is_empty() {
                format!("Сборка {}", ticket.host_nick)
            } else {
                format!("{} ({})", resolved_manifest.instance_name, ticket.host_nick)
            };
            let inst = create_instance_record(
                label,
                resolved_manifest.mc_version.clone(),
                if target_engine == GameEngine::RustHorizon {
                    ModLoader::Vanilla
                } else {
                    target_loader
                },
                resolved_manifest.loader_version.clone(),
                cfg.default_memory_mb,
                target_engine,
                resolved_manifest
                    .horizon_channel
                    .clone()
                    .or_else(|| {
                        if target_engine == GameEngine::RustHorizon {
                            Some("nightly".to_string())
                        } else {
                            None
                        }
                    }),
            );
            let new_id = inst.id.clone();
            cfg.instances.push(inst);
            new_id
        };
        cfg.selected_instance_id = Some(inst_id.clone());
        save_config(&cfg)?;
        let inst = cfg
            .instances
            .iter()
            .find(|i| i.id == inst_id)
            .cloned()
            .ok_or_else(|| "Не удалось выбрать сборку.".to_string())?;
        let dir = instance_dir(&cfg.data_dir, &inst);
        (dir, inst_id, cfg.clone())
    };

    let total_files = resolved_manifest.files.len();
    let mut synced_files = 0usize;
    let mut skipped_files = 0usize;
    if total_files > 0 || !resolved_manifest.enabled_resourcepacks.is_empty() || resolved_manifest.horizon_mods_txt.is_some() {
        let app_ev = app.clone();
        let (dl, sk) = sync_host_files_to_instance(
            &room_code,
            &resolved_manifest,
            &target_inst_dir,
            move |fname, cur, tot| {
                let _ = app_ev.emit(
                    "launch-event",
                    LaunchEventDto::Stage {
                        stage: format!("Синхронизация с хостом ({cur}/{tot}): {fname}"),
                    },
                );
            },
        )
        .await?;
        synced_files = dl;
        skipped_files = sk;
    }

    if let (Some(host_name), Some(b64)) = (
        resolved_manifest.host_mc_username.as_deref(),
        resolved_manifest.host_skin_b64.as_deref(),
    ) {
        use base64::Engine;
        if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
            let _ = crate::skins::save_peer_skin(&next_cfg.data_dir, host_name, &bytes);
        }
    }
    if let Some(acc) = next_cfg
        .selected_account_id
        .as_ref()
        .and_then(|id| next_cfg.accounts.iter().find(|a| &a.id == id))
    {
        if let Some(local_png) = acc
            .skin_path
            .as_deref()
            .and_then(|p| std::fs::read(p).ok())
        {
            let rc = room_code.clone();
            let uname = acc.username.clone();
            tokio::spawn(async move {
                let _ = crate::coop::push_local_skin_to_host(&rc, &uname, &local_png).await;
            });
        }
    }

    Ok(CoopPreparedInstanceDto {
        config: next_cfg,
        instance_id,
        synced_files,
        skipped_files,
        total_files,
        manifest: resolved_manifest,
    })
}

#[tauri::command]
async fn coop_start_join(
    state: State<'_, AppState>,
    room_code: String,
    local_port: Option<u16>,
) -> Result<CoopJoinStatus, String> {
    let status = state.coop.start_join(&room_code, local_port).await?;
    let (data_dir, local_username, local_skin_png) = {
        let cfg = state
            .config
            .lock()
            .map_err(|_| "Ошибка блокировки".to_string())?;
        let acc = cfg
            .selected_account_id
            .as_ref()
            .and_then(|id| cfg.accounts.iter().find(|a| &a.id == id));
        let uname = acc.map(|a| a.username.clone());
        let png = acc
            .and_then(|a| a.skin_path.as_deref())
            .and_then(|p| std::fs::read(p).ok());
        (cfg.data_dir.clone(), uname, png)
    };
    tokio::spawn(async move {
        crate::coop::exchange_skins_with_host(
            &room_code,
            &data_dir,
            local_username.as_deref(),
            local_skin_png.as_deref(),
        )
        .await;
    });
    Ok(status)
}

#[tauri::command]
fn coop_stop_join(state: State<'_, AppState>) -> CoopStateDto {
    state.coop.stop_join();
    state.coop.snapshot()
}

#[tauri::command]
async fn scan_pc_minecraft_cmd(state: State<'_, AppState>) -> Result<DiscoveredMinecraftDto, String> {
    let data_dir = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?
        .data_dir
        .clone();
    tokio::task::spawn_blocking(move || scan_pc_minecraft(&data_dir))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_discovered_version(
    state: State<'_, AppState>,
    version: DiscoveredVersion,
) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let _ = import_version_into_data_dir(&cfg.data_dir, &version);
    let label = format!("Minecraft {} ({:?})", version.mc_version, version.loader);
    let inst = create_instance_record(
        label,
        version.mc_version,
        version.loader,
        version.loader_version,
        cfg.default_memory_mb,
        GameEngine::Java,
        None,
    );
    let id = inst.id.clone();
    cfg.instances.push(inst);
    cfg.selected_instance_id = Some(id);
    save_config(&cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
fn import_discovered_build(
    state: State<'_, AppState>,
    build: DiscoveredBuild,
) -> Result<LauncherConfig, String> {
    let mut cfg = state
        .config
        .lock()
        .map_err(|_| "Ошибка блокировки".to_string())?;
    let inst = create_instance_record(
        build.name.clone(),
        build.mc_version,
        build.loader,
        build.loader_version,
        cfg.default_memory_mb,
        GameEngine::Java,
        None,
    );
    let dst_dir = instance_dir(&cfg.data_dir, &inst);
    let _ = import_build_folders(std::path::Path::new(&build.path), &dst_dir)?;
    let id = inst.id.clone();
    cfg.instances.push(inst);
    cfg.selected_instance_id = Some(id);
    save_config(&cfg)?;
    Ok(cfg.clone())
}

fn extract_initial_deep_link_from_args() -> Option<String> {
    for arg in std::env::args().skip(1) {
        let trimmed = arg.trim();
        if trimmed.to_ascii_lowercase().starts_with("skyline://")
            || crate::coop::extract_coop_ticket_code(trimmed).is_some()
        {
            return Some(trimmed.to_string());
        }
    }
    None
}

fn register_skyline_uri_protocol() {
    #[cfg(target_os = "windows")]
    std::thread::spawn(|| {
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        let exe_str = exe.display().to_string();
        let cmd_val = format!("\"{exe_str}\" \"%1\"");
        let commands = [
            vec!["add", r"HKCU\Software\Classes\skyline", "/ve", "/d", "URL:Skyline Launcher Protocol", "/f"],
            vec!["add", r"HKCU\Software\Classes\skyline", "/v", "URL Protocol", "/d", "", "/f"],
            vec!["add", r"HKCU\Software\Classes\skyline\shell\open\command", "/ve", "/d", &cmd_val, "/f"],
        ];
        for args in commands {
            let _ = std::process::Command::new("reg.exe")
                .args(&args)
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
    });
}

fn main() {
    register_skyline_uri_protocol();
    let initial_deep_link = extract_initial_deep_link_from_args();
    let http = Client::builder()
        .user_agent("skyline-launcher/0.5.5")
        .pool_max_idle_per_host(16)
        .tcp_nodelay(true)
        .connect_timeout(std::time::Duration::from_secs(8))
        .build()
        .unwrap_or_else(|_| Client::new());
    let config = load_config();

    let coop_mgr = Arc::new(CoopManager::new());
    let server_mgr = Arc::new(ServerManager::new());
    let coop_cleanup = coop_mgr.clone();
    let server_cleanup = server_mgr.clone();

    tauri::Builder::default()
        .manage(AppState {
            http,
            config: Arc::new(Mutex::new(config)),
            java_cache: Arc::new(Mutex::new(None)),
            is_launching: Arc::new(AtomicBool::new(false)),
            active_games: Arc::new(AtomicUsize::new(0)),
            pending_deep_link: Arc::new(Mutex::new(initial_deep_link)),
            coop: coop_mgr,
            server: server_mgr,
        })
        .invoke_handler(tauri::generate_handler![
            get_initial_state,
            window_minimize,
            window_toggle_maximize,
            window_close,
            open_folder,
            open_instance_folder,
            open_external_url,
            save_settings,
            save_theme,
            pick_background_image,
            pick_data_dir,
            pick_java_exe,
            create_offline,
            login_ely,
            cloud_register,
            cloud_login,
            select_account,
            delete_account,
            pick_account_avatar,
            clear_account_avatar_cmd,
            ms_interactive_login,
            sync_account_skin,
            search_skin_catalog,
            pick_and_set_skin,
            fetch_skin_by_nickname,
            set_skin_from_data_url,
            set_skin_variant,
            clear_account_skin,
            fetch_versions,
            fetch_loaders,
            create_instance,
            update_instance,
            select_instance,
            delete_instance,
            rescan_java,
            install_adoptium_java,
            search_mods,
            get_mod_versions,
            install_mod,
            list_installed_mods,
            toggle_mod,
            remove_mod,
            pick_and_import_mods,
            import_from_vanilla_mods,
            check_mod_updates,
            launch_instance,
            fetch_horizon_releases_cmd,
            download_horizon_build_cmd,
            download_java_version_files,
            get_horizon_mods,
            save_horizon_extras_cmd,
            toggle_horizon_mod_cmd,
            pick_and_import_horizon_mods,
            remove_horizon_mod_cmd,
            install_horizon_remote_mod,
            export_instance_pack,
            import_instance_pack,
            scan_pc_minecraft_cmd,
            import_discovered_version,
            import_discovered_build,
            cloud_friends_list,
            cloud_friends_lookup,
            cloud_friends_search_cmd,
            cloud_friend_send,
            cloud_friend_respond,
            cloud_friend_remove,
            cloud_oauth_resolve_cmd,
            cloud_oauth_complete_cmd,
            cloud_list_linked_cmd,
            cloud_link_account_cmd,
            cloud_unlink_account_cmd,
            cloud_set_lobby_status_cmd,
            cloud_get_realtime_session_cmd,
            toggle_friend_favorite,
            coop_get_state,
            coop_probe_ports,
            coop_decode_ticket,
            coop_fetch_host_manifest,
            coop_prepare_host_instance,
            coop_start_host,
            coop_stop_host,
            coop_start_join,
            coop_stop_join,
            server_get_state,
            server_start_and_host,
            server_stop,
            server_send_command,
            server_get_custom_commands,
            server_set_custom_commands,
        ])
        .build(tauri::generate_context!())
        .expect("Ошибка сборки Tauri приложения")
        .run(move |_app, event| {
            if let tauri::RunEvent::Exit = event {
                server_cleanup.stop_server();
                coop_cleanup.stop_host();
                coop_cleanup.stop_join();
            }
        });
}
