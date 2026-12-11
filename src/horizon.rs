use crate::config::{instance_dir, sanitize_slug};
use crate::java::discover_java_installations;
use crate::models::{Account, Instance, LaunchProgress};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha1::{Digest as _, Sha1};
use std::collections::{BTreeMap, HashMap};
use std::io::BufRead;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;
#[cfg(target_os = "windows")]
const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x00008000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HorizonBuildInfo {
    pub id: String,
    pub label: String,
    pub channel: String,
    pub mc_version: String,
    pub date: String,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub installed: bool,
    pub prepared: bool,
    pub root_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct HorizonExtrasSettings {
    pub fullbright: bool,
    pub dynamic_lights: bool,
    pub zoom: bool,
    pub zoom_level: u32,
    pub zoom_smooth: bool,
    pub fps: bool,
    pub fps_corner: String,
    pub fps_lows: bool,
    pub keystrokes: bool,
    pub keystrokes_corner: String,
    pub keystrokes_cps: bool,
    pub minimap: bool,
    pub minimap_corner: String,
    pub minimap_size: u32,
    pub minimap_shape: String,
    pub minimap_zoom: u32,
    pub minimap_rotate: bool,
    pub auto_reconnect: bool,
    pub mouse_tweaks: bool,
    pub mouse_tweaks_wheel: bool,
    pub sort: bool,
    pub discord_presence: bool,
}

impl Default for HorizonExtrasSettings {
    fn default() -> Self {
        Self {
            fullbright: false,
            dynamic_lights: false,
            zoom: true,
            zoom_level: 4,
            zoom_smooth: true,
            fps: true,
            fps_corner: "top_left".to_string(),
            fps_lows: false,
            keystrokes: false,
            keystrokes_corner: "top_left".to_string(),
            keystrokes_cps: true,
            minimap: false,
            minimap_corner: "top_right".to_string(),
            minimap_size: 96,
            minimap_shape: "square".to_string(),
            minimap_zoom: 1,
            minimap_rotate: false,
            auto_reconnect: true,
            mouse_tweaks: true,
            mouse_tweaks_wheel: true,
            sort: false,
            discord_presence: true,
        }
    }
}

pub const DEFAULT_HORIZON_MOD_INDEX: &str = "https://horizon-rust.github.io/horizon-mods/index.json";
const FALLBACK_HORIZON_MOD_INDEX: &str = "https://dl.playhorizon.dev/mods/index.json";
const DEFAULT_HORIZON_ICONS_BASE: &str = "https://horizon-rust.github.io/horizon-mods/icons";
const DEFAULT_HORIZON_MIRROR_BASE: &str = "https://dl.playhorizon.dev/mods";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HorizonModItem {
    pub id: String,
    pub file_name: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub kind: String,
    pub enabled: bool,
    pub size_bytes: u64,
    #[serde(default = "default_hmod_folder")]
    pub folder: String,
    #[serde(default)]
    pub icon_data_url: Option<String>,
}

fn default_hmod_folder() -> String {
    "horizon-mods".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HorizonModsState {
    pub extras: HorizonExtrasSettings,
    pub hmods: Vec<HorizonModItem>,
    pub registry_online: bool,
    pub registry_note: String,
    pub remote_mods: Vec<HorizonRemoteMod>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HorizonRemoteMod {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub kind: String,
    #[serde(default)]
    pub runtime: String,
    #[serde(default)]
    pub requires_sdk: bool,
    pub author: String,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub file_name: String,
    #[serde(default)]
    pub size_bytes: u64,
    #[serde(default)]
    pub game_version: String,
    #[serde(default)]
    pub published: String,
    pub download_url: String,
    #[serde(default)]
    pub icon_url: Option<String>,
}

/// Searches adjacent folders and workspace parents for a pre-installed `horizon-client.exe`.
pub fn detect_local_horizon_root() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.clone());
        if let Some(p) = cwd.parent() {
            candidates.push(p.to_path_buf());
        }
        if let Some(gp) = cwd.parent().and_then(|p| p.parent()) {
            candidates.push(gp.to_path_buf());
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.to_path_buf());
            if let Some(p) = dir.parent() {
                candidates.push(p.to_path_buf());
            }
            if let Some(gp) = dir.parent().and_then(|p| p.parent()) {
                candidates.push(gp.to_path_buf());
            }
        }
    }

    for cand in candidates {
        if cand.join("horizon-client.exe").is_file() {
            return Some(cand);
        }
    }
    None
}

pub fn horizon_builds_root(data_dir: &Path) -> PathBuf {
    data_dir.join("horizon-builds")
}

pub fn resolve_horizon_root(data_dir: &Path, channel: Option<&str>) -> Option<PathBuf> {
    if let Some(ch) = channel {
        if ch != "local" {
            let p = horizon_builds_root(data_dir).join(sanitize_slug(ch));
            if p.join("horizon-client.exe").is_file() {
                return Some(p);
            }
        }
    }
    detect_local_horizon_root().or_else(|| {
        let dir = horizon_builds_root(data_dir);
        std::fs::read_dir(dir).ok().and_then(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .find(|p| p.join("horizon-client.exe").is_file())
        })
    })
}

pub fn read_mc_version_from_horizon_root(root: &Path) -> String {
    if let Ok(txt) = std::fs::read_to_string(root.join("research-lock.json")) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
            if let Some(ver) = v.pointer("/minecraft/version").and_then(|x| x.as_str()) {
                return ver.to_string();
            }
        }
    }
    if let Some(dir) = std::fs::read_dir(root.join(".local").join("horizon-client"))
        .ok()
        .and_then(|mut rd| rd.find_map(|e| e.ok()))
    {
        if let Some(name) = dir.file_name().to_str() {
            return name.to_string();
        }
    }
    "26.3".to_string()
}

pub fn horizon_supports_wasm_v2(horizon_root: &Path) -> bool {
    horizon_root.join("horizon-wasm-std.wasm").is_file()
}

fn file_len_and_mtime_nanos(path: &Path) -> Option<(u64, u128)> {
    let meta = std::fs::metadata(path).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Some((meta.len(), mtime))
}

fn prepare_stamp_signature(horizon_root: &Path, mc_version: &str) -> Option<String> {
    let prep = file_len_and_mtime_nanos(&horizon_root.join("horizon-prepare.exe"))?;
    let res_dir = horizon_root.join(".local").join("horizon-client").join(mc_version);
    let res = file_len_and_mtime_nanos(&res_dir.join("horizon-resources.json"))
        .or_else(|| file_len_and_mtime_nanos(&res_dir.join("registries.json")))?;
    Some(format!("{mc_version}:{}:{}:{}:{}", prep.0, prep.1, res.0, res.1))
}

pub fn check_prepared_resources_valid(horizon_root: &Path, mc_version: &str) -> bool {
    if !has_prepared_resources(horizon_root, mc_version) {
        return false;
    }
    // Only modern Horizon builds (Nightly / WASM v2) support `--check` on horizon-prepare.exe
    if horizon_supports_wasm_v2(horizon_root) {
        let stamp_path = horizon_root.join(".skyline-prepare-ok");
        let current_sig = prepare_stamp_signature(horizon_root, mc_version);
        if let Some(ref sig) = current_sig {
            if std::fs::read_to_string(&stamp_path)
                .ok()
                .is_some_and(|s| s.trim() == sig)
            {
                return true;
            }
        }
        let prepare_exe = horizon_root.join("horizon-prepare.exe");
        if prepare_exe.is_file() {
            let mut cmd = std::process::Command::new(&prepare_exe);
            cmd.current_dir(horizon_root)
                .arg("--check")
                .arg("--root")
                .arg(horizon_root)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(target_os = "windows")]
            cmd.creation_flags(CREATE_NO_WINDOW | ABOVE_NORMAL_PRIORITY_CLASS);
            let ok = cmd.status().is_ok_and(|s| s.success());
            if ok {
                if let Some(sig) = current_sig {
                    let _ = std::fs::write(&stamp_path, sig);
                }
            }
            return ok;
        }
    }
    true
}

fn has_prepared_resources(root: &Path, mc_version: &str) -> bool {
    root.join(".local")
        .join("horizon-client")
        .join(mc_version)
        .join("horizon-resources.json")
        .is_file()
        || root
            .join(".local")
            .join("horizon-client")
            .join(mc_version)
            .join("registries.json")
            .is_file()
}

fn find_any_prepared_resources(data_dir: &Path, mc_version: &str) -> Option<PathBuf> {
    if let Some(local) = detect_local_horizon_root() {
        let p = local.join(".local").join("horizon-client").join(mc_version);
        if p.join("horizon-resources.json").is_file() || p.join("registries.json").is_file() {
            return Some(p);
        }
    }
    if let Ok(rd) = std::fs::read_dir(horizon_builds_root(data_dir)) {
        for ent in rd.flatten() {
            let p = ent
                .path()
                .join(".local")
                .join("horizon-client")
                .join(mc_version);
            if p.join("horizon-resources.json").is_file() || p.join("registries.json").is_file() {
                return Some(p);
            }
        }
    }
    None
}

pub fn horizon_download_urls(channel: &str, preferred_url: Option<&str>) -> Vec<String> {
    let ch = if channel == "local" || channel.trim().is_empty() {
        "nightly"
    } else {
        channel.trim()
    };
    let github_url = format!(
        "https://github.com/horizon-rust/horizon/releases/download/{ch}/horizon-windows-x64.zip"
    );
    let legacy_url = format!("https://dl.playhorizon.dev/{ch}/horizon-windows-x64.zip");

    let mut urls = Vec::new();
    if let Some(pref) = preferred_url.map(str::trim).filter(|s| !s.is_empty()) {
        if !pref.contains("dl.playhorizon.dev") {
            urls.push(pref.to_string());
        }
    }
    if !urls.contains(&github_url) {
        urls.push(github_url);
    }
    if !urls.contains(&legacy_url) {
        urls.push(legacy_url);
    }
    urls
}

pub async fn fetch_horizon_releases(
    client: &Client,
    data_dir: &Path,
) -> Result<Vec<HorizonBuildInfo>, String> {
    let mut out = Vec::new();

    // 1. Local built-in Horizon folder
    if let Some(local_root) = detect_local_horizon_root() {
        let mc_ver = read_mc_version_from_horizon_root(&local_root);
        let prepared = has_prepared_resources(&local_root, &mc_ver);
        out.push(HorizonBuildInfo {
            id: "local".to_string(),
            label: format!("Локальный Horizon ({mc_ver})"),
            channel: "local".to_string(),
            mc_version: mc_ver,
            date: "Установлен".to_string(),
            download_url: None,
            sha256: None,
            installed: true,
            prepared,
            root_path: Some(local_root.to_string_lossy().to_string()),
        });
    }

    // 2. Fetch live Nightly info (prefer dl.playhorizon.dev/nightly/sdk.json, fallback to GitHub Releases)
    let nightly_dir = horizon_builds_root(data_dir).join("nightly");
    let nightly_installed = nightly_dir.join("horizon-client.exe").is_file();
    let mut nightly_mc = "26.3".to_string();
    let mut nightly_date = "Новейшая сборка".to_string();
    let mut nightly_sha = None;

    if let Ok(resp) = client
        .get("https://dl.playhorizon.dev/nightly/sdk.json")
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        if let Ok(v) = resp.json::<serde_json::Value>().await {
            if let Some(g) = v.pointer("/build/game").and_then(|x| x.as_str()) {
                nightly_mc = g.to_string();
            }
            if let Some(d) = v.pointer("/build/date").and_then(|x| x.as_str()) {
                nightly_date = d.to_string();
            }
        }
    }
    if nightly_date == "Новейшая сборка" {
        if let Ok(resp) = client
            .get("https://api.github.com/repos/horizon-rust/horizon/releases/tags/nightly")
            .timeout(Duration::from_secs(8))
            .send()
            .await
        {
            if let Ok(v) = resp.json::<serde_json::Value>().await {
                if let Some(pub_at) = v.get("published_at").and_then(|x| x.as_str()) {
                    nightly_date = pub_at.chars().take(10).collect();
                }
            }
        }
    }
    if let Ok(sums) = client
        .get("https://dl.playhorizon.dev/nightly/SHA256SUMS")
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        if let Ok(txt) = sums.text().await {
            nightly_sha = parse_sha256sum(&txt, "horizon-windows-x64.zip");
        }
    }

    out.push(HorizonBuildInfo {
        id: "nightly".to_string(),
        label: format!("Horizon Nightly ({nightly_mc})"),
        channel: "nightly".to_string(),
        mc_version: nightly_mc.clone(),
        date: nightly_date,
        download_url: Some(
            "https://github.com/horizon-rust/horizon/releases/download/nightly/horizon-windows-x64.zip"
                .to_string(),
        ),
        sha256: nightly_sha,
        installed: nightly_installed,
        prepared: has_prepared_resources(&nightly_dir, &nightly_mc)
            || find_any_prepared_resources(data_dir, &nightly_mc).is_some(),
        root_path: if nightly_installed {
            Some(nightly_dir.to_string_lossy().to_string())
        } else {
            None
        },
    });

    // 3. Official tagged releases parsed from playhorizon.dev/releases + fallback v0.2.97
    let mut tags: Vec<String> = vec!["v0.2.97".to_string()];
    if let Ok(html_resp) = client
        .get("https://playhorizon.dev/releases")
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        if let Ok(html) = html_resp.text().await {
            for seg in html.split("https://dl.playhorizon.dev/").skip(1) {
                if let Some((tag, rest)) = seg.split_once('/') {
                    if tag.starts_with('v')
                        && rest.contains("horizon-windows-x64.zip")
                        && !tags.contains(&tag.to_string())
                    {
                        tags.push(tag.to_string());
                    }
                }
            }
        }
    }

    for tag in tags {
        let dir = horizon_builds_root(data_dir).join(sanitize_slug(&tag));
        let installed = dir.join("horizon-client.exe").is_file();
        let sha = if let Ok(r) = client
            .get(format!("https://dl.playhorizon.dev/{tag}/SHA256SUMS"))
            .timeout(Duration::from_secs(5))
            .send()
            .await
        {
            r.text()
                .await
                .ok()
                .and_then(|t| parse_sha256sum(&t, "horizon-windows-x64.zip"))
        } else {
            None
        };
        out.push(HorizonBuildInfo {
            id: tag.clone(),
            label: format!("Horizon Release {tag}"),
            channel: tag.clone(),
            mc_version: "26.3".to_string(),
            date: "Стабильный релиз".to_string(),
            download_url: Some(format!(
                "https://github.com/horizon-rust/horizon/releases/download/{tag}/horizon-windows-x64.zip"
            )),
            sha256: sha,
            installed,
            prepared: has_prepared_resources(&dir, "26.3")
                || find_any_prepared_resources(data_dir, "26.3").is_some(),
            root_path: if installed {
                Some(dir.to_string_lossy().to_string())
            } else {
                None
            },
        });
    }

    Ok(out)
}

