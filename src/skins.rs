use crate::models::{Account, AccountKind, LaunchProgress};
use base64::Engine;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Sender;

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
    if let Ok(Some(found)) = fetch_ely_skin(client, clean).await {
        return Ok(found);
    }

    // 3. Minotar fallback
    let minotar_url = format!("https://minotar.net/skin/{clean}");
    if let Ok(resp) = client.get(&minotar_url).send().await {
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

async fn fetch_mojang_skin(
    client: &Client,
    nickname: &str,
) -> Result<Option<(Vec<u8>, String)>, String> {
    let lookup_url = format!("https://api.mojang.com/users/profiles/minecraft/{nickname}");
    let resp = client.get(&lookup_url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    let prof: MojangProfileLookup = resp.json().await.map_err(|e| e.to_string())?;
    let sess_url = format!(
        "https://sessionserver.mojang.com/session/minecraft/profile/{}",
        prof.id
    );
    let sess_resp = client.get(&sess_url).send().await.map_err(|e| e.to_string())?;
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

    let img_resp = client.get(&skin.url).send().await.map_err(|e| e.to_string())?;
    if !img_resp.status().is_success() {
        return Ok(None);
    }
    let png_bytes = img_resp.bytes().await.map_err(|e| e.to_string())?.to_vec();
    validate_skin_png(&png_bytes)?;
    Ok(Some((png_bytes, variant)))
}

async fn fetch_ely_skin(
    client: &Client,
    nickname: &str,
) -> Result<Option<(Vec<u8>, String)>, String> {
    let tex_url = format!("https://skinsystem.ely.by/textures/{nickname}");
    if let Ok(resp) = client.get(&tex_url).send().await {
        if resp.status().is_success() {
            if let Ok(tex) = resp.json::<TexturesMap>().await {
                if let Some(skin) = tex.skin {
                    let variant = skin
                        .metadata
                        .and_then(|m| m.model)
                        .map(|m| normalize_skin_variant(&m).to_string())
                        .unwrap_or_else(|| "classic".to_string());
                    if let Ok(img_resp) = client.get(&skin.url).send().await {
                        if img_resp.status().is_success() {
                            if let Ok(bytes) = img_resp.bytes().await {
                                let vec = bytes.to_vec();
                                if validate_skin_png(&vec).is_ok() {
                                    return Ok(Some((vec, variant)));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let direct_url = format!("https://skinsystem.ely.by/skins/{nickname}.png");
    if let Ok(resp) = client.get(&direct_url).send().await {
        if resp.status().is_success() {
            if let Ok(bytes) = resp.bytes().await {
                let vec = bytes.to_vec();
                if validate_skin_png(&vec).is_ok() {
                    return Ok(Some((vec, "classic".to_string()));
                }
            }
        }
    }
    Ok(None)
}

/// Saves a validated PNG skin locally for the account and cleans up any broken path.
pub fn save_local_skin_file(
    skins_root: &Path,
    account: &mut Account,
    png_bytes: &[u8],
    variant: &str,
) -> Result<PathBuf, String> {
    validate_skin_png(png_bytes)?;
    let norm = normalize_skin_variant(variant);
    std::fs::create_dir_all(skins_root).map_err(|e| format!("Не удалось создать папку skins: {e}"))?;
    let dest = skins_root.join(format!("{}.png", account.id));
    std::fs::write(&dest, png_bytes).map_err(|e| format!("Не удалось сохранить скин: {e}"))?;
    account.skin_path = Some(dest.to_string_lossy().to_string());
    account.skin_variant = Some(norm.to_string());
    Ok(dest)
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

/// Builds/updates `<inst_dir>/resourcepacks/skyline-skin.zip` containing overrides for all 9 modern
/// default player skins (`wide/` and `slim/`) plus legacy `steve.png`/`alex.png`, enables it in
/// `options.txt`, and for Horizon Rust also writes native `skin.png`, `skins/`, and `horizon-player.txt`.
pub async fn prepare_skin_for_launch(
    client: &Client,
    data_dir: &Path,
    inst_dir: &Path,
    account: &Account,
    is_horizon: bool,
    tx: Option<&Sender<LaunchProgress>>,
) {
    let log = |msg: String| {
        if let Some(t) = tx {
            let _ = t.send(LaunchProgress::Log(msg));
        }
    };

    // Determine whether we have local skin bytes (or should auto-fetch for Horizon Rust).
    let mut skin_data: Option<(Vec<u8>, String)> = None;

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

    // For Horizon Rust (which doesn't run Java authlib-injector), auto-fetch Ely.by / Mojang skin if no local PNG exists.
    if skin_data.is_none()
        && is_horizon
        && matches!(account.kind, AccountKind::ElyBy | AccountKind::Microsoft)
    {
        let cache_file = skins_dir(data_dir).join(format!("{}-remote-cache.png", account.id));
        if let Ok((bytes, variant)) = fetch_remote_skin_by_nickname(client, &account.username).await {
            let _ = std::fs::create_dir_all(skins_dir(data_dir));
            let _ = std::fs::write(&cache_file, &bytes);
            skin_data = Some((bytes, variant));
        } else if let Ok(bytes) = std::fs::read(&cache_file) {
            if validate_skin_png(&bytes).is_ok() {
                skin_data = Some((bytes, "classic".to_string()));
            }
        }
    }

    match skin_data {
        Some((bytes, variant)) => {
            match apply_skin_pack_to_instance(
                inst_dir,
                Some(&bytes),
                &variant,
                &account.username,
                &account.uuid,
                is_horizon,
            ) {
                Ok(()) => {
                    log(format!(
                        "[Скин] Применён скин игрока {} (модель: {}, режим: {}).",
                        account.username,
                        variant,
                        if is_horizon { "Horizon Rust" } else { "Java Edition" }
                    ));
                }
                Err(err) => {
                    log(format!("[Скин] Предупреждение: не удалось применить скин: {err}"));
                }
            }
        }
        None => {
            // Remove stale skyline-skin.zip so default / Mojang / Ely.by textures work cleanly
            let _ = apply_skin_pack_to_instance(
                inst_dir,
                None,
                "classic",
                &account.username,
                &account.uuid,
                is_horizon,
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
    is_horizon: bool,
) -> Result<(), String> {
    std::fs::create_dir_all(inst_dir).map_err(|e| e.to_string())?;
    let rp_dir = inst_dir.join("resourcepacks");
    let pack_path = rp_dir.join(SKYLINE_SKIN_PACK_NAME);
    let options_path = inst_dir.join("options.txt");

    if let Some(png_bytes) = skin_png {
        std::fs::create_dir_all(&rp_dir).map_err(|e| e.to_string())?;
        write_skin_resource_pack(&pack_path, png_bytes)?;
        update_options_resource_packs(&options_path, true)?;

        if is_horizon {
            let norm_variant = normalize_skin_variant(variant);
            let direct_skin = inst_dir.join("skin.png");
            let _ = std::fs::write(&direct_skin, png_bytes);

            let inst_skins = inst_dir.join("skins");
            let _ = std::fs::create_dir_all(&inst_skins);
            let _ = std::fs::write(inst_skins.join(format!("{username}.png")), png_bytes);
            let _ = std::fs::write(inst_skins.join(format!("{uuid}.png")), png_bytes);

            let player_txt = format!(
                "name:{username}\nuuid:{uuid}\nskin:{}\nskin_model:{norm_variant}\n",
                direct_skin.display()
            );
            let _ = std::fs::write(inst_dir.join("horizon-player.txt"), player_txt);
        }
    } else {
        if pack_path.exists() {
            let _ = std::fs::remove_file(&pack_path);
        }
        update_options_resource_packs(&options_path, false)?;

        if is_horizon {
            let _ = std::fs::remove_file(inst_dir.join("skin.png"));
            let _ = std::fs::write(
                inst_dir.join("horizon-player.txt"),
                format!("name:{username}\nuuid:{uuid}\n"),
            );
        }
    }

    Ok(())
}

fn write_skin_resource_pack(pack_path: &Path, png_bytes: &[u8]) -> Result<(), String> {
    let file = std::fs::File::create(pack_path)
        .map_err(|e| format!("Не удалось создать {}: {e}", pack_path.display()))?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let mcmeta = r#"{
  "pack": {
    "pack_format": 34,
    "supported_formats": { "min_inclusive": 1, "max_inclusive": 99 },
    "description": "Skyline Launcher Custom Player Skin"
  }
}"#;
    zip.start_file("pack.mcmeta", opts)
        .map_err(|e| e.to_string())?;
    zip.write_all(mcmeta.as_bytes()).map_err(|e| e.to_string())?;

    // Modern Minecraft (1.19.3+ and Horizon 26.3): all 9 default skins in both wide and slim folders
    for folder in ["wide", "slim"] {
        for name in DEFAULT_SKIN_NAMES {
            let entry = format!("assets/minecraft/textures/entity/player/{folder}/{name}.png");
            zip.start_file(entry, opts).map_err(|e| e.to_string())?;
            zip.write_all(png_bytes).map_err(|e| e.to_string())?;
        }
    }

    // Legacy Minecraft (<= 1.19.2)
    for legacy in [
        "assets/minecraft/textures/entity/steve.png",
        "assets/minecraft/textures/entity/alex.png",
    ] {
        zip.start_file(legacy, opts).map_err(|e| e.to_string())?;
        zip.write_all(png_bytes).map_err(|e| e.to_string())?;
    }

    zip.finish().map_err(|e| e.to_string())?;
    Ok(())
}

/// Ensures `file/skyline-skin.zip` is added to or removed from Minecraft/Horizon `options.txt`
/// without altering any other user settings or resource packs.
pub fn update_options_resource_packs(options_path: &Path, enable: bool) -> Result<(), String> {
    let existing = std::fs::read_to_string(options_path).unwrap_or_default();
    let mut lines: Vec<String> = existing.lines().map(str::to_string).collect();
    let mut found_rp = false;

    for line in &mut lines {
        if let Some(rest) = line.strip_prefix("resourcePacks:") {
            found_rp = true;
            let mut packs: Vec<String> = serde_json::from_str(rest.trim())
                .unwrap_or_else(|_| vec!["vanilla".to_string()]);
            if !packs.iter().any(|p| p == "vanilla") {
                packs.insert(0, "vanilla".to_string());
            }
            packs.retain(|p| p != SKYLINE_SKIN_PACK_ENTRY);
            if enable {
                packs.push(SKYLINE_SKIN_PACK_ENTRY.to_string());
            }
            let serialized = serde_json::to_string(&packs).unwrap_or_else(|_| "[\"vanilla\"]".to_string());
            *line = format!("resourcePacks:{serialized}");
        }
    }

    if !found_rp && enable {
        let packs = serde_json::to_string(&vec!["vanilla", SKYLINE_SKIN_PACK_ENTRY])
            .unwrap_or_else(|_| "[\"vanilla\",\"file/skyline-skin.zip\"]".to_string());
        lines.push(format!("resourcePacks:{packs}"));
    }

    if !lines.is_empty() || enable {
        let out = format!("{}\n", lines.join("\n"));
        std::fs::write(options_path, out).map_err(|e| e.to_string())?;
    }
    Ok(())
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
    fn applies_and_removes_skin_resource_pack_cleanly() {
        let tmp = std::env::temp_dir().join(format!("skyline_skin_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let png = minimal_64x64_png();

        apply_skin_pack_to_instance(&tmp, Some(&png), "slim", "AlexTest", "0000", true).unwrap();
        assert!(tmp.join("resourcepacks").join(SKYLINE_SKIN_PACK_NAME).is_file());
        assert!(tmp.join("skin.png").is_file());
        assert!(tmp.join("skins").join("AlexTest.png").is_file());
        let opts = std::fs::read_to_string(tmp.join("options.txt")).unwrap();
        assert!(opts.contains(SKYLINE_SKIN_PACK_ENTRY));

        apply_skin_pack_to_instance(&tmp, None, "classic", "AlexTest", "0000", true).unwrap();
        assert!(!tmp.join("resourcepacks").join(SKYLINE_SKIN_PACK_NAME).exists());
        let opts_after = std::fs::read_to_string(tmp.join("options.txt")).unwrap();
        assert!(!opts_after.contains(SKYLINE_SKIN_PACK_ENTRY));

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
