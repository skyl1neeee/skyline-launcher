use crate::models::{Account, AccountKind, LaunchProgress};
use base64::Engine;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Sender;
use std::time::Duration;

pub const SKYLINE_SKIN_PACK_NAME: &str = "skyline-skin.zip";
pub const SKYLINE_SKIN_PACK_ENTRY: &str = "file/skyline-skin.zip";

const DEFAULT_SKIN_NAMES: &[&str] = &[
    "alex", "ari", "efe", "kai", "makena", "noor", "steve", "sunny", "zuri",
];

/// Validates PNG signature and Minecraft skin dimensions (64x64, 64x32, or HD multiples like 128x128).
pub fn validate_skin_png(bytes: &[u8]) -> Result<(u32, u32), String> {
    const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
    if bytes.len() < 24 || &bytes[0..8] != PNG_MAGIC || &bytes[12..16] != b"IHDR" {
        return Err("Файл скина должен быть корректным PNG-изображением.".to_string());
    }
    if bytes.len() > 2 * 1024 * 1024 {
        return Err("Размер файла скина не должен превышать 2 МБ.".to_string());
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);

    let valid_ratio = width == height || width == height.saturating_mul(2);
    if width < 64 || width > 1024 || width % 64 != 0 || !valid_ratio {
        return Err(format!(
            "Неверный размер скина ({width}×{height}). Поддерживаются 64×64, 64×32 и HD-скины (128×128, 256×256...)."
        ));
    }
    Ok((width, height))
}

pub fn normalize_skin_variant(variant: &str) -> &'static str {
    if variant.eq_ignore_ascii_case("slim") {
        "slim"
    } else {
        "classic"
    }
}

pub fn skins_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("skins")
}

pub fn peer_skins_dir(data_dir: &Path) -> PathBuf {
    skins_dir(data_dir).join("peers")
}

const DEFAULT_SKIN_SLOTS: [(&str, &str); 18] = [
    ("slim", "alex"),
    ("slim", "ari"),
    ("slim", "efe"),
    ("slim", "kai"),
    ("slim", "makena"),
    ("slim", "noor"),
    ("slim", "steve"),
    ("slim", "sunny"),
    ("slim", "zuri"),
    ("wide", "alex"),
    ("wide", "ari"),
    ("wide", "efe"),
    ("wide", "kai"),
    ("wide", "makena"),
    ("wide", "noor"),
    ("wide", "steve"),
    ("wide", "sunny"),
    ("wide", "zuri"),
];

pub fn default_skin_slot_for_uuid(uuid: u128) -> (&'static str, &'static str) {
    let hilo = ((uuid >> 64) as u64) ^ (uuid as u64);
    let hash = ((hilo >> 32) as i32) ^ (hilo as i32);
    let idx = hash.rem_euclid(DEFAULT_SKIN_SLOTS.len() as i32) as usize;
    DEFAULT_SKIN_SLOTS[idx]
}

pub fn offline_uuid_for_username(username: &str) -> u128 {
    let mut bytes = md5::compute(format!("OfflinePlayer:{username}").as_bytes()).0;
    bytes[6] = (bytes[6] & 0x0f) | 0x30;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    u128::from_be_bytes(bytes)
}

pub fn default_skin_slot_for_username(username: &str) -> (&'static str, &'static str) {
    default_skin_slot_for_uuid(offline_uuid_for_username(username))
}

pub fn save_peer_skin(data_dir: &Path, username: &str, png_bytes: &[u8]) -> Result<(), String> {
    validate_skin_png(png_bytes)?;
    let safe_name: String = username
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if safe_name.is_empty() {
        return Err("Пустое имя игрока для кэша скина.".to_string());
    }
    let dir = peer_skins_dir(data_dir);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Не удалось создать папку кэша скинов {}: {e}", dir.display()))?;
    let path = dir.join(format!("{}.png", safe_name.to_ascii_lowercase()));
    let _ = write_bytes_if_changed(&path, png_bytes)?;
    Ok(())
}

pub fn load_cached_peer_skins(
    data_dir: &Path,
    exclude_username: Option<&str>,
) -> HashMap<String, Vec<u8>> {
    let mut map = HashMap::new();
    let dir = peer_skins_dir(data_dir);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return map;
    };
    let excluded = exclude_username.map(|u| u.trim().to_ascii_lowercase());
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("png") {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let key = stem.to_ascii_lowercase();
        if excluded.as_deref() == Some(key.as_str()) {
            continue;
        }
        if let Ok(bytes) = std::fs::read(&path) {
            if validate_skin_png(&bytes).is_ok() {
                map.insert(key, bytes);
            }
        }
    }
    map
}

/// Encodes all existing local account skins into `data:image/png;base64,...` map for instant UI rendering.
pub fn collect_skin_data_urls(accounts: &[Account]) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for acc in accounts {
        if let Some(ref p) = acc.skin_path {
            if let Ok(bytes) = std::fs::read(p) {
                if bytes.len() <= 2 * 1024 * 1024 {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                    map.insert(acc.id.clone(), format!("data:image/png;base64,{b64}"));
                }
            }
        }
    }
    map
}

#[derive(Deserialize)]
struct MojangProfileLookup {
    id: String,
}

#[derive(Deserialize)]
struct MojangSessionProfile {
    #[serde(default)]
    properties: Vec<MojangProperty>,
}

#[derive(Deserialize)]
struct MojangProperty {
    name: String,
    value: String,
}

#[derive(Deserialize)]
struct TexturesPayload {
    textures: Option<TexturesMap>,
}

#[derive(Deserialize)]
struct TexturesMap {
    #[serde(rename = "SKIN")]
    skin: Option<SkinTextureInfo>,
}

#[derive(Deserialize)]
struct SkinTextureInfo {
    url: String,
    metadata: Option<SkinMetadata>,
}