fn parse_sha256sum(text: &str, file: &str) -> Option<String> {
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        let hash = parts.next()?;
        let name = parts.next()?;
        if name == file && hash.len() == 64 {
            return Some(hash.to_string());
        }
    }
    None
}

pub async fn download_and_prepare_horizon(
    client: &Client,
    data_dir: &Path,
    channel: &str,
    download_url: &str,
    tx: Option<&Sender<LaunchProgress>>,
) -> Result<PathBuf, String> {
    let emit = |msg: String| {
        if let Some(t) = tx {
            let _ = t.send(LaunchProgress::Stage(msg));
        }
    };

    let dest_root = horizon_builds_root(data_dir).join(sanitize_slug(channel));
    tokio::fs::create_dir_all(&dest_root)
        .await
        .map_err(|e| format!("Не удалось создать папку Horizon: {e}"))?;

    if !dest_root.join("horizon-client.exe").is_file() {
        emit(format!("Скачивание Horizon ({channel})..."));
        let urls = horizon_download_urls(channel, Some(download_url));
        let mut downloaded_bytes: Option<Vec<u8>> = None;
        let mut last_err = String::from("Не удалось скачать архив Horizon.");

        'url_loop: for url in &urls {
            for use_http1 in [false, true] {
                let req_client = if use_http1 {
                    match Client::builder()
                        .http1_only()
                        .user_agent("skyline-launcher/0.5.5")
                        .connect_timeout(Duration::from_secs(12))
                        .build()
                    {
                        Ok(c) => c,
                        Err(_) => continue,
                    }
                } else {
                    client.clone()
                };

                let resp = match req_client
                    .get(url)
                    .timeout(Duration::from_secs(180))
                    .send()
                    .await
                {
                    Ok(r) => r,
                    Err(e) => {
                        last_err = format!("Ошибка загрузки Horizon ({url}): {e}");
                        continue;
                    }
                };
                if !resp.status().is_success() {
                    last_err = format!("Сервер Horizon вернул HTTP {} ({url})", resp.status());
                    break;
                }
                match resp.bytes().await {
                    Ok(b) if b.len() >= 4 && &b[..2] == b"PK" => {
                        downloaded_bytes = Some(b.to_vec());
                        break 'url_loop;
                    }
                    Ok(_) => {
                        last_err = format!("Получен некорректный ZIP-архив Horizon ({url})");
                        break;
                    }
                    Err(e) => {
                        last_err = format!("Ошибка чтения архива Horizon ({url}): {e}");
                        continue;
                    }
                }
            }
        }

        let bytes = downloaded_bytes.ok_or(last_err)?;

        emit(format!("Распаковка Horizon ({channel})..."));
        let root_clone = dest_root.clone();
        tokio::task::spawn_blocking(move || extract_horizon_zip(&bytes, &root_clone))
            .await
            .map_err(|e| e.to_string())??;
    }

    let mc_ver = read_mc_version_from_horizon_root(&dest_root);
    if !has_prepared_resources(&dest_root, &mc_ver) {
        prepare_horizon_resources_if_needed(client, data_dir, &dest_root, &mc_ver, tx).await?;
    }
    Ok(dest_root)
}

