use crate::models::ModLoader;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredVersion {
    pub id: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub source: String,
    pub json_path: String,
    pub has_jar: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredBuild {
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub source: String,
    pub path: String,
    pub mods_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DiscoveredMinecraftDto {
    pub versions: Vec<DiscoveredVersion>,
    pub builds: Vec<DiscoveredBuild>,
    pub scanned_locations: Vec<String>,
}

fn infer_loader_from_id(id: &str, inherits_from: Option<&str>) -> (String, ModLoader, Option<String>) {
    let lower = id.to_lowercase();
    let base_mc = inherits_from
        .map(str::to_string)
        .unwrap_or_else(|| id.to_string());

    if lower.contains("fabric") {
        let ver = id
            .strip_prefix("fabric-loader-")
            .and_then(|rest| rest.rsplit_once('-').map(|(lv, _)| lv.to_string()));
        (base_mc, ModLoader::Fabric, ver)
    } else if lower.contains("quilt") {
        let ver = id
            .strip_prefix("quilt-loader-")
            .and_then(|rest| rest.rsplit_once('-').map(|(lv, _)| lv.to_string()));
        (base_mc, ModLoader::Quilt, ver)
    } else if lower.contains("neoforge") {
        (base_mc, ModLoader::NeoForge, None)
    } else if lower.contains("forge") {
        (base_mc, ModLoader::Forge, None)
    } else {
        (base_mc, ModLoader::Vanilla, None)
    }
}

fn count_jar_mods(dir: &Path) -> usize {
    if !dir.is_dir() {
        return 0;
    }
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter(|e| {
                    e.path()
                        .extension()
                        .and_then(|s| s.to_str())
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("jar"))
                })
                .count()
        })
        .unwrap_or(0)
}

fn scan_versions_dir(
    versions_dir: &Path,
    source: &str,
    out: &mut Vec<DiscoveredVersion>,
    seen: &mut HashSet<String>,
) {
    let Ok(rd) = std::fs::read_dir(versions_dir) else {
        return;
    };
    for entry in rd.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let Some(folder_name) = dir.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        let json_path = dir.join(format!("{folder_name}.json"));
        if !json_path.is_file() {
            continue;
        }
        let Ok(txt) = std::fs::read_to_string(&json_path) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) else {
            continue;
        };
        let id = val
            .get("id")
            .and_then(|x| x.as_str())
            .unwrap_or(folder_name)
            .to_string();
        let inherits = val.get("inheritsFrom").and_then(|x| x.as_str());
        let (mc_version, loader, loader_version) = infer_loader_from_id(&id, inherits);
        let jar_name = val.get("jar").and_then(|x| x.as_str()).unwrap_or(&id);
        let has_jar = dir.join(format!("{id}.jar")).is_file()
            || versions_dir
                .join(jar_name)
                .join(format!("{jar_name}.jar"))
                .is_file();

        let dedup_key = format!("{}::{}", source, id.to_lowercase());
        if seen.insert(dedup_key) {
            out.push(DiscoveredVersion {
                id,
                mc_version,
                loader,
                loader_version,
                source: source.to_string(),
                json_path: json_path.display().to_string(),
                has_jar,
            });
        }
    }
}