#[derive(Deserialize)]
struct SkinMetadata {
    model: Option<String>,
}

/// Fetches a player's Minecraft skin PNG and model variant ("classic" | "slim") by nickname.
/// Tries Mojang official session API, then Ely.by SkinSystem, then Minotar fallback.
pub async fn fetch_remote_skin_by_nickname(
    client: &Client,
    nickname: &str,
) -> Result<(Vec<u8>, String), String> {
    let clean = nickname.trim();
    if clean.len() < 3 || clean.len() > 16 {
        return Err("Введите корректный никнейм (от 3 до 16 символов).".to_string());
    }
    if !clean.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Никнейм может содержать только латинские буквы, цифры и '_'.".to_string());
    }

    // 1. Official Mojang API
    if let Ok(Some(found)) = fetch_mojang_skin(client, clean).await {
        return Ok(found);
    }

    // 2. Ely.by SkinSystem (textures JSON -> direct skin PNG)
    if let Ok(Some(found)) = fetch_ely_skin(client, clean, None).await {
        return Ok(found);
    }

    // 3. Minotar fallback
    let minotar_url = format!("https://minotar.net/skin/{clean}");
    if let Ok(resp) = client
        .get(&minotar_url)
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(bytes) = resp.bytes().await {
                let vec = bytes.to_vec();
                if validate_skin_png(&vec).is_ok() {
                    return Ok((vec, "classic".to_string()));
                }
            }
        }
    }

    Err(format!(
        "Скин для игрока «{clean}» не найден ни в Mojang, ни в Ely.by."
    ))
}

async fn extract_skin_from_session_profile(
    client: &Client,
    profile_url: &str,
) -> Result<Option<(Vec<u8>, String)>, String> {
    let sess_resp = client
        .get(profile_url)
        .timeout(Duration::from_secs(6))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !sess_resp.status().is_success() {
        return Ok(None);
    }
    let sess: MojangSessionProfile = sess_resp.json().await.map_err(|e| e.to_string())?;
    let Some(tex_prop) = sess.properties.into_iter().find(|p| p.name == "textures") else {
        return Ok(None);
    };
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(tex_prop.value.as_bytes())
        .map_err(|e| e.to_string())?;
    let payload: TexturesPayload =
        serde_json::from_slice(&decoded).map_err(|e| e.to_string())?;
    let Some(skin) = payload.textures.and_then(|t| t.skin) else {
        return Ok(None);
    };
    let variant = skin
        .metadata
        .and_then(|m| m.model)
        .map(|m| normalize_skin_variant(&m).to_string())
        .unwrap_or_else(|| "classic".to_string());

    let img_resp = client
        .get(&skin.url)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !img_resp.status().is_success() {
        return Ok(None);
    }
    let png_bytes = img_resp.bytes().await.map_err(|e| e.to_string())?.to_vec();
    validate_skin_png(&png_bytes)?;
    Ok(Some((png_bytes, variant)))
}

async fn fetch_mojang_skin(
    client: &Client,
    nickname: &str,
) -> Result<Option<(Vec<u8>, String)>, String> {
    let lookup_url = format!("https://api.mojang.com/users/profiles/minecraft/{nickname}");
    let resp = client
        .get(&lookup_url)
        .timeout(Duration::from_secs(6))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    let prof: MojangProfileLookup = resp.json().await.map_err(|e| e.to_string())?;
    let sess_url = format!(
        "https://sessionserver.mojang.com/session/minecraft/profile/{}",
        prof.id
    );
    extract_skin_from_session_profile(client, &sess_url).await
}

async fn try_ely_textures_and_png(
    client: &Client,
    scheme: &str,
    nickname: &str,
    had_network_error: &mut bool,
) -> Option<(Vec<u8>, String)> {
    let tex_url = format!("{scheme}://skinsystem.ely.by/textures/{nickname}");
    match client.get(&tex_url).timeout(Duration::from_secs(6)).send().await {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(tex) = resp.json::<TexturesMap>().await {
                if let Some(skin) = tex.skin {
                    let variant = skin
                        .metadata
                        .and_then(|m| m.model)
                        .map(|m| normalize_skin_variant(&m).to_string())
                        .unwrap_or_else(|| "classic".to_string());
                    if let Ok(img_resp) = client
                        .get(&skin.url)
                        .timeout(Duration::from_secs(8))
                        .send()
                        .await
                    {
                        if img_resp.status().is_success() {
                            if let Ok(bytes) = img_resp.bytes().await {
                                let vec = bytes.to_vec();
                                if validate_skin_png(&vec).is_ok() {
                                    return Some((vec, variant));
                                }
                            }
                        }
                    }
                }
            }
        }
        Err(_) => *had_network_error = true,
        _ => {}
    }

    let direct_url = format!("{scheme}://skinsystem.ely.by/skins/{nickname}.png");
    match client.get(&direct_url).timeout(Duration::from_secs(6)).send().await {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(bytes) = resp.bytes().await {
                let vec = bytes.to_vec();
                if validate_skin_png(&vec).is_ok() {
                    return Some((vec, "classic".to_string()));
                }
            }
        }
        Err(_) => *had_network_error = true,
        _ => {}
    }

    None
}

