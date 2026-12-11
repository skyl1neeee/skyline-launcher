use crate::models::{InstalledMod, ModLoader};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

pub const MODRINTH_USER_AGENT: &str = "rust-mc-launcher/0.1.0 (local-desktop-app)";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModrinthProjectType {
    Mod,
    ResourcePack,
    Shader,
}

impl ModrinthProjectType {
    pub fn slug(&self) -> &'static str {
        match self {
            ModrinthProjectType::Mod => "mod",
            ModrinthProjectType::ResourcePack => "resourcepack",
            ModrinthProjectType::Shader => "shader",
        }
    }

    pub fn target_subdir(&self) -> &'static str {
        match self {
            ModrinthProjectType::Mod => "mods",
            ModrinthProjectType::ResourcePack => "resourcepacks",
            ModrinthProjectType::Shader => "shaderpacks",
        }
    }

    pub fn from_slug(s: &str) -> Self {
        match s {
            "resourcepack" => ModrinthProjectType::ResourcePack,
            "shader" => ModrinthProjectType::Shader,
            _ => ModrinthProjectType::Mod,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModrinthSort {
    Downloads,
    Relevance,
    Updated,
    Newest,
}

impl ModrinthSort {
    pub fn api_value(&self) -> &'static str {
        match self {
            ModrinthSort::Downloads => "downloads",
            ModrinthSort::Relevance => "relevance",
            ModrinthSort::Updated => "updated",
            ModrinthSort::Newest => "newest",
        }
    }

    pub fn from_slug(s: &str) -> Self {
        match s {
            "relevance" => ModrinthSort::Relevance,
            "updated" => ModrinthSort::Updated,
            "newest" => ModrinthSort::Newest,
            _ => ModrinthSort::Downloads,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthSearchResponse {
    pub hits: Vec<ModrinthHit>,
    pub total_hits: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthHit {
    pub project_id: String,
    #[serde(default)]
    pub slug: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub downloads: u64,
    pub icon_url: Option<String>,
    pub categories: Vec<String>,
    #[serde(default)]
    pub latest_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthVersion {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub version_number: String,
    pub version_type: String,
    pub loaders: Vec<String>,
    pub game_versions: Vec<String>,
    pub files: Vec<ModrinthFile>,
    #[serde(default)]
    pub dependencies: Vec<ModrinthDependency>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthFile {
    pub hashes: HashMap<String, String>,
    pub url: String,
    pub filename: String,
    pub primary: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthDependency {
    pub version_id: Option<String>,
    pub project_id: Option<String>,
    pub dependency_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct ModrinthInstallRecord {
    project_id: String,
    version_id: String,
}

pub async fn search_modrinth(
    client: &Client,
    query: &str,
    mc_version: &str,
    loader: ModLoader,
    project_type: ModrinthProjectType,
    sort: ModrinthSort,
    offset: usize,
    limit: usize,
) -> Result<ModrinthSearchResponse, String> {
    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{}", project_type.slug())]];

    if !mc_version.is_empty() {
        facets.push(vec![format!("versions:{mc_version}")]);
    }
    if project_type == ModrinthProjectType::Mod {
        if let Some(loader_slug) = loader.modrinth_slug() {
            facets.push(vec![format!("categories:{loader_slug}")]);
        }
    }

    let facets_json = serde_json::to_string(&facets).map_err(|e| e.to_string())?;
    let url = format!(
        "https://api.modrinth.com/v2/search?query={}&facets={}&index={}&offset={}&limit={}",
        urlencoding::encode(query.trim()),
        urlencoding::encode(&facets_json),
        sort.api_value(),
        offset,
        limit
    );

    let resp = client
        .get(&url)
        .header("User-Agent", MODRINTH_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Ошибка запроса Modrinth: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Modrinth API вернул HTTP {}", resp.status()));
    }

    resp.json::<ModrinthSearchResponse>()
        .await
        .map_err(|e| format!("Ошибка разбора ответа Modrinth: {e}"))
}

pub async fn get_project_versions(
    client: &Client,
    project_id: &str,
    mc_version: &str,
    loader: ModLoader,
    project_type: ModrinthProjectType,
) -> Result<Vec<ModrinthVersion>, String> {
    let mut query_parts = Vec::new();
    if !mc_version.is_empty() {
        let gv = serde_json::to_string(&vec![mc_version]).map_err(|e| e.to_string())?;
        query_parts.push(format!("game_versions={}", urlencoding::encode(&gv)));
    }
    if project_type == ModrinthProjectType::Mod {
        if let Some(slug) = loader.modrinth_slug() {
            let ld = serde_json::to_string(&vec![slug]).map_err(|e| e.to_string())?;
            query_parts.push(format!("loaders={}", urlencoding::encode(&ld)));
        }
    }

    let qs = if query_parts.is_empty() {
        String::new()
    } else {
        format!("?{}", query_parts.join("&"))
    };
    let url = format!("https://api.modrinth.com/v2/project/{project_id}/version{qs}");

    let resp = client
        .get(&url)
        .header("User-Agent", MODRINTH_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Ошибка получения версий мода: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Modrinth (versions) вернул HTTP {}",
            resp.status()
        ));
    }

    resp.json::<Vec<ModrinthVersion>>()
        .await
        .map_err(|e| format!("Ошибка JSON версий мода: {e}"))
}

async fn get_version_by_id(client: &Client, version_id: &str) -> Result<ModrinthVersion, String> {
    let url = format!("https://api.modrinth.com/v2/version/{version_id}");
    let resp = client
        .get(&url)
        .header("User-Agent", MODRINTH_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Ошибка получения версии зависимости: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Modrinth version {version_id} HTTP {}", resp.status()));
    }
    resp.json::<ModrinthVersion>()
        .await
        .map_err(|e| format!("Ошибка JSON версии: {e}"))
}

fn pick_best_version(versions: &[ModrinthVersion]) -> Option<&ModrinthVersion> {
    versions
        .iter()
        .find(|v| v.version_type == "release")
        .or_else(|| versions.iter().find(|v| v.version_type == "beta"))
        .or_else(|| versions.first())
}

fn pick_primary_file(version: &ModrinthVersion) -> Option<&ModrinthFile> {
    version
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| version.files.first())
}

/// Installs a Modrinth project (mod/resourcepack/shader) and recursively resolves required mod dependencies.
pub async fn install_modrinth_project(
    client: &Client,
    project_id: &str,
    explicit_version_id: Option<&str>,
    mc_version: &str,
    loader: ModLoader,
    project_type: ModrinthProjectType,
    target_dir: &Path,
) -> Result<Vec<String>, String> {
    tokio::fs::create_dir_all(target_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку {}: {e}", target_dir.display()))?;

    let mut installed_names = Vec::new();
    let mut visited_projects = HashSet::new();
    let mut queue: Vec<(Option<String>, Option<String>)> = vec![(
        Some(project_id.to_string()),
        explicit_version_id.map(str::to_string),
    )];

    while let Some((proj_opt, ver_opt)) = queue.pop() {
        if let Some(ref pid) = proj_opt {
            if !visited_projects.insert(pid.clone()) {
                continue;
            }
        }

        let version = if let Some(vid) = ver_opt {
            let v = get_version_by_id(client, &vid).await?;
            visited_projects.insert(v.project_id.clone());
            v
        } else if let Some(pid) = proj_opt {
            let versions =
                get_project_versions(client, &pid, mc_version, loader, project_type).await?;
            let best = pick_best_version(&versions).ok_or_else(|| {
                format!(
                    "Нет совместимых файлов для Minecraft {mc_version} ({})",
                    loader.short_name()
                )
            })?;
            best.clone()
        } else {
            continue;
        };

        let file = pick_primary_file(&version)
            .ok_or_else(|| format!("У версии {} отсутствуют файлы для скачивания.", version.name))?;

        let dest = target_dir.join(&file.filename);
        let disabled_dest = target_dir.join(format!("{}.disabled", file.filename));
        if disabled_dest.exists() && !dest.exists() {
            std::fs::rename(&disabled_dest, &dest)
                .map_err(|e| format!("Не удалось включить {}: {e}", file.filename))?;
            installed_names.push(file.filename.clone());
        } else if !dest.exists() {
            download_and_verify_file(client, file, &dest).await?;
            installed_names.push(file.filename.clone());
        }
        record_modrinth_install(
            target_dir,
            &file.filename,
            &version.project_id,
            &version.id,
        );
        cleanup_other_project_files(target_dir, &version.project_id, &file.filename);

        if project_type == ModrinthProjectType::Mod {
            for dep in &version.dependencies {
                if dep.dependency_type == "required" {
                    if let Some(ref dep_pid) = dep.project_id {
                        if !visited_projects.contains(dep_pid) {
                            let resolved_ver = if dep.version_id.is_some() {
                                dep.version_id.clone()
                            } else {
                                // Try exact mc_version first, then fallback to any version for this loader
                                let exact = get_project_versions(
                                    client,
                                    dep_pid,
                                    mc_version,
                                    loader,
                                    ModrinthProjectType::Mod,
                                )
                                .await
                                .ok()
                                .and_then(|vs| pick_best_version(&vs).map(|v| v.id.clone()));

                                match exact {
                                    Some(id) => Some(id),
                                    None => get_project_versions(
                                        client,
                                        dep_pid,
                                        "",
                                        loader,
                                        ModrinthProjectType::Mod,
                                    )
                                    .await
                                    .ok()
                                    .and_then(|vs| pick_best_version(&vs).map(|v| v.id.clone())),
                                }
                            };
                            if let Some(vid) = resolved_ver {
                                queue.push((Some(dep_pid.clone()), Some(vid)));
                            }
                        }
                    } else if let Some(ref dep_vid) = dep.version_id {
                        queue.push((None, Some(dep_vid.clone())));
                    }
                }
            }
        }
    }

    Ok(installed_names)
}

async fn download_and_verify_file(
    client: &Client,
    file: &ModrinthFile,
    dest: &Path,
) -> Result<(), String> {
    let bytes = client
        .get(&file.url)
        .header("User-Agent", MODRINTH_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Ошибка скачивания {}: {e}", file.filename))?
        .error_for_status()
        .map_err(|e| format!("HTTP ошибка скачивания {}: {e}", file.filename))?
        .bytes()
        .await
        .map_err(|e| format!("Ошибка чтения потока {}: {e}", file.filename))?;

    if let Some(expected_sha512) = file.hashes.get("sha512") {
        let actual = hex::encode(Sha512::digest(&bytes));
        if !actual.eq_ignore_ascii_case(expected_sha512) {
            return Err(format!(
                "Контрольная сумма SHA-512 не совпала для {}",
                file.filename
            ));
        }
    }

    tokio::fs::write(dest, &bytes)
        .await
        .map_err(|e| format!("Не удалось записать {}: {e}", dest.display()))?;
    Ok(())
}

/// Scans `<instance_dir>/mods` and parses mod metadata from `.jar` / `.jar.disabled` files.
pub fn scan_installed_mods(mods_dir: &Path) -> Vec<InstalledMod> {
    let mut result = Vec::new();
    let Ok(entries) = std::fs::read_dir(mods_dir) else {
        return result;
    };
    let meta_map = load_modrinth_manifest(mods_dir);

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        let enabled = if file_name.ends_with(".jar") {
            true
        } else if file_name.ends_with(".jar.disabled") {
            false
        } else {
            continue;
        };

        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let parsed = parse_mod_jar_metadata(&path).unwrap_or_else(|| {
            let fallback_name = file_name
                .trim_end_matches(".disabled")
                .trim_end_matches(".jar")
                .to_string();
            ParsedModMeta {
                mod_id: fallback_name.clone(),
                name: fallback_name,
                version: "?".to_string(),
                description: String::new(),
                loader_hint: "JAR".to_string(),
                icon_data_url: extract_zip_icon_data_url(&path),
            }
        });

        let base_key = file_name.trim_end_matches(".disabled");
        let mr_rec = meta_map.get(base_key);

        result.push(InstalledMod {
            file_name,
            file_path: path,
            enabled,
            name: parsed.name,
            version: parsed.version,
            mod_id: parsed.mod_id,
            description: parsed.description,
            loader_hint: parsed.loader_hint,
            size_bytes,
            modrinth_project_id: mr_rec.map(|r| r.project_id.clone()),
            modrinth_version_id: mr_rec.map(|r| r.version_id.clone()),
            icon_data_url: parsed.icon_data_url,
        });
    }

    result.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    result
}

/// Scans `<instance_dir>/mods` plus `resourcepacks/` and `shaderpacks/` for a complete Java add-ons list.
pub fn scan_all_instance_addons(inst_dir: &Path) -> Vec<InstalledMod> {
    let mut result = scan_installed_mods(&inst_dir.join("mods"));

    for (folder, hint, default_desc) in [
        ("resourcepacks", "ResourcePack", "Ресурс-пак"),
        ("shaderpacks", "Shader", "Шейдер-пак"),
    ] {
        let dir = inst_dir.join(folder);
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        let meta_map = load_modrinth_manifest(&dir);
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let file_name = entry.file_name().to_string_lossy().to_string();
            let lower = file_name.to_lowercase();
            let enabled = if lower.ends_with(".zip") {
                true
            } else if lower.ends_with(".zip.disabled") {
                false
            } else {
                continue;
            };
            let base_key = file_name.strip_suffix(".disabled").unwrap_or(&file_name);
            let base_lower = base_key.to_lowercase();
            if folder == "resourcepacks"
                && (base_lower == "skyline-skin.zip" || base_lower == "skyline-branding.zip")
            {
                continue;
            }
            let stem = Path::new(base_key)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(base_key)
                .to_string();
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let mr_rec = meta_map.get(base_key);
            let icon_data_url = extract_zip_icon_data_url(&path);
            result.push(InstalledMod {
                file_name,
                file_path: path,
                enabled,
                name: stem.clone(),
                version: hint.to_string(),
                mod_id: format!("{folder}:{stem}"),
                description: default_desc.to_string(),
                loader_hint: hint.to_string(),
                size_bytes,
                modrinth_project_id: mr_rec.map(|r| r.project_id.clone()),
                modrinth_version_id: mr_rec.map(|r| r.version_id.clone()),
                icon_data_url,
            });
        }
    }

    result.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    result
}

fn manifest_path(dir: &Path) -> PathBuf {
    dir.join(".rustmc-modrinth.json")
}

fn load_modrinth_manifest(dir: &Path) -> HashMap<String, ModrinthInstallRecord> {
    std::fs::read_to_string(manifest_path(dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn record_modrinth_install(dir: &Path, filename: &str, project_id: &str, version_id: &str) {
    let mut map = load_modrinth_manifest(dir);
    map.insert(
        filename.to_string(),
        ModrinthInstallRecord {
            project_id: project_id.to_string(),
            version_id: version_id.to_string(),
        },
    );
    if let Ok(json) = serde_json::to_string_pretty(&map) {
        let _ = std::fs::write(manifest_path(dir), json);
    }
}

#[derive(Clone)]
struct ParsedModMeta {
    mod_id: String,
    name: String,
    version: String,
    description: String,
    loader_hint: String,
    icon_data_url: Option<String>,
}

type ModArchiveCacheKey = (PathBuf, u64, u128);

fn file_cache_key(path: &Path) -> Option<ModArchiveCacheKey> {
    let meta = std::fs::metadata(path).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Some((path.to_path_buf(), meta.len(), mtime))
}

fn mod_jar_meta_cache() -> &'static Mutex<HashMap<ModArchiveCacheKey, Option<ParsedModMeta>>> {
    static CACHE: OnceLock<Mutex<HashMap<ModArchiveCacheKey, Option<ParsedModMeta>>>> =
        OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn mod_zip_icon_cache() -> &'static Mutex<HashMap<ModArchiveCacheKey, Option<String>>> {
    static CACHE: OnceLock<Mutex<HashMap<ModArchiveCacheKey, Option<String>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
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

fn extract_icon_paths_from_json_value(val: &serde_json::Value) -> Vec<String> {
    match val {
        serde_json::Value::String(s) => {
            let clean = s.trim();
            if clean.is_empty() {
                Vec::new()
            } else {
                vec![clean.to_string()]
            }
        }
        serde_json::Value::Object(map) => {
            let mut entries: Vec<(u32, String)> = map
                .iter()
                .filter_map(|(k, v)| {
                    let s = v.as_str()?.trim();
                    if s.is_empty() {
                        return None;
                    }
                    let size = k.parse::<u32>().unwrap_or(0);
                    Some((size, s.to_string()))
                })
                .collect();
            entries.sort_by(|a, b| b.0.cmp(&a.0));
            entries.into_iter().map(|(_, p)| p).collect()
        }
        _ => Vec::new(),
    }
}

fn extract_icon_from_zip(
    archive: &mut zip::ZipArchive<std::fs::File>,
    preferred: &[String],
) -> Option<String> {
    let mut candidates: Vec<String> = Vec::new();
    for pref in preferred {
        let clean = pref.trim().trim_start_matches("./").trim_start_matches('/');
        if !clean.is_empty() && !candidates.iter().any(|c| c.eq_ignore_ascii_case(clean)) {
            candidates.push(clean.to_string());
        }
    }
    for fallback in ["icon.png", "pack.png", "logo.png"] {
        if !candidates.iter().any(|c| c.eq_ignore_ascii_case(fallback)) {
            candidates.push(fallback.to_string());
        }
    }

    for candidate in candidates {
        let Ok(mut f) = archive.by_name(&candidate) else {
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

fn extract_zip_icon_data_url(path: &Path) -> Option<String> {
    if let Some(key) = file_cache_key(path) {
        if let Ok(guard) = mod_zip_icon_cache().lock() {
            if let Some(cached) = guard.get(&key) {
                return cached.clone();
            }
        }
        let icon = std::fs::File::open(path)
            .ok()
            .and_then(|file| zip::ZipArchive::new(file).ok())
            .and_then(|mut archive| extract_icon_from_zip(&mut archive, &[]));
        if let Ok(mut guard) = mod_zip_icon_cache().lock() {
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(key, icon.clone());
        }
        return icon;
    }
    let file = std::fs::File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;
    extract_icon_from_zip(&mut archive, &[])
}

fn parse_mod_jar_metadata(jar_path: &Path) -> Option<ParsedModMeta> {
    if let Some(key) = file_cache_key(jar_path) {
        if let Ok(guard) = mod_jar_meta_cache().lock() {
            if let Some(cached) = guard.get(&key) {
                return cached.clone();
            }
        }
        let parsed = parse_mod_jar_metadata_uncached(jar_path);
        if let Ok(mut guard) = mod_jar_meta_cache().lock() {
            if guard.len() > 512 {
                guard.clear();
            }
            guard.insert(key, parsed.clone());
        }
        return parsed;
    }
    parse_mod_jar_metadata_uncached(jar_path)
}

fn parse_mod_jar_metadata_uncached(jar_path: &Path) -> Option<ParsedModMeta> {
    let file = std::fs::File::open(jar_path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;

    // 1. Fabric (`fabric.mod.json`)
    let fabric_json = archive.by_name("fabric.mod.json").ok().and_then(|mut f| {
        let mut s = String::new();
        f.read_to_string(&mut s).ok().map(|_| s)
    });
    if let Some(s) = fabric_json {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
            let id = v.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let name = v
                .get("name")
                .and_then(|x| x.as_str())
                .unwrap_or(&id)
                .to_string();
            let version = v
                .get("version")
                .and_then(|x| x.as_str())
                .unwrap_or("?")
                .to_string();
            let description = v
                .get("description")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
            let icon_paths = v
                .get("icon")
                .map(extract_icon_paths_from_json_value)
                .unwrap_or_default();
            let icon_data_url = extract_icon_from_zip(&mut archive, &icon_paths);
            return Some(ParsedModMeta {
                mod_id: id,
                name,
                version,
                description,
                loader_hint: "Fabric".to_string(),
                icon_data_url,
            });
        }
    }

    // 2. Quilt (`quilt.mod.json`)
    let quilt_json = archive.by_name("quilt.mod.json").ok().and_then(|mut f| {
        let mut s = String::new();
        f.read_to_string(&mut s).ok().map(|_| s)
    });
    if let Some(s) = quilt_json {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
            if let Some(ql) = v.get("quilt_loader") {
                let id = ql.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
                let version = ql
                    .get("version")
                    .and_then(|x| x.as_str())
                    .unwrap_or("?")
                    .to_string();
                let meta = ql.get("metadata");
                let name = meta
                    .and_then(|m| m.get("name"))
                    .and_then(|x| x.as_str())
                    .unwrap_or(&id)
                    .to_string();
                let description = meta
                    .and_then(|m| m.get("description"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let icon_paths = meta
                    .and_then(|m| m.get("icon"))
                    .map(extract_icon_paths_from_json_value)
                    .unwrap_or_default();
                let icon_data_url = extract_icon_from_zip(&mut archive, &icon_paths);
                return Some(ParsedModMeta {
                    mod_id: id,
                    name,
                    version,
                    description,
                    loader_hint: "Quilt".to_string(),
                    icon_data_url,
                });
            }
        }
    }

    // 3. NeoForge / Forge (`META-INF/neoforge.mods.toml` or `META-INF/mods.toml`)
    for (toml_name, hint) in [
        ("META-INF/neoforge.mods.toml", "NeoForge"),
        ("META-INF/mods.toml", "Forge"),
    ] {
        let toml_txt = archive.by_name(toml_name).ok().and_then(|mut f| {
            let mut s = String::new();
            f.read_to_string(&mut s).ok().map(|_| s)
        });
        if let Some(s) = toml_txt {
            if let Ok(val) = s.parse::<toml::Value>() {
                if let Some(first_mod) = val
                    .get("mods")
                    .and_then(|m| m.as_array())
                    .and_then(|a| a.first())
                {
                    let id = first_mod
                        .get("modId")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    let name = first_mod
                        .get("displayName")
                        .and_then(|x| x.as_str())
                        .unwrap_or(&id)
                        .to_string();
                    let version = first_mod
                        .get("version")
                        .and_then(|x| x.as_str())
                        .unwrap_or("?")
                        .to_string();
                    let description = first_mod
                        .get("description")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let logo_paths: Vec<String> = first_mod
                        .get("logoFile")
                        .or_else(|| val.get("logoFile"))
                        .and_then(|x| x.as_str())
                        .map(str::trim)
                        .filter(|p| !p.is_empty())
                        .map(|p| vec![p.to_string()])
                        .unwrap_or_default();
                    let icon_data_url = extract_icon_from_zip(&mut archive, &logo_paths);
                    return Some(ParsedModMeta {
                        mod_id: id,
                        name,
                        version,
                        description,
                        loader_hint: hint.to_string(),
                        icon_data_url,
                    });
                }
            }
        }
    }

    None
}

pub fn toggle_mod_enabled(entry: &InstalledMod) -> Result<(), String> {
    let target = if entry.enabled {
        let mut p = entry.file_path.as_os_str().to_os_string();
        p.push(".disabled");
        PathBuf::from(p)
    } else {
        let s = entry.file_path.to_string_lossy();
        let trimmed = s.strip_suffix(".disabled").unwrap_or(&s);
        PathBuf::from(trimmed)
    };
    std::fs::rename(&entry.file_path, &target)
        .map_err(|e| format!("Не удалось переименовать файл мода: {e}"))
}

pub fn delete_mod(entry: &InstalledMod) -> Result<(), String> {
    std::fs::remove_file(&entry.file_path)
        .map_err(|e| format!("Не удалось удалить файл мода: {e}"))?;
    if let Some(dir) = entry.file_path.parent() {
        let mut map = load_modrinth_manifest(dir);
        let key = entry.file_name.trim_end_matches(".disabled");
        if map.remove(key).is_some() {
            if let Ok(json) = serde_json::to_string_pretty(&map) {
                let _ = std::fs::write(manifest_path(dir), json);
            }
        }
    }
    Ok(())
}

pub fn cleanup_other_project_files(dir: &Path, project_id: &str, keep_filename: &str) {
    let mut map = load_modrinth_manifest(dir);
    let mut to_remove = Vec::new();
    for (fname, rec) in &map {
        if rec.project_id == project_id && fname != keep_filename {
            let p1 = dir.join(fname);
            let p2 = dir.join(format!("{fname}.disabled"));
            let _ = std::fs::remove_file(&p1);
            let _ = std::fs::remove_file(&p2);
            to_remove.push(fname.clone());
        }
    }
    if !to_remove.is_empty() {
        for k in to_remove {
            map.remove(&k);
        }
        if let Ok(json) = serde_json::to_string_pretty(&map) {
            let _ = std::fs::write(manifest_path(dir), json);
        }
    }
}

pub fn import_local_mods(files: &[PathBuf], mods_dir: &Path) -> Result<usize, String> {
    std::fs::create_dir_all(mods_dir)
        .map_err(|e| format!("Не удалось создать папку mods: {e}"))?;
    let mut count = 0;
    for src in files {
        if let Some(name) = src.file_name() {
            let dest = mods_dir.join(name);
            std::fs::copy(src, &dest)
                .map_err(|e| format!("Не удалось скопировать {}: {e}", src.display()))?;
            count += 1;
        }
    }
    Ok(count)
}

pub fn default_vanilla_mods_dir() -> Option<PathBuf> {
    let base = directories::BaseDirs::new()?;
    let p = base.data_dir().join(".minecraft").join("mods");
    if p.is_dir() {
        Some(p)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    #[test]
    fn scans_toggles_and_deletes_fabric_and_forge_mods() {
        let tmp = std::env::temp_dir().join(format!(
            "rustmc-mods-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&tmp).unwrap();

        // Create fake Fabric mod jar
        let fabric_jar = tmp.join("sodium-test.jar");
        {
            let f = std::fs::File::create(&fabric_jar).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            zw.start_file("fabric.mod.json", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(br#"{"id":"sodium","name":"Sodium","version":"0.6.0","description":"Fast renderer"}"#)
                .unwrap();
            zw.finish().unwrap();
        }

        // Create fake Forge mod jar
        let forge_jar = tmp.join("jei-test.jar");
        {
            let f = std::fs::File::create(&forge_jar).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            zw.start_file("META-INF/mods.toml", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(
                br#"[[mods]]
modId="jei"
version="15.2.0"
displayName="Just Enough Items"
description="Recipe viewer"
"#,
            )
            .unwrap();
            zw.finish().unwrap();
        }

        let scanned = scan_installed_mods(&tmp);
        assert_eq!(scanned.len(), 2);
        let jei = scanned.iter().find(|m| m.mod_id == "jei").unwrap();
        assert_eq!(jei.name, "Just Enough Items");
        assert_eq!(jei.loader_hint, "Forge");
        assert!(jei.enabled);

        let sodium = scanned.iter().find(|m| m.mod_id == "sodium").unwrap();
        assert_eq!(sodium.name, "Sodium");
        assert_eq!(sodium.loader_hint, "Fabric");

        toggle_mod_enabled(sodium).unwrap();
        let after_toggle = scan_installed_mods(&tmp);
        let sodium_disabled = after_toggle.iter().find(|m| m.mod_id == "sodium").unwrap();
        assert!(!sodium_disabled.enabled);
        assert!(sodium_disabled.file_name.ends_with(".jar.disabled"));

        delete_mod(sodium_disabled).unwrap();
        assert_eq!(scan_installed_mods(&tmp).len(), 1);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn scans_toggles_and_deletes_resourcepacks_and_shaders_excluding_skyline_packs() {
        let tmp = std::env::temp_dir().join(format!(
            "rustmc-addons-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(tmp.join("mods")).unwrap();
        std::fs::create_dir_all(tmp.join("resourcepacks")).unwrap();
        std::fs::create_dir_all(tmp.join("shaderpacks")).unwrap();

        std::fs::write(tmp.join("resourcepacks").join("skyline-skin.zip"), b"skip").unwrap();
        std::fs::write(tmp.join("resourcepacks").join("skyline-branding.zip"), b"skip").unwrap();
        std::fs::write(tmp.join("resourcepacks").join("Faithful.zip"), b"pack").unwrap();
        std::fs::write(tmp.join("shaderpacks").join("Complementary.zip"), b"shader").unwrap();

        let addons = scan_all_instance_addons(&tmp);
        assert_eq!(addons.len(), 2);
        assert!(!addons.iter().any(|a| a.file_name.contains("skyline-")));

        let rp = addons.iter().find(|a| a.loader_hint == "ResourcePack").unwrap().clone();
        toggle_mod_enabled(&rp).unwrap();
        let toggled = scan_all_instance_addons(&tmp);
        let rp_off = toggled.iter().find(|a| a.loader_hint == "ResourcePack").unwrap().clone();
        assert!(!rp_off.enabled);
        assert!(rp_off.file_name.ends_with(".zip.disabled"));

        delete_mod(&rp_off).unwrap();
        assert_eq!(scan_all_instance_addons(&tmp).len(), 1);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn extracts_icons_from_fabric_forge_and_resourcepack_archives() {
        let tmp = std::env::temp_dir().join(format!(
            "rustmc-mod-icons-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(tmp.join("mods")).unwrap();
        std::fs::create_dir_all(tmp.join("resourcepacks")).unwrap();

        let png_bytes: &[u8] = &[
            0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, b'I', b'H',
            b'D', b'R',
        ];

        // Fabric JAR with assets/<id>/icon.png
        {
            let f = std::fs::File::create(tmp.join("mods").join("fabric-icon.jar")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            zw.start_file("fabric.mod.json", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(br#"{"id":"myfab","name":"MyFab","version":"1.0.0","icon":"assets/myfab/icon.png"}"#)
                .unwrap();
            zw.start_file("assets/myfab/icon.png", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(png_bytes).unwrap();
            zw.finish().unwrap();
        }

        // Forge JAR with logoFile
        {
            let f = std::fs::File::create(tmp.join("mods").join("forge-logo.jar")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            zw.start_file("META-INF/mods.toml", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(
                br#"[[mods]]
modId="myforge"
version="2.0.0"
displayName="MyForge"
logoFile="logo.png"
"#,
            )
            .unwrap();
            zw.start_file("logo.png", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(png_bytes).unwrap();
            zw.finish().unwrap();
        }

        // Resource pack ZIP with pack.png
        {
            let f = std::fs::File::create(tmp.join("resourcepacks").join("cool-pack.zip")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            zw.start_file("pack.png", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(png_bytes).unwrap();
            zw.finish().unwrap();
        }

        let addons = scan_all_instance_addons(&tmp);
        assert_eq!(addons.len(), 3);
        for item in &addons {
            let icon = item
                .icon_data_url
                .as_deref()
                .expect("expected extracted icon_data_url");
            assert!(
                icon.starts_with("data:image/png;base64,"),
                "unexpected icon header for {}: {icon}",
                item.file_name
            );
        }

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
