use crate::auth::ensure_authlib_injector;
use crate::config::instance_dir;
use crate::java::{discover_java_installations, inspect_java, select_best_java};
use crate::models::{Account, AccountKind, Instance, LaunchProgress, ModLoader};
use futures::stream::{FuturesUnordered, StreamExt};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc::Sender, Arc, Mutex};
use tokio::sync::Semaphore;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const MOJANG_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McVersionEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub url: String,
    #[serde(rename = "releaseTime")]
    pub release_time: String,
}

#[derive(Debug, Clone, Deserialize)]
struct VersionManifest {
    versions: Vec<McVersionEntry>,
}

#[derive(Debug, Clone, Deserialize)]
struct FabricLoaderEntry {
    loader: FabricLoaderMeta,
}

#[derive(Debug, Clone, Deserialize)]
struct FabricLoaderMeta {
    version: String,
    #[serde(default)]
    stable: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct NeoForgeVersionsResp {
    versions: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct ForgePromotionsResp {
    promos: HashMap<String, String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct VersionJson {
    id: String,
    inherits_from: Option<String>,
    jar: Option<String>,
    #[serde(rename = "type")]
    version_type: Option<String>,
    main_class: Option<String>,
    minecraft_arguments: Option<String>,
    arguments: Option<ArgumentsJson>,
    #[serde(default)]
    libraries: Vec<LibraryJson>,
    downloads: Option<VersionDownloadsJson>,
    asset_index: Option<AssetIndexInfo>,
    assets: Option<String>,
    java_version: Option<JavaVersionInfo>,
}

#[derive(Debug, Clone, Deserialize, Default)]
struct ArgumentsJson {
    #[serde(default)]
    game: Vec<serde_json::Value>,
    #[serde(default)]
    jvm: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct JavaVersionInfo {
    major_version: u32,
}

#[derive(Debug, Clone, Deserialize)]
struct VersionDownloadsJson {
    client: Option<DownloadArtifact>,
    server: Option<DownloadArtifact>,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetIndexInfo {
    id: String,
    sha1: Option<String>,
    url: String,
}

#[derive(Debug, Clone, Deserialize)]
struct LibraryJson {
    name: String,
    url: Option<String>,
    downloads: Option<LibraryDownloadsJson>,
    #[serde(default)]
    rules: Vec<RuleJson>,
    natives: Option<HashMap<String, String>>,
    extract: Option<ExtractJson>,
}

#[derive(Debug, Clone, Deserialize)]
struct LibraryDownloadsJson {
    artifact: Option<DownloadArtifact>,
    classifiers: Option<HashMap<String, DownloadArtifact>>,
}

#[derive(Debug, Clone, Deserialize)]
struct DownloadArtifact {
    path: Option<String>,
    sha1: Option<String>,
    size: Option<u64>,
    url: String,
}

#[derive(Debug, Clone, Deserialize)]
struct RuleJson {
    action: String,
    os: Option<RuleOsJson>,
    features: Option<HashMap<String, bool>>,
}

#[derive(Debug, Clone, Deserialize)]
struct RuleOsJson {
    name: Option<String>,
    arch: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct ExtractJson {
    #[serde(default)]
    exclude: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetIndexFile {
    #[serde(default)]
    virtual_assets: bool,
    #[serde(rename = "virtual", default)]
    is_virtual: bool,
    #[serde(default)]
    map_to_resources: bool,
    objects: HashMap<String, AssetObject>,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetObject {
    hash: String,
    size: u64,
}

pub async fn fetch_mc_versions(
    client: &Client,
    data_dir: &Path,
) -> Result<Vec<McVersionEntry>, String> {
    let cache_path = data_dir.join("cache").join("version_manifest_v2.json");
    match client.get(MOJANG_MANIFEST_URL).send().await {
        Ok(resp) if resp.status().is_success() => {
            let text = resp
                .text()
                .await
                .map_err(|e| format!("Ошибка чтения списка версий Minecraft: {e}"))?;
            if let Some(p) = cache_path.parent() {
                let _ = tokio::fs::create_dir_all(p).await;
            }
            let _ = tokio::fs::write(&cache_path, text.as_bytes()).await;
            let parsed: VersionManifest = serde_json::from_str(&text)
                .map_err(|e| format!("Ошибка JSON манифеста версий: {e}"))?;
            Ok(parsed.versions)
        }
        Err(e) => {
            if cache_path.exists() {
                let text = tokio::fs::read_to_string(&cache_path)
                    .await
                    .map_err(|io_e| format!("Ошибка сети ({e}) и кэша ({io_e})"))?;
                let parsed: VersionManifest = serde_json::from_str(&text)
                    .map_err(|je| format!("Ошибка кэша версий: {je}"))?;
                Ok(parsed.versions)
            } else {
                Err(format!("Не удалось загрузить версии Minecraft: {e}"))
            }
        }
        Ok(resp) => Err(format!("Mojang API вернул HTTP {}", resp.status())),
    }
}

pub async fn fetch_loader_versions(
    client: &Client,
    loader: ModLoader,
    mc_version: &str,
) -> Result<Vec<String>, String> {
    match loader {
        ModLoader::Vanilla => Ok(Vec::new()),
        ModLoader::Fabric => {
            let url = format!("https://meta.fabricmc.net/v2/versions/loader/{mc_version}");
            let mut entries: Vec<FabricLoaderEntry> = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Ошибка Fabric Meta: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Fabric не поддерживает {mc_version}: {e}"))?
                .json()
                .await
                .map_err(|e| format!("Ошибка JSON Fabric: {e}"))?;
            entries.sort_by_key(|e| !e.loader.stable);
            Ok(entries.into_iter().map(|e| e.loader.version).collect())
        }
        ModLoader::Quilt => {
            let url = format!("https://meta.quiltmc.org/v3/versions/loader/{mc_version}");
            let entries: Vec<FabricLoaderEntry> = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("Ошибка Quilt Meta: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Quilt не поддерживает {mc_version}: {e}"))?
                .json()
                .await
                .map_err(|e| format!("Ошибка JSON Quilt: {e}"))?;
            Ok(entries.into_iter().map(|e| e.loader.version).collect())
        }
        ModLoader::NeoForge => {
            let url = "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge";
            let resp: NeoForgeVersionsResp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Ошибка NeoForge Maven: {e}"))?
                .error_for_status()
                .map_err(|e| format!("HTTP ошибка NeoForge: {e}"))?
                .json()
                .await
                .map_err(|e| format!("Ошибка JSON NeoForge: {e}"))?;

            let prefix = neoforge_prefix_for_mc(mc_version);
            let mut list: Vec<String> = resp
                .versions
                .into_iter()
                .filter(|v| v.starts_with(&prefix))
                .collect();
            list.reverse();
            Ok(list)
        }
        ModLoader::Forge => {
            let promos_url =
                "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";
            let promos: ForgePromotionsResp = client
                .get(promos_url)
                .send()
                .await
                .map_err(|e| format!("Ошибка Forge Promotions: {e}"))?
                .error_for_status()
                .map_err(|e| format!("HTTP ошибка Forge: {e}"))?
                .json()
                .await
                .map_err(|e| format!("Ошибка JSON Forge: {e}"))?;

            let mut out = Vec::new();
            for suffix in ["recommended", "latest"] {
                let key = format!("{mc_version}-{suffix}");
                if let Some(ver) = promos.promos.get(&key) {
                    if !out.contains(ver) {
                        out.push(ver.clone());
                    }
                }
            }
            if let Ok(xml) = client
                .get("https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml")
                .send()
                .await
            {
                if let Ok(txt) = xml.text().await {
                    let prefix = format!("{mc_version}-");
                    let mut extra = Vec::new();
                    for part in txt.split("<version>").skip(1) {
                        if let Some(ver) = part.split("</version>").next() {
                            if let Some(stripped) = ver.strip_prefix(&prefix) {
                                let s = stripped.to_string();
                                if !out.contains(&s) && !extra.contains(&s) {
                                    extra.push(s);
                                }
                            }
                        }
                    }
                    extra.reverse();
                    out.extend(extra.into_iter().take(25));
                }
            }
            Ok(out)
        }
    }
}

fn neoforge_prefix_for_mc(mc_version: &str) -> String {
    if let Some(rest) = mc_version.strip_prefix("1.") {
        if rest.contains('.') {
            format!("{rest}.")
        } else {
            format!("{rest}.0.")
        }
    } else {
        format!("{mc_version}.")
    }
}

fn send_progress(tx: &Sender<LaunchProgress>, msg: LaunchProgress) {
    let _ = tx.send(msg);
}

pub async fn ensure_vanilla_server_jar_and_java(
    client: &Client,
    data_dir: &Path,
    mc_version: &str,
    tx: Option<&Sender<LaunchProgress>>,
) -> Result<(PathBuf, PathBuf, u32), String> {
    let json_path = ensure_vanilla_json(client, data_dir, mc_version).await?;
    let txt = tokio::fs::read_to_string(&json_path)
        .await
        .map_err(|e| format!("Ошибка чтения {mc_version}.json: {e}"))?;
    let vjson: VersionJson = serde_json::from_str(&txt)
        .map_err(|e| format!("Ошибка парсинга {mc_version}.json: {e}"))?;

    let ver_dir = data_dir.join("versions").join(mc_version);
    tokio::fs::create_dir_all(&ver_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку версии: {e}"))?;
    let server_jar = ver_dir.join(format!("{mc_version}-server.jar"));
    if let Some(dl) = vjson.downloads.as_ref().and_then(|d| d.server.as_ref()) {
        ensure_file_downloaded(client, &dl.url, &server_jar, dl.sha1.as_deref(), dl.size).await?;
    } else {
        return Err(format!("Серверный JAR недоступен для Minecraft {mc_version}."));
    }

    let required_java = vjson
        .java_version
        .as_ref()
        .map(|j| j.major_version)
        .unwrap_or(8);
    let java_exe = resolve_or_download_java_for_major(client, data_dir, None, required_java, tx).await?;
    Ok((server_jar, java_exe, required_java))
}

pub async fn resolve_or_download_java_for_major(
    client: &Client,
    data_dir: &Path,
    manual_path: Option<&str>,
    required_major: u32,
    tx: Option<&Sender<LaunchProgress>>,
) -> Result<PathBuf, String> {
    if let Some(manual) = manual_path {
        let p = PathBuf::from(manual);
        if p.exists() {
            if let Some(info) = inspect_java(&p) {
                if info.major_version < required_major {
                    return Err(format!(
                        "Выбранная Java {} (версия {}) устарела: требуется Java {required_major}+.",
                        p.display(),
                        info.major_version
                    ));
                }
            }
            return Ok(p);
        }
    }

    let installs = discover_java_installations(data_dir);
    if let Some(best) = select_best_java(&installs, required_major) {
        // Legacy Minecraft (<= 1.16.5, Java 8) often fails on Java 21+; install Java 8 automatically if missing.
        let need_legacy_exact = required_major <= 8 && best.major_version > 11;
        if !need_legacy_exact {
            return Ok(best.path);
        }
    }

    if let Some(t) = tx {
        let _ = t.send(LaunchProgress::Stage(format!(
            "Установка Java {required_major} (Adoptium JRE)..."
        )));
    }
    match crate::java::download_adoptium_jre(client, data_dir, required_major).await {
        Ok(dl) => Ok(dl.path),
        Err(err) => {
            if let Some(fallback) = select_best_java(&installs, required_major) {
                Ok(fallback.path)
            } else {
                Err(format!(
                    "Не удалось найти или скачать Java {required_major}: {err}"
                ))
            }
        }
    }
}

pub async fn ensure_vanilla_client_and_server_jars(
    client: &Client,
    data_dir: &Path,
    mc_version: &str,
    override_json: Option<&Path>,
    tx: Option<&Sender<LaunchProgress>>,
) -> Result<(PathBuf, PathBuf), String> {
    let (dummy_tx, _dummy_rx) = std::sync::mpsc::channel::<LaunchProgress>();
    let log_tx = tx.unwrap_or(&dummy_tx);

    let json_path = ensure_vanilla_json(client, data_dir, mc_version).await?;
    let active_json = override_json.filter(|p| p.is_file()).unwrap_or(&json_path);
    let txt = tokio::fs::read_to_string(active_json)
        .await
        .map_err(|e| format!("Ошибка чтения {mc_version}.json: {e}"))?;
    let vjson: VersionJson = serde_json::from_str(&txt)
        .map_err(|e| format!("Ошибка парсинга {mc_version}.json: {e}"))?;

    let ver_dir = data_dir.join("versions").join(mc_version);
    let client_jar = ver_dir.join(format!("{mc_version}.jar"));
    let server_jar = ver_dir.join(format!("{mc_version}-server.jar"));

    if let Some(dl) = vjson.downloads.as_ref().and_then(|d| d.client.as_ref()) {
        ensure_file_downloaded(client, &dl.url, &client_jar, dl.sha1.as_deref(), dl.size).await?;
    }
    if let Some(dl) = vjson.downloads.as_ref().and_then(|d| d.server.as_ref()) {
        ensure_file_downloaded(client, &dl.url, &server_jar, dl.sha1.as_deref(), dl.size).await?;
    } else {
        return Err(format!("Серверный JAR недоступен для Minecraft {mc_version}."));
    }

    let chain = if active_json == json_path {
        load_version_chain(data_dir, mc_version)?
    } else {
        vec![vjson]
    };
    let natives_dir = ver_dir.join("natives");
    let _ = tokio::fs::create_dir_all(&natives_dir).await;
    let _ = prepare_libraries(client, data_dir, &chain, &natives_dir, false, log_tx).await?;
    if let Some(vanilla_json) = chain.last() {
        let _ = prepare_assets(client, data_dir, vanilla_json, &ver_dir, log_tx).await?;
    }

    Ok((client_jar, server_jar))
}

pub async fn download_instance_files(
    client: Client,
    data_dir: PathBuf,
    instance: Instance,
    tx: Sender<LaunchProgress>,
) -> Result<(), String> {
    let inst_dir = instance_dir(&data_dir, &instance);
    tokio::fs::create_dir_all(&inst_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку профиля: {e}"))?;
    tokio::fs::create_dir_all(inst_dir.join("mods"))
        .await
        .map_err(|e| format!("Не удалось создать папку mods: {e}"))?;

    let launcher_profiles = data_dir.join("launcher_profiles.json");
    if !launcher_profiles.exists() {
        let _ = tokio::fs::write(&launcher_profiles, r#"{"profiles":{}}"#).await;
    }

    send_progress(
        &tx,
        LaunchProgress::Stage(format!("Загрузка метаданных Minecraft {}...", instance.mc_version)),
    );
    ensure_vanilla_json(&client, &data_dir, &instance.mc_version).await?;

    let target_version_id = ensure_mod_loader(&client, &data_dir, &instance, &tx).await?;
    let chain = load_version_chain(&data_dir, &target_version_id)?;
    let vanilla_json = chain
        .last()
        .ok_or_else(|| "Пустая цепочка версий".to_string())?;

    let main_jar_path = data_dir
        .join("versions")
        .join(&vanilla_json.id)
        .join(format!("{}.jar", vanilla_json.id));
    let natives_dir = data_dir
        .join("versions")
        .join(&target_version_id)
        .join("natives");
    tokio::fs::create_dir_all(&natives_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку natives: {e}"))?;

    let has_custom_res = instance.window_width.is_some() && instance.window_height.is_some();
    let main_jar_dl = vanilla_json.downloads.as_ref().and_then(|d| d.client.as_ref()).cloned();
    let main_jar_check = main_jar_path.clone();
    let client_jar_fut = async {
        if let Some(dl) = main_jar_dl {
            if !file_matches_fast(&main_jar_check, dl.size) {
                ensure_file_downloaded(&client, &dl.url, &main_jar_check, dl.sha1.as_deref(), dl.size)
                    .await?;
            }
        }
        Ok::<(), String>(())
    };
    let libs_fut = prepare_libraries(&client, &data_dir, &chain, &natives_dir, has_custom_res, &tx);
    let assets_fut = prepare_assets(&client, &data_dir, vanilla_json, &inst_dir, &tx);
    let (_, _, _) = tokio::try_join!(client_jar_fut, libs_fut, assets_fut)?;
    send_progress(
        &tx,
        LaunchProgress::Log(format!("Файлы версии {} готовы!", instance.mc_version)),
    );
    Ok(())
}

#[derive(Debug, Clone)]
pub struct PreparedJavaLaunch {
    pub java_exe: PathBuf,
    pub inst_dir: PathBuf,
    pub jvm_args: Vec<String>,
    pub main_class: String,
    pub game_args: Vec<String>,
    pub required_java: u32,
}

pub async fn build_java_launch_plan(
    client: Client,
    data_dir: PathBuf,
    instance: Instance,
    account: Account,
    tx: Sender<LaunchProgress>,
) -> Result<PreparedJavaLaunch, String> {
    let inst_dir = instance_dir(&data_dir, &instance);
    tokio::fs::create_dir_all(&inst_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку профиля: {e}"))?;
    tokio::fs::create_dir_all(inst_dir.join("mods"))
        .await
        .map_err(|e| format!("Не удалось создать папку mods: {e}"))?;

    // 1. Ensure launcher_profiles.json exists in data_dir (needed for Forge/NeoForge installers)
    let launcher_profiles = data_dir.join("launcher_profiles.json");
    if !launcher_profiles.exists() {
        let _ = tokio::fs::write(&launcher_profiles, r#"{"profiles":{}}"#).await;
    }

    // 2. Ensure Vanilla version JSON exists
    send_progress(
        &tx,
        LaunchProgress::Stage(format!("Проверка метаданных Minecraft {}...", instance.mc_version)),
    );
    ensure_vanilla_json(&client, &data_dir, &instance.mc_version).await?;

    // 3. Ensure Mod Loader JSON / installation
    let target_version_id = ensure_mod_loader(
        &client,
        &data_dir,
        &instance,
        &tx,
    )
    .await?;

    // 4. Resolve version inheritance chain [child, ..., vanilla]
    let chain = load_version_chain(&data_dir, &target_version_id)?;
    let vanilla_json = chain
        .last()
        .ok_or_else(|| "Пустая цепочка версий".to_string())?;

    let required_java = chain
        .iter()
        .find_map(|v| v.java_version.as_ref().map(|j| j.major_version))
        .unwrap_or(8);

    // 5. Select Java (auto-downloads Adoptium JRE if missing)
    let java_exe = resolve_or_download_java_for_major(
        &client,
        &data_dir,
        instance.java_path.as_deref(),
        required_java,
        Some(&tx),
    )
    .await?;
    send_progress(
        &tx,
        LaunchProgress::Log(format!(
            "Используется Java (требуется >= {required_java}): {}",
            java_exe.display()
        )),
    );

    // 6–8. Download Client JAR, libraries + natives, and assets concurrently
    send_progress(
        &tx,
        LaunchProgress::Stage("Проверка файлов клиента, библиотек и ресурсов...".to_string()),
    );
    let mut main_jar_path = data_dir
        .join("versions")
        .join(&vanilla_json.id)
        .join(format!("{}.jar", vanilla_json.id));

    let main_jar_dl = vanilla_json.downloads.as_ref().and_then(|d| d.client.as_ref()).cloned();
    let main_jar_check = main_jar_path.clone();

    let natives_dir = data_dir
        .join("versions")
        .join(&target_version_id)
        .join("natives");
    tokio::fs::create_dir_all(&natives_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку natives: {e}"))?;

    let has_custom_res = instance.window_width.is_some() && instance.window_height.is_some();
    let client_jar_fut = async {
        if let Some(dl) = main_jar_dl {
            if !file_matches_fast(&main_jar_check, dl.size) {
                ensure_file_downloaded(
                    &client,
                    &dl.url,
                    &main_jar_check,
                    dl.sha1.as_deref(),
                    dl.size,
                )
                .await?;
            }
        }
        Ok::<(), String>(())
    };
    let libs_fut = prepare_libraries(&client, &data_dir, &chain, &natives_dir, has_custom_res, &tx);
    let assets_fut = prepare_assets(&client, &data_dir, vanilla_json, &inst_dir, &tx);
    let (_, classpath_jars, (assets_index_id, assets_dir)) =
        tokio::try_join!(client_jar_fut, libs_fut, assets_fut)?;

    if let Some(custom_jar) = chain.iter().find_map(|v| v.jar.as_ref()) {
        let candidate = data_dir
            .join("versions")
            .join(custom_jar)
            .join(format!("{custom_jar}.jar"));
        if candidate.exists() {
            main_jar_path = candidate;
        }
    } else {
        let top_jar = data_dir
            .join("versions")
            .join(&target_version_id)
            .join(format!("{target_version_id}.jar"));
        if top_jar.exists() {
            main_jar_path = top_jar;
        }
    }

    // 9. Auth setup (Offline vs Ely.by + authlib-injector)
    let mut jvm_extra_auth: Vec<String> = Vec::new();
    let mut ely_injector_active = false;
    let user_type = match account.kind {
        AccountKind::Offline | AccountKind::SkylineCloud => "legacy",
        AccountKind::Microsoft => "msa",
        AccountKind::ElyBy => {
            send_progress(
                &tx,
                LaunchProgress::Stage("Подготовка authlib-injector для Ely.by...".to_string()),
            );
            match ensure_authlib_injector(&client, &data_dir).await {
                Ok((injector_jar, prefetched_b64)) => {
                    jvm_extra_auth.push(format!(
                        "-javaagent:{}=https://account.ely.by/api/authlib-injector",
                        injector_jar.display()
                    ));
                    jvm_extra_auth.push("-Dauthlibinjector.side=client".to_string());
                    jvm_extra_auth.push(format!(
                        "-Dauthlibinjector.yggdrasil.prefetched={prefetched_b64}"
                    ));
                    ely_injector_active = true;
                }
                Err(err) => {
                    send_progress(
                        &tx,
                        LaunchProgress::Log(format!(
                            "[Ely.by] authlib-injector недоступен ({err}) — скин применится через локальный пакет ресурсов."
                        )),
                    );
                }
            }
            "mojang"
        }
    };

    let launch_uuid = if matches!(account.kind, AccountKind::Offline | AccountKind::SkylineCloud)
        || (account.kind == AccountKind::ElyBy && !ely_injector_active)
    {
        if let Some(ref v) = account.skin_variant {
            crate::skins::effective_uuid_for_skin_model(&account.uuid, v)
        } else {
            account.uuid.clone()
        }
    } else {
        account.uuid.clone()
    };

    // 10. Build classpath and JVM/Game arguments
    let mut full_cp = classpath_jars;
    if !full_cp.contains(&main_jar_path) && main_jar_path.exists() {
        full_cp.push(main_jar_path);
    }
    let cp_string = full_cp
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(";");

    let main_class = chain
        .iter()
        .find_map(|v| v.main_class.clone())
        .ok_or_else(|| "Не найден mainClass для запуска Minecraft.".to_string())?;

    let version_type = chain
        .iter()
        .find_map(|v| v.version_type.clone())
        .unwrap_or_else(|| "release".to_string());

    let mut vars: HashMap<&str, String> = HashMap::new();
    vars.insert("auth_player_name", account.username.clone());
    vars.insert("version_name", target_version_id.clone());
    vars.insert("game_directory", inst_dir.to_string_lossy().to_string());
    vars.insert("assets_root", assets_dir.to_string_lossy().to_string());
    vars.insert("assets_index_name", assets_index_id.clone());
    vars.insert("auth_uuid", launch_uuid);
    vars.insert(
        "auth_access_token",
        account.access_token.clone().unwrap_or_else(|| "0".to_string()),
    );
    vars.insert("user_type", user_type.to_string());
    vars.insert("version_type", version_type);
    vars.insert("user_properties", "{}".to_string());
    vars.insert("clientid", "0".to_string());
    vars.insert("auth_xuid", "0".to_string());
    vars.insert(
        "natives_directory",
        natives_dir.to_string_lossy().to_string(),
    );
    vars.insert("launcher_name", "Skyline".to_string());
    vars.insert("launcher_version", "1.0.0".to_string());
    vars.insert("classpath", cp_string.clone());
    vars.insert("classpath_separator", ";".to_string());
    vars.insert(
        "library_directory",
        data_dir.join("libraries").to_string_lossy().to_string(),
    );
    if let Some(w) = instance.window_width {
        vars.insert("resolution_width", w.to_string());
    }
    if let Some(h) = instance.window_height {
        vars.insert("resolution_height", h.to_string());
    }

    let mut jvm_args: Vec<String> = Vec::new();
    jvm_args.extend(jvm_extra_auth);

    let custom_jvm_tokens: Vec<String> = instance
        .jvm_args
        .split_whitespace()
        .map(str::to_string)
        .collect();
    let has_custom_xmx = custom_jvm_tokens.iter().any(|a| a.starts_with("-Xmx"));
    if !has_custom_xmx {
        jvm_args.push(format!("-Xmx{}M", instance.memory_mb));
        if !custom_jvm_tokens.iter().any(|a| a.starts_with("-Xms")) {
            jvm_args.push("-Xms256M".to_string());
        }
    }
    if required_java >= 17
        && !custom_jvm_tokens
            .iter()
            .any(|a| a.starts_with("-XX:+Use") && a.ends_with("GC"))
    {
        for flag in [
            "-XX:+UseG1GC",
            "-XX:+ParallelRefProcEnabled",
            "-XX:MaxGCPauseMillis=50",
            "-XX:+UnlockExperimentalVMOptions",
            "-XX:+DisableExplicitGC",
            "-XX:G1NewSizePercent=30",
            "-XX:G1MaxNewSizePercent=40",
            "-XX:G1HeapRegionSize=8M",
            "-XX:G1ReservePercent=20",
            "-XX:InitiatingHeapOccupancyPercent=15",
        ] {
            jvm_args.push(flag.to_string());
        }
    }
    if !custom_jvm_tokens
        .iter()
        .any(|a| a.contains("preferIPv4Stack"))
    {
        jvm_args.push("-Djava.net.preferIPv4Stack=true".to_string());
    }
    jvm_args.extend(custom_jvm_tokens);

    // Collect JVM arguments from version chain (child -> vanilla, or vanilla -> child)
    let mut json_jvm_args: Vec<String> = Vec::new();
    let mut has_cp_flag = false;
    for v in chain.iter().rev() {
        if let Some(args) = &v.arguments {
            for item in &args.jvm {
                for raw in extract_arg_strings(item, has_custom_res) {
                    let sub = substitute_vars(&raw, &vars);
                    if sub == "-cp" || sub == "-classpath" {
                        has_cp_flag = true;
                    }
                    json_jvm_args.push(sub);
                }
            }
        }
    }

    if json_jvm_args.is_empty() {
        // Legacy versions (<= 1.12.2) without arguments.jvm
        jvm_args.push(format!("-Djava.library.path={}", natives_dir.display()));
        jvm_args.push("-cp".to_string());
        jvm_args.push(cp_string);
    } else {
        jvm_args.extend(json_jvm_args);
        if !has_cp_flag {
            jvm_args.push("-cp".to_string());
            jvm_args.push(cp_string);
        }
    }

    // Collect Game arguments
    let mut game_args: Vec<String> = Vec::new();
    let mut collected_modern_game = false;
    for v in chain.iter().rev() {
        if let Some(args) = &v.arguments {
            for item in &args.game {
                collected_modern_game = true;
                for raw in extract_arg_strings(item, has_custom_res) {
                    game_args.push(substitute_vars(&raw, &vars));
                }
            }
        }
    }

    if !collected_modern_game {
        if let Some(legacy_str) = chain.iter().find_map(|v| v.minecraft_arguments.as_ref()) {
            for tok in legacy_str.split_whitespace() {
                game_args.push(substitute_vars(tok, &vars));
            }
            if let (Some(w), Some(h)) = (instance.window_width, instance.window_height) {
                game_args.push("--width".to_string());
                game_args.push(w.to_string());
                game_args.push("--height".to_string());
                game_args.push(h.to_string());
            }
        }
    }

    // Optional Co-op / Server quick join argument
    let supports_quick_play = chain.iter().any(|v| {
        v.arguments.as_ref().is_some_and(|a| {
            a.game
                .iter()
                .any(|item| item.to_string().contains("quickPlayMultiplayer"))
        })
    });
    if let Some(ref addr) = instance.auto_server {
        let srv = addr.trim();
        if !srv.is_empty() {
            let opt_path = inst_dir.join("options.txt");
            if !opt_path.exists() {
                let _ = std::fs::write(&opt_path, "onboardAccessibility:false\ntutorialStep:none\n");
            }
            if collected_modern_game && supports_quick_play {
                game_args.push("--quickPlayMultiplayer".to_string());
                game_args.push(srv.to_string());
            } else if let Some((h, p)) = srv.rsplit_once(':') {
                game_args.push("--server".to_string());
                game_args.push(h.to_string());
                game_args.push("--port".to_string());
                game_args.push(p.to_string());
            } else {
                game_args.push("--server".to_string());
                game_args.push(srv.to_string());
            }
        }
    }

    // Apply local player skin pack for Java Edition (or clean up stale pack if no local skin is set)
    crate::skins::prepare_skin_for_launch(
        &client,
        &data_dir,
        &inst_dir,
        &account,
        &instance.mc_version,
        false,
        None,
        Some(&tx),
    )
    .await;

    if let Err(err) =
        crate::splash::apply_skyline_splash_to_instance(&inst_dir, &instance.mc_version, false, None)
    {
        send_progress(
            &tx,
            LaunchProgress::Log(format!(
                "[Оформление] Предупреждение: не удалось применить заставку Skyline: {err}"
            )),
        );
    } else {
        send_progress(
            &tx,
            LaunchProgress::Log(
                "[Оформление] Применена кастомная заставка загрузки Skyline Launcher."
                    .to_string(),
            ),
        );
    }

    Ok(PreparedJavaLaunch {
        java_exe,
        inst_dir,
        jvm_args,
        main_class,
        game_args,
        required_java,
    })
}

fn emit_java_stage(t: &Sender<LaunchProgress>, line: &str) {
    if line.contains("Loading Minecraft")
        || line.contains("Loading 4 mods")
        || line.contains("Forge mod loading")
        || line.contains("NeoForge")
    {
        send_progress(
            t,
            LaunchProgress::Stage("Инициализация загрузчика и модов...".to_string()),
        );
    } else if line.contains("Reloading ResourceManager") {
        send_progress(
            t,
            LaunchProgress::Stage("Загрузка ресурсов и заставки Skyline...".to_string()),
        );
    } else if line.contains("Sound engine started") || line.contains("Created: 1024x") {
        send_progress(t, LaunchProgress::Stage("Minecraft запущен!".to_string()));
    }
}

pub async fn prepare_and_launch(
    client: Client,
    data_dir: PathBuf,
    instance: Instance,
    account: Account,
    tx: Sender<LaunchProgress>,
) -> Result<(), String> {
    let plan = build_java_launch_plan(client, data_dir, instance.clone(), account.clone(), tx.clone()).await?;

    // 11. Spawn Minecraft process and stream output
    send_progress(
        &tx,
        LaunchProgress::Stage("Запуск Minecraft...".to_string()),
    );
    send_progress(
        &tx,
        LaunchProgress::Log(format!(
            "Запуск: {} [{} / {}], Java {}, игрок: {} ({})",
            instance.name,
            instance.mc_version,
            instance.loader.short_name(),
            plan.required_java,
            account.username,
            account.kind.display_name()
        )),
    );

    let mut cmd = std::process::Command::new(&plan.java_exe);
    cmd.current_dir(&plan.inst_dir)
        .args(&plan.jvm_args)
        .arg(&plan.main_class)
        .args(&plan.game_args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Не удалось запустить процесс Java: {e}"))?;
    send_progress(&tx, LaunchProgress::Started);
    let recent_lines = Arc::new(Mutex::new(Vec::<String>::new()));

    let out_h = child.stdout.take().map(|stdout| {
        let tx_out = tx.clone();
        let rec = recent_lines.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                emit_java_stage(&tx_out, &line);
                let _ = tx_out.send(LaunchProgress::Log(line.clone()));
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

    let err_h = child.stderr.take().map(|stderr| {
        let tx_err = tx.clone();
        let rec = recent_lines.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                emit_java_stage(&tx_err, &line);
                let _ = tx_err.send(LaunchProgress::Log(format!("[STDERR] {line}")));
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

    let status = tokio::task::spawn_blocking(move || child.wait())
        .await
        .map_err(|e| format!("Ошибка ожидания процесса игры: {e}"))?
        .map_err(|e| format!("Ошибка процесса игры: {e}"))?;

    if let Some(h) = out_h {
        let _ = h.join();
    }
    if let Some(h) = err_h {
        let _ = h.join();
    }

    if status.success() {
        Ok(())
    } else {
        let tail = recent_lines
            .lock()
            .map(|g| g.join(" | "))
            .unwrap_or_default();
        if tail.is_empty() {
            Err(format!("Minecraft завершился с кодом {:?}", status.code()))
        } else {
            Err(format!("Minecraft завершился с кодом {:?}: {tail}", status.code()))
        }
    }
}

async fn ensure_vanilla_json(
    client: &Client,
    data_dir: &Path,
    mc_version: &str,
) -> Result<PathBuf, String> {
    let ver_dir = data_dir.join("versions").join(mc_version);
    let json_path = ver_dir.join(format!("{mc_version}.json"));
    if json_path.exists() {
        return Ok(json_path);
    }

    let versions = fetch_mc_versions(client, data_dir).await?;
    let entry = versions
        .into_iter()
        .find(|v| v.id == mc_version)
        .ok_or_else(|| format!("Версия Minecraft '{mc_version}' не найдена в манифесте Mojang."))?;

    tokio::fs::create_dir_all(&ver_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку версии: {e}"))?;

    let text = client
        .get(&entry.url)
        .send()
        .await
        .map_err(|e| format!("Ошибка загрузки JSON версии {mc_version}: {e}"))?
        .error_for_status()
        .map_err(|e| format!("HTTP ошибка JSON версии {mc_version}: {e}"))?
        .text()
        .await
        .map_err(|e| format!("Ошибка чтения JSON версии {mc_version}: {e}"))?;

    tokio::fs::write(&json_path, text.as_bytes())
        .await
        .map_err(|e| format!("Не удалось сохранить {mc_version}.json: {e}"))?;
    Ok(json_path)
}

pub fn find_installed_loader_version(
    data_dir: &Path,
    loader: ModLoader,
    mc_version: &str,
) -> Option<String> {
    let versions_dir = data_dir.join("versions");
    let entries = std::fs::read_dir(&versions_dir).ok()?;
    let mut matches: Vec<String> = Vec::new();
    let mc_minor = mc_version
        .strip_prefix("1.")
        .unwrap_or(mc_version);

    for ent in entries.flatten() {
        if !ent.path().is_dir() {
            continue;
        }
        let dir_name = ent.file_name().to_string_lossy().to_string();
        if !ent.path().join(format!("{dir_name}.json")).is_file() {
            continue;
        }
        let ver = match loader {
            ModLoader::Vanilla => None,
            ModLoader::Fabric => dir_name
                .strip_prefix("fabric-loader-")
                .and_then(|r| r.strip_suffix(&format!("-{mc_version}")))
                .map(str::to_string),
            ModLoader::Quilt => dir_name
                .strip_prefix("quilt-loader-")
                .and_then(|r| r.strip_suffix(&format!("-{mc_version}")))
                .map(str::to_string),
            ModLoader::Forge => dir_name
                .strip_prefix(&format!("{mc_version}-forge-"))
                .map(str::to_string),
            ModLoader::NeoForge => dir_name
                .strip_prefix("neoforge-")
                .filter(|v| v.starts_with(&format!("{mc_minor}.")) || v == &mc_minor)
                .map(str::to_string),
        };
        if let Some(v) = ver {
            if !v.is_empty() {
                matches.push(v);
            }
        }
    }
    matches.sort();
    matches.pop()
}

async fn ensure_mod_loader(
    client: &Client,
    data_dir: &Path,
    instance: &Instance,
    tx: &Sender<LaunchProgress>,
) -> Result<String, String> {
    match instance.loader {
        ModLoader::Vanilla => Ok(instance.mc_version.clone()),
        ModLoader::Fabric | ModLoader::Quilt => {
            let loader_ver = match &instance.loader_version {
                Some(v) if !v.is_empty() => v.clone(),
                _ => {
                    if let Some(local_ver) =
                        find_installed_loader_version(data_dir, instance.loader, &instance.mc_version)
                    {
                        local_ver
                    } else {
                        send_progress(
                            tx,
                            LaunchProgress::Stage(format!(
                                "Поиск актуальной версии {}...",
                                instance.loader.short_name()
                            )),
                        );
                        let list =
                            fetch_loader_versions(client, instance.loader, &instance.mc_version)
                                .await?;
                        list.into_iter().next().ok_or_else(|| {
                            format!(
                                "{} недоступен для Minecraft {}",
                                instance.loader.short_name(),
                                instance.mc_version
                            )
                        })?
                    }
                }
            };

            let prefix = if instance.loader == ModLoader::Fabric {
                "fabric-loader"
            } else {
                "quilt-loader"
            };
            let id = format!("{prefix}-{loader_ver}-{}", instance.mc_version);
            let json_path = data_dir.join("versions").join(&id).join(format!("{id}.json"));

            if !json_path.exists() {
                send_progress(
                    tx,
                    LaunchProgress::Stage(format!(
                        "Загрузка профиля {} {loader_ver}...",
                        instance.loader.short_name()
                    )),
                );
                let url = if instance.loader == ModLoader::Fabric {
                    format!(
                        "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
                        instance.mc_version, loader_ver
                    )
                } else {
                    format!(
                        "https://meta.quiltmc.org/v3/versions/loader/{}/{}/profile/json",
                        instance.mc_version, loader_ver
                    )
                };

                let text = client
                    .get(&url)
                    .send()
                    .await
                    .map_err(|e| format!("Ошибка загрузки профиля загрузчика: {e}"))?
                    .error_for_status()
                    .map_err(|e| format!("HTTP ошибка профиля загрузчика: {e}"))?
                    .text()
                    .await
                    .map_err(|e| format!("Ошибка чтения профиля загрузчика: {e}"))?;

                if let Some(p) = json_path.parent() {
                    tokio::fs::create_dir_all(p)
                        .await
                        .map_err(|e| format!("Ошибка создания папки версии загрузчика: {e}"))?;
                }
                tokio::fs::write(&json_path, text.as_bytes())
                    .await
                    .map_err(|e| format!("Ошибка сохранения JSON загрузчика: {e}"))?;
            }
            Ok(id)
        }
        ModLoader::NeoForge => {
            let nf_ver = match &instance.loader_version {
                Some(v) if !v.is_empty() => v.clone(),
                _ => {
                    if let Some(local_ver) =
                        find_installed_loader_version(data_dir, ModLoader::NeoForge, &instance.mc_version)
                    {
                        local_ver
                    } else {
                        let list =
                            fetch_loader_versions(client, ModLoader::NeoForge, &instance.mc_version)
                                .await?;
                        list.iter()
                            .find(|v| !v.contains("beta") && !v.contains("alpha"))
                            .cloned()
                            .or_else(|| list.into_iter().next())
                            .ok_or_else(|| {
                                format!(
                                    "NeoForge недоступен для Minecraft {}",
                                    instance.mc_version
                                )
                            })?
                    }
                }
            };
            let version_id = format!("neoforge-{nf_ver}");
            let json_path = data_dir
                .join("versions")
                .join(&version_id)
                .join(format!("{version_id}.json"));
            if !json_path.exists() {
                let installer_url = format!(
                    "https://maven.neoforged.net/releases/net/neoforged/neoforge/{nf_ver}/neoforge-{nf_ver}-installer.jar"
                );
                run_client_installer(
                    client,
                    data_dir,
                    &installer_url,
                    &format!("neoforge-{nf_ver}-installer.jar"),
                    &instance.mc_version,
                    tx,
                )
                .await?;
            }
            if !json_path.exists() {
                return Err(format!(
                    "Установщик NeoForge завершился, но профиль {version_id} не найден."
                ));
            }
            Ok(version_id)
        }
        ModLoader::Forge => {
            let forge_ver = match &instance.loader_version {
                Some(v) if !v.is_empty() => v.clone(),
                _ => {
                    if let Some(local_ver) =
                        find_installed_loader_version(data_dir, ModLoader::Forge, &instance.mc_version)
                    {
                        local_ver
                    } else {
                        let list =
                            fetch_loader_versions(client, ModLoader::Forge, &instance.mc_version)
                                .await?;
                        list.into_iter().next().ok_or_else(|| {
                            format!("Forge недоступен для Minecraft {}", instance.mc_version)
                        })?
                    }
                }
            };
            let version_id = format!("{}-forge-{forge_ver}", instance.mc_version);
            let json_path = data_dir
                .join("versions")
                .join(&version_id)
                .join(format!("{version_id}.json"));
            if !json_path.exists() {
                let full_ver = format!("{}-{forge_ver}", instance.mc_version);
                let installer_url = format!(
                    "https://maven.minecraftforge.net/net/minecraftforge/forge/{full_ver}/forge-{full_ver}-installer.jar"
                );
                run_client_installer(
                    client,
                    data_dir,
                    &installer_url,
                    &format!("forge-{full_ver}-installer.jar"),
                    &instance.mc_version,
                    tx,
                )
                .await?;
            }
            if !json_path.exists() {
                return Err(format!(
                    "Профиль Forge {version_id} не найден после установки."
                ));
            }
            Ok(version_id)
        }
    }
}

async fn run_client_installer(
    client: &Client,
    data_dir: &Path,
    installer_url: &str,
    installer_filename: &str,
    mc_version: &str,
    tx: &Sender<LaunchProgress>,
) -> Result<(), String> {
    let installers_dir = data_dir.join("cache").join("installers");
    tokio::fs::create_dir_all(&installers_dir)
        .await
        .map_err(|e| format!("Ошибка создания папки installers: {e}"))?;
    let installer_path = installers_dir.join(installer_filename);

    send_progress(
        tx,
        LaunchProgress::Stage(format!("Скачивание установщика {installer_filename}...")),
    );
    ensure_file_downloaded(client, installer_url, &installer_path, None, None).await?;

    // Find Java to execute installer
    let installs = discover_java_installations(data_dir);
    let vanilla_json_path = data_dir
        .join("versions")
        .join(mc_version)
        .join(format!("{mc_version}.json"));
    let req_java = std::fs::read_to_string(&vanilla_json_path)
        .ok()
        .and_then(|s| serde_json::from_str::<VersionJson>(&s).ok())
        .and_then(|v| v.java_version.map(|j| j.major_version))
        .unwrap_or(17);
    let java = select_best_java(&installs, req_java)
        .or_else(|| installs.first().cloned())
        .ok_or_else(|| "Не найдена Java для запуска установщика Forge/NeoForge.".to_string())?;

    send_progress(
        tx,
        LaunchProgress::Stage(format!(
            "Установка загрузчика модов ({installer_filename})..."
        )),
    );
    let data_dir_str = data_dir.to_string_lossy().to_string();
    let installer_clone = installer_path.clone();
    let java_path = java.path.clone();
    let tx_clone = tx.clone();

    let status = tokio::task::spawn_blocking(move || -> Result<std::process::ExitStatus, String> {
        let mut cmd = std::process::Command::new(&java_path);
        cmd.arg("-jar")
            .arg(&installer_clone)
            .arg("--installClient")
            .arg(&data_dir_str)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Не удалось запустить установщик: {e}"))?;
        if let Some(out) = child.stdout.take() {
            let tx_l = tx_clone.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(out).lines().map_while(Result::ok) {
                    let _ = tx_l.send(LaunchProgress::Log(format!("[Installer] {line}")));
                }
            });
        }
        if let Some(err) = child.stderr.take() {
            let tx_l = tx_clone;
            std::thread::spawn(move || {
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    let _ = tx_l.send(LaunchProgress::Log(format!("[Installer] {line}")));
                }
            });
        }
        child
            .wait()
            .map_err(|e| format!("Ошибка ожидания установщика: {e}"))
    })
    .await
    .map_err(|e| format!("Ошибка задачи установщика: {e}"))??;

    if !status.success() {
        return Err(format!(
            "Установщик {installer_filename} завершился с кодом {:?}",
            status.code()
        ));
    }
    Ok(())
}

fn load_version_chain(data_dir: &Path, start_id: &str) -> Result<Vec<VersionJson>, String> {
    let mut chain = Vec::new();
    let mut visited = HashSet::new();
    let mut current_id = Some(start_id.to_string());

    while let Some(id) = current_id {
        if !visited.insert(id.clone()) {
            return Err(format!("Циклическая зависимость inheritsFrom на {id}"));
        }
        let path = data_dir
            .join("versions")
            .join(&id)
            .join(format!("{id}.json"));
        let txt = std::fs::read_to_string(&path)
            .map_err(|e| format!("Не найден файл версии {}: {e}", path.display()))?;
        let parsed: VersionJson = serde_json::from_str(&txt)
            .map_err(|e| format!("Ошибка парсинга {}: {e}", path.display()))?;
        let next = parsed.inherits_from.clone();
        chain.push(parsed);
        current_id = next;
    }
    Ok(chain)
}

#[allow(dead_code)]
fn resolve_java_for_instance(
    data_dir: &Path,
    instance: &Instance,
    required_major: u32,
) -> Result<PathBuf, String> {
    if let Some(ref manual) = instance.java_path {
        let p = PathBuf::from(manual);
        if p.exists() {
            if let Some(info) = inspect_java(&p) {
                if info.major_version < required_major {
                    return Err(format!(
                        "Выбранная Java {} (версия {}) устарела: требуется Java {required_major}+.",
                        p.display(),
                        info.major_version
                    ));
                }
            }
            return Ok(p);
        }
    }

    let installs = discover_java_installations(data_dir);
    select_best_java(&installs, required_major)
        .map(|j| j.path)
        .ok_or_else(|| {
            format!(
                "Не найдена совместимая Java {required_major}+! Установите Java {required_major} в разделе «Настройки» (кнопка «Скачать Java {required_major}»)."
            )
        })
}

#[derive(Clone)]
struct LibraryDownloadJob {
    url: String,
    dest: PathBuf,
    sha1: Option<String>,
    size: Option<u64>,
    extract_excludes: Option<Vec<String>>,
}

async fn prepare_libraries(
    client: &Client,
    data_dir: &Path,
    chain: &[VersionJson],
    natives_dir: &Path,
    has_custom_res: bool,
    tx: &Sender<LaunchProgress>,
) -> Result<Vec<PathBuf>, String> {
    let libraries_dir = data_dir.join("libraries");
    tokio::fs::create_dir_all(&libraries_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку libraries: {e}"))?;

    let mut seen_coords: HashSet<String> = HashSet::new();
    let mut classpath_jars: Vec<PathBuf> = Vec::new();
    let mut seen_paths: HashSet<PathBuf> = HashSet::new();
    let mut jobs: Vec<LibraryDownloadJob> = Vec::new();

    for ver in chain {
        for lib in &ver.libraries {
            if !rules_allow(&lib.rules, has_custom_res) {
                continue;
            }

            let coord_key = library_dedup_key(&lib.name);
            let is_new_coord = seen_coords.insert(coord_key);

            // Standard library artifact
            let artifact_info = if let Some(dl) = lib.downloads.as_ref().and_then(|d| d.artifact.as_ref()) {
                let rel = dl
                    .path
                    .clone()
                    .unwrap_or_else(|| maven_coords_to_rel_path(&lib.name));
                Some((dl.url.clone(), libraries_dir.join(rel), dl.sha1.clone(), dl.size))
            } else if lib.natives.is_none() {
                let rel = maven_coords_to_rel_path(&lib.name);
                let base = lib
                    .url
                    .as_deref()
                    .unwrap_or("https://libraries.minecraft.net/");
                let base_slash = if base.ends_with('/') {
                    base.to_string()
                } else {
                    format!("{base}/")
                };
                let url = format!("{base_slash}{rel}");
                Some((url, libraries_dir.join(rel), None, None))
            } else {
                None
            };

            if is_new_coord {
                if let Some((url, dest, sha1, size)) = artifact_info {
                    if seen_paths.insert(dest.clone()) {
                        classpath_jars.push(dest.clone());
                    }
                    if !url.is_empty() {
                        jobs.push(LibraryDownloadJob {
                            url,
                            dest,
                            sha1,
                            size,
                            extract_excludes: None,
                        });
                    }
                }
            }

            // Windows native classifier
            if let Some(natives_map) = &lib.natives {
                if let Some(classifier_tmpl) = natives_map.get("windows") {
                    let classifier = classifier_tmpl.replace("${arch}", "64");
                    if let Some(dl) = lib
                        .downloads
                        .as_ref()
                        .and_then(|d| d.classifiers.as_ref())
                        .and_then(|c| c.get(&classifier))
                    {
                        let rel = dl.path.clone().unwrap_or_else(|| {
                            maven_coords_to_rel_path(&format!("{}:{classifier}", lib.name))
                        });
                        let dest = libraries_dir.join(rel);
                        let excludes = lib
                            .extract
                            .as_ref()
                            .map(|e| e.exclude.clone())
                            .unwrap_or_default();
                        jobs.push(LibraryDownloadJob {
                            url: dl.url.clone(),
                            dest,
                            sha1: dl.sha1.clone(),
                            size: dl.size,
                            extract_excludes: Some(excludes),
                        });
                    }
                }
            }
        }
    }

    // Filter to missing/invalid files in a blocking worker using fast metadata checks
    let (native_jars_to_extract, download_jobs) = tokio::task::spawn_blocking(move || {
        let mut native_jars_to_extract: Vec<(PathBuf, Vec<String>)> = Vec::new();
        let mut download_jobs: Vec<LibraryDownloadJob> = Vec::new();
        for job in jobs {
            if let Some(ref excl) = job.extract_excludes {
                native_jars_to_extract.push((job.dest.clone(), excl.clone()));
            }
            if !file_matches_fast(&job.dest, job.size) && !job.url.is_empty() {
                download_jobs.push(job);
            }
        }
        (native_jars_to_extract, download_jobs)
    })
    .await
    .map_err(|e| format!("Ошибка проверки библиотек: {e}"))?;

    if !download_jobs.is_empty() {
        let total = download_jobs.len();
        let done = Arc::new(AtomicUsize::new(0));
        let sem = Arc::new(Semaphore::new(24));
        send_progress(
            tx,
            LaunchProgress::Progress {
                label: "Скачивание библиотек...".to_string(),
                current: 0,
                total,
            },
        );

        let mut futs = FuturesUnordered::new();
        for job in download_jobs {
            let c = client.clone();
            let s = sem.clone();
            let d = done.clone();
            let tx_c = tx.clone();
            futs.push(async move {
                let _permit = s.acquire().await.map_err(|e| e.to_string())?;
                ensure_file_downloaded(&c, &job.url, &job.dest, job.sha1.as_deref(), job.size)
                    .await?;
                let cur = d.fetch_add(1, Ordering::Relaxed) + 1;
                send_progress(
                    &tx_c,
                    LaunchProgress::Progress {
                        label: "Скачивание библиотек...".to_string(),
                        current: cur,
                        total,
                    },
                );
                Ok::<(), String>(())
            });
        }

        while let Some(res) = futs.next().await {
            res?;
        }
    }

    let natives_dir_owned = natives_dir.to_path_buf();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let mut sig_parts: Vec<String> = native_jars_to_extract
            .iter()
            .map(|(jar_path, _)| {
                let name = jar_path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("");
                let (len, mtime) = std::fs::metadata(jar_path)
                    .ok()
                    .map(|m| {
                        let mt = m
                            .modified()
                            .ok()
                            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                            .map(|d| d.as_secs())
                            .unwrap_or(0);
                        (m.len(), mt)
                    })
                    .unwrap_or((0, 0));
                format!("{name}:{len}:{mtime}")
            })
            .collect();
        sig_parts.sort();
        let stamp_sig = sig_parts.join("|");
        let stamp_path = natives_dir_owned.join(".natives-stamp");
        let has_extracted_files = std::fs::read_dir(&natives_dir_owned)
            .ok()
            .is_some_and(|mut rd| {
                rd.any(|e| {
                    e.ok().is_some_and(|ent| {
                        ent.file_name().to_str() != Some(".natives-stamp")
                    })
                })
            });

        if !stamp_sig.is_empty()
            && has_extracted_files
            && std::fs::read_to_string(&stamp_path)
                .ok()
                .is_some_and(|s| s.trim() == stamp_sig)
        {
            return Ok(());
        }

        for (jar_path, excludes) in &native_jars_to_extract {
            if jar_path.exists() {
                extract_natives_jar(jar_path, &natives_dir_owned, excludes)?;
            }
        }
        if !stamp_sig.is_empty() {
            let _ = std::fs::write(&stamp_path, stamp_sig);
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Ошибка распаковки natives: {e}"))??;

    Ok(classpath_jars)
}

async fn prepare_assets(
    client: &Client,
    data_dir: &Path,
    vanilla_json: &VersionJson,
    inst_dir: &Path,
    tx: &Sender<LaunchProgress>,
) -> Result<(String, PathBuf), String> {
    let assets_dir = data_dir.join("assets");
    let indexes_dir = assets_dir.join("indexes");
    let objects_dir = assets_dir.join("objects");
    tokio::fs::create_dir_all(&indexes_dir)
        .await
        .map_err(|e| format!("Ошибка создания assets/indexes: {e}"))?;
    tokio::fs::create_dir_all(&objects_dir)
        .await
        .map_err(|e| format!("Ошибка создания assets/objects: {e}"))?;

    let Some(idx_info) = &vanilla_json.asset_index else {
        let fallback_id = vanilla_json
            .assets
            .clone()
            .unwrap_or_else(|| "legacy".to_string());
        return Ok((fallback_id, assets_dir));
    };

    let idx_path = indexes_dir.join(format!("{}.json", idx_info.id));
    if !file_matches_fast(&idx_path, None) {
        ensure_file_downloaded(
            client,
            &idx_info.url,
            &idx_path,
            idx_info.sha1.as_deref(),
            None,
        )
        .await?;
    }

    let idx_text = tokio::fs::read_to_string(&idx_path)
        .await
        .map_err(|e| format!("Ошибка чтения индекса ассетов: {e}"))?;
    let idx_parsed: AssetIndexFile = serde_json::from_str(&idx_text)
        .map_err(|e| format!("Ошибка парсинга индекса ассетов: {e}"))?;

    let verified_stamp = indexes_dir.join(format!("{}.skyline-verified", idx_info.id));
    let total_objects = idx_parsed.objects.len();
    let total_bytes: u64 = idx_parsed.objects.values().map(|o| o.size).sum();
    let expected_stamp = format!("{total_objects}:{total_bytes}");

    let objects_dir_clone = objects_dir.clone();
    let verified_stamp_clone = verified_stamp.clone();
    let expected_stamp_clone = expected_stamp.clone();
    let objects_vec: Vec<(String, AssetObject)> = idx_parsed
        .objects
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();

    let missing = tokio::task::spawn_blocking(move || {
        let stamp_ok = std::fs::read_to_string(&verified_stamp_clone)
            .ok()
            .is_some_and(|s| s.trim() == expected_stamp_clone);
        if stamp_ok && !objects_vec.is_empty() {
            let sample_indices = [0, objects_vec.len() / 2, objects_vec.len() - 1];
            let spot_ok = sample_indices.into_iter().all(|idx| {
                let obj = &objects_vec[idx].1;
                let dest = objects_dir_clone.join(&obj.hash[0..2]).join(&obj.hash);
                file_matches_fast(&dest, Some(obj.size))
            });
            if spot_ok {
                return Vec::new();
            }
        }

        let mut missing: Vec<(String, PathBuf, AssetObject)> = Vec::new();
        for (name, obj) in objects_vec {
            let prefix = &obj.hash[0..2];
            let dest = objects_dir_clone.join(prefix).join(&obj.hash);
            if !file_matches_fast(&dest, Some(obj.size)) {
                missing.push((name, dest, obj));
            }
        }
        missing
    })
    .await
    .map_err(|e| format!("Ошибка проверки ассетов: {e}"))?;

    if !missing.is_empty() {
        let total = missing.len();
        let done = Arc::new(AtomicUsize::new(0));
        let sem = Arc::new(Semaphore::new(32));
        send_progress(
            tx,
            LaunchProgress::Progress {
                label: "Скачивание ресурсов (звуки/текстуры)...".to_string(),
                current: 0,
                total,
            },
        );

        let mut futs = FuturesUnordered::new();
        for (_name, dest, obj) in missing {
            let c = client.clone();
            let s = sem.clone();
            let d = done.clone();
            let tx_c = tx.clone();
            futs.push(async move {
                let _permit = s.acquire().await.map_err(|e| e.to_string())?;
                let prefix = &obj.hash[0..2];
                let url = format!(
                    "https://resources.download.minecraft.net/{prefix}/{}",
                    obj.hash
                );
                ensure_file_downloaded(&c, &url, &dest, Some(&obj.hash), Some(obj.size)).await?;
                let cur = d.fetch_add(1, Ordering::Relaxed) + 1;
                if cur % 10 == 0 || cur == total {
                    send_progress(
                        &tx_c,
                        LaunchProgress::Progress {
                            label: "Скачивание ресурсов (звуки/текстуры)...".to_string(),
                            current: cur,
                            total,
                        },
                    );
                }
                Ok::<(), String>(())
            });
        }

        while let Some(res) = futs.next().await {
            res?;
        }
    }

    let _ = tokio::fs::write(&verified_stamp, expected_stamp.as_bytes()).await;

    // Legacy virtual/resources mapping if requested by older MC versions
    if idx_parsed.is_virtual || idx_parsed.virtual_assets {
        let virtual_root = assets_dir.join("virtual").join(&idx_info.id);
        for (name, obj) in &idx_parsed.objects {
            let src = objects_dir.join(&obj.hash[0..2]).join(&obj.hash);
            let dst = virtual_root.join(name);
            if !dst.exists() && src.exists() {
                if let Some(p) = dst.parent() {
                    let _ = std::fs::create_dir_all(p);
                }
                let _ = std::fs::copy(&src, &dst);
            }
        }
        return Ok((idx_info.id.clone(), virtual_root));
    } else if idx_parsed.map_to_resources {
        let res_root = inst_dir.join("resources");
        for (name, obj) in &idx_parsed.objects {
            let src = objects_dir.join(&obj.hash[0..2]).join(&obj.hash);
            let dst = res_root.join(name);
            if !dst.exists() && src.exists() {
                if let Some(p) = dst.parent() {
                    let _ = std::fs::create_dir_all(p);
                }
                let _ = std::fs::copy(&src, &dst);
            }
        }
    }

    Ok((idx_info.id.clone(), assets_dir))
}

fn rules_allow(rules: &[RuleJson], has_custom_res: bool) -> bool {
    if rules.is_empty() {
        return true;
    }
    let mut allowed = false;
    for rule in rules {
        let os_match = match &rule.os {
            None => true,
            Some(os) => {
                let name_ok = os
                    .name
                    .as_deref()
                    .map(|n| n == "windows")
                    .unwrap_or(true);
                let arch_ok = os
                    .arch
                    .as_deref()
                    .map(|a| a == "x86_64" || a == "x64" || a == "amd64")
                    .unwrap_or(true);
                name_ok && arch_ok
            }
        };

        let features_ok = match &rule.features {
            None => true,
            Some(feats) => feats.iter().all(|(k, &expected)| {
                let actual = match k.as_str() {
                    "has_custom_resolution" => has_custom_res,
                    _ => false,
                };
                actual == expected
            }),
        };

        if os_match && features_ok {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

fn extract_arg_strings(val: &serde_json::Value, has_custom_res: bool) -> Vec<String> {
    if let Some(s) = val.as_str() {
        return vec![s.to_string()];
    }
    if let Some(obj) = val.as_object() {
        let rules: Vec<RuleJson> = obj
            .get("rules")
            .and_then(|r| serde_json::from_value(r.clone()).ok())
            .unwrap_or_default();
        if !rules_allow(&rules, has_custom_res) {
            return Vec::new();
        }
        if let Some(v) = obj.get("value") {
            if let Some(s) = v.as_str() {
                return vec![s.to_string()];
            }
            if let Some(arr) = v.as_array() {
                return arr
                    .iter()
                    .filter_map(|x| x.as_str().map(str::to_string))
                    .collect();
            }
        }
    }
    Vec::new()
}

fn substitute_vars(input: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = input.to_string();
    for (k, v) in vars {
        let needle = format!("${{{k}}}");
        if out.contains(&needle) {
            out = out.replace(&needle, v);
        }
    }
    out
}

/// Converts Maven coordinates `group:artifact:version[:classifier][@ext]` into relative repository path.
pub fn maven_coords_to_rel_path(coords: &str) -> String {
    let (base, ext) = match coords.split_once('@') {
        Some((b, e)) => (b, e),
        None => (coords, "jar"),
    };
    let parts: Vec<&str> = base.split(':').collect();
    if parts.len() < 3 {
        return format!("{}.{}", coords.replace(':', "/"), ext);
    }
    let group_path = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let classifier = parts.get(3).copied();
    match classifier {
        Some(clf) if !clf.is_empty() => {
            format!("{group_path}/{artifact}/{version}/{artifact}-{version}-{clf}.{ext}")
        }
        _ => format!("{group_path}/{artifact}/{version}/{artifact}-{version}.{ext}"),
    }
}

fn library_dedup_key(coords: &str) -> String {
    let base = coords.split_once('@').map(|(b, _)| b).unwrap_or(coords);
    let parts: Vec<&str> = base.split(':').collect();
    if parts.len() >= 4 {
        format!("{}:{}:{}", parts[0], parts[1], parts[3])
    } else if parts.len() >= 2 {
        format!("{}:{}", parts[0], parts[1])
    } else {
        coords.to_string()
    }
}

pub fn file_matches_fast(path: &Path, expected_size: Option<u64>) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if let Some(sz) = expected_size {
        meta.len() == sz
    } else {
        meta.len() > 0
    }
}

fn file_matches(path: &Path, expected_sha1: Option<&str>, expected_size: Option<u64>) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if let Some(sz) = expected_size {
        if meta.len() != sz {
            return false;
        }
    }
    if let Some(sha) = expected_sha1 {
        let Ok(mut f) = std::fs::File::open(path) else {
            return false;
        };
        let mut hasher = Sha1::new();
        let mut buf = [0u8; 32768];
        while let Ok(n) = f.read(&mut buf) {
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        let actual = hex::encode(hasher.finalize());
        return actual.eq_ignore_ascii_case(sha);
    }
    meta.len() > 0
}

async fn ensure_file_downloaded(
    client: &Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    expected_size: Option<u64>,
) -> Result<(), String> {
    if file_matches(dest, expected_sha1, expected_size) {
        return Ok(());
    }
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Ошибка создания папки {}: {e}", parent.display()))?;
    }

    let mut last_err = String::new();
    for attempt in 0..3 {
        let resp = client.get(url).send().await;
        match resp {
            Ok(r) if r.status().is_success() => match r.bytes().await {
                Ok(bytes) => {
                    if let Some(sha) = expected_sha1 {
                        let actual = hex::encode(Sha1::digest(&bytes));
                        if !actual.eq_ignore_ascii_case(sha) {
                            last_err = format!("SHA-1 не совпал для {url}");
                            continue;
                        }
                    }
                    tokio::fs::write(dest, &bytes)
                        .await
                        .map_err(|e| format!("Не удалось записать {}: {e}", dest.display()))?;
                    return Ok(());
                }
                Err(e) => last_err = format!("Ошибка чтения {url}: {e}"),
            },
            Ok(r) => last_err = format!("HTTP {} для {url}", r.status()),
            Err(e) => last_err = format!("Ошибка сети для {url}: {e}"),
        }
        if attempt < 2 {
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        }
    }
    Err(last_err)
}

fn extract_natives_jar(jar_path: &Path, natives_dir: &Path, excludes: &[String]) -> Result<(), String> {
    let f = std::fs::File::open(jar_path)
        .map_err(|e| format!("Не удалось открыть native jar {}: {e}", jar_path.display()))?;
    let mut archive = zip::ZipArchive::new(f)
        .map_err(|e| format!("Некорректный native jar {}: {e}", jar_path.display()))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Ошибка чтения native jar: {e}"))?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if rel_str.starts_with("META-INF/")
            || excludes.iter().any(|ex| rel_str.starts_with(ex.as_str()))
        {
            continue;
        }
        let out_path = natives_dir.join(&rel);
        if entry.is_dir() {
            let _ = std::fs::create_dir_all(&out_path);
        } else {
            if let Some(parent) = out_path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let mut out = std::fs::File::create(&out_path)
                .map_err(|e| format!("Ошибка записи native {}: {e}", out_path.display()))?;
            std::io::copy(&mut entry, &mut out)
                .map_err(|e| format!("Ошибка распаковки native: {e}"))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maven_coords_resolve_correctly() {
        assert_eq!(
            maven_coords_to_rel_path("org.ow2.asm:asm:9.7"),
            "org/ow2/asm/asm/9.7/asm-9.7.jar"
        );
        assert_eq!(
            maven_coords_to_rel_path("org.lwjgl:lwjgl:3.3.3:natives-windows"),
            "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar"
        );
    }

    #[test]
    fn library_dedup_keeps_classifier_distinct() {
        assert_eq!(
            library_dedup_key("org.ow2.asm:asm:9.7"),
            library_dedup_key("org.ow2.asm:asm:9.10.1")
        );
        assert_ne!(
            library_dedup_key("org.lwjgl:lwjgl:3.3.3"),
            library_dedup_key("org.lwjgl:lwjgl:3.3.3:natives-windows")
        );
    }

    #[test]
    fn windows_rules_evaluate_correctly() {
        let linux_only = vec![RuleJson {
            action: "allow".to_string(),
            os: Some(RuleOsJson {
                name: Some("linux".to_string()),
                arch: None,
            }),
            features: None,
        }];
        assert!(!rules_allow(&linux_only, false));

        let win_x64 = vec![RuleJson {
            action: "allow".to_string(),
            os: Some(RuleOsJson {
                name: Some("windows".to_string()),
                arch: Some("x86_64".to_string()),
            }),
            features: None,
        }];
        assert!(rules_allow(&win_x64, false));

        let custom_res = vec![RuleJson {
            action: "allow".to_string(),
            os: None,
            features: Some(HashMap::from([("has_custom_resolution".to_string(), true)])),
        }];
        assert!(!rules_allow(&custom_res, false));
        assert!(rules_allow(&custom_res, true));
    }

    #[test]
    fn neoforge_prefix_maps_mc_versions() {
        assert_eq!(neoforge_prefix_for_mc("1.21.4"), "21.4.");
        assert_eq!(neoforge_prefix_for_mc("1.21"), "21.0.");
        assert_eq!(neoforge_prefix_for_mc("26.3"), "26.3.");
    }

    #[tokio::test]
    #[ignore = "Requires live network access to Mojang, Fabric, Ely.by, and Modrinth"]
    async fn live_smoke_apis_and_mod_install() {
        let tmp = std::env::temp_dir().join(format!(
            "rustmc-live-test-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&tmp).unwrap();

        let client = Client::builder()
            .user_agent("rust-mc-launcher/0.1.0")
            .build()
            .unwrap();

        // 1. Mojang version manifest
        let versions = fetch_mc_versions(&client, &tmp).await.unwrap();
        assert!(versions.iter().any(|v| v.id == "1.21.4"));

        // 2. Fabric loader versions
        let loaders = fetch_loader_versions(&client, ModLoader::Fabric, "1.21.4")
            .await
            .unwrap();
        assert!(!loaders.is_empty());

        // 3. authlib-injector + Ely.by metadata
        let (injector_jar, b64) = ensure_authlib_injector(&client, &tmp).await.unwrap();
        assert!(injector_jar.exists());
        assert!(!b64.is_empty());

        // 4. Java discovery on host
        let javas = crate::java::discover_java_installations(&tmp);
        assert!(!javas.is_empty());

        // 5. Modrinth search & install with dependency resolution (Iris -> Sodium + Fabric API)
        let search = crate::mods::search_modrinth(
            &client,
            "iris",
            "1.21.4",
            ModLoader::Fabric,
            crate::mods::ModrinthProjectType::Mod,
            crate::mods::ModrinthSort::Downloads,
            0,
            5,
        )
        .await
        .unwrap();
        let iris_hit = search
            .hits
            .iter()
            .find(|h| h.title.to_lowercase().contains("iris"))
            .expect("Expected Iris Shaders in Modrinth search");

        let mods_dir = tmp.join("mods");
        let installed = crate::mods::install_modrinth_project(
            &client,
            &iris_hit.project_id,
            None,
            "1.21.4",
            ModLoader::Fabric,
            crate::mods::ModrinthProjectType::Mod,
            &mods_dir,
        )
        .await
        .unwrap();
        assert!(!installed.is_empty());

        let scanned = crate::mods::scan_installed_mods(&mods_dir);
        assert!(!scanned.is_empty());
        println!("Live smoke installed {} mod files: {:?}", scanned.len(), installed);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    #[ignore = "Launches real Minecraft Java Edition (Vanilla + Fabric) via java.exe"]
    async fn live_java_launch_boots_cleanly() {
        let data_dir = crate::models::default_data_dir();
        let client = Client::builder()
            .user_agent("SkylineLauncher/0.3")
            .build()
            .unwrap();
        let account = crate::auth::create_offline_account("SkylineTest").unwrap();

        for (label, loader, loader_ver) in [
            ("Vanilla 1.21.4", ModLoader::Vanilla, None),
            ("Fabric 1.21.4", ModLoader::Fabric, Some("0.20.1".to_string())),
        ] {
            let (tx, _rx) = std::sync::mpsc::channel();
            let mut inst = crate::config::create_instance_record(
                format!("__test_boot_{}", uuid::Uuid::new_v4().simple()),
                "1.21.4".to_string(),
                loader,
                loader_ver,
                2048,
                crate::models::GameEngine::Java,
                None,
            );
            inst.window_width = Some(640);
            inst.window_height = Some(360);

            let plan = build_java_launch_plan(
                client.clone(),
                data_dir.clone(),
                inst.clone(),
                account.clone(),
                tx,
            )
            .await
            .unwrap_or_else(|e| panic!("{label} launch plan failed: {e}"));

            let mut cmd = std::process::Command::new(&plan.java_exe);
            cmd.current_dir(&plan.inst_dir)
                .args(&plan.jvm_args)
                .arg(&plan.main_class)
                .args(&plan.game_args)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            #[cfg(target_os = "windows")]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let mut child = cmd
                .spawn()
                .unwrap_or_else(|e| panic!("{label} failed to spawn java.exe: {e}"));

            let logs = Arc::new(Mutex::new(Vec::<String>::new()));
            let out_logs = logs.clone();
            if let Some(out) = child.stdout.take() {
                std::thread::spawn(move || {
                    for line in BufReader::new(out).lines().map_while(Result::ok) {
                        if let Ok(mut g) = out_logs.lock() {
                            g.push(line);
                        }
                    }
                });
            }
            let err_logs = logs.clone();
            if let Some(err) = child.stderr.take() {
                std::thread::spawn(move || {
                    for line in BufReader::new(err).lines().map_while(Result::ok) {
                        if let Ok(mut g) = err_logs.lock() {
                            g.push(format!("[STDERR] {line}"));
                        }
                    }
                });
            }

            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(35);
            loop {
                {
                    let g = logs.lock().unwrap();
                    let joined = g.join("\n");
                    if joined.contains("ClassNotFoundException")
                        || joined.contains("NoClassDefFoundError")
                        || joined.contains("Could not find or load main class")
                        || joined.contains("EXCEPTION_ACCESS_VIOLATION")
                        || joined.contains("UnsatisfiedLinkError")
                    {
                        let _ = child.kill();
                        panic!("{label} fatal Java error in logs:\n{joined}");
                    }
                    let fabric_ok = loader != ModLoader::Fabric || joined.contains("FabricLoader") || joined.contains("Loading Minecraft 1.21.4 with Fabric Loader");
                    if fabric_ok && (joined.contains("Setting user:") || joined.contains("Backend library: LWJGL")) {
                        break;
                    }
                }
                if let Some(status) = child.try_wait().unwrap() {
                    let g = logs.lock().unwrap();
                    panic!(
                        "{label} exited prematurely with {:?}. Logs:\n{}",
                        status.code(),
                        g.join("\n")
                    );
                }
                if std::time::Instant::now() >= deadline {
                    let g = logs.lock().unwrap();
                    let _ = child.kill();
                    panic!("{label} timed out waiting for Minecraft boot. Logs:\n{}", g.join("\n"));
                }
                std::thread::sleep(std::time::Duration::from_millis(250));
            }

            println!("{label} booted cleanly with Java {}! Sample logs:", plan.required_java);
            for line in logs.lock().unwrap().iter().take(12) {
                println!("  {line}");
            }
            let _ = child.kill();
            let _ = child.wait();
            let _ = std::fs::remove_dir_all(&plan.inst_dir);
        }
    }

    #[test]
    fn fast_file_check_and_installed_loader_detection_work() {
        let tmp = std::env::temp_dir().join(format!(
            "skyline-mc-fast-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(tmp.join("versions").join("fabric-loader-0.16.10-1.21.4")).unwrap();
        std::fs::write(
            tmp.join("versions")
                .join("fabric-loader-0.16.10-1.21.4")
                .join("fabric-loader-0.16.10-1.21.4.json"),
            b"{}",
        )
        .unwrap();
        let sample_file = tmp.join("sample.bin");
        std::fs::write(&sample_file, b"hello").unwrap();

        assert!(file_matches_fast(&sample_file, Some(5)));
        assert!(!file_matches_fast(&sample_file, Some(6)));
        assert!(file_matches_fast(&sample_file, None));
        assert_eq!(
            find_installed_loader_version(&tmp, ModLoader::Fabric, "1.21.4").as_deref(),
            Some("0.16.10")
        );
        assert!(find_installed_loader_version(&tmp, ModLoader::Forge, "1.21.4").is_none());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