fn scan_prism_multimc(instances_dir: &Path, source: &str, out: &mut Vec<DiscoveredBuild>) {
    let Ok(rd) = std::fs::read_dir(instances_dir) else {
        return;
    };
    for entry in rd.flatten() {
        let inst_dir = entry.path();
        if !inst_dir.is_dir() {
            continue;
        }
        let pack_json = inst_dir.join("mmc-pack.json");
        if !pack_json.is_file() {
            continue;
        }
        let Ok(txt) = std::fs::read_to_string(&pack_json) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) else {
            continue;
        };

        let mut mc_ver = String::new();
        let mut loader = ModLoader::Vanilla;
        let mut loader_ver: Option<String> = None;

        if let Some(comps) = val.get("components").and_then(|c| c.as_array()) {
            for c in comps {
                let uid = c.get("uid").and_then(|u| u.as_str()).unwrap_or("");
                let ver = c.get("version").and_then(|v| v.as_str()).map(str::to_string);
                match uid {
                    "net.minecraft" => mc_ver = ver.unwrap_or_default(),
                    "net.fabricmc.fabric-loader" => {
                        loader = ModLoader::Fabric;
                        loader_ver = ver;
                    }
                    "org.quiltmc.quilt-loader" => {
                        loader = ModLoader::Quilt;
                        loader_ver = ver;
                    }
                    "net.neoforged" => {
                        loader = ModLoader::NeoForge;
                        loader_ver = ver;
                    }
                    "net.minecraftforge" => {
                        loader = ModLoader::Forge;
                        loader_ver = ver;
                    }
                    _ => {}
                }
            }
        }
        if mc_ver.is_empty() {
            continue;
        }

        let name = std::fs::read_to_string(inst_dir.join("instance.cfg"))
            .ok()
            .and_then(|cfg| {
                cfg.lines()
                    .find_map(|l| l.strip_prefix("name="))
                    .map(|s| s.trim().to_string())
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                inst_dir
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Сборка")
                    .to_string()
            });

        let mc_sub = if inst_dir.join(".minecraft").is_dir() {
            inst_dir.join(".minecraft")
        } else if inst_dir.join("minecraft").is_dir() {
            inst_dir.join("minecraft")
        } else {
            inst_dir.clone()
        };
        let mods_count = count_jar_mods(&mc_sub.join("mods"));

        out.push(DiscoveredBuild {
            name,
            mc_version: mc_ver,
            loader,
            loader_version: loader_ver,
            source: source.to_string(),
            path: mc_sub.display().to_string(),
            mods_count,
        });
    }
}

fn scan_modrinth_app(profiles_dir: &Path, out: &mut Vec<DiscoveredBuild>) {
    let Ok(rd) = std::fs::read_dir(profiles_dir) else {
        return;
    };
    for entry in rd.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let prof_json = dir.join("profile.json");
        if !prof_json.is_file() {
            continue;
        }
        let Ok(txt) = std::fs::read_to_string(&prof_json) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) else {
            continue;
        };
        let name = val
            .pointer("/metadata/name")
            .or_else(|| val.get("name"))
            .and_then(|x| x.as_str())
            .unwrap_or("Modrinth Build")
            .to_string();
        let mc_ver = val
            .pointer("/metadata/game_version")
            .or_else(|| val.get("game_version"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        if mc_ver.is_empty() {
            continue;
        }
        let loader_raw = val
            .pointer("/metadata/loader")
            .or_else(|| val.get("loader"))
            .and_then(|x| x.as_str())
            .unwrap_or("vanilla")
            .to_lowercase();
        let loader = match loader_raw.as_str() {
            "fabric" => ModLoader::Fabric,
            "quilt" => ModLoader::Quilt,
            "neoforge" => ModLoader::NeoForge,
            "forge" => ModLoader::Forge,
            _ => ModLoader::Vanilla,
        };
        let loader_version = val
            .pointer("/metadata/loader_version/id")
            .or_else(|| val.pointer("/metadata/loader_version"))
            .and_then(|x| x.as_str())
            .map(str::to_string);

        out.push(DiscoveredBuild {
            name,
            mc_version: mc_ver,
            loader,
            loader_version,
            source: "Modrinth App".to_string(),
            path: dir.display().to_string(),
            mods_count: count_jar_mods(&dir.join("mods")),
        });
    }
}