async fn fetch_ely_skin(
    client: &Client,
    nickname: &str,
    uuid: Option<&str>,
) -> Result<Option<(Vec<u8>, String)>, String> {
    let mut had_network_error = false;

    if let Some(u) = uuid.map(str::trim).filter(|s| !s.is_empty()) {
        for profile_url in [
            format!("https://account.ely.by/api/authlib-injector/sessionserver/session/minecraft/profile/{u}"),
            format!("https://authserver.ely.by/session/profile/{u}"),
        ] {
            match extract_skin_from_session_profile(client, &profile_url).await {
                Ok(Some(found)) => return Ok(Some(found)),
                Err(_) => had_network_error = true,
                Ok(None) => {}
            }
        }
    }

    for scheme in ["https", "http"] {
        if let Some(found) =
            try_ely_textures_and_png(client, scheme, nickname, &mut had_network_error).await
        {
            return Ok(Some(found));
        }
    }

    if had_network_error {
        return Err(
            "Серверы Ely.by не отвечают (возможно, заблокированы провайдером без VPN). Выберите скин в базе на вкладке «Скины» или загрузите .png."
                .to_string(),
        );
    }

    Ok(None)
}

/// Fetches the skin that belongs to a launcher account:
/// Ely.by accounts use Ely.by sessionserver + skin system,
/// Microsoft accounts use Mojang sessionserver + lookup fallback.
pub async fn fetch_skin_for_account(
    client: &Client,
    account: &Account,
) -> Result<(Vec<u8>, String), String> {
    match account.kind {
        AccountKind::ElyBy => fetch_ely_skin(client, account.username.trim(), Some(&account.uuid))
            .await?
            .ok_or_else(|| format!("На Ely.by нет скина для «{}».", account.username)),
        AccountKind::Microsoft => {
            let uuid = account.uuid.trim();
            if !uuid.is_empty() {
                let sess_url = format!(
                    "https://sessionserver.mojang.com/session/minecraft/profile/{uuid}"
                );
                if let Ok(Some(found)) = extract_skin_from_session_profile(client, &sess_url).await
                {
                    return Ok(found);
                }
            }
            fetch_mojang_skin(client, account.username.trim())
                .await?
                .ok_or_else(|| format!("В профиле Mojang нет скина для «{}».", account.username))
        }
        _ => Err("Для этого типа аккаунта нет удалённого скина.".to_string()),
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CatalogSkinItem {
    pub id: String,
    pub name: String,
    pub texture_url: String,
    pub skin_data_url: String,
    pub variant: String,
    pub source: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SkinCatalogPage {
    pub items: Vec<CatalogSkinItem>,
    pub next_cursor: Option<String>,
}

#[derive(Deserialize)]
struct MineSkinListResponse {
    #[serde(default)]
    skins: Vec<MineSkinEntry>,
    pagination: Option<MineSkinPagination>,
}

#[derive(Deserialize)]
struct MineSkinEntry {
    uuid: String,
    #[serde(rename = "shortId", default)]
    short_id: String,
    name: Option<String>,
    texture: Option<String>,
}

#[derive(Deserialize)]
struct MineSkinPagination {
    next: Option<MineSkinNext>,
}

#[derive(Deserialize)]
struct MineSkinNext {
    after: Option<String>,
}

fn sanitize_catalog_skin_name(raw_name: Option<&str>, short_id: &str) -> String {
    if let Some(n) = raw_name.map(str::trim).filter(|s| !s.is_empty()) {
        if !n.eq_ignore_ascii_case("string") && !n.eq_ignore_ascii_case("null") {
            return n.to_string();
        }
    }
    let id_part = if short_id.trim().is_empty() {
        "Skyline"
    } else {
        short_id.trim()
    };
    format!("Скин #{id_part}")
}

/// Fetches a page of community skins from MineSkin v2 + textures.minecraft.net
/// (plus an optional direct player lookup if `query` looks like a Minecraft nickname).
pub async fn search_online_skin_catalog(
    client: &Client,
    query: Option<&str>,
    cursor: Option<&str>,
    size: usize,
) -> Result<SkinCatalogPage, String> {
    let clamped_size = size.clamp(6, 24);
    let q_clean = query.map(str::trim).filter(|s| !s.is_empty());
    let cursor_clean = cursor.map(str::trim).filter(|s| !s.is_empty());

    let mut url = format!("https://api.mineskin.org/v2/skins?size={clamped_size}");
    if let Some(q) = q_clean {
        url.push_str("&filter=");
        url.push_str(&urlencoding::encode(q));
    }
    if let Some(c) = cursor_clean {
        url.push_str("&after=");
        url.push_str(&urlencoding::encode(c));
    }

    let is_valid_nick = q_clean.is_some_and(|n| {
        n.len() >= 3
            && n.len() <= 16
            && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    }) && cursor_clean.is_none();

    let catalog_fut = async {
        let resp = client
            .get(&url)
            .timeout(Duration::from_secs(8))
            .send()
            .await
            .map_err(|e| format!("Не удалось загрузить базу скинов: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Сервер базы скинов вернул HTTP {}", resp.status()));
        }
        let parsed: MineSkinListResponse = resp
            .json()
            .await
            .map_err(|e| format!("Ошибка чтения базы скинов: {e}"))?;
        Ok::<MineSkinListResponse, String>(parsed)
    };

    let (catalog_res, player_skin_opt) = if is_valid_nick {
        let nick = q_clean.unwrap_or_default();
        let (c_res, p_res) =
            tokio::join!(catalog_fut, fetch_remote_skin_by_nickname(client, nick));
        (c_res, p_res.ok().map(|p| (nick.to_string(), p)))
    } else {
        (catalog_fut.await, None)
    };

    let mut items: Vec<CatalogSkinItem> = Vec::new();
    let mut seen_hashes = std::collections::HashSet::<String>::new();

    if let Some((nick, (bytes, variant))) = player_skin_opt {
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        items.push(CatalogSkinItem {
            id: format!("player-{nick}"),
            name: nick.clone(),
            texture_url: format!("https://minotar.net/skin/{nick}"),
            skin_data_url: format!("data:image/png;base64,{b64}"),
            variant,
            source: "Игрок (Mojang / Ely.by)".to_string(),
        });
    }

    let parsed = catalog_res?;
    let next_cursor = parsed.pagination.and_then(|p| p.next).and_then(|n| n.after);

    let mut entries_to_fetch = Vec::new();
    for entry in parsed.skins {
        let Some(tex) = entry.texture.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) else {
            continue;
        };
        if !seen_hashes.insert(tex.clone()) {
            continue;
        }
        let name = sanitize_catalog_skin_name(entry.name.as_deref(), &entry.short_id);
        entries_to_fetch.push((entry.uuid, name, tex));
    }

    let download_futs = entries_to_fetch.into_iter().map(|(uuid, name, tex)| async move {
        let tex_url = format!("https://textures.minecraft.net/texture/{tex}");
        let resp = client
            .get(&tex_url)
            .timeout(Duration::from_secs(8))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let bytes = resp.bytes().await.ok()?;
        if validate_skin_png(&bytes).is_err() {
            return None;
        }
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        Some(CatalogSkinItem {
            id: uuid,
            name,
            texture_url: tex_url,
            skin_data_url: format!("data:image/png;base64,{b64}"),
            variant: "classic".to_string(),
            source: "MineSkin".to_string(),
        })
    });

    let downloaded = futures::future::join_all(download_futs).await;
    for item in downloaded.into_iter().flatten() {
        items.push(item);
    }

    Ok(SkinCatalogPage { items, next_cursor })
}

pub fn clear_local_skin_file(skins_root: &Path, account: &mut Account) {
    if let Some(ref p) = account.skin_path {
        let _ = std::fs::remove_file(p);
    }
    let default_dest = skins_root.join(format!("{}.png", account.id));
    let _ = std::fs::remove_file(default_dest);
    account.skin_path = None;
    account.skin_variant = None;
}

fn parse_mc_version_tuple(mc_version: &str) -> (u32, u32, u32) {
    let clean = mc_version.trim();
    let mut parts = clean
        .split(['.', '-', '_', '+'])
        .filter_map(|p| p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().ok());
    let major = parts.next().unwrap_or(1);
    let minor = parts.next().unwrap_or(21);
    let patch = parts.next().unwrap_or(0);
    (major, minor, patch)
}

/// Returns the Minecraft resource pack `pack_format` for the given game version.
pub fn pack_format_for_mc_version(mc_version: &str) -> u32 {
    let (major, minor, patch) = parse_mc_version_tuple(mc_version);
    if major >= 26 {
        return 75;
    }
    if major > 1 {
        return 75;
    }
    match minor {
        21 => match patch {
            11..=u32::MAX => 75,
            9 | 10 => 69,
            7 | 8 => 64,
            6 => 63,
            5 => 55,
            4 => 46,
            2 | 3 => 42,
            _ => 34,
        },
        20 => match patch {
            5 | 6 => 32,
            3 | 4 => 22,
            2 => 18,
            _ => 15,
        },
        19 => match patch {
            4 => 13,
            3 => 12,
            _ => 9,
        },
        18 => 8,
        17 => 7,
        16 => if patch >= 2 { 6 } else { 5 },
        15 => 5,
        13 | 14 => 4,
        11 | 12 => 3,
        9 | 10 => 2,
        _ => 1,
    }
}

/// Versions 1.12.2 and older expect `"skyline-skin.zip"` (without `file/`) in `options.txt`.
pub fn is_legacy_resource_pack_options(mc_version: &str) -> bool {
    let (major, minor, _) = parse_mc_version_tuple(mc_version);
    major == 1 && minor <= 12
}

/// Builds/updates `<inst_dir>/resourcepacks/skyline-skin.zip` with exact `pack_format` for `mc_version`,
/// enables it in `options.txt`, and for Horizon Rust also patches the prepared player textures
/// (backing up originals safely into `.skyline-orig`).
pub async fn prepare_skin_for_launch(
    client: &Client,
    data_dir: &Path,
    inst_dir: &Path,
    account: &Account,
    mc_version: &str,
    is_horizon: bool,
    horizon_res_path: Option<&Path>,
    tx: Option<&Sender<LaunchProgress>>,
) {
    let log = |msg: String| {
        if let Some(t) = tx {
            let _ = t.send(LaunchProgress::Log(msg));
        }
    };

    // Determine whether we have local skin bytes (or should auto-fetch from the account's skin service).
    let mut skin_data: Option<(Vec<u8>, String)> = None;

    // Microsoft accounts on Java use the real Mojang session, so the game shows the profile skin natively
    // unless no network session is desired; actually Mojang native Java already loads skin via sessionserver.
    let native_session = account.kind == AccountKind::Microsoft && !is_horizon;

    if !native_session {
        if let Some(ref sp) = account.skin_path {
            if let Ok(bytes) = std::fs::read(sp) {
                if validate_skin_png(&bytes).is_ok() {
                    let variant = account
                        .skin_variant
                        .as_deref()
                        .map(normalize_skin_variant)
                        .unwrap_or("classic")
                        .to_string();
                    skin_data = Some((bytes, variant));
                }
            }
        }
    }

    // Ely.by (Java + Horizon) and Microsoft (Horizon): fetch account's own skin and cache locally
    if skin_data.is_none()
        && (account.kind == AccountKind::ElyBy || (is_horizon && account.kind == AccountKind::Microsoft))
    {
        let cache_file = skins_dir(data_dir).join(format!("{}-remote-cache.png", account.id));
        let fresh_cached = std::fs::metadata(&cache_file)
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age < std::time::Duration::from_secs(6 * 3600));
        if fresh_cached {
            if let Ok(bytes) = std::fs::read(&cache_file) {
                if validate_skin_png(&bytes).is_ok() {
                    let variant = account
                        .skin_variant
                        .as_deref()
                        .map(normalize_skin_variant)
                        .unwrap_or("classic")
                        .to_string();
                    skin_data = Some((bytes, variant));
                }
            }
        }
        if skin_data.is_none() {
            if let Ok((bytes, variant)) = fetch_skin_for_account(client, account).await {
                let _ = std::fs::create_dir_all(skins_dir(data_dir));
                let _ = std::fs::write(&cache_file, &bytes);
                skin_data = Some((bytes, variant));
            } else if let Ok(bytes) = std::fs::read(&cache_file) {
                if validate_skin_png(&bytes).is_ok() {
                    skin_data = Some((bytes, "classic".to_string()));
                }
            }
        }
    }

    match skin_data {
        Some((bytes, variant)) => {
            let peer_skins = load_cached_peer_skins(data_dir, Some(&account.username));
            match apply_skin_pack_to_instance_with_peers(
                inst_dir,
                Some(&bytes),
                &variant,
                &account.username,
                &account.uuid,
                mc_version,
                is_horizon,
                horizon_res_path,
                &peer_skins,
            ) {
                Ok(()) => {
                    log(format!(
                        "[Скин] Применён скин игрока {} (модель: {}, версия: {}, режим: {}).",
                        account.username,
                        variant,
                        mc_version,
                        if is_horizon { "Horizon Rust" } else { "Java Edition" }
                    ));
                }
                Err(err) => {
                    log(format!("[Скин] Предупреждение: не удалось применить скин: {err}"));
                }
            }
        }
        None => {
            let peer_skins = load_cached_peer_skins(data_dir, Some(&account.username));
            let _ = apply_skin_pack_to_instance_with_peers(
                inst_dir,
                None,
                "classic",
                &account.username,
                &account.uuid,
                mc_version,
                is_horizon,
                horizon_res_path,
                &peer_skins,
            );
        }
    }
}