fn extract_horizon_zip(bytes: &[u8], dest_root: &Path) -> Result<(), String> {
    let cursor = std::io::Cursor::new(bytes);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|e| format!("Повреждённый ZIP Horizon: {e}"))?;

    // Check if every entry sits under a single root folder (e.g. horizon-windows-x64/)
    let mut top_prefixes = std::collections::HashSet::new();
    for i in 0..archive.len() {
        if let Ok(f) = archive.by_index(i) {
            if let Some(first) = f.name().split('/').next() {
                if !first.is_empty() {
                    top_prefixes.insert(first.to_string());
                }
            }
        }
    }
    let strip_prefix = if top_prefixes.len() == 1 {
        let only = top_prefixes.into_iter().next().unwrap();
        let has_nested_client = (0..archive.len()).any(|i| {
            archive
                .by_index(i)
                .map(|f| f.name() == format!("{only}/horizon-client.exe"))
                .unwrap_or(false)
        });
        if has_nested_client {
            Some(format!("{only}/"))
        } else {
            None
        }
    } else {
        None
    };

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let raw_name = entry.name().replace('\\', "/");
        let rel = match &strip_prefix {
            Some(pfx) => raw_name.strip_prefix(pfx).unwrap_or(&raw_name),
            None => &raw_name,
        };
        if rel.is_empty() || rel.contains("..") {
            continue;
        }
        let target = dest_root.join(rel);
        if entry.is_dir() {
            std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
        } else {
            if let Some(p) = target.parent() {
                std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            let mut out = std::fs::File::create(&target).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub async fn prepare_horizon_resources_if_needed(
    client: &Client,
    data_dir: &Path,
    horizon_root: &Path,
    mc_version: &str,
    tx: Option<&Sender<LaunchProgress>>,
) -> Result<(), String> {
    let root_chk = horizon_root.to_path_buf();
    let ver_chk = mc_version.to_string();
    let valid = tokio::task::spawn_blocking(move || check_prepared_resources_valid(&root_chk, &ver_chk))
        .await
        .unwrap_or(false);
    if valid {
        return Ok(());
    }

    // Download Mojang client + server jars cleanly so horizon-prepare works offline/online
    let emit = |msg: String| {
        if let Some(t) = tx {
            let _ = t.send(LaunchProgress::Stage(msg));
        }
    };

    // Ensure pinned Mojang manifest matches research-lock.json BEFORE downloading libraries!
    // (Mojang republished 26.3.json with different library versions such as lwjgl-freetype 3.4.3-mojang-2.15.0.)
    let lock_val: Option<serde_json::Value> = std::fs::read_to_string(horizon_root.join("research-lock.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok());
    let required_java: u32 = lock_val
        .as_ref()
        .and_then(|v| v.pointer("/minecraft/java_major").and_then(|x| x.as_u64()))
        .map(|n| n as u32)
        .unwrap_or(25);

    let local_manifest = horizon_root
        .join(".local")
        .join("minecraft")
        .join(mc_version)
        .join("manifest.json");
    let mut use_local_manifest = false;

    if let Some(pinned_sha1) = lock_val
        .as_ref()
        .and_then(|v| v.pointer("/minecraft/manifest_sha1").and_then(|x| x.as_str()))
    {
        let mut accepted: Vec<String> = vec![pinned_sha1.to_lowercase()];
        if let Some(arr) = lock_val
            .as_ref()
            .and_then(|v| v.pointer("/minecraft/accepted_manifest_sha1").and_then(|x| x.as_array()))
        {
            for item in arr {
                if let Some(s) = item.as_str() {
                    accepted.push(s.to_lowercase());
                }
            }
        }

        let sha1_hex = |path: &Path| -> Option<String> {
            let bytes = std::fs::read(path).ok()?;
            Some(hex::encode(Sha1::digest(&bytes)))
        };

        let ver_json = data_dir
            .join("versions")
            .join(mc_version)
            .join(format!("{mc_version}.json"));

        let ver_ok = sha1_hex(&ver_json).is_some_and(|h| accepted.contains(&h));
        let mut local_ok = sha1_hex(&local_manifest).is_some_and(|h| accepted.contains(&h));

        if !ver_ok && !local_ok {
            emit(format!("Загрузка pinned-манифеста Minecraft {mc_version} для Horizon..."));
            let pinned_url = format!(
                "https://piston-meta.mojang.com/v1/packages/{pinned_sha1}/{mc_version}.json"
            );
            if let Ok(resp) = client.get(&pinned_url).send().await {
                if resp.status().is_success() {
                    if let Ok(bytes) = resp.bytes().await {
                        if hex::encode(Sha1::digest(&bytes)) == pinned_sha1.to_lowercase() {
                            if let Some(p) = local_manifest.parent() {
                                let _ = std::fs::create_dir_all(p);
                            }
                            if std::fs::write(&local_manifest, &bytes).is_ok() {
                                local_ok = true;
                            }
                        }
                    }
                }
            }
        }
        use_local_manifest = local_ok;
    }

    emit(format!("Подготовка игровых данных Minecraft {mc_version} для Horizon..."));
    let manifest_override = if use_local_manifest {
        Some(local_manifest.as_path())
    } else {
        None
    };

    let (client_jar, server_jar) = crate::minecraft::ensure_vanilla_client_and_server_jars(
        client,
        data_dir,
        mc_version,
        manifest_override,
        tx,
    )
    .await?;

    let prepare_exe = horizon_root.join("horizon-prepare.exe");
    if !prepare_exe.is_file() {
        return Ok(());
    }

    // Ensure expected layout for --minecraft-dir: <mc_dir>/versions/<ver>/<ver>.jar & <ver>.json
    let _ = client_jar;
    let mut javas = discover_java_installations(data_dir);
    if !javas.iter().any(|j| j.major_version >= required_java) {
        emit(format!("Установка Java {required_java} (Adoptium JRE)..."));
        let downloaded = crate::java::download_adoptium_jre(client, data_dir, required_java).await?;
        javas.push(downloaded);
    }
    let best_java = javas
        .iter()
        .filter(|j| j.major_version >= required_java)
        .min_by_key(|j| j.major_version)
        .or_else(|| javas.iter().max_by_key(|j| j.major_version))
        .cloned();
    let java_bin_dir = best_java
        .as_ref()
        .and_then(|j| j.path.parent().map(|p| p.to_path_buf()));
    let java_home_dir = java_bin_dir
        .as_ref()
        .and_then(|b| b.parent().map(|p| p.to_path_buf()));

    let prep = prepare_exe.clone();
    let root = horizon_root.to_path_buf();
    let mc_dir = data_dir.to_path_buf();
    let srv = server_jar.clone();
    let tx_clone = tx.cloned();
    let override_manifest_owned = manifest_override.map(Path::to_path_buf);

    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let mut cmd = std::process::Command::new(&prep);
        cmd.current_dir(&root)
            .arg("--prepare")
            .arg("--complete")
            .arg("--server-jar")
            .arg(&srv)
            .arg("--minecraft-dir")
            .arg(&mc_dir)
            .arg("--root")
            .arg(&root)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if let Some(ref mpath) = override_manifest_owned {
            cmd.arg("--version-json").arg(mpath);
        }

        if let Some(bin_dir) = java_bin_dir {
            let cur_path = std::env::var("PATH").unwrap_or_default();
            cmd.env("PATH", format!("{};{}", bin_dir.display(), cur_path));
        }
        if let Some(home_dir) = java_home_dir {
            cmd.arg("--java-home").arg(&home_dir);
            cmd.env("JAVA_HOME", home_dir);
        }
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Не удалось запустить horizon-prepare: {e}"))?;
        let recent_lines = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));

        let out_handle = child.stdout.take().map(|out| {
            let t2 = tx_clone.clone();
            let rec = recent_lines.clone();
            std::thread::spawn(move || {
                for line in std::io::BufReader::new(out).lines().map_while(Result::ok) {
                    if let Some(ref t) = t2 {
                        let _ = t.send(LaunchProgress::Log(format!("[horizon-prepare] {line}")));
                    }
                    if !line.trim().is_empty() {
                        if let Ok(mut g) = rec.lock() {
                            g.push(line);
                            if g.len() > 6 {
                                g.remove(0);
                            }
                        }
                    }
                }
            })
        });
        let err_handle = child.stderr.take().map(|err| {
            let t2 = tx_clone.clone();
            let rec = recent_lines.clone();
            std::thread::spawn(move || {
                for line in std::io::BufReader::new(err).lines().map_while(Result::ok) {
                    if let Some(ref t) = t2 {
                        let _ = t.send(LaunchProgress::Log(format!("[horizon-prepare] {line}")));
                    }
                    if !line.trim().is_empty() {
                        if let Ok(mut g) = rec.lock() {
                            g.push(line);
                            if g.len() > 6 {
                                g.remove(0);
                            }
                        }
                    }
                }
            })
        });
        let status = child.wait().map_err(|e| e.to_string())?;
        if let Some(h) = out_handle {
            let _ = h.join();
        }
        if let Some(h) = err_handle {
            let _ = h.join();
        }
        if !status.success() {
            let tail = recent_lines
                .lock()
                .map(|g| g.join(" | "))
                .unwrap_or_default();
            return Err(if tail.is_empty() {
                format!(
                    "horizon-prepare завершился с кодом {:?}.",
                    status.code()
                )
            } else {
                format!(
                    "horizon-prepare завершился с кодом {:?}: {tail}",
                    status.code()
                )
            });
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(())
}

pub fn load_horizon_extras(inst_dir: &Path) -> HorizonExtrasSettings {
    let path = inst_dir.join("horizon-extras.txt");
    let mut s = HorizonExtrasSettings::default();
    let Ok(txt) = std::fs::read_to_string(&path) else {
        // Fallback: seed from workspace Horizon root if available
        if let Some(root) = detect_local_horizon_root() {
            let root_extras = root.join("horizon-extras.txt");
            if root_extras.is_file() {
                let _ = std::fs::create_dir_all(inst_dir);
                let _ = std::fs::copy(&root_extras, &path);
                if let Ok(seeded) = std::fs::read_to_string(&path) {
                    return parse_horizon_extras(&seeded);
                }
            }
        }
        return s;
    };
    s = parse_horizon_extras(&txt);
    s
}

fn parse_horizon_extras(txt: &str) -> HorizonExtrasSettings {
    let mut s = HorizonExtrasSettings::default();
    let mut map = BTreeMap::new();
    for line in txt.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = line.split_once(':') {
            map.insert(k.trim().to_string(), v.trim().to_string());
        }
    }
    let b = |k: &str, def: bool| map.get(k).map(|v| v == "true").unwrap_or(def);
    let u = |k: &str, def: u32| map.get(k).and_then(|v| v.parse().ok()).unwrap_or(def);
    let st = |k: &str, def: &str| {
        map.get(k)
            .filter(|v| !v.is_empty())
            .cloned()
            .unwrap_or_else(|| def.to_string())
    };

    s.fullbright = b("fullbright", s.fullbright);
    s.dynamic_lights = b("dynamicLights", s.dynamic_lights);
    s.zoom = b("zoom", s.zoom);
    s.zoom_level = u("zoomLevel", s.zoom_level);
    s.zoom_smooth = b("zoomSmooth", s.zoom_smooth);
    s.fps = b("fps", s.fps);
    s.fps_corner = st("fpsCorner", &s.fps_corner);
    s.fps_lows = b("fpsLows", s.fps_lows);
    s.keystrokes = b("keystrokes", s.keystrokes);
    s.keystrokes_corner = st("keystrokesCorner", &s.keystrokes_corner);
    s.keystrokes_cps = b("keystrokesCps", s.keystrokes_cps);
    s.minimap = b("minimap", s.minimap);
    s.minimap_corner = st("minimapCorner", &s.minimap_corner);
    s.minimap_size = u("minimapSize", s.minimap_size);
    s.minimap_shape = st("minimapShape", &s.minimap_shape);
    s.minimap_zoom = u("minimapZoom", s.minimap_zoom);
    s.minimap_rotate = b("minimapRotate", s.minimap_rotate);
    s.auto_reconnect = b("autoReconnect", s.auto_reconnect);
    s.mouse_tweaks = b("mouseTweaks", s.mouse_tweaks);
    s.mouse_tweaks_wheel = b("mouseTweaksWheel", s.mouse_tweaks_wheel);
    s.sort = b("sort", s.sort);
    s.discord_presence = b("discordPresence", s.discord_presence);
    s
}

pub fn save_horizon_extras(inst_dir: &Path, s: &HorizonExtrasSettings) -> Result<(), String> {
    std::fs::create_dir_all(inst_dir).map_err(|e| e.to_string())?;
    let path = inst_dir.join("horizon-extras.txt");
    let mut existing = BTreeMap::new();
    if let Ok(txt) = std::fs::read_to_string(&path) {
        for line in txt.lines() {
            if let Some((k, v)) = line.trim().split_once(':') {
                existing.insert(k.trim().to_string(), v.trim().to_string());
            }
        }
    }

    let pairs = [
        ("fullbright", s.fullbright.to_string()),
        ("dynamicLights", s.dynamic_lights.to_string()),
        ("zoom", s.zoom.to_string()),
        ("zoomLevel", s.zoom_level.clamp(2, 16).to_string()),
        ("zoomSmooth", s.zoom_smooth.to_string()),
        ("fps", s.fps.to_string()),
        ("fpsCorner", s.fps_corner.clone()),
        ("fpsLows", s.fps_lows.to_string()),
        ("keystrokes", s.keystrokes.to_string()),
        ("keystrokesCorner", s.keystrokes_corner.clone()),
        ("keystrokesCps", s.keystrokes_cps.to_string()),
        ("minimap", s.minimap.to_string()),
        ("minimapCorner", s.minimap_corner.clone()),
        ("minimapSize", s.minimap_size.clamp(64, 180).to_string()),
        ("minimapShape", s.minimap_shape.clone()),
        ("minimapZoom", s.minimap_zoom.clamp(1, 4).to_string()),
        ("minimapRotate", s.minimap_rotate.to_string()),
        ("autoReconnect", s.auto_reconnect.to_string()),
        ("mouseTweaks", s.mouse_tweaks.to_string()),
        ("mouseTweaksWheel", s.mouse_tweaks_wheel.to_string()),
        ("sort", s.sort.to_string()),
        ("discordPresence", s.discord_presence.to_string()),
    ];
    for (k, v) in pairs {
        existing.insert(k.to_string(), v);
    }
    existing
        .entry("zoomKey".to_string())
        .or_insert_with(|| "key.keyboard.z".to_string());

    let mut content = String::new();
    for (k, v) in existing {
        content.push_str(&format!("{k}:{v}\n"));
    }
    std::fs::write(&path, content).map_err(|e| format!("Не удалось сохранить horizon-extras.txt: {e}"))
}

fn load_enabled_hmods_map(inst_dir: &Path) -> BTreeMap<String, bool> {
    let mut map = BTreeMap::new();
    let txt_path = inst_dir.join("horizon-mods.txt");
    if let Ok(txt) = std::fs::read_to_string(txt_path) {
        for line in txt.lines() {
            if let Some((k, v)) = line.trim().split_once(':') {
                let id = k.trim().strip_prefix("mod.").unwrap_or(k.trim());
                map.insert(id.to_string(), v.trim() == "true");
            }
        }
    }
    map
}

fn save_enabled_hmods_map(inst_dir: &Path, map: &BTreeMap<String, bool>) -> Result<(), String> {
    std::fs::create_dir_all(inst_dir).map_err(|e| e.to_string())?;
    let mut out = String::new();
    for (id, enabled) in map {
        out.push_str(&format!("mod.{id}:{enabled}\n"));
    }
    std::fs::write(inst_dir.join("horizon-mods.txt"), out).map_err(|e| e.to_string())
}

pub fn scan_horizon_hmods(inst_dir: &Path) -> Vec<HorizonModItem> {
    let enabled_map = load_enabled_hmods_map(inst_dir);
    let mut list = Vec::new();

    // 1. Standard Horizon .hmod packages (WASM / Content / Native)
    let mods_dir = inst_dir.join("horizon-mods");
    if let Ok(rd) = std::fs::read_dir(&mods_dir) {
        for entry in rd.flatten() {
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            if path.is_file() && file_name.to_lowercase().ends_with(".hmod") {
                let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
                let (id, name, version, description, kind, icon_data_url) =
                    parse_hmod_zip_manifest(&path).unwrap_or_else(|| {
                        let id = file_name.trim_end_matches(".hmod").to_string();
                        (
                            id.clone(),
                            id,
                            "1.0.0".to_string(),
                            "Пакет Horizon .hmod".to_string(),
                            "Content".to_string(),
                            None,
                        )
                    });
                let enabled = *enabled_map.get(&id).unwrap_or(&false);
                list.push(HorizonModItem {
                    id,
                    file_name,
                    name,
                    version,
                    description,
                    kind,
                    enabled,
                    size_bytes,
                    folder: "horizon-mods".to_string(),
                    icon_data_url,
                });
            }
        }
    }

    // 2. Installed Horizon shaderpacks, resourcepacks & datapacks (active and .disabled)
    let extra_folders: [(&str, &str, &str); 3] = [
        ("shaderpacks", "Shader", "Шейдер Horizon"),
        ("resourcepacks", "ResourcePack", "Ресурс-пак"),
        ("datapacks", "Datapack", "Датапак мира"),
    ];
    for (folder, kind, default_desc) in extra_folders {
        let dir = inst_dir.join(folder);
        let Ok(rd) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in rd.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let file_name = entry.file_name().to_string_lossy().to_string();
            let lower = file_name.to_lowercase();
            let enabled = !lower.ends_with(".disabled");
            let active_name = file_name.strip_suffix(".disabled").unwrap_or(&file_name);
            let active_lower = active_name.to_lowercase();

            if folder == "resourcepacks"
                && (active_lower == "skyline-skin.zip" || active_lower == "skyline-branding.zip")
            {
                continue;
            }
            if !(active_lower.ends_with(".hshader") || active_lower.ends_with(".zip")) {
                continue;
            }
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let stem = Path::new(active_name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(active_name)
                .to_string();
            let id = format!("{folder}:{stem}");
            let icon_data_url = extract_zip_icon_data_url(&path);
            list.push(HorizonModItem {
                id,
                file_name,
                name: stem,
                version: "26.3".to_string(),
                description: default_desc.to_string(),
                kind: kind.to_string(),
                enabled,
                size_bytes,
                folder: folder.to_string(),
                icon_data_url,
            });
        }
    }

    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    list
}

pub fn scan_horizon_as_installed_mods(inst_dir: &Path) -> Vec<crate::models::InstalledMod> {
    scan_horizon_hmods(inst_dir)
        .into_iter()
        .map(|m| crate::models::InstalledMod {
            file_name: m.file_name.clone(),
            file_path: inst_dir.join(&m.folder).join(&m.file_name),
            enabled: m.enabled,
            name: m.name,
            version: m.version,
            mod_id: m.id,
            description: m.description,
            loader_hint: m.kind,
            size_bytes: m.size_bytes,
            modrinth_project_id: None,
            modrinth_version_id: None,
            icon_data_url: m.icon_data_url,
        })
        .collect()
}

fn detect_image_mime(bytes: &[u8], file_name: &str) -> &'static str {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "image/gif"
    } else {
        let lower = file_name.to_lowercase();
        if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
            "image/jpeg"
        } else if lower.ends_with(".webp") {
            "image/webp"
        } else if lower.ends_with(".gif") {
            "image/gif"
        } else {
            "image/png"
        }
    }
}

fn extract_hmod_icon_data_url(
    zip: &mut zip::ZipArchive<std::fs::File>,
    preferred_icon: Option<&str>,
) -> Option<String> {
    let mut candidates: Vec<String> = Vec::new();
    if let Some(pref) = preferred_icon {
        let clean = pref.trim().trim_start_matches("./").trim_start_matches('/');
        if !clean.is_empty() {
            candidates.push(clean.to_string());
        }
    }
    for fallback in ["icon.png", "pack.png", "logo.png", "assets/icon.png"] {
        if !candidates.iter().any(|c| c.eq_ignore_ascii_case(fallback)) {
            candidates.push(fallback.to_string());
        }
    }

    for candidate in candidates {
        let Ok(mut f) = zip.by_name(&candidate) else {
            continue;
        };
        if f.size() == 0 || f.size() > 256 * 1024 {
            continue;
        }
        let mut buf = Vec::new();
        if f.read_to_end(&mut buf).is_err() || buf.is_empty() {
            continue;
        }
        let mime = detect_image_mime(&buf, &candidate);
        use base64::Engine;
        let b64 = base64::engine::general_purpose::STANDARD.encode(buf);
        return Some(format!("data:{mime};base64,{b64}"));
    }
    None
}

type CachedHmodMeta = (String, String, String, String, String, Option<String>);
type HmodCacheKey = (PathBuf, u64, u128);

