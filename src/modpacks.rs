use crate::config::{create_instance_record, instance_dir};
use crate::models::{GameEngine, Instance, ModLoader};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha1::{Digest as _, Sha1};
use sha2::Sha512;
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkylinePackManifest {
    pub format_version: u32,
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    #[serde(default)]
    pub engine: GameEngine,
    #[serde(default)]
    pub horizon_channel: Option<String>,
    pub memory_mb: u32,
}

#[derive(Debug, Clone, Deserialize)]
struct MrpackIndex {
    name: String,
    #[serde(default)]
    files: Vec<MrpackFile>,
    #[serde(default)]
    dependencies: HashMap<String, String>,
}

#[derive(Debug, Clone, Deserialize)]
struct MrpackFile {
    path: String,
    #[serde(default)]
    hashes: HashMap<String, String>,
    #[serde(default)]
    env: Option<MrpackEnv>,
    #[serde(default)]
    downloads: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct MrpackEnv {
    client: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct CurseForgeManifest {
    name: Option<String>,
    minecraft: Option<CurseForgeMinecraft>,
    #[serde(default)]
    overrides: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeMinecraft {
    version: Option<String>,
    #[serde(default)]
    mod_loaders: Vec<CurseForgeLoader>,
}

#[derive(Debug, Clone, Deserialize)]
struct CurseForgeLoader {
    id: String,
}

/// Exports any Minecraft instance (Java or Horizon Rust) to `.zip` (Skyline portable pack) or `.mrpack` (Modrinth modpack).
pub fn export_instance_archive(
    data_dir: &Path,
    instance: &Instance,
    dest_path: &Path,
    include_worlds: bool,
) -> Result<usize, String> {
    let inst_dir = instance_dir(data_dir, instance);
    std::fs::create_dir_all(&inst_dir).map_err(|e| e.to_string())?;

    let is_mrpack = dest_path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("mrpack"))
        .unwrap_or(false);

    let file = std::fs::File::create(dest_path)
        .map_err(|e| format!("Не удалось создать архив {}: {e}", dest_path.display()))?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let mut count = 0usize;

    if is_mrpack {
        let mut deps = serde_json::Map::new();
        deps.insert(
            "minecraft".to_string(),
            serde_json::Value::String(instance.mc_version.clone()),
        );
        if instance.engine == GameEngine::Java {
            let loader_key = match instance.loader {
                ModLoader::Fabric => Some("fabric-loader"),
                ModLoader::Quilt => Some("quilt-loader"),
                ModLoader::NeoForge => Some("neoforge"),
                ModLoader::Forge => Some("forge"),
                ModLoader::Vanilla => None,
            };
            if let Some(lk) = loader_key {
                deps.insert(
                    lk.to_string(),
                    serde_json::Value::String(
                        instance
                            .loader_version
                            .clone()
                            .unwrap_or_else(|| "latest".to_string()),
                    ),
                );
            }
        }
        let mr_index = serde_json::json!({
            "formatVersion": 1,
            "game": "minecraft",
            "versionId": "1.0.0",
            "name": instance.name,
            "summary": format!("Minecraft {} ({}) — экспортировано из Skyline Launcher", instance.mc_version, instance.loader.short_name()),
            "files": [],
            "dependencies": deps,
        });
        zip.start_file("modrinth.index.json", opts)
            .map_err(|e| e.to_string())?;
        std::io::Write::write_all(&mut zip, serde_json::to_string_pretty(&mr_index).unwrap().as_bytes())
            .map_err(|e| e.to_string())?;
        count += 1;
    }

    let manifest = SkylinePackManifest {
        format_version: 1,
        name: instance.name.clone(),
        mc_version: instance.mc_version.clone(),
        loader: instance.loader,
        loader_version: instance.loader_version.clone(),
        engine: instance.engine,
        horizon_channel: instance.horizon_channel.clone(),
        memory_mb: instance.memory_mb,
    };
    let manifest_json = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    let skyline_entry = if is_mrpack {
        "overrides/skyline-pack.json"
    } else {
        "skyline-pack.json"
    };
    zip.start_file(skyline_entry, opts)
        .map_err(|e| e.to_string())?;
    std::io::Write::write_all(&mut zip, manifest_json.as_bytes()).map_err(|e| e.to_string())?;
    count += 1;

    let mut include_dirs = vec![
        "mods",
        "horizon-mods",
        "config",
        "resourcepacks",
        "shaderpacks",
        "datapacks",
    ];
    if include_worlds {
        include_dirs.push("saves");
    }

    for dir_name in include_dirs {
        let dir_path = inst_dir.join(dir_name);
        if dir_path.is_dir() {
            count += add_dir_to_zip(&mut zip, &dir_path, &format!("overrides/{dir_name}"), opts)?;
        }
    }

    let include_files = [
        "options.txt",
        "horizon-extras.txt",
        "horizon-mods.txt",
        "horizon-graphics.txt",
        "servers.dat",
    ];
    for fname in include_files {
        let p = inst_dir.join(fname);
        if p.is_file() {
            let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
            zip.start_file(format!("overrides/{fname}"), opts)
                .map_err(|e| e.to_string())?;
            std::io::Write::write_all(&mut zip, &bytes).map_err(|e| e.to_string())?;
            count += 1;
        }
    }

    zip.finish().map_err(|e| e.to_string())?;
    Ok(count)
}

fn add_dir_to_zip<W: std::io::Write + std::io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    src_dir: &Path,
    zip_prefix: &str,
    opts: zip::write::SimpleFileOptions,
) -> Result<usize, String> {
    let mut added = 0usize;
    let Ok(rd) = std::fs::read_dir(src_dir) else {
        return Ok(0);
    };
    for ent in rd.flatten() {
        let p = ent.path();
        let name = ent.file_name().to_string_lossy().to_string();
        if p.is_dir() {
            added += add_dir_to_zip(zip, &p, &format!("{zip_prefix}/{name}"), opts)?;
        } else if p.is_file() {
            let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
            zip.start_file(format!("{zip_prefix}/{name}"), opts)
                .map_err(|e| e.to_string())?;
            std::io::Write::write_all(zip, &bytes).map_err(|e| e.to_string())?;
            added += 1;
        }
    }
    Ok(added)
}

fn read_zip_text(archive: &mut zip::ZipArchive<std::fs::File>, name: &str) -> Option<String> {
    let mut f = archive.by_name(name).ok()?;
    let mut s = String::new();
    f.read_to_string(&mut s).ok()?;
    Some(s)
}

/// Imports a Minecraft build archive: `.mrpack` (Modrinth), Skyline `.zip`, CurseForge `manifest.json` `.zip`,
/// or a standard folder/overrides `.zip` archive into a new isolated Instance.
pub async fn import_build_archive(
    client: &Client,
    data_dir: &Path,
    archive_path: &Path,
    default_memory_mb: u32,
) -> Result<Instance, String> {
    let file = std::fs::File::open(archive_path)
        .map_err(|e| format!("Не удалось открыть файл сборки: {e}"))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("Архив сборки повреждён или не является ZIP/MRPACK: {e}"))?;