fn scan_curseforge(instances_dir: &Path, out: &mut Vec<DiscoveredBuild>) {
    let Ok(rd) = std::fs::read_dir(instances_dir) else {
        return;
    };
    for entry in rd.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let inst_json = dir.join("minecraftinstance.json");
        if !inst_json.is_file() {
            continue;
        }
        let Ok(txt) = std::fs::read_to_string(&inst_json) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) else {
            continue;
        };
        let name = val
            .get("name")
            .and_then(|x| x.as_str())
            .unwrap_or("CurseForge Build")
            .to_string();
        let mc_ver = val
            .pointer("/baseModLoader/minecraftVersion")
            .or_else(|| val.get("gameVersion"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        if mc_ver.is_empty() {
            continue;
        }
        let bml = val
            .pointer("/baseModLoader/name")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_lowercase();
        let loader = if bml.contains("fabric") {
            ModLoader::Fabric
        } else if bml.contains("neoforge") {
            ModLoader::NeoForge
        } else if bml.contains("forge") {
            ModLoader::Forge
        } else if bml.contains("quilt") {
            ModLoader::Quilt
        } else {
            ModLoader::Vanilla
        };

        out.push(DiscoveredBuild {
            name,
            mc_version: mc_ver,
            loader,
            loader_version: None,
            source: "CurseForge".to_string(),
            path: dir.display().to_string(),
            mods_count: count_jar_mods(&dir.join("mods")),
        });
    }
}

pub fn scan_pc_minecraft(data_dir: &Path) -> DiscoveredMinecraftDto {
    let mut dto = DiscoveredMinecraftDto::default();
    let mut seen_versions: HashSet<String> = HashSet::new();

    // 1. Skyline Launcher own data_dir
    let own_vers = data_dir.join("versions");
    if own_vers.is_dir() {
        dto.scanned_locations.push(own_vers.display().to_string());
        scan_versions_dir(&own_vers, "Skyline", &mut dto.versions, &mut seen_versions);
    }

    // 2. Standard AppData locations
    if let Some(base) = directories::BaseDirs::new() {
        let roaming = base.data_dir();

        // Official .minecraft / TLauncher
        let official_mc = roaming.join(".minecraft");
        if official_mc.is_dir() {
            dto.scanned_locations.push(official_mc.display().to_string());
            scan_versions_dir(
                &official_mc.join("versions"),
                "Официальный .minecraft",
                &mut dto.versions,
                &mut seen_versions,
            );
            let mods_count = count_jar_mods(&official_mc.join("mods"));
            if mods_count > 0 {
                let guess_mc = dto
                    .versions
                    .iter()
                    .find(|v| v.source == "Официальный .minecraft")
                    .map(|v| v.mc_version.clone())
                    .unwrap_or_else(|| "1.21.4".to_string());
                let guess_loader = dto
                    .versions
                    .iter()
                    .find(|v| v.source == "Официальный .minecraft" && v.loader != ModLoader::Vanilla)
                    .map(|v| v.loader)
                    .unwrap_or(ModLoader::Fabric);
                dto.builds.push(DiscoveredBuild {
                    name: "Сборка из .minecraft".to_string(),
                    mc_version: guess_mc,
                    loader: guess_loader,
                    loader_version: None,
                    source: "Официальный .minecraft".to_string(),
                    path: official_mc.display().to_string(),
                    mods_count,
                });
            }
        }

        // PrismLauncher / MultiMC
        for (folder, label) in [
            ("PrismLauncher", "PrismLauncher"),
            ("MultiMC", "MultiMC"),
        ] {
            let inst = roaming.join(folder).join("instances");
            if inst.is_dir() {
                dto.scanned_locations.push(inst.display().to_string());
                scan_prism_multimc(&inst, label, &mut dto.builds);
            }
        }

        // Modrinth App
        for sub in [
            roaming.join("ModrinthApp").join("profiles"),
            roaming.join("com.modrinth.theseus").join("profiles"),
        ] {
            if sub.is_dir() {
                dto.scanned_locations.push(sub.display().to_string());
                scan_modrinth_app(&sub, &mut dto.builds);
            }
        }

        // CurseForge
        let cf = base
            .home_dir()
            .join("curseforge")
            .join("minecraft")
            .join("Instances");
        if cf.is_dir() {
            dto.scanned_locations.push(cf.display().to_string());
            scan_curseforge(&cf, &mut dto.builds);
        }
    }

    dto.versions.sort_by(|a, b| b.mc_version.cmp(&a.mc_version));
    dto
}