pub fn apply_skin_pack_to_instance(
    inst_dir: &Path,
    skin_png: Option<&[u8]>,
    variant: &str,
    username: &str,
    uuid: &str,
    mc_version: &str,
    is_horizon: bool,
    horizon_res_path: Option<&Path>,
) -> Result<(), String> {
    let empty = HashMap::new();
    apply_skin_pack_to_instance_with_peers(
        inst_dir,
        skin_png,
        variant,
        username,
        uuid,
        mc_version,
        is_horizon,
        horizon_res_path,
        &empty,
    )
}

pub fn apply_skin_pack_to_instance_with_peers(
    inst_dir: &Path,
    skin_png: Option<&[u8]>,
    _variant: &str,
    username: &str,
    _uuid: &str,
    mc_version: &str,
    is_horizon: bool,
    horizon_res_path: Option<&Path>,
    peer_skins: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    std::fs::create_dir_all(inst_dir).map_err(|e| e.to_string())?;
    let rp_dir = inst_dir.join("resourcepacks");
    let pack_path = rp_dir.join(SKYLINE_SKIN_PACK_NAME);
    let options_path = inst_dir.join("options.txt");

    let mut slot_map: HashMap<(&'static str, &'static str), &[u8]> = HashMap::new();
    for (peer_name, peer_bytes) in peer_skins {
        if !peer_name.eq_ignore_ascii_case(username) {
            slot_map.insert(default_skin_slot_for_username(peer_name), peer_bytes.as_slice());
        }
    }

    if is_horizon {
        // Keep horizon-player.txt strictly in `name:<username>` format expected by horizon-client.exe offline_name.rs
        let _ = write_bytes_if_changed(
            &inst_dir.join("horizon-player.txt"),
            format!("name:{username}\n").as_bytes(),
        );
        if let Some(png_bytes) = skin_png {
            let _ = write_bytes_if_changed(&inst_dir.join("skin.png"), png_bytes);
        } else {
            let _ = std::fs::remove_file(inst_dir.join("skin.png"));
        }
        // Always restore clean base textures so remote players don't all wear the local player's skin.
        if let Some(res_path) = horizon_res_path {
            patch_horizon_player_textures(res_path, None);
        }
        if !slot_map.is_empty() {
            std::fs::create_dir_all(&rp_dir).map_err(|e| e.to_string())?;
            write_skin_resource_pack_mapped(&pack_path, &slot_map, None, mc_version)?;
            update_options_resource_packs(&options_path, true, mc_version)?;
        } else {
            if pack_path.exists() {
                let _ = std::fs::remove_file(&pack_path);
            }
            update_options_resource_packs(&options_path, false, mc_version)?;
        }
    } else {
        if let Some(png_bytes) = skin_png {
            slot_map.insert(default_skin_slot_for_username(username), png_bytes);
        }
        if !slot_map.is_empty() {
            std::fs::create_dir_all(&rp_dir).map_err(|e| e.to_string())?;
            write_skin_resource_pack_mapped(&pack_path, &slot_map, skin_png, mc_version)?;
            update_options_resource_packs(&options_path, true, mc_version)?;
        } else {
            if pack_path.exists() {
                let _ = std::fs::remove_file(&pack_path);
            }
            update_options_resource_packs(&options_path, false, mc_version)?;
        }
    }

    Ok(())
}