    let fallback_name = archive_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Импорт сборка")
        .trim_end_matches(".skyline")
        .to_string();

    // Case 1: Modrinth `.mrpack` (`modrinth.index.json`)
    if let Some(idx_txt) = read_zip_text(&mut archive, "modrinth.index.json") {
        let mr: MrpackIndex = serde_json::from_str(&idx_txt)
            .map_err(|e| format!("Некорректный modrinth.index.json: {e}"))?;
        let mc_ver = mr
            .dependencies
            .get("minecraft")
            .cloned()
            .unwrap_or_else(|| "1.21.4".to_string());
        let (loader, loader_ver) = if let Some(v) = mr.dependencies.get("fabric-loader") {
            (ModLoader::Fabric, Some(v.clone()))
        } else if let Some(v) = mr.dependencies.get("quilt-loader") {
            (ModLoader::Quilt, Some(v.clone()))
        } else if let Some(v) = mr.dependencies.get("neoforge") {
            (ModLoader::NeoForge, Some(v.clone()))
        } else if let Some(v) = mr.dependencies.get("forge") {
            (ModLoader::Forge, Some(v.clone()))
        } else {
            (ModLoader::Vanilla, None)
        };

        let inst = create_instance_record(
            if mr.name.trim().is_empty() {
                fallback_name
            } else {
                mr.name
            },
            mc_ver,
            loader,
            loader_ver,
            default_memory_mb,
            GameEngine::Java,
            None,
        );
        let inst_dir = instance_dir(data_dir, &inst);
        std::fs::create_dir_all(&inst_dir).map_err(|e| e.to_string())?;

        extract_archive_overrides(&mut archive, &inst_dir, "overrides/")?;
        drop(archive);

        for mf in mr.files {
            if let Some(env) = &mf.env {
                if env.client.as_deref() == Some("unsupported") {
                    continue;
                }
            }
            let rel = mf.path.replace('\\', "/");
            if rel.contains("..") || rel.starts_with('/') {
                continue;
            }
            let target = inst_dir.join(&rel);
            if let Some(p) = target.parent() {
                tokio::fs::create_dir_all(p)
                    .await
                    .map_err(|e| e.to_string())?;
            }
            if let Some(url) = mf.downloads.first() {
                let bytes = client
                    .get(url)
                    .send()
                    .await
                    .map_err(|e| format!("Ошибка скачивания {rel}: {e}"))?
                    .error_for_status()
                    .map_err(|e| format!("HTTP ошибка скачивания {rel}: {e}"))?
                    .bytes()
                    .await
                    .map_err(|e| e.to_string())?;
                if let Some(expected_sha512) = mf.hashes.get("sha512") {
                    let mut h = Sha512::new();
                    h.update(&bytes);
                    let got = hex::encode(h.finalize());
                    if !got.eq_ignore_ascii_case(expected_sha512) {
                        return Err(format!("Хэш SHA-512 файла {rel} не совпал."));
                    }
                } else if let Some(expected_sha1) = mf.hashes.get("sha1") {
                    let mut h = Sha1::new();
                    h.update(&bytes);
                    let got = hex::encode(h.finalize());
                    if !got.eq_ignore_ascii_case(expected_sha1) {
                        return Err(format!("Хэш SHA-1 файла {rel} не совпал."));
                    }
                }
                tokio::fs::write(&target, &bytes)
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }

        return Ok(inst);
    }

    // Case 2: Skyline pack (`skyline-pack.json` at root or `overrides/skyline-pack.json`)
    if let Some(s) = read_zip_text(&mut archive, "skyline-pack.json")
        .or_else(|| read_zip_text(&mut archive, "overrides/skyline-pack.json"))
    {
        if let Ok(m) = serde_json::from_str::<SkylinePackManifest>(&s) {
            let inst = create_instance_record(
                m.name,
                m.mc_version,
                m.loader,
                m.loader_version,
                m.memory_mb,
                m.engine,
                m.horizon_channel,
            );
            let inst_dir = instance_dir(data_dir, &inst);
            std::fs::create_dir_all(&inst_dir).map_err(|e| e.to_string())?;
            extract_archive_overrides(&mut archive, &inst_dir, "overrides/")?;
            return Ok(inst);
        }
    }

    // Case 3: CurseForge modpack (`manifest.json`)
    if let Some(cf_txt) = read_zip_text(&mut archive, "manifest.json") {
        if let Ok(cf) = serde_json::from_str::<CurseForgeManifest>(&cf_txt) {
            if let Some(mc) = cf.minecraft {
                let mc_ver = mc.version.unwrap_or_else(|| "1.20.1".to_string());
                let (loader, loader_ver) = mc
                    .mod_loaders
                    .first()
                    .map(|l| parse_curseforge_loader(&l.id))
                    .unwrap_or((ModLoader::Forge, None));
                let inst = create_instance_record(
                    cf.name
                        .filter(|n| !n.trim().is_empty())
                        .unwrap_or(fallback_name),
                    mc_ver,
                    loader,
                    loader_ver,
                    default_memory_mb,
                    GameEngine::Java,
                    None,
                );
                let inst_dir = instance_dir(data_dir, &inst);
                std::fs::create_dir_all(&inst_dir).map_err(|e| e.to_string())?;
                let ov_dir = format!(
                    "{}/",
                    cf.overrides
                        .as_deref()
                        .unwrap_or("overrides")
                        .trim_matches('/')
                );
                extract_archive_overrides(&mut archive, &inst_dir, &ov_dir)?;
                return Ok(inst);
            }
        }
    }

    // Case 4: Generic Minecraft `.zip` folder build (flat or wrapped in a single parent directory)
    let has_hmod = (0..archive.len()).any(|i| {
        archive
            .by_index(i)
            .map(|f| f.name().ends_with(".hmod") || f.name().contains("horizon-extras.txt"))
            .unwrap_or(false)
    });
    let inst = if has_hmod {
        create_instance_record(
            fallback_name,
            "26.3".to_string(),
            ModLoader::Vanilla,
            None,
            default_memory_mb,
            GameEngine::RustHorizon,
            Some("local".to_string()),
        )
    } else {
        create_instance_record(
            fallback_name,
            "1.21.4".to_string(),
            ModLoader::Fabric,
            None,
            default_memory_mb,
            GameEngine::Java,
            None,
        )
    };

    let inst_dir = instance_dir(data_dir, &inst);
    std::fs::create_dir_all(&inst_dir).map_err(|e| e.to_string())?;
    extract_archive_overrides(&mut archive, &inst_dir, "overrides/")?;
    Ok(inst)
}

fn parse_curseforge_loader(raw: &str) -> (ModLoader, Option<String>) {
    if let Some(v) = raw.strip_prefix("fabric-") {
        (ModLoader::Fabric, Some(v.to_string()))
    } else if let Some(v) = raw.strip_prefix("neoforge-") {
        (ModLoader::NeoForge, Some(v.to_string()))
    } else if let Some(v) = raw.strip_prefix("quilt-") {
        (ModLoader::Quilt, Some(v.to_string()))
    } else if let Some(v) = raw.strip_prefix("forge-") {
        (ModLoader::Forge, Some(v.to_string()))
    } else {
        (ModLoader::Forge, None)
    }
}

fn extract_archive_overrides(
    archive: &mut zip::ZipArchive<std::fs::File>,
    inst_dir: &Path,
    overrides_prefix: &str,
) -> Result<(), String> {
    let has_overrides_dir = (0..archive.len()).any(|i| {
        archive
            .by_index(i)
            .map(|f| {
                let n = f.name().replace('\\', "/");
                n.starts_with(overrides_prefix) || n.starts_with("client-overrides/")
            })
            .unwrap_or(false)
    });

    // If archive has no overrides/, check if all files share one single wrapper folder (e.g. "MyBuild/mods/...")
    let wrapper_prefix: Option<String> = if !has_overrides_dir {
        let known_roots = [
            "mods",
            "horizon-mods",
            "config",
            "resourcepacks",
            "shaderpacks",
            "datapacks",
            "saves",
            "options.txt",
            "horizon-extras.txt",
        ];
        let mut first_segments = HashSet::new();
        for i in 0..archive.len() {
            if let Ok(f) = archive.by_index(i) {
                let n = f.name().replace('\\', "/");
                if let Some(seg) = n.split('/').find(|s| !s.is_empty()) {
                    first_segments.insert(seg.to_string());
                }
            }
        }
        if first_segments.len() == 1 {
            let only = first_segments.into_iter().next().unwrap();
            if !known_roots.contains(&only.as_str()) {
                Some(format!("{only}/"))
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let raw = entry.name().replace('\\', "/");
        if raw == "skyline-pack.json"
            || raw == "overrides/skyline-pack.json"
            || raw == "modrinth.index.json"
            || raw == "manifest.json"
        {
            continue;
        }
        let rel = if has_overrides_dir {
            if let Some(s) = raw.strip_prefix(overrides_prefix) {
                s
            } else if let Some(s) = raw.strip_prefix("client-overrides/") {
                s
            } else {
                continue;
            }
        } else if let Some(ref pfx) = wrapper_prefix {
            raw.strip_prefix(pfx).unwrap_or(&raw)
        } else {
            raw.as_str()
        };

        if rel.is_empty() || rel.contains("..") {
            continue;
        }
        let dst = inst_dir.join(rel);
        if entry.is_dir() {
            std::fs::create_dir_all(&dst).map_err(|e| e.to_string())?;
        } else {
            if let Some(p) = dst.parent() {
                std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            let mut f = std::fs::File::create(&dst).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut f).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn export_and_reimport_skyline_zip_and_mrpack_and_wrapped_zip() {
        let tmp =
            std::env::temp_dir().join(format!("skyline-pack-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp).unwrap();
        let inst = create_instance_record(
            "Test Build".to_string(),
            "1.21.4".to_string(),
            ModLoader::Fabric,
            Some("0.16.10".to_string()),
            4096,
            GameEngine::Java,
            None,
        );
        let idir = instance_dir(&tmp, &inst);
        std::fs::create_dir_all(idir.join("mods")).unwrap();
        std::fs::create_dir_all(idir.join("saves").join("world1")).unwrap();
        std::fs::write(idir.join("mods").join("demo.jar"), b"PK\x03\x04demo").unwrap();
        std::fs::write(idir.join("saves").join("world1").join("level.dat"), b"world").unwrap();

        // 1. Export & import Skyline `.zip` including saves
        let pack_zip = tmp.join("export.skyline.zip");
        let count = export_instance_archive(&tmp, &inst, &pack_zip, true).unwrap();
        assert!(count >= 3);
        let client = Client::new();
        let imported = import_build_archive(&client, &tmp, &pack_zip, 4096)
            .await
            .unwrap();
        assert_eq!(imported.mc_version, "1.21.4");
        assert_eq!(imported.loader, ModLoader::Fabric);
        assert!(instance_dir(&tmp, &imported).join("mods").join("demo.jar").exists());
        assert!(instance_dir(&tmp, &imported)
            .join("saves")
            .join("world1")
            .join("level.dat")
            .exists());

        // 2. Export & re-import valid `.mrpack`
        let mrpack = tmp.join("export.mrpack");
        export_instance_archive(&tmp, &inst, &mrpack, false).unwrap();
        let mr_imported = import_build_archive(&client, &tmp, &mrpack, 4096)
            .await
            .unwrap();
        assert_eq!(mr_imported.mc_version, "1.21.4");
        assert!(instance_dir(&tmp, &mr_imported).join("mods").join("demo.jar").exists());

        // 3. Import wrapped folder `.zip` ("MyFolder/mods/custom.jar")
        let wrapped = tmp.join("wrapped.zip");
        {
            let f = std::fs::File::create(&wrapped).unwrap();
            let mut z = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("CustomBuild121/mods/wrapped_mod.jar", opts).unwrap();
            std::io::Write::write_all(&mut z, b"PK\x03\x04w").unwrap();
            z.finish().unwrap();
        }
        let w_imp = import_build_archive(&client, &tmp, &wrapped, 4096)
            .await
            .unwrap();
        assert!(instance_dir(&tmp, &w_imp)
            .join("mods")
            .join("wrapped_mod.jar")
            .exists());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