fn hmod_manifest_cache() -> &'static Mutex<HashMap<HmodCacheKey, Option<CachedHmodMeta>>> {
    static CACHE: OnceLock<Mutex<HashMap<HmodCacheKey, Option<CachedHmodMeta>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn zip_icon_cache() -> &'static Mutex<HashMap<HmodCacheKey, Option<String>>> {
    static CACHE: OnceLock<Mutex<HashMap<HmodCacheKey, Option<String>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn extract_zip_icon_data_url(path: &Path) -> Option<String> {
    if let Some((len, mtime)) = file_len_and_mtime_nanos(path) {
        let key = (path.to_path_buf(), len, mtime);
        if let Ok(guard) = zip_icon_cache().lock() {
            if let Some(cached) = guard.get(&key) {
                return cached.clone();
            }
        }
        let icon = std::fs::File::open(path)
            .ok()
            .and_then(|file| zip::ZipArchive::new(file).ok())
            .and_then(|mut zip| extract_hmod_icon_data_url(&mut zip, None));
        if let Ok(mut guard) = zip_icon_cache().lock() {
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(key, icon.clone());
        }
        return icon;
    }
    let file = std::fs::File::open(path).ok()?;
    let mut zip = zip::ZipArchive::new(file).ok()?;
    extract_hmod_icon_data_url(&mut zip, None)
}

fn parse_hmod_zip_manifest(path: &Path) -> Option<CachedHmodMeta> {
    if let Some((len, mtime)) = file_len_and_mtime_nanos(path) {
        let key = (path.to_path_buf(), len, mtime);
        if let Ok(guard) = hmod_manifest_cache().lock() {
            if let Some(cached) = guard.get(&key) {
                return cached.clone();
            }
        }
        let parsed = parse_hmod_zip_manifest_uncached(path);
        if let Ok(mut guard) = hmod_manifest_cache().lock() {
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(key, parsed.clone());
        }
        return parsed;
    }
    parse_hmod_zip_manifest_uncached(path)
}

fn parse_hmod_zip_manifest_uncached(path: &Path) -> Option<CachedHmodMeta> {
    let file = std::fs::File::open(path).ok()?;
    let mut zip = zip::ZipArchive::new(file).ok()?;
    let txt = {
        let mut f = zip.by_name("horizon-mod.toml").ok()?;
        let mut s = String::new();
        f.read_to_string(&mut s).ok()?;
        s
    };
    let val: toml::Value = toml::from_str(&txt).ok()?;
    let mod_tbl = val.get("mod");
    let id = val
        .get("id")
        .or_else(|| mod_tbl.and_then(|m| m.get("id")))
        .and_then(|v| v.as_str())
        .unwrap_or("hmod")
        .to_string();
    let name = val
        .get("name")
        .or_else(|| mod_tbl.and_then(|m| m.get("name")))
        .and_then(|v| v.as_str())
        .unwrap_or(&id)
        .to_string();
    let version = val
        .get("version")
        .or_else(|| mod_tbl.and_then(|m| m.get("version")))
        .and_then(|v| v.as_str())
        .unwrap_or("1.0.0")
        .to_string();
    let desc = val
        .get("description")
        .or_else(|| mod_tbl.and_then(|m| m.get("description")))
        .and_then(|v| v.as_str())
        .unwrap_or("Мод Horizon (.hmod)")
        .to_string();
    let preferred_icon = val
        .get("icon")
        .or_else(|| mod_tbl.and_then(|m| m.get("icon")))
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let kind = if val.get("wasm").is_some() || zip.by_name("mod.wasm").is_ok() {
        "WASM".to_string()
    } else if val.get("native").is_some() {
        "Native".to_string()
    } else {
        "Content".to_string()
    };
    let icon = extract_hmod_icon_data_url(&mut zip, preferred_icon.as_deref());
    Some((id, name, version, desc, kind, icon))
}

fn update_picked_shader_pack(inst_dir: &Path, value: Option<&str>) {
    let path = inst_dir.join("horizon-graphics.txt");
    let Ok(txt) = std::fs::read_to_string(&path) else {
        return;
    };
    let mut lines: Vec<String> = Vec::new();
    let mut found = false;
    let new_line = format!("pickedShaderPack:{}", value.unwrap_or(""));
    for line in txt.lines() {
        if line.trim_start().starts_with("pickedShaderPack:") {
            lines.push(new_line.clone());
            found = true;
        } else {
            lines.push(line.to_string());
        }
    }
    if !found {
        lines.push(new_line);
    }
    let mut out = lines.join("\n");
    if txt.ends_with('\n') || !out.ends_with('\n') {
        out.push('\n');
    }
    let _ = std::fs::write(&path, out);
}

pub fn toggle_horizon_hmod(inst_dir: &Path, mod_id: &str, enabled: bool) -> Result<(), String> {
    for prefix in ["shaderpacks:", "resourcepacks:", "datapacks:"] {
        if let Some(stem) = mod_id.strip_prefix(prefix) {
            let folder = prefix.trim_end_matches(':');
            let dir = inst_dir.join(folder);
            let rd = std::fs::read_dir(&dir)
                .map_err(|e| format!("Не удалось открыть папку {folder}: {e}"))?;
            for entry in rd.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                let active_name = fname.strip_suffix(".disabled").unwrap_or(&fname);
                let cur_stem = Path::new(active_name)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(active_name);
                if cur_stem == stem {
                    let target = if enabled {
                        dir.join(active_name)
                    } else {
                        dir.join(format!("{active_name}.disabled"))
                    };
                    if path != target {
                        std::fs::rename(&path, &target)
                            .map_err(|e| format!("Не удалось переключить пакет {active_name}: {e}"))?;
                    }
                    if folder == "shaderpacks" {
                        update_picked_shader_pack(
                            inst_dir,
                            if enabled { Some(active_name) } else { None },
                        );
                    }
                    return Ok(());
                }
            }
            return Err(format!("Файл дополнения «{stem}» в папке {folder} не найден."));
        }
    }

    let mut map = load_enabled_hmods_map(inst_dir);
    map.insert(mod_id.to_string(), enabled);
    save_enabled_hmods_map(inst_dir, &map)
}

pub fn import_horizon_hmod_files(inst_dir: &Path, files: &[PathBuf]) -> Result<usize, String> {
    let mods_dir = inst_dir.join("horizon-mods");
    std::fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;
    let mut map = load_enabled_hmods_map(inst_dir);
    let mut count = 0usize;
    for src in files {
        let Some(fname) = src.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if !fname.to_lowercase().ends_with(".hmod") {
            continue;
        }
        let dst = mods_dir.join(fname);
        std::fs::copy(src, &dst).map_err(|e| e.to_string())?;
        let id = parse_hmod_zip_manifest(&dst)
            .map(|m| m.0)
            .unwrap_or_else(|| fname.trim_end_matches(".hmod").to_string());
        map.insert(id, true);
        count += 1;
    }
    save_enabled_hmods_map(inst_dir, &map)?;
    Ok(count)
}

pub fn remove_horizon_hmod(inst_dir: &Path, file_name: &str, mod_id: &str) -> Result<(), String> {
    let active_name = file_name.strip_suffix(".disabled").unwrap_or(file_name);
    let disabled_name = format!("{active_name}.disabled");
    for folder in ["horizon-mods", "shaderpacks", "resourcepacks", "datapacks"] {
        for cand_name in [file_name, active_name, &disabled_name] {
            let candidate = inst_dir.join(folder).join(cand_name);
            if candidate.is_file() {
                std::fs::remove_file(&candidate).map_err(|e| e.to_string())?;
            }
        }
    }
    if mod_id.starts_with("shaderpacks:") {
        update_picked_shader_pack(inst_dir, None);
    }
    let mut map = load_enabled_hmods_map(inst_dir);
    map.remove(mod_id);
    save_enabled_hmods_map(inst_dir, &map)
}

pub fn parse_horizon_index_json(v: &serde_json::Value) -> Vec<HorizonRemoteMod> {
    let mirror_base = v
        .get("mirror_base")
        .and_then(|x| x.as_str())
        .unwrap_or(DEFAULT_HORIZON_MIRROR_BASE)
        .trim_end_matches('/');

    let is_projects_schema = v.get("projects").is_some();
    let mut out = Vec::new();
    let Some(arr) = v
        .get("projects")
        .and_then(|m| m.as_array())
        .or_else(|| v.get("mods").and_then(|m| m.as_array()))
        .or_else(|| v.as_array())
    else {
        return out;
    };

    for item in arr {
        let id = item
            .get("id")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if id.is_empty() {
            continue;
        }
        let kind = item
            .get("kind")
            .and_then(|x| x.as_str())
            .unwrap_or("mod")
            .to_string();
        let latest_ver = item
            .get("versions")
            .and_then(|x| x.as_array())
            .and_then(|arr| arr.first());

        let file_name = latest_ver
            .and_then(|lv| lv.pointer("/file/name"))
            .and_then(|x| x.as_str())
            .or_else(|| item.get("file").and_then(|x| x.as_str()))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("{}.hmod", sanitize_slug(&id)));

        let download_url = latest_ver
            .and_then(|lv| lv.pointer("/file/url"))
            .and_then(|x| x.as_str())
            .or_else(|| item.get("url").and_then(|x| x.as_str()))
            .or_else(|| item.get("download_url").and_then(|x| x.as_str()))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("{mirror_base}/files/{file_name}"));

        let size_bytes = latest_ver
            .and_then(|lv| lv.pointer("/file/size"))
            .and_then(|x| x.as_u64())
            .or_else(|| item.get("size").and_then(|x| x.as_u64()))
            .unwrap_or(0);

        let author = item
            .get("authors")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .filter(|s| !s.is_empty())
            .or_else(|| {
                item.get("author")
                    .and_then(|x| x.as_str())
                    .map(str::to_string)
            })
            .unwrap_or_else(|| "Horizon Community".to_string());

        let description = item
            .get("summary")
            .or_else(|| item.get("description"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();

        let api = latest_ver
            .and_then(|lv| lv.get("api"))
            .and_then(|x| x.as_str())
            .unwrap_or("");

        let runtime = item
            .get("runtime")
            .and_then(|x| x.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| match kind.as_str() {
                "native-mod" => "native".to_string(),
                _ if api.starts_with("native-") => "native".to_string(),
                "shader" | "shaderpack" => "shader".to_string(),
                "resourcepack" => "resourcepack".to_string(),
                "datapack" => "datapack".to_string(),
                "mod" if size_bytes >= 500_000 => "wasm".to_string(),
                _ => "content".to_string(),
            });

        let requires_sdk = item
            .get("requires_sdk")
            .and_then(|x| x.as_bool())
            .unwrap_or(runtime == "native" || kind == "native-mod");

        let categories = item
            .get("categories")
            .and_then(|x| x.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|s| s.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();

        let tags = item
            .get("tags")
            .and_then(|x| x.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|s| s.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();

        let icon_url = item
            .get("icon_url")
            .or_else(|| item.get("icon"))
            .and_then(|x| x.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                if is_projects_schema {
                    Some(format!("{DEFAULT_HORIZON_ICONS_BASE}/{id}.png"))
                } else {
                    Some(format!("{mirror_base}/pages/icons/{id}.png"))
                }
            });

        out.push(HorizonRemoteMod {
            id: id.clone(),
            name: item
                .get("name")
                .and_then(|x| x.as_str())
                .unwrap_or(&id)
                .to_string(),
            version: latest_ver
                .and_then(|lv| lv.get("version"))
                .or_else(|| item.get("version"))
                .and_then(|x| x.as_str())
                .unwrap_or("1.0")
                .to_string(),
            description,
            kind,
            runtime,
            requires_sdk,
            author,
            categories,
            tags,
            file_name,
            size_bytes,
            game_version: latest_ver
                .and_then(|lv| lv.get("game"))
                .or_else(|| item.get("game"))
                .and_then(|x| x.as_str())
                .unwrap_or("26.3")
                .to_string(),
            published: latest_ver
                .and_then(|lv| lv.get("published"))
                .or_else(|| item.get("published"))
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string(),
            download_url,
            icon_url,
        });
    }

    // Sort runnable mods (non-SDK) first, then alphabetically
    out.sort_by(|a, b| {
        a.requires_sdk
            .cmp(&b.requires_sdk)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    out
}

fn horizon_index_cache(
) -> &'static tokio::sync::Mutex<Option<(Instant, String, Vec<HorizonRemoteMod>)>> {
    static CACHE: OnceLock<tokio::sync::Mutex<Option<(Instant, String, Vec<HorizonRemoteMod>)>>> =
        OnceLock::new();
    CACHE.get_or_init(|| tokio::sync::Mutex::new(None))
}

pub async fn fetch_horizon_mod_index(client: &Client) -> Result<Vec<HorizonRemoteMod>, String> {
    let candidates: Vec<String> = match std::env::var("HORIZON_MOD_INDEX") {
        Ok(env_url) if !env_url.trim().is_empty() => {
            let trimmed = env_url.trim().to_string();
            if trimmed == DEFAULT_HORIZON_MOD_INDEX {
                vec![trimmed]
            } else {
                vec![trimmed, DEFAULT_HORIZON_MOD_INDEX.to_string()]
            }
        }
        _ => vec![
            DEFAULT_HORIZON_MOD_INDEX.to_string(),
            FALLBACK_HORIZON_MOD_INDEX.to_string(),
        ],
    };

    let primary_key = candidates.first().cloned().unwrap_or_default();
    {
        let guard = horizon_index_cache().lock().await;
        if let Some((fetched_at, cached_url, mods)) = guard.as_ref() {
            if cached_url == &primary_key && fetched_at.elapsed() < Duration::from_secs(300) {
                return Ok(mods.clone());
            }
        }
    }

    let mut last_err = String::from("Каталог Horizon недоступен");
    for index_url in &candidates {
        let resp = match client
            .get(index_url)
            .timeout(std::time::Duration::from_secs(12))
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("Не удалось загрузить каталог Horizon: {e}");
                continue;
            }
        };
        if !resp.status().is_success() {
            last_err = format!("Каталог Horizon вернул HTTP {}", resp.status());
            continue;
        }
        let v: serde_json::Value = match resp.json().await {
            Ok(v) => v,
            Err(e) => {
                last_err = format!("Ошибка разбора индекса модов Horizon: {e}");
                continue;
            }
        };
        let parsed = parse_horizon_index_json(&v);
        if parsed.is_empty() {
            last_err = "Каталог Horizon вернул пустой список модов".to_string();
            continue;
        }
        let mut guard = horizon_index_cache().lock().await;
        *guard = Some((Instant::now(), primary_key, parsed.clone()));
        return Ok(parsed);
    }

    Err(last_err)
}