/// Patches (or restores from `.skyline-backup`) Horizon's prepared player skin PNG files
/// under `<res_path>/assets/minecraft/textures/entity/player/{wide,slim}/*.png`.
fn patch_horizon_player_textures(res_path: &Path, skin_png: Option<&[u8]>) {
    let player_root = res_path
        .join("assets")
        .join("minecraft")
        .join("textures")
        .join("entity")
        .join("player");
    if !player_root.exists() {
        return;
    }
    let backup_root = res_path.join(".skyline-backup").join("player");
    let legacy_orig = player_root.join(".skyline-orig");

    for folder in ["wide", "slim"] {
        let dir = player_root.join(folder);
        let bdir = backup_root.join(folder);
        let old_bdir = legacy_orig.join(folder);
        for name in DEFAULT_SKIN_NAMES {
            let target = dir.join(format!("{name}.png"));
            let backup = bdir.join(format!("{name}.png"));
            let old_backup = old_bdir.join(format!("{name}.png"));
            if old_backup.is_file() && !backup.exists() {
                let _ = std::fs::create_dir_all(&bdir);
                let _ = std::fs::copy(&old_backup, &backup);
            }
            if let Some(png_bytes) = skin_png {
                if !backup.exists() && target.is_file() {
                    let _ = std::fs::create_dir_all(&bdir);
                    let _ = std::fs::copy(&target, &backup);
                }
                if target.parent().is_some_and(|p| p.exists()) {
                    let _ = write_bytes_if_changed(&target, png_bytes);
                }
            } else if backup.is_file() {
                if let Ok(orig) = std::fs::read(&backup) {
                    let _ = write_bytes_if_changed(&target, &orig);
                }
            }
        }
    }
    if legacy_orig.exists() {
        let _ = std::fs::remove_dir_all(&legacy_orig);
    }
}