pub fn copy_dir_recursive_shallow(src: &Path, dst: &Path) -> Result<usize, String> {
    if !src.is_dir() {
        return Ok(0);
    }
    std::fs::create_dir_all(dst)
        .map_err(|e| format!("Не удалось создать папку {}: {e}", dst.display()))?;
    let mut count = 0usize;
    let entries = std::fs::read_dir(src)
        .map_err(|e| format!("Не удалось прочитать {}: {e}", src.display()))?;
    for entry in entries.flatten() {
        let p = entry.path();
        let target = dst.join(entry.file_name());
        if p.is_dir() {
            count += copy_dir_recursive_shallow(&p, &target)?;
        } else if p.is_file() {
            let _ = std::fs::copy(&p, &target);
            count += 1;
        }
    }
    Ok(count)
}

pub fn import_version_into_data_dir(
    data_dir: &Path,
    ver: &DiscoveredVersion,
) -> Result<(), String> {
    let src_json = PathBuf::from(&ver.json_path);
    let Some(src_dir) = src_json.parent() else {
        return Ok(());
    };
    let dst_dir = data_dir.join("versions").join(&ver.id);
    if src_dir == dst_dir {
        return Ok(());
    }
    std::fs::create_dir_all(&dst_dir)
        .map_err(|e| format!("Не удалось создать папку версии: {e}"))?;
    let _ = std::fs::copy(&src_json, dst_dir.join(format!("{}.json", ver.id)));
    let src_jar = src_dir.join(format!("{}.jar", ver.id));
    if src_jar.is_file() {
        let _ = std::fs::copy(&src_jar, dst_dir.join(format!("{}.jar", ver.id)));
    }
    Ok(())
}

pub fn import_build_folders(src_root: &Path, dst_inst_dir: &Path) -> Result<usize, String> {
    std::fs::create_dir_all(dst_inst_dir)
        .map_err(|e| format!("Не удалось создать папку сборки: {e}"))?;
    let mut copied = 0usize;
    for sub in ["mods", "config", "resourcepacks", "shaderpacks"] {
        let s = src_root.join(sub);
        if s.is_dir() {
            copied += copy_dir_recursive_shallow(&s, &dst_inst_dir.join(sub))?;
        }
    }
    let opts = src_root.join("options.txt");
    if opts.is_file() {
        let _ = std::fs::copy(&opts, dst_inst_dir.join("options.txt"));
        copied += 1;
    }
    Ok(copied)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn scans_versions_and_prism_builds() {
        let tmp = std::env::temp_dir().join(format!("skyline_disc_{}", Uuid::new_v4()));
        let ver_dir = tmp.join("versions").join("1.21.4");
        std::fs::create_dir_all(&ver_dir).unwrap();
        std::fs::write(ver_dir.join("1.21.4.json"), r#"{"id":"1.21.4"}"#).unwrap();
        std::fs::write(ver_dir.join("1.21.4.jar"), b"jar").unwrap();

        let mut vers = Vec::new();
        let mut seen = HashSet::new();
        scan_versions_dir(&tmp.join("versions"), "Test", &mut vers, &mut seen);
        assert_eq!(vers.len(), 1);
        assert_eq!(vers[0].mc_version, "1.21.4");
        assert!(vers[0].has_jar);

        let prism_inst = tmp.join("prism").join("MyPack");
        std::fs::create_dir_all(prism_inst.join(".minecraft").join("mods")).unwrap();
        std::fs::write(
            prism_inst.join("mmc-pack.json"),
            r#"{"components":[{"uid":"net.minecraft","version":"1.20.1"},{"uid":"net.fabricmc.fabric-loader","version":"0.16.0"}]}"#,
        )
        .unwrap();
        std::fs::write(prism_inst.join("instance.cfg"), "name=Cool Fabric\n").unwrap();
        std::fs::write(prism_inst.join(".minecraft").join("mods").join("sodium.jar"), b"mod").unwrap();

        let mut builds = Vec::new();
        scan_prism_multimc(&tmp.join("prism"), "PrismLauncher", &mut builds);
        assert_eq!(builds.len(), 1);
        assert_eq!(builds[0].name, "Cool Fabric");
        assert_eq!(builds[0].mc_version, "1.20.1");
        assert_eq!(builds[0].loader, ModLoader::Fabric);
        assert_eq!(builds[0].mods_count, 1);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