pub async fn get_horizon_mods_state(
    client: &Client,
    inst_dir: &Path,
) -> HorizonModsState {
    let extras = load_horizon_extras(inst_dir);
    let hmods = scan_horizon_hmods(inst_dir);

    let (registry_online, registry_note, remote_mods) = match fetch_horizon_mod_index(client).await {
        Ok(mods) => {
            let runnable_cnt = mods.iter().filter(|m| !m.requires_sdk).count();
            let note = format!(
                "Подключён каталог playhorizon.dev: {} модов ({runnable_cnt} готовы сразу без SDK).",
                mods.len()
            );
            (true, note, mods)
        }
        Err(err) => (
            false,
            format!("Не удалось подключиться к каталогу Horizon: {err}"),
            Vec::new(),
        ),
    };

    HorizonModsState {
        extras,
        hmods,
        registry_online,
        registry_note,
        remote_mods,
    }
}

fn target_folder_for_horizon_mod(kind: Option<&str>, file_name: &str) -> &'static str {
    let k = kind.unwrap_or("").to_lowercase();
    let lower = file_name.to_lowercase();
    if k == "shader" || k == "shaderpack" || lower.ends_with(".hshader") {
        "shaderpacks"
    } else if k == "resourcepack" {
        "resourcepacks"
    } else if k == "datapack" {
        "datapacks"
    } else {
        "horizon-mods"
    }
}

pub async fn install_remote_hmod(
    client: &Client,
    inst_dir: &Path,
    mod_id: &str,
    url: &str,
    kind: Option<&str>,
    explicit_file_name: Option<&str>,
) -> Result<(), String> {
    let bytes = client
        .get(url)
        .timeout(std::time::Duration::from_secs(45))
        .send()
        .await
        .map_err(|e| format!("Ошибка скачивания мода: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Сервер модов вернул ошибку: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("Ошибка чтения файла мода: {e}"))?;

    let derived_from_url = url
        .split('?')
        .next()
        .and_then(|s| s.rsplit('/').next())
        .filter(|s| !s.is_empty());

    let raw_name = explicit_file_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(derived_from_url)
        .map(str::to_string)
        .unwrap_or_else(|| format!("{}.hmod", sanitize_slug(mod_id)));

    let file_name = Path::new(&raw_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&raw_name)
        .to_string();

    let folder = target_folder_for_horizon_mod(kind, &file_name);
    let target_dir = inst_dir.join(folder);
    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|e| e.to_string())?;

    if folder == "horizon-mods" {
        // Remove previous copies of the same mod id before saving new file
        for existing in scan_horizon_hmods(inst_dir) {
            if existing.folder == "horizon-mods"
                && existing.id == mod_id
                && existing.file_name != file_name
            {
                let _ = std::fs::remove_file(target_dir.join(&existing.file_name));
            }
        }
    }

    let dst = target_dir.join(&file_name);
    tokio::fs::write(&dst, &bytes)
        .await
        .map_err(|e| e.to_string())?;

    if folder == "horizon-mods" {
        let actual_id = parse_hmod_zip_manifest(&dst)
            .map(|m| m.0)
            .unwrap_or_else(|| mod_id.to_string());
        toggle_horizon_hmod(inst_dir, &actual_id, true)?;
    }
    Ok(())
}

/// Ensures WASM mods that Horizon 26.3 moved from horizon-extras (`zoom`, `fps_overlay`, `keystrokes`)
/// are downloaded and enabled in `horizon-mods.txt` when their Extras toggle is ON.
pub async fn sync_migrated_horizon_mods(
    client: &Client,
    inst_dir: &Path,
    extras: &HorizonExtrasSettings,
    tx: Option<&Sender<LaunchProgress>>,
) {
    let wanted = [
        ("zoom", extras.zoom),
        ("fps_overlay", extras.fps),
        ("keystrokes", extras.keystrokes),
    ];

    let existing = scan_horizon_hmods(inst_dir);
    let mut missing_needed = false;

    for (id, enabled) in wanted {
        let installed = existing
            .iter()
            .find(|m| m.folder == "horizon-mods" && m.id == id);
        if let Some(item) = installed {
            if item.enabled != enabled {
                let _ = toggle_horizon_hmod(inst_dir, id, enabled);
            }
        } else if enabled {
            missing_needed = true;
        }
    }

    if !missing_needed {
        return;
    }

    let Ok(remote) = fetch_horizon_mod_index(client).await else {
        return;
    };

    for (id, enabled) in wanted {
        if !enabled {
            continue;
        }
        let already = existing
            .iter()
            .any(|m| m.folder == "horizon-mods" && m.id == id);
        if already {
            continue;
        }
        if let Some(rm) = remote.iter().find(|m| m.id == id) {
            if let Some(t) = tx {
                let _ = t.send(LaunchProgress::Log(format!(
                    "[Horizon] Установка встроенного модуля {} ({})...",
                    rm.name, rm.file_name
                )));
            }
            let _ = install_remote_hmod(
                client,
                inst_dir,
                &rm.id,
                &rm.download_url,
                Some(&rm.kind),
                Some(&rm.file_name),
            )
            .await;
        }
    }
}

/// Ensures Horizon's graphics config does not stall winit redraws between world transitions.
pub fn ensure_horizon_graphics_responsive(inst_dir: &Path) {
    let path = inst_dir.join("horizon-graphics.txt");
    let Ok(txt) = std::fs::read_to_string(&path) else {
        return;
    };
    let mut changed = false;
    let mut lines: Vec<String> = Vec::new();
    for line in txt.lines() {
        let trimmed = line.trim();
        if trimmed == "framePacing:efficient" {
            lines.push("framePacing:precise".to_string());
            changed = true;
        } else if trimmed == "gpuCulling:false" {
            lines.push("gpuCulling:true".to_string());
            changed = true;
        } else {
            lines.push(line.to_string());
        }
    }
    if changed {
        let mut out = lines.join("\n");
        if txt.ends_with('\n') {
            out.push('\n');
        }
        let _ = std::fs::write(&path, out);
    }
}

/// Removes stale duplicate `.horizon-cache/mod-content/<old-hash>` directories and
/// obsolete `behaviours-v2.bin` when `behaviours-v3.bin` exists, reducing disk/AV overhead
/// without touching active caches, saves, mods, or settings.
pub fn prune_stale_horizon_cache(inst_dir: &Path) {
    let cache_dir = inst_dir.join(".horizon-cache");
    if !cache_dir.is_dir() {
        return;
    }
    if cache_dir.join("behaviours-v3.bin").is_file() {
        let old_v2 = cache_dir.join("behaviours-v2.bin");
        if old_v2.is_file() {
            let _ = std::fs::remove_file(old_v2);
        }
    }

    let mod_content = cache_dir.join("mod-content");
    let Ok(rd) = std::fs::read_dir(&mod_content) else {
        return;
    };
    let mut dirs: Vec<(PathBuf, std::time::SystemTime)> = Vec::new();
    for ent in rd.flatten() {
        let Ok(ft) = ent.file_type() else {
            continue;
        };
        if !ft.is_dir() || ft.is_symlink() {
            continue;
        }
        let p = ent.path();
        let used_marker = mod_content.join(format!("{}.used", ent.file_name().to_string_lossy()));
        let mtime = std::fs::metadata(&used_marker)
            .or_else(|_| ent.metadata())
            .and_then(|m| m.modified())
            .unwrap_or(UNIX_EPOCH);
        dirs.push((p, mtime));
    }
    if dirs.len() <= 1 {
        return;
    }
    dirs.sort_by(|a, b| b.1.cmp(&a.1));
    for (stale_dir, _) in dirs.into_iter().skip(1) {
        if let Some(name) = stale_dir.file_name().and_then(|s| s.to_str()) {
            let _ = std::fs::remove_file(mod_content.join(format!("{name}.lock")));
            let _ = std::fs::remove_file(mod_content.join(format!("{name}.used")));
        }
        let _ = std::fs::remove_dir_all(&stale_dir);
    }
}

/// Pre-warms OS filesystem page cache for Horizon's prepared data & item/registry files
/// so `load-items` and `world-rest-loader` do not stall on cold disk I/O during
/// `waiting for world resources`.
pub fn prewarm_horizon_resources_cache(inst_dir: &Path, res_path: &Path) {
    let mut files: Vec<PathBuf> = Vec::new();

    // Priority 1: Prepared Horizon data files (~215 MB total: horizon-data.bin,
    // gameplay-facts.json, facts.json, *.nbt, items.json, registries.json, worldgen/*.json).
    // Must be warmed BEFORE .horizon-cache/mod-content or wasm so they are never crowded out.
    if let Ok(rd) = std::fs::read_dir(res_path) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| {
                        e.eq_ignore_ascii_case("bin")
                            || e.eq_ignore_ascii_case("nbt")
                            || e.eq_ignore_ascii_case("json")
                    })
            {
                files.push(p);
            }
        }
    }

    for sub in ["worldgen", "biome-parameters"] {
        if let Ok(rd) = std::fs::read_dir(res_path.join(sub)) {
            for ent in rd.flatten() {
                let p = ent.path();
                if p.is_file()
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("json"))
                {
                    files.push(p);
                }
            }
        }
    }

    // Priority 2: Compact Horizon runtime caches + active packs/mods.
    let cache_dir = inst_dir.join(".horizon-cache");
    if let Ok(rd) = std::fs::read_dir(&cache_dir) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_file() {
                files.push(p);
            }
        }
    }
    if let Ok(rd) = std::fs::read_dir(cache_dir.join("resourcepacks")) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_file() {
                files.push(p);
            }
        }
    }
    if let Ok(rd) = std::fs::read_dir(inst_dir.join("resourcepacks")) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("zip"))
            {
                files.push(p);
            }
        }
    }
    if let Ok(rd) = std::fs::read_dir(inst_dir.join("horizon-mods")) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_file() {
                files.push(p);
            }
        }
    }

    // Priority 3: Item definitions & models.
    for sub in ["assets/minecraft/items", "assets/minecraft/models/item"] {
        if let Ok(rd) = std::fs::read_dir(res_path.join(sub)) {
            for ent in rd.flatten() {
                let p = ent.path();
                if p.is_file() {
                    files.push(p);
                }
            }
        }
    }
    if files.is_empty() {
        return;
    }

    let next_idx = std::sync::atomic::AtomicUsize::new(0);
    let total_bytes = std::sync::atomic::AtomicUsize::new(0);
    let deadline = Instant::now() + Duration::from_millis(2500);
    const MAX_BYTES: usize = 300 * 1024 * 1024;
    let max_workers = std::thread::available_parallelism()
        .map(|n| n.get().clamp(2, 6))
        .unwrap_or(4);
    let worker_count = files.len().min(max_workers);

    std::thread::scope(|s| {
        for _ in 0..worker_count {
            s.spawn(|| {
                let mut buf = vec![0u8; 256 * 1024];
                loop {
                    if Instant::now() >= deadline
                        || total_bytes.load(Ordering::Relaxed) >= MAX_BYTES
                    {
                        break;
                    }
                    let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                    let Some(path) = files.get(idx) else {
                        break;
                    };
                    let Ok(mut f) = std::fs::File::open(path) else {
                        continue;
                    };
                    while let Ok(n) = f.read(&mut buf) {
                        if n == 0 {
                            break;
                        }
                        if total_bytes.fetch_add(n, Ordering::Relaxed) + n >= MAX_BYTES
                            || Instant::now() >= deadline
                        {
                            break;
                        }
                    }
                }
            });
        }
    });
}

/// Launches Horizon (Rust Minecraft) cleanly inside `instance` working folder with prepared resources.
fn build_horizon_client_args(res_path: &Path, instance: &Instance, account: &Account) -> Vec<String> {
    let mut args = vec![
        "--resources".to_string(),
        res_path.to_string_lossy().to_string(),
        "--name".to_string(),
        account.username.clone(),
        "--render-distance".to_string(),
        instance
            .horizon_render_distance
            .unwrap_or(12)
            .clamp(2, 64)
            .to_string(),
    ];

    if let (Some(w), Some(h)) = (instance.window_width, instance.window_height) {
        args.push("--width".to_string());
        args.push(w.to_string());
        args.push("--height".to_string());
        args.push(h.to_string());
    }
    if instance.horizon_creative {
        args.push("--creative".to_string());
    }
    if let Some(ref world) = instance.horizon_world {
        if !world.trim().is_empty() {
            args.push("--world".to_string());
            args.push(world.trim().to_string());
        }
    }
    if let Some(ref server) = instance.auto_server {
        if !server.trim().is_empty() {
            args.push("--server".to_string());
            args.push(server.trim().to_string());
        }
    }
    args
}