fn write_bytes_if_changed(path: &Path, bytes: &[u8]) -> Result<bool, String> {
    if let Ok(meta) = std::fs::metadata(path) {
        if meta.len() == bytes.len() as u64 {
            if let Ok(existing) = std::fs::read(path) {
                if existing.as_slice() == bytes {
                    return Ok(false);
                }
            }
        }
    }
    std::fs::write(path, bytes).map_err(|e| format!("Не удалось записать {}: {e}", path.display()))?;
    Ok(true)
}

fn write_skin_resource_pack_mapped(
    pack_path: &Path,
    slot_map: &HashMap<(&'static str, &'static str), &[u8]>,
    legacy_png: Option<&[u8]>,
    mc_version: &str,
) -> Result<(), String> {
    let mut buf = Vec::with_capacity(64 * 1024);
    {
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(&mut buf));
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .last_modified_time(zip::DateTime::default());

        let pack_fmt = pack_format_for_mc_version(mc_version);
        let mcmeta = format!(
            r#"{{
  "pack": {{
    "pack_format": {pack_fmt},
    "supported_formats": [1, 999],
    "min_format": 1,
    "max_format": 999,
    "description": "Skyline Launcher Custom Player Skins"
  }}
}}"#
        );
        zip.start_file("pack.mcmeta", opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(mcmeta.as_bytes()).map_err(|e| e.to_string())?;

        for ((folder, name), png_bytes) in slot_map {
            let entry = format!("assets/minecraft/textures/entity/player/{folder}/{name}.png");
            zip.start_file(entry, opts).map_err(|e| e.to_string())?;
            zip.write_all(png_bytes).map_err(|e| e.to_string())?;
        }

        if let Some(png_bytes) = legacy_png {
            for legacy in [
                "assets/minecraft/textures/entity/steve.png",
                "assets/minecraft/textures/entity/alex.png",
                "mob/char.png",
            ] {
                zip.start_file(legacy, opts).map_err(|e| e.to_string())?;
                zip.write_all(png_bytes).map_err(|e| e.to_string())?;
            }
        }

        zip.finish().map_err(|e| e.to_string())?;
    }
    write_bytes_if_changed(pack_path, &buf)?;
    Ok(())
}

/// Ensures `skyline-skin.zip` (or `file/skyline-skin.zip`) is enabled or removed in `options.txt`
/// without altering any other settings, and scrubs any stale entry from `incompatibleResourcePacks`.
pub fn update_options_resource_packs(
    options_path: &Path,
    enable: bool,
    mc_version: &str,
) -> Result<(), String> {
    let existing = std::fs::read_to_string(options_path).unwrap_or_default();
    let mut lines: Vec<String> = existing.lines().map(str::to_string).collect();
    let mut found_rp = false;
    let pack_entry = if is_legacy_resource_pack_options(mc_version) {
        SKYLINE_SKIN_PACK_NAME
    } else {
        SKYLINE_SKIN_PACK_ENTRY
    };

    for line in &mut lines {
        if let Some(rest) = line.strip_prefix("resourcePacks:") {
            found_rp = true;
            let mut packs: Vec<String> = serde_json::from_str(rest.trim())
                .unwrap_or_else(|_| vec!["vanilla".to_string()]);
            if !packs.iter().any(|p| p == "vanilla") {
                packs.insert(0, "vanilla".to_string());
            }
            packs.retain(|p| p != SKYLINE_SKIN_PACK_ENTRY && p != SKYLINE_SKIN_PACK_NAME);
            if enable {
                packs.push(pack_entry.to_string());
            }
            let serialized = serde_json::to_string(&packs).unwrap_or_else(|_| "[\"vanilla\"]".to_string());
            *line = format!("resourcePacks:{serialized}");
        } else if let Some(rest) = line.strip_prefix("incompatibleResourcePacks:") {
            let mut bad: Vec<String> = serde_json::from_str(rest.trim()).unwrap_or_default();
            let before = bad.len();
            bad.retain(|p| p != SKYLINE_SKIN_PACK_ENTRY && p != SKYLINE_SKIN_PACK_NAME);
            if bad.len() != before {
                let serialized = serde_json::to_string(&bad).unwrap_or_else(|_| "[]".to_string());
                *line = format!("incompatibleResourcePacks:{serialized}");
            }
        }
    }

    if !found_rp && enable {
        let packs = serde_json::to_string(&vec!["vanilla", pack_entry])
            .unwrap_or_else(|_| format!("[\"vanilla\",\"{pack_entry}\"]"));
        lines.push(format!("resourcePacks:{packs}"));
    }

    if !lines.is_empty() || enable {
        let out = format!("{}\n", lines.join("\n"));
        write_bytes_if_changed(options_path, out.as_bytes())?;
    }
    Ok(())
}

/// Computes Java's `UUID.hashCode()` from a 32-char hex UUID string (verified in unit tests).
#[cfg(test)]
pub fn uuid_java_hashcode(uuid_hex: &str) -> Option<i32> {
    let clean: String = uuid_hex.chars().filter(|c| *c != '-').collect();
    if clean.len() != 32 {
        return None;
    }
    let msb = u64::from_str_radix(&clean[0..16], 16).ok()?;
    let lsb = u64::from_str_radix(&clean[16..32], 16).ok()?;
    let hilo = msb ^ lsb;
    Some(((hilo >> 32) as i32) ^ (hilo as i32))
}

/// Returns a 32-char hex UUID whose Java `hashCode()` forces Minecraft (both legacy `1.8–1.19.2`
/// parity `& 1` and modern `1.19.3+` `rem_euclid(18)`) to select `slim` (Alex, 3px arms) or
/// `classic` (Steve, 4px arms) for offline / fallback sessions.
pub fn effective_uuid_for_skin_model(base_uuid_hex: &str, variant: &str) -> String {
    let want_slim = normalize_skin_variant(variant) == "slim";
    let clean: String = base_uuid_hex.chars().filter(|c| *c != '-').collect();
    if clean.len() != 32 {
        return base_uuid_hex.to_string();
    }
    let Ok(msb) = u64::from_str_radix(&clean[0..16], 16) else {
        return base_uuid_hex.to_string();
    };
    let Ok(lsb) = u64::from_str_radix(&clean[16..32], 16) else {
        return base_uuid_hex.to_string();
    };

    for step in 0u64..36 {
        let cand_lsb = lsb.wrapping_add(step);
        let hilo = msb ^ cand_lsb;
        let h = ((hilo >> 32) as i32) ^ (hilo as i32);
        let matches = if want_slim {
            (h & 1) == 1 && h.rem_euclid(18) < 9
        } else {
            (h & 1) == 0 && h.rem_euclid(18) >= 9
        };
        if matches {
            return format!("{msb:016x}{cand_lsb:016x}");
        }
    }
    clean.to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minimal_64x64_png() -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        bytes.extend_from_slice(&13u32.to_be_bytes());
        bytes.extend_from_slice(b"IHDR");
        bytes.extend_from_slice(&64u32.to_be_bytes());
        bytes.extend_from_slice(&64u32.to_be_bytes());
        bytes.extend_from_slice(&[8, 6, 0, 0, 0, 0, 0, 0, 0]);
        bytes
    }

    #[test]
    fn validates_minecraft_skin_dimensions() {
        assert_eq!(validate_skin_png(&minimal_64x64_png()).unwrap(), (64, 64));
        assert!(validate_skin_png(b"not a png").is_err());
    }

    #[test]
    fn effective_uuid_forces_slim_or_classic_in_both_mc_eras() {
        let base = "b50ad385829d3141a2167e7d7539ba7f";
        let slim_uuid = effective_uuid_for_skin_model(base, "slim");
        let h_slim = uuid_java_hashcode(&slim_uuid).unwrap();
        assert_eq!(h_slim & 1, 1);
        assert!(h_slim.rem_euclid(18) < 9);

        let classic_uuid = effective_uuid_for_skin_model(base, "classic");
        let h_classic = uuid_java_hashcode(&classic_uuid).unwrap();
        assert_eq!(h_classic & 1, 0);
        assert!(h_classic.rem_euclid(18) >= 9);
    }

    #[test]
    fn sanitizes_mineskin_names_and_parses_pagination() {
        assert_eq!(sanitize_catalog_skin_name(None, "ab12"), "Скин #ab12");
        assert_eq!(sanitize_catalog_skin_name(Some("string"), "cd34"), "Скин #cd34");
        assert_eq!(sanitize_catalog_skin_name(Some("  ShadowKnight  "), "ef56"), "ShadowKnight");

        let sample = r#"{
            "skins": [
                {"uuid": "u1", "shortId": "s1", "name": "string", "texture": "hash1"},
                {"uuid": "u2", "shortId": "s2", "name": "Dream", "texture": "hash2"}
            ],
            "pagination": { "next": { "after": "cursor_2" } }
        }"#;
        let parsed: MineSkinListResponse = serde_json::from_str(sample).unwrap();
        assert_eq!(parsed.skins.len(), 2);
        assert_eq!(
            parsed.pagination.and_then(|p| p.next).and_then(|n| n.after).as_deref(),
            Some("cursor_2")
        );
    }

    #[test]
    fn pack_format_matches_mc_versions() {
        assert_eq!(pack_format_for_mc_version("1.8.9"), 1);
        assert_eq!(pack_format_for_mc_version("1.12.2"), 3);
        assert_eq!(pack_format_for_mc_version("1.16.5"), 6);
        assert_eq!(pack_format_for_mc_version("1.20.1"), 15);
        assert_eq!(pack_format_for_mc_version("1.21.4"), 46);
        assert_eq!(pack_format_for_mc_version("1.21.11"), 75);
        assert_eq!(pack_format_for_mc_version("26.3"), 75);
        assert!(is_legacy_resource_pack_options("1.12.2"));
        assert!(!is_legacy_resource_pack_options("1.21.4"));
    }

    #[test]
    fn applies_and_removes_skin_resource_pack_cleanly() {
        let tmp = std::env::temp_dir().join(format!("skyline_skin_test_{}", uuid::Uuid::new_v4()));
        let res = std::env::temp_dir().join(format!("skyline_res_test_{}", uuid::Uuid::new_v4()));
        let wide_dir = res.join("assets").join("minecraft").join("textures").join("entity").join("player").join("wide");
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::create_dir_all(&wide_dir).unwrap();
        std::fs::write(wide_dir.join("steve.png"), b"orig-steve").unwrap();
        std::fs::write(
            tmp.join("options.txt"),
            "incompatibleResourcePacks:[\"file/skyline-skin.zip\",\"other.zip\"]\n",
        )
        .unwrap();

        let png = minimal_64x64_png();
        // Java Edition: writes skyline-skin.zip and enables it idempotently
        apply_skin_pack_to_instance(&tmp, Some(&png), "slim", "AlexTest", "0000", "1.21.4", false, None).unwrap();
        let pack_file = tmp.join("resourcepacks").join(SKYLINE_SKIN_PACK_NAME);
        assert!(pack_file.is_file());
        let opts_java = std::fs::read_to_string(tmp.join("options.txt")).unwrap();
        assert!(opts_java.contains(SKYLINE_SKIN_PACK_ENTRY));
        assert!(!opts_java.contains("\"file/skyline-skin.zip\"]\nincompatible"));

        let m1_pack = std::fs::metadata(&pack_file).unwrap().modified().unwrap();
        let m1_opts_java = std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(25));
        apply_skin_pack_to_instance(&tmp, Some(&png), "slim", "AlexTest", "0000", "1.21.4", false, None).unwrap();
        assert_eq!(std::fs::metadata(&pack_file).unwrap().modified().unwrap(), m1_pack);
        assert_eq!(std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap(), m1_opts_java);

        // Horizon Rust (without peer skins): writes skin.png, keeps skyline-skin.zip absent, keeps base textures clean
        apply_skin_pack_to_instance(&tmp, Some(&png), "slim", "AlexTest", "0000", "26.3", true, Some(&res)).unwrap();
        assert!(!pack_file.exists());
        assert_eq!(std::fs::read(tmp.join("skin.png")).unwrap(), png);
        assert_eq!(std::fs::read_to_string(tmp.join("horizon-player.txt")).unwrap(), "name:AlexTest\n");
        assert_eq!(std::fs::read(wide_dir.join("steve.png")).unwrap(), b"orig-steve");

        let m1_skin = std::fs::metadata(tmp.join("skin.png")).unwrap().modified().unwrap();
        let m1_opts = std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(25));
        apply_skin_pack_to_instance(&tmp, Some(&png), "slim", "AlexTest", "0000", "26.3", true, Some(&res)).unwrap();
        assert_eq!(std::fs::metadata(tmp.join("skin.png")).unwrap().modified().unwrap(), m1_skin);
        assert_eq!(std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap(), m1_opts);

        apply_skin_pack_to_instance(&tmp, None, "classic", "AlexTest", "0000", "26.3", true, Some(&res)).unwrap();
        assert!(!pack_file.exists());
        assert!(!tmp.join("skin.png").exists());
        assert_eq!(std::fs::read(wide_dir.join("steve.png")).unwrap(), b"orig-steve");
        let opts_after = std::fs::read_to_string(tmp.join("options.txt")).unwrap();
        assert!(!opts_after.contains(SKYLINE_SKIN_PACK_ENTRY));

        let _ = std::fs::remove_dir_all(&tmp);
        let _ = std::fs::remove_dir_all(&res);
    }

    #[test]
    fn default_skin_slot_matches_horizon_formula() {
        // Negative hash case (rem_euclid vs %)
        let neg_uuid: u128 = 0x8000_0000_0000_0001_0000_0000_0000_0000;
        let hilo = ((neg_uuid >> 64) as u64) ^ (neg_uuid as u64);
        let hash = ((hilo >> 32) as i32) ^ (hilo as i32);
        assert!(hash < 0);
        let expected_idx = hash.rem_euclid(18) as usize;
        assert_eq!(default_skin_slot_for_uuid(neg_uuid), DEFAULT_SKIN_SLOTS[expected_idx]);

        // Deterministic username mapping
        assert_eq!(
            default_skin_slot_for_username("Steve"),
            default_skin_slot_for_username("Steve")
        );
        assert_eq!(
            default_skin_slot_for_username("Alex"),
            default_skin_slot_for_username("Alex")
        );
    }

    #[test]
    fn horizon_skin_pack_only_maps_peer_slots() {
        let tmp = std::env::temp_dir().join(format!(
            "skyline_peer_skin_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&tmp).unwrap();

        let local_png = minimal_64x64_png();
        let mut peer_png = minimal_64x64_png();
        peer_png.push(0); // distinct bytes

        let mut peers = HashMap::new();
        peers.insert("FriendOne".to_string(), peer_png.clone());

        apply_skin_pack_to_instance_with_peers(
            &tmp,
            Some(&local_png),
            "classic",
            "HostPlayer",
            "0000",
            "26.3",
            true,
            None,
            &peers,
        )
        .unwrap();

        assert_eq!(std::fs::read(tmp.join("skin.png")).unwrap(), local_png);
        let pack_file = tmp.join("resourcepacks").join(SKYLINE_SKIN_PACK_NAME);
        assert!(pack_file.is_file());

        let (folder, name) = default_skin_slot_for_username("FriendOne");
        let expected_entry = format!("assets/minecraft/textures/entity/player/{folder}/{name}.png");
        let f = std::fs::File::open(&pack_file).unwrap();
        let mut archive = zip::ZipArchive::new(f).unwrap();
        assert_eq!(archive.len(), 2); // pack.mcmeta + 1 peer slot
        assert!(archive.by_name("pack.mcmeta").is_ok());
        assert!(archive.by_name(&expected_entry).is_ok());

        // Calling again with empty peers removes skyline-skin.zip
        let empty_peers = HashMap::new();
        apply_skin_pack_to_instance_with_peers(
            &tmp,
            Some(&local_png),
            "classic",
            "HostPlayer",
            "0000",
            "26.3",
            true,
            None,
            &empty_peers,
        )
        .unwrap();
        assert!(!pack_file.exists());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