fn reset_horizon_fullscreen_after_hang(inst_dir: &Path) -> bool {
    let path = inst_dir.join("options.txt");
    let Ok(txt) = std::fs::read_to_string(&path) else {
        return false;
    };
    let mut changed = false;
    let mut lines: Vec<String> = Vec::new();
    for line in txt.lines() {
        if line.trim() == "fullscreen:true" {
            lines.push("fullscreen:false".to_string());
            changed = true;
        } else {
            lines.push(line.to_string());
        }
    }
    if changed {
        let mut out = lines.join("\n");
        if txt.ends_with('\n') || !out.ends_with('\n') {
            out.push('\n');
        }
        let _ = std::fs::write(&path, out);
    }
    changed
}

const HORIZON_WIN_APP_HANG_EXIT_CODE: i32 = -805306369;
const MAX_HORIZON_STARTUP_ATTEMPTS: usize = 3;

fn should_auto_retry_horizon_startup(
    attempt: usize,
    max_attempts: usize,
    reached_first_frame: bool,
    stalled_in_startup: bool,
    exit_code: Option<i32>,
) -> bool {
    attempt < max_attempts
        && !reached_first_frame
        && (stalled_in_startup || exit_code == Some(HORIZON_WIN_APP_HANG_EXIT_CODE))
}

fn observe_horizon_startup_line(
    line: &str,
    waiting_since: &Mutex<Option<Instant>>,
    last_output_at: &Mutex<Instant>,
) {
    if line.trim().is_empty() {
        return;
    }
    let now = Instant::now();
    if let Ok(mut g) = last_output_at.lock() {
        *g = now;
    }
    if line.to_lowercase().contains("waiting for world resources") {
        if let Ok(mut g) = waiting_since.lock() {
            if g.is_none() {
                *g = Some(now);
            }
        }
    }
}

fn emit_horizon_stage(t: &Sender<LaunchProgress>, line: &str, ready: &AtomicBool) {
    let lower = line.to_lowercase();
    if lower.contains("wasm mods loaded") {
        let _ = t.send(LaunchProgress::Stage(
            "Загрузка WASM-модов Horizon...".to_string(),
        ));
    } else if lower.contains("load pack tables")
        || lower.contains("load items")
        || lower.contains("waiting for world resources")
    {
        let _ = t.send(LaunchProgress::Stage(
            "Загрузка игровых ресурсов Horizon...".to_string(),
        ));
    } else if lower.contains("world renderer ready") {
        let _ = t.send(LaunchProgress::Stage(
            "Рендерер готов, загрузка ресурсов мира...".to_string(),
        ));
    } else if lower.contains("horizon renderer:") {
        let _ = t.send(LaunchProgress::Stage(
            "Инициализация Vulkan / GPU рендера...".to_string(),
        ));
    } else if lower.contains("horizon: first frame") || lower.contains("world resources joined") {
        ready.store(true, Ordering::Relaxed);
        let _ = t.send(LaunchProgress::Stage("Horizon Rust запущен!".to_string()));
    }
}

pub async fn launch_horizon_instance(
    client: &Client,
    data_dir: PathBuf,
    instance: Instance,
    account: Account,
    tx: Sender<LaunchProgress>,
) -> Result<(), String> {
    let send = |p: LaunchProgress| {
        let _ = tx.send(p);
    };

    let channel = instance.horizon_channel.as_deref().unwrap_or("local");
    let mut horizon_root = match resolve_horizon_root(&data_dir, Some(channel)) {
        Some(r) => r,
        None => {
            if channel == "nightly" || channel == "v0.2.97" {
                let url = horizon_download_urls(channel, None)
                    .into_iter()
                    .next()
                    .unwrap_or_else(|| {
                        format!(
                            "https://github.com/horizon-rust/horizon/releases/download/{channel}/horizon-windows-x64.zip"
                        )
                    });
                download_and_prepare_horizon(client, &data_dir, channel, &url, Some(&tx)).await?
            } else {
                return Err(
                    "Horizon (Rust) не найден. Откройте «Сборки → Скачать Horizon» или выберите канал Nightly / v0.2.97.".to_string()
                );
            }
        }
    };

    let inst_dir = instance_dir(&data_dir, &instance);
    tokio::fs::create_dir_all(&inst_dir)
        .await
        .map_err(|e| e.to_string())?;
    tokio::fs::create_dir_all(inst_dir.join("horizon-mods"))
        .await
        .map_err(|e| e.to_string())?;

    // Seed default config/extras from Horizon root if first launch
    for fname in ["options.txt", "horizon-extras.txt", "horizon-graphics.txt"] {
        let dst = inst_dir.join(fname);
        let src = horizon_root.join(fname);
        if !dst.exists() && src.is_file() {
            let _ = std::fs::copy(&src, &dst);
        }
    }
    ensure_horizon_graphics_responsive(&inst_dir);

    let extras = load_horizon_extras(&inst_dir);
    let existing_hmods = scan_horizon_hmods(&inst_dir);
    let wants_wasm_v2 = extras.zoom
        || extras.fps
        || extras.keystrokes
        || existing_hmods
            .iter()
            .any(|m| m.folder == "horizon-mods" && m.enabled && m.kind == "WASM");

    if !horizon_supports_wasm_v2(&horizon_root) && wants_wasm_v2 {
        if let Some(nightly_root) = resolve_horizon_root(&data_dir, Some("nightly")) {
            if horizon_supports_wasm_v2(&nightly_root) {
                horizon_root = nightly_root;
                send(LaunchProgress::Log(
                    "[Horizon] Используется установленный Horizon Nightly для совместимости с WASM-модами (Zoom / FPS / .hmod)."
                        .to_string(),
                ));
            }
        }
    }

    let supports_wasm_v2 = horizon_supports_wasm_v2(&horizon_root);
    if !supports_wasm_v2 {
        let mut hmap = load_enabled_hmods_map(&inst_dir);
        let mut adjusted = false;
        for m in &existing_hmods {
            if m.folder == "horizon-mods" && m.kind == "WASM" && *hmap.get(&m.id).unwrap_or(&false)
            {
                hmap.insert(m.id.clone(), false);
                adjusted = true;
            }
        }
        if adjusted {
            let _ = save_enabled_hmods_map(&inst_dir, &hmap);
            send(LaunchProgress::Log(
                "[Horizon] Встроенная сборка v0.2.97 не поддерживает WASM v2 .hmod — они временно отключены во избежание зависания; работают встроенные Extras."
                    .to_string(),
            ));
        }
    }

    let client_exe = horizon_root.join("horizon-client.exe");
    if !client_exe.is_file() {
        return Err(format!("Не найден исполняемый файл {}", client_exe.display()));
    }

    // Verify own prepared resources cleanly so mismatched or partial builds re-run horizon-prepare
    let mc_ver = &instance.mc_version;
    let res_path = {
        let own = horizon_root
            .join(".local")
            .join("horizon-client")
            .join(mc_ver);
        let has_prep_tool = horizon_root.join("horizon-prepare.exe").is_file();
        let own_chk = horizon_root.clone();
        let ver_chk = mc_ver.clone();
        let own_valid = tokio::task::spawn_blocking(move || {
            check_prepared_resources_valid(&own_chk, &ver_chk)
        })
        .await
        .unwrap_or(false);

        if own_valid {
            own
        } else if has_prep_tool {
            prepare_horizon_resources_if_needed(
                client,
                &data_dir,
                &horizon_root,
                mc_ver,
                Some(&tx),
            )
            .await?;
            own
        } else if let Some(other) = find_any_prepared_resources(&data_dir, mc_ver) {
            other
        } else {
            return Err("Не найдены подготовленные ресурсы Horizon.".to_string());
        }
    };

    send(LaunchProgress::Stage(
        "Подготовка и прогрев ресурсов Horizon...".to_string(),
    ));
    let prewarm_inst = inst_dir.clone();
    let prewarm_res = res_path.clone();
    let prewarm_task = tokio::task::spawn_blocking(move || {
        prune_stale_horizon_cache(&prewarm_inst);
        prewarm_horizon_resources_cache(&prewarm_inst, &prewarm_res);
    });
    let prep_task = async {
        if supports_wasm_v2 {
            // Ensure migrated WASM mods (zoom, fps_overlay, keystrokes) are installed & enabled per horizon-extras
            sync_migrated_horizon_mods(client, &inst_dir, &extras, Some(&tx)).await;
        }

        // Write player name & apply custom/remote skin into Horizon's prepared player textures + pack
        crate::skins::prepare_skin_for_launch(
            client,
            &data_dir,
            &inst_dir,
            &account,
            mc_ver,
            true,
            Some(&res_path),
            Some(&tx),
        )
        .await;

        if let Err(err) = crate::splash::apply_skyline_splash_to_instance(
            &inst_dir,
            mc_ver,
            true,
            Some(&res_path),
        ) {
            send(LaunchProgress::Log(format!(
                "[Оформление] Предупреждение: не удалось применить заставку Skyline: {err}"
            )));
        } else {
            send(LaunchProgress::Log(
                "[Оформление] Применена кастомная заставка загрузки Skyline Launcher.".to_string(),
            ));
        }
    };
    let (prewarm_res_join, _) = tokio::join!(prewarm_task, prep_task);
    let _ = prewarm_res_join;

    send(LaunchProgress::Stage(
        "Запуск Horizon (Minecraft на Rust)...".to_string(),
    ));
    send(LaunchProgress::Log(format!(
        "[Horizon] Движок: {} | Ресурсы: {} | Игрок: {}",
        client_exe.display(),
        res_path.display(),
        account.username
    )));

    let args = build_horizon_client_args(&res_path, &instance, &account);
    let started_sent = Arc::new(AtomicBool::new(false));

    for attempt in 1..=MAX_HORIZON_STARTUP_ATTEMPTS {
        let client_exe_run = client_exe.clone();
        let inst_clone = inst_dir.clone();
        let tx_clone = tx.clone();
        let args_run = args.clone();
        let started_flag = started_sent.clone();

        let skin_model = account
            .skin_variant
            .as_deref()
            .map(crate::skins::normalize_skin_variant)
            .unwrap_or("classic")
            .to_string();

        let (status, tail, reached_first_frame, stalled_in_startup) =
            tokio::task::spawn_blocking(
                move || -> Result<(std::process::ExitStatus, String, bool, bool), String> {
                    let mut cmd = std::process::Command::new(&client_exe_run);
                    cmd.current_dir(&inst_clone)
                        .env("HORIZON_MOD_INDEX", DEFAULT_HORIZON_MOD_INDEX)
                        .args(&args_run)
                        .stdin(Stdio::null())
                        .stdout(Stdio::piped())
                        .stderr(Stdio::piped());

                    let local_skin = inst_clone.join("skin.png");
                    if local_skin.is_file() {
                        cmd.env("HORIZON_OFFLINE_SKIN", &local_skin)
                            .env("HORIZON_OFFLINE_SKIN_MODEL", &skin_model);
                    }

                    #[cfg(target_os = "windows")]
                    cmd.creation_flags(CREATE_NO_WINDOW | ABOVE_NORMAL_PRIORITY_CLASS);

                    let mut child = cmd
                        .spawn()
                        .map_err(|e| format!("Не удалось запустить horizon-client.exe: {e}"))?;
                    let spawn_started = Instant::now();
                    let reached_first_frame_flag = Arc::new(AtomicBool::new(false));
                    let recent_lines = Arc::new(Mutex::new(Vec::<String>::new()));
                    let waiting_since = Arc::new(Mutex::new(None::<Instant>));
                    let last_output_at = Arc::new(Mutex::new(spawn_started));

                    let out_h = child.stdout.take().map(|out| {
                        let t = tx_clone.clone();
                        let rec = recent_lines.clone();
                        let rdy = reached_first_frame_flag.clone();
                        let wait_ref = waiting_since.clone();
                        let out_ref = last_output_at.clone();
                        let st_ref = started_flag.clone();
                        std::thread::spawn(move || {
                            for line in std::io::BufReader::new(out).lines().map_while(Result::ok) {
                                observe_horizon_startup_line(&line, &wait_ref, &out_ref);
                                emit_horizon_stage(&t, &line, &rdy);
                                if rdy.load(Ordering::Relaxed)
                                    && !st_ref.swap(true, Ordering::SeqCst)
                                {
                                    let _ = t.send(LaunchProgress::Started);
                                }
                                let _ = t.send(LaunchProgress::Log(line.clone()));
                                if !line.trim().is_empty() {
                                    if let Ok(mut g) = rec.lock() {
                                        g.push(line);
                                        if g.len() > 8 {
                                            g.remove(0);
                                        }
                                    }
                                }
                            }
                        })
                    });
                    let err_h = child.stderr.take().map(|err| {
                        let t = tx_clone.clone();
                        let rec = recent_lines.clone();
                        let rdy = reached_first_frame_flag.clone();
                        let wait_ref = waiting_since.clone();
                        let out_ref = last_output_at.clone();
                        let st_ref = started_flag.clone();
                        std::thread::spawn(move || {
                            for line in std::io::BufReader::new(err).lines().map_while(Result::ok) {
                                observe_horizon_startup_line(&line, &wait_ref, &out_ref);
                                emit_horizon_stage(&t, &line, &rdy);
                                if rdy.load(Ordering::Relaxed)
                                    && !st_ref.swap(true, Ordering::SeqCst)
                                {
                                    let _ = t.send(LaunchProgress::Started);
                                }
                                let _ = t.send(LaunchProgress::Log(format!("[STDERR] {line}")));
                                if !line.trim().is_empty() {
                                    if let Ok(mut g) = rec.lock() {
                                        g.push(line);
                                        if g.len() > 8 {
                                            g.remove(0);
                                        }
                                    }
                                }
                            }
                        })
                    });

                    let mut stalled_in_startup = false;
                    let st = loop {
                        match child.try_wait() {
                            Ok(Some(status)) => break status,
                            Ok(None) => {
                                if !reached_first_frame_flag.load(Ordering::Relaxed) {
                                    let wait_opt = waiting_since.lock().ok().and_then(|g| *g);
                                    let last_out = last_output_at
                                        .lock()
                                        .map(|g| *g)
                                        .unwrap_or(spawn_started);

                                    let waiting_stalled = wait_opt.is_some_and(|w| {
                                        w.elapsed() >= Duration::from_secs(15)
                                            && last_out.elapsed() >= Duration::from_secs(12)
                                    });
                                    let pre_frame_stalled = spawn_started.elapsed()
                                        >= Duration::from_secs(25)
                                        && last_out.elapsed() >= Duration::from_secs(15);

                                    if waiting_stalled || pre_frame_stalled {
                                        stalled_in_startup = true;
                                        let _ = child.kill();
                                        break child.wait().map_err(|e| {
                                            format!("Ошибка завершения зависшего процесса Horizon: {e}")
                                        })?;
                                    }

                                    // Fallback for older Horizon builds (v0.2.97) that do not log
                                    // "waiting for world resources" or "horizon: first frame".
                                    if wait_opt.is_none()
                                        && spawn_started.elapsed() >= Duration::from_secs(6)
                                        && !started_flag.swap(true, Ordering::SeqCst)
                                    {
                                        let _ = tx_clone.send(LaunchProgress::Started);
                                    }
                                }
                                std::thread::sleep(Duration::from_millis(100));
                            }
                            Err(e) => return Err(format!("Ошибка процесса Horizon: {e}")),
                        }
                    };

                    if let Some(h) = out_h {
                        let _ = h.join();
                    }
                    if let Some(h) = err_h {
                        let _ = h.join();
                    }
                    let reached = reached_first_frame_flag.load(Ordering::Relaxed);
                    let tail = recent_lines
                        .lock()
                        .map(|g| g.join(" | "))
                        .unwrap_or_default();
                    Ok((st, tail, reached, stalled_in_startup))
                },
            )
            .await
            .map_err(|e| format!("Ошибка задачи Horizon: {e}"))??;

        if status.success() {
            return Ok(());
        }

        if should_auto_retry_horizon_startup(
            attempt,
            MAX_HORIZON_STARTUP_ATTEMPTS,
            reached_first_frame,
            stalled_in_startup,
            status.code(),
        ) {
            reset_horizon_fullscreen_after_hang(&inst_dir);
            if attempt == 2 {
                let rp_cache = inst_dir.join(".horizon-cache").join("resourcepacks");
                if rp_cache.exists() {
                    let _ = std::fs::remove_dir_all(&rp_cache);
                }
            }
            send(LaunchProgress::Log(format!(
                "[Horizon] Повторная инициализация после зависания загрузки ресурсов (попытка {attempt}/{MAX_HORIZON_STARTUP_ATTEMPTS})..."
            )));
            send(LaunchProgress::Stage(format!(
                "Повторный запуск Horizon ({}/{MAX_HORIZON_STARTUP_ATTEMPTS})...",
                attempt + 1
            )));
            let prewarm_inst = inst_dir.clone();
            let prewarm_res = res_path.clone();
            let _ = tokio::task::spawn_blocking(move || {
                prewarm_horizon_resources_cache(&prewarm_inst, &prewarm_res);
            })
            .await;
            tokio::time::sleep(Duration::from_millis(400)).await;
            continue;
        }

        if status.code() == Some(HORIZON_WIN_APP_HANG_EXIT_CODE) && !reached_first_frame {
            let reset_fs = reset_horizon_fullscreen_after_hang(&inst_dir);
            let extra = if reset_fs {
                "Полноэкранный режим сброшен в оконный для безопасного старта"
            } else {
                "Кэш ресурсов уже частично прогрет"
            };
            return Err(format!(
                "Windows закрыла окно Horizon из-за долгой первичной сборки кэша ресурсов (-805306369); {extra} — нажмите «Играть» ещё раз. Детали: {tail}"
            ));
        } else if tail.is_empty() {
            return Err(format!("Horizon завершился с кодом {:?}", status.code()));
        } else {
            return Err(format!(
                "Horizon завершился с кодом {:?}: {tail}",
                status.code()
            ));
        }
    }

    Ok(())
}

#[allow(dead_code)]
fn _verify_sha1(path: &Path, expected: &str) -> bool {
    let Ok(bytes) = std::fs::read(path) else {
        return false;
    };
    let mut h = Sha1::new();
    h.update(&bytes);
    hex::encode(h.finalize()) == expected
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn horizon_download_urls_prefers_github_releases_over_retired_dl_host() {
        let urls = horizon_download_urls(
            "nightly",
            Some("https://dl.playhorizon.dev/nightly/horizon-windows-x64.zip"),
        );
        assert_eq!(
            urls[0],
            "https://github.com/horizon-rust/horizon/releases/download/nightly/horizon-windows-x64.zip"
        );
        assert_eq!(
            urls[1],
            "https://dl.playhorizon.dev/nightly/horizon-windows-x64.zip"
        );

        let tagged = horizon_download_urls("v0.2.97", None);
        assert_eq!(
            tagged[0],
            "https://github.com/horizon-rust/horizon/releases/download/v0.2.97/horizon-windows-x64.zip"
        );
    }

    #[test]
    fn detects_wasm_v2_support_via_std_module() {
        let tmp = std::env::temp_dir().join(format!("skyline-wasm2-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp).unwrap();
        assert!(!horizon_supports_wasm_v2(&tmp));
        std::fs::write(tmp.join("horizon-wasm-std.wasm"), b"wasm").unwrap();
        assert!(horizon_supports_wasm_v2(&tmp));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn toggles_and_removes_horizon_shaderpacks_and_resourcepacks() {
        let tmp = std::env::temp_dir().join(format!("skyline-hpacks-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(tmp.join("shaderpacks")).unwrap();
        std::fs::create_dir_all(tmp.join("resourcepacks")).unwrap();
        std::fs::write(tmp.join("horizon-graphics.txt"), "presentMode:auto\npickedShaderPack:\n").unwrap();
        std::fs::write(tmp.join("shaderpacks").join("daybreak.hshader"), b"shader").unwrap();
        std::fs::write(tmp.join("resourcepacks").join("skyline-branding.zip"), b"skip").unwrap();
        std::fs::write(tmp.join("resourcepacks").join("faithful.zip"), b"pack").unwrap();

        let initial = scan_horizon_hmods(&tmp);
        assert_eq!(initial.len(), 2);
        assert!(!initial.iter().any(|m| m.file_name == "skyline-branding.zip"));

        toggle_horizon_hmod(&tmp, "shaderpacks:daybreak", false).unwrap();
        assert!(tmp.join("shaderpacks").join("daybreak.hshader.disabled").is_file());
        let after_off = scan_horizon_hmods(&tmp);
        assert!(!after_off.iter().find(|m| m.id == "shaderpacks:daybreak").unwrap().enabled);

        toggle_horizon_hmod(&tmp, "shaderpacks:daybreak", true).unwrap();
        assert!(tmp.join("shaderpacks").join("daybreak.hshader").is_file());
        let gfx = std::fs::read_to_string(tmp.join("horizon-graphics.txt")).unwrap();
        assert!(gfx.contains("pickedShaderPack:daybreak.hshader"));

        remove_horizon_hmod(&tmp, "daybreak.hshader", "shaderpacks:daybreak").unwrap();
        assert!(!tmp.join("shaderpacks").join("daybreak.hshader").exists());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn fixes_efficient_frame_pacing_without_touching_other_keys() {
        let tmp = std::env::temp_dir().join(format!("skyline-hg-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp).unwrap();
        let path = tmp.join("horizon-graphics.txt");
        std::fs::write(
            &path,
            "presentMode:auto\nframePacing:efficient\ngpuCulling:false\ntargetFps:60\n",
        )
        .unwrap();
        ensure_horizon_graphics_responsive(&tmp);
        let updated = std::fs::read_to_string(&path).unwrap();
        assert_eq!(
            updated,
            "presentMode:auto\nframePacing:precise\ngpuCulling:true\ntargetFps:60\n"
        );

        let off_tmp = std::env::temp_dir().join(format!("skyline-hgoff-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&off_tmp).unwrap();
        let off_path = off_tmp.join("horizon-graphics.txt");
        std::fs::write(&off_path, "presentMode:auto\nframePacing:off\ntargetFps:60\n").unwrap();
        ensure_horizon_graphics_responsive(&off_tmp);
        assert_eq!(
            std::fs::read_to_string(&off_path).unwrap(),
            "presentMode:auto\nframePacing:off\ntargetFps:60\n"
        );

        let _ = std::fs::remove_dir_all(&tmp);
        let _ = std::fs::remove_dir_all(&off_tmp);
    }

    #[test]
    fn extras_roundtrip_preserves_settings() {
        let tmp = std::env::temp_dir().join(format!("skyline-hx-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp).unwrap();
        let mut s = HorizonExtrasSettings::default();
        s.fullbright = true;
        s.minimap = true;
        s.minimap_shape = "round".to_string();
        s.zoom_level = 8;
        save_horizon_extras(&tmp, &s).unwrap();
        let loaded = load_horizon_extras(&tmp);
        assert!(loaded.fullbright);
        assert!(loaded.minimap);
        assert_eq!(loaded.minimap_shape, "round");
        assert_eq!(loaded.zoom_level, 8);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn parses_new_horizon_projects_index_schema() {
        let sample = serde_json::json!({
            "schema": 1,
            "generated": "2026-12-11T16:31:25Z",
            "projects": [
                {
                    "id": "zoom",
                    "kind": "mod",
                    "name": "Zoom",
                    "summary": "Hold a key to zoom in",
                    "authors": ["Horizon"],
                    "icon": "https://horizon-rust.github.io/horizon-mods/icons/zoom.png?v=466b2a902e43",
                    "versions": [
                        {
                            "version": "3.0.3",
                            "published": "2026-11-19",
                            "api": "0.2",
                            "game": "26.3",
                            "file": {
                                "name": "zoom-3.0.3.hmod",
                                "url": "https://github.com/horizon-rust/horizon-mods/releases/download/zoom-3.0.3/zoom-3.0.3.hmod",
                                "size": 2880581
                            }
                        }
                    ]
                },
                {
                    "id": "accel_torch",
                    "kind": "native-mod",
                    "name": "Accel Torch",
                    "summary": "Accelerating torches",
                    "authors": ["Author"],
                    "versions": [
                        {
                            "version": "0.2.1",
                            "published": "2026-11-23",
                            "api": "native-1/0a875da9",
                            "game": "26.3",
                            "file": {
                                "name": "accel_torch.hmod",
                                "url": "https://github.com/horizon-rust/horizon-mods/releases/download/accel_torch-0.2.1/accel_torch.hmod",
                                "size": 43201
                            }
                        }
                    ]
                }
            ]
        });

        let parsed = parse_horizon_index_json(&sample);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].id, "zoom");
        assert!(!parsed[0].requires_sdk);
        assert_eq!(parsed[0].runtime, "wasm");
        assert_eq!(parsed[0].version, "3.0.3");
        assert_eq!(parsed[0].file_name, "zoom-3.0.3.hmod");
        assert_eq!(parsed[0].size_bytes, 2880581);
        assert_eq!(
            parsed[0].icon_url.as_deref(),
            Some("https://horizon-rust.github.io/horizon-mods/icons/zoom.png?v=466b2a902e43")
        );
        assert_eq!(parsed[1].id, "accel_torch");
        assert!(parsed[1].requires_sdk);
        assert_eq!(parsed[1].runtime, "native");
        assert_eq!(
            parsed[1].icon_url.as_deref(),
            Some("https://horizon-rust.github.io/horizon-mods/icons/accel_torch.png")
        );
    }

    #[test]
    fn parses_live_horizon_index_and_scans_multifolder_mods() {
        let sample = serde_json::json!({
            "mirror_base": "https://dl.playhorizon.dev/mods",
            "mods": [
                {
                    "id": "zoom",
                    "name": "Zoom",
                    "kind": "mod",
                    "summary": "Hold Z to zoom",
                    "authors": ["Horizon"],
                    "categories": ["utility"],
                    "tags": ["zoom", "camera"],
                    "version": "3.0.3",
                    "published": "2026-11-19",
                    "game": "26.3",
                    "file": "zoom-3.0.3.hmod",
                    "runtime": "wasm",
                    "requires_sdk": false,
                    "size": 2880581
                },
                {
                    "id": "skins_3d",
                    "name": "3D Skins",
                    "kind": "native-mod",
                    "summary": "Real 3D pixels",
                    "authors": ["_idom_"],
                    "version": "2.0.1",
                    "file": "skins_3d-2.0.1.hmod",
                    "runtime": "native",
                    "requires_sdk": true,
                    "size": 16512
                }
            ]
        });

        let parsed = parse_horizon_index_json(&sample);
        assert_eq!(parsed.len(), 2);
        // Non-SDK runnable mod sorted first
        assert_eq!(parsed[0].id, "zoom");
        assert!(!parsed[0].requires_sdk);
        assert_eq!(parsed[0].download_url, "https://dl.playhorizon.dev/mods/files/zoom-3.0.3.hmod");
        assert_eq!(
            parsed[0].icon_url.as_deref(),
            Some("https://dl.playhorizon.dev/mods/pages/icons/zoom.png")
        );
        assert_eq!(parsed[0].author, "Horizon");
        assert_eq!(parsed[1].id, "skins_3d");
        assert_eq!(
            parsed[1].icon_url.as_deref(),
            Some("https://dl.playhorizon.dev/mods/pages/icons/skins_3d.png")
        );
        assert!(parsed[1].requires_sdk);

        let tmp = std::env::temp_dir().join(format!("skyline-hscan-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(tmp.join("shaderpacks")).unwrap();
        std::fs::create_dir_all(tmp.join("resourcepacks")).unwrap();
        std::fs::write(tmp.join("shaderpacks").join("daybreak.hshader"), b"test").unwrap();
        std::fs::write(tmp.join("resourcepacks").join("skyline-skin.zip"), b"skip").unwrap();
        std::fs::write(tmp.join("resourcepacks").join("custom-pack.zip"), b"keep").unwrap();

        let scanned = scan_horizon_hmods(&tmp);
        assert_eq!(scanned.len(), 2);
        assert!(scanned.iter().any(|m| m.folder == "shaderpacks" && m.name == "daybreak"));
        assert!(scanned.iter().any(|m| m.folder == "resourcepacks" && m.name == "custom-pack"));
        assert!(!scanned.iter().any(|m| m.file_name == "skyline-skin.zip"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn emit_stage_delays_ready_until_actual_first_frame_or_world_join() {
        let (tx, _rx) = std::sync::mpsc::channel();
        let ready = AtomicBool::new(false);

        emit_horizon_stage(&tx, "Horizon renderer: acquiring the first frame", &ready);
        assert!(!ready.load(Ordering::Relaxed));

        emit_horizon_stage(&tx, "Horizon renderer: presenting the first frame", &ready);
        assert!(!ready.load(Ordering::Relaxed));

        emit_horizon_stage(&tx, "Horizon: world renderer ready after 2853 ms", &ready);
        assert!(!ready.load(Ordering::Relaxed));

        emit_horizon_stage(&tx, "Horizon: waiting for world resources", &ready);
        assert!(!ready.load(Ordering::Relaxed));

        emit_horizon_stage(&tx, "Horizon: world resources joined after 318 ms", &ready);
        assert!(ready.load(Ordering::Relaxed));

        let ready2 = AtomicBool::new(false);
        emit_horizon_stage(&tx, "Horizon: first frame after 544 ms", &ready2);
        assert!(ready2.load(Ordering::Relaxed));
    }

    #[test]
    fn resets_fullscreen_only_when_true() {
        let tmp = std::env::temp_dir().join(format!("skyline-fs-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp).unwrap();
        let opt = tmp.join("options.txt");
        std::fs::write(&opt, "maxFps:260\nfullscreen:true\ngamma:0.5\n").unwrap();

        assert!(reset_horizon_fullscreen_after_hang(&tmp));
        let updated = std::fs::read_to_string(&opt).unwrap();
        assert_eq!(updated, "maxFps:260\nfullscreen:false\ngamma:0.5\n");
        assert!(!reset_horizon_fullscreen_after_hang(&tmp));

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn prunes_stale_horizon_cache_keeping_newest_mod_content() {
        let tmp = std::env::temp_dir().join(format!("skyline-prune-{}", uuid::Uuid::new_v4().simple()));
        let mc_dir = tmp.join(".horizon-cache").join("mod-content");
        std::fs::create_dir_all(mc_dir.join("oldhash")).unwrap();
        std::fs::create_dir_all(mc_dir.join("newhash")).unwrap();
        std::fs::write(tmp.join(".horizon-cache").join("behaviours-v2.bin"), b"old").unwrap();
        std::fs::write(tmp.join(".horizon-cache").join("behaviours-v3.bin"), b"new").unwrap();
        std::fs::write(mc_dir.join("oldhash.used"), b"1").unwrap();
        std::fs::write(mc_dir.join("oldhash.lock"), b"").unwrap();
        std::thread::sleep(Duration::from_millis(30));
        std::fs::write(mc_dir.join("newhash.used"), b"2").unwrap();
        std::fs::write(mc_dir.join("newhash.lock"), b"").unwrap();

        prune_stale_horizon_cache(&tmp);

        assert!(!tmp.join(".horizon-cache").join("behaviours-v2.bin").exists());
        assert!(tmp.join(".horizon-cache").join("behaviours-v3.bin").is_file());
        assert!(!mc_dir.join("oldhash").exists());
        assert!(!mc_dir.join("oldhash.used").exists());
        assert!(!mc_dir.join("oldhash.lock").exists());
        assert!(mc_dir.join("newhash").is_dir());
        assert!(mc_dir.join("newhash.used").is_file());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn prewarms_horizon_cache_safely_on_empty_and_populated_dirs() {
        let tmp = std::env::temp_dir().join(format!("skyline-prewarm-{}", uuid::Uuid::new_v4().simple()));
        let inst = tmp.join("inst");
        let res = tmp.join("res");
        std::fs::create_dir_all(inst.join(".horizon-cache").join("wasm")).unwrap();
        std::fs::create_dir_all(inst.join(".horizon-cache").join("resourcepacks")).unwrap();
        std::fs::create_dir_all(inst.join("resourcepacks")).unwrap();
        std::fs::create_dir_all(res.join("assets/minecraft/items")).unwrap();
        std::fs::create_dir_all(res.join("worldgen")).unwrap();
        std::fs::write(inst.join(".horizon-cache").join("registry-v1.bin"), b"test-bin").unwrap();
        std::fs::write(
            inst.join(".horizon-cache").join("resourcepacks").join("test.bin"),
            b"rp-bin",
        )
        .unwrap();
        std::fs::write(inst.join("resourcepacks").join("test.zip"), b"zip").unwrap();
        std::fs::write(res.join("horizon-data.bin"), b"data-bin").unwrap();
        std::fs::write(res.join("horizon-resources.json"), b"{}").unwrap();
        std::fs::write(res.join("worldgen").join("settings.json"), b"{}").unwrap();
        std::fs::write(res.join("assets/minecraft/items/stone.json"), b"{}").unwrap();

        prewarm_horizon_resources_cache(&inst, &res);
        prewarm_horizon_resources_cache(&tmp.join("missing-inst"), &tmp.join("missing-res"));

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn auto_retry_decision_only_triggers_before_first_frame_on_hang_or_stall() {
        assert!(should_auto_retry_horizon_startup(
            1,
            3,
            false,
            false,
            Some(HORIZON_WIN_APP_HANG_EXIT_CODE)
        ));
        assert!(should_auto_retry_horizon_startup(
            2,
            3,
            false,
            true,
            Some(1)
        ));
        assert!(!should_auto_retry_horizon_startup(
            3,
            3,
            false,
            true,
            Some(HORIZON_WIN_APP_HANG_EXIT_CODE)
        ));
        assert!(!should_auto_retry_horizon_startup(
            1,
            3,
            true,
            true,
            Some(HORIZON_WIN_APP_HANG_EXIT_CODE)
        ));
        assert!(!should_auto_retry_horizon_startup(
            1,
            3,
            false,
            false,
            Some(0)
        ));
        assert!(!should_auto_retry_horizon_startup(
            1,
            3,
            false,
            false,
            Some(101)
        ));
    }

    #[test]
    fn observe_startup_line_tracks_waiting_for_world_resources() {
        let waiting = Mutex::new(None::<Instant>);
        let last_out = Mutex::new(Instant::now() - Duration::from_secs(5));

        observe_horizon_startup_line("Horizon: core-ready after 2183 ms", &waiting, &last_out);
        assert!(waiting.lock().unwrap().is_none());

        observe_horizon_startup_line(
            "Horizon: waiting for world resources",
            &waiting,
            &last_out,
        );
        assert!(waiting.lock().unwrap().is_some());
    }

    #[tokio::test]
    #[ignore = "Requires installed Horizon binary + Mojang download on host"]
    async fn live_horizon_prepare_and_client_smoke() {
        let data_dir = crate::models::default_data_dir();
        let horizon_root = resolve_horizon_root(&data_dir, Some("nightly"))
            .or_else(|| resolve_horizon_root(&data_dir, None))
            .expect("Expected installed horizon-client.exe in default data dir or workspace");

        let client = Client::builder()
            .user_agent("SkylineLauncher/0.3")
            .build()
            .unwrap();
        let (tx, rx) = std::sync::mpsc::channel();

        let mc_ver = read_mc_version_from_horizon_root(&horizon_root);
        prepare_horizon_resources_if_needed(&client, &data_dir, &horizon_root, &mc_ver, Some(&tx))
            .await
            .expect("prepare_horizon_resources_if_needed failed");

        while let Ok(msg) = rx.try_recv() {
            match msg {
                LaunchProgress::Stage(s) => println!("[horizon-stage] {s}"),
                LaunchProgress::Log(l) => println!("[horizon-log] {l}"),
                LaunchProgress::Progress { label, current, total } => {
                    println!("[horizon-progress] {label}: {current}/{total}")
                }
                LaunchProgress::Started => {}
            }
        }

        assert!(
            has_prepared_resources(&horizon_root, &mc_ver),
            "Expected prepared Horizon resources under {}",
            horizon_root.display()
        );
        let lz4_jar = data_dir
            .join("libraries")
            .join("at/yawk/lz4/lz4-java/1.10.1/lz4-java-1.10.1.jar");
        assert!(
            lz4_jar.is_file(),
            "Expected lz4-java-1.10.1.jar to be downloaded at {}",
            lz4_jar.display()
        );
        let check_out = std::process::Command::new(horizon_root.join("horizon-prepare.exe"))
            .arg("--check")
            .arg("--root")
            .arg(&horizon_root)
            .output()
            .expect("Failed to run horizon-prepare.exe --check");
        assert!(
            check_out.status.success(),
            "horizon-prepare.exe --check failed: stdout={} stderr={}",
            String::from_utf8_lossy(&check_out.stdout),
            String::from_utf8_lossy(&check_out.stderr)
        );

        let res_path = horizon_root
            .join(".local")
            .join("horizon-client")
            .join(&mc_ver);
        let temp_inst = std::env::temp_dir().join(format!(
            "skyline-horizon-smoke-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&temp_inst).unwrap();
        let smoke_report = temp_inst.join("smoke.json");

        let mut inst = crate::config::create_instance_record(
            "Horizon Smoke".to_string(),
            mc_ver.clone(),
            crate::models::ModLoader::Vanilla,
            None,
            2048,
            crate::models::GameEngine::RustHorizon,
            Some("nightly".to_string()),
        );
        inst.horizon_render_distance = Some(4);
        inst.window_width = Some(640);
        inst.window_height = Some(360);
        inst.horizon_world = Some("SmokeWorld".to_string());
        let account = crate::auth::create_offline_account("HorizonTester").unwrap();

        let mut args = build_horizon_client_args(&res_path, &inst, &account);
        args.push("--frames".to_string());
        args.push("15".to_string());
        args.push("--smoke-report".to_string());
        args.push(smoke_report.to_string_lossy().to_string());

        let client_exe = horizon_root.join("horizon-client.exe");
        let output = tokio::task::spawn_blocking(move || {
            let mut cmd = std::process::Command::new(&client_exe);
            cmd.current_dir(&temp_inst).args(&args);
            #[cfg(target_os = "windows")]
            cmd.creation_flags(CREATE_NO_WINDOW | ABOVE_NORMAL_PRIORITY_CLASS);
            cmd.output()
        })
        .await
        .unwrap()
        .expect("Failed to execute horizon-client.exe");

        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        println!("horizon-client exit: {:?}\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}", output.status.code());
        assert!(
            output.status.success(),
            "horizon-client.exe exited with {:?}: {stderr}",
            output.status.code()
        );
        assert!(smoke_report.is_file(), "Expected horizon-client smoke report JSON");
        let _ = std::fs::remove_dir_all(smoke_report.parent().unwrap());
    }
}
