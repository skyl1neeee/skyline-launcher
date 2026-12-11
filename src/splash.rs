use std::io::{Cursor, Write};
use std::path::Path;

pub const SKYLINE_BRANDING_PACK_NAME: &str = "skyline-branding.zip";
pub const SKYLINE_BRANDING_PACK_ENTRY: &str = "file/skyline-branding.zip";

const SKYLINE_SPLASH_WIDE_PNG: &[u8] = include_bytes!("../assets/skyline-splash-wide.png");
const SKYLINE_SPLASH_SQUARE_PNG: &[u8] = include_bytes!("../assets/skyline-splash-square.png");

/// Generates `<inst_dir>/resourcepacks/skyline-branding.zip`, enables it in `options.txt`
/// with `darkMojangStudiosBackground:true`, and (for Horizon Rust) replaces the prepared
/// title splash texture while backing up the original once under `.skyline-orig`.
pub fn apply_skyline_splash_to_instance(
    inst_dir: &Path,
    mc_version: &str,
    is_horizon: bool,
    horizon_res_path: Option<&Path>,
) -> Result<(), String> {
    std::fs::create_dir_all(inst_dir).map_err(|e| e.to_string())?;
    let rp_dir = inst_dir.join("resourcepacks");
    let pack_path = rp_dir.join(SKYLINE_BRANDING_PACK_NAME);
    let options_path = inst_dir.join("options.txt");

    std::fs::create_dir_all(&rp_dir).map_err(|e| e.to_string())?;
    write_branding_resource_pack(&pack_path, mc_version)?;
    update_options_for_branding(&options_path, mc_version, true)?;

    if is_horizon {
        if let Some(res_path) = horizon_res_path {
            patch_horizon_title_splash(res_path);
        }
    }

    Ok(())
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

fn write_branding_resource_pack(pack_path: &Path, mc_version: &str) -> Result<(), String> {
    let mut buf = Vec::with_capacity(64 * 1024);
    {
        let mut zip = zip::ZipWriter::new(Cursor::new(&mut buf));
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .last_modified_time(zip::DateTime::default());

        let pack_fmt = crate::skins::pack_format_for_mc_version(mc_version);
        let mcmeta = format!(
            r#"{{
  "pack": {{
    "pack_format": {pack_fmt},
    "supported_formats": [1, 999],
    "min_format": 1,
    "max_format": 999,
    "description": "Skyline Launcher Custom Loading Screen"
  }}
}}"#
        );
        zip.start_file("pack.mcmeta", opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(mcmeta.as_bytes()).map_err(|e| e.to_string())?;

        zip.start_file("assets/minecraft/textures/gui/title/mojangstudios.png", opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(SKYLINE_SPLASH_WIDE_PNG)
            .map_err(|e| e.to_string())?;

        zip.start_file("assets/minecraft/textures/gui/title/mojang.png", opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(SKYLINE_SPLASH_SQUARE_PNG)
            .map_err(|e| e.to_string())?;

        zip.finish().map_err(|e| e.to_string())?;
    }
    write_bytes_if_changed(pack_path, &buf)?;
    Ok(())
}

fn update_options_for_branding(
    options_path: &Path,
    mc_version: &str,
    enable_pack: bool,
) -> Result<(), String> {
    let existing = std::fs::read_to_string(options_path).unwrap_or_default();
    let mut lines: Vec<String> = existing.lines().map(str::to_string).collect();
    let mut found_rp = false;
    let mut found_dark_bg = false;

    let pack_entry = if crate::skins::is_legacy_resource_pack_options(mc_version) {
        SKYLINE_BRANDING_PACK_NAME
    } else {
        SKYLINE_BRANDING_PACK_ENTRY
    };

    for line in &mut lines {
        if let Some(rest) = line.strip_prefix("resourcePacks:") {
            found_rp = true;
            let mut packs: Vec<String> = serde_json::from_str(rest.trim())
                .unwrap_or_else(|_| vec!["vanilla".to_string()]);
            if !packs.iter().any(|p| p == "vanilla") {
                packs.insert(0, "vanilla".to_string());
            }
            packs.retain(|p| p != SKYLINE_BRANDING_PACK_ENTRY && p != SKYLINE_BRANDING_PACK_NAME);
            if enable_pack {
                packs.push(pack_entry.to_string());
            }
            let serialized =
                serde_json::to_string(&packs).unwrap_or_else(|_| "[\"vanilla\"]".to_string());
            *line = format!("resourcePacks:{serialized}");
        } else if let Some(rest) = line.strip_prefix("incompatibleResourcePacks:") {
            let mut bad: Vec<String> = serde_json::from_str(rest.trim()).unwrap_or_default();
            let before = bad.len();
            bad.retain(|p| p != SKYLINE_BRANDING_PACK_ENTRY && p != SKYLINE_BRANDING_PACK_NAME);
            if bad.len() != before {
                let serialized =
                    serde_json::to_string(&bad).unwrap_or_else(|_| "[]".to_string());
                *line = format!("incompatibleResourcePacks:{serialized}");
            }
        } else if line.starts_with("darkMojangStudiosBackground:") {
            found_dark_bg = true;
            *line = "darkMojangStudiosBackground:true".to_string();
        }
    }

    if !found_rp && enable_pack {
        let packs = serde_json::to_string(&vec!["vanilla", pack_entry])
            .unwrap_or_else(|_| format!("[\"vanilla\",\"{pack_entry}\"]"));
        lines.push(format!("resourcePacks:{packs}"));
    }
    if !found_dark_bg {
        lines.push("darkMojangStudiosBackground:true".to_string());
    }

    let out = format!("{}\n", lines.join("\n"));
    write_bytes_if_changed(options_path, out.as_bytes())?;
    Ok(())
}

fn patch_horizon_title_splash(res_path: &Path) {
    let title_dir = res_path
        .join("assets")
        .join("minecraft")
        .join("textures")
        .join("gui")
        .join("title");
    if !title_dir.is_dir() {
        return;
    }
    let backup_dir = res_path.join(".skyline-backup").join("title");
    let legacy_orig = title_dir.join(".skyline-orig");

    for (fname, bytes) in [
        ("mojangstudios.png", SKYLINE_SPLASH_WIDE_PNG),
        ("mojang.png", SKYLINE_SPLASH_SQUARE_PNG),
    ] {
        let target = title_dir.join(fname);
        let backup = backup_dir.join(fname);
        let old_backup = legacy_orig.join(fname);
        if old_backup.is_file() && !backup.exists() {
            let _ = std::fs::create_dir_all(&backup_dir);
            let _ = std::fs::copy(&old_backup, &backup);
        }
        if target.is_file() {
            if !backup.exists() {
                let _ = std::fs::create_dir_all(&backup_dir);
                let _ = std::fs::copy(&target, &backup);
            }
            let _ = write_bytes_if_changed(&target, bytes);
        }
    }
    if legacy_orig.exists() {
        let _ = std::fs::remove_dir_all(&legacy_orig);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_skyline_branding_pack_and_enables_dark_splash() {
        let tmp = std::env::temp_dir().join(format!(
            "skyline_splash_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let res = std::env::temp_dir().join(format!(
            "skyline_splash_res_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let title_dir = res
            .join("assets")
            .join("minecraft")
            .join("textures")
            .join("gui")
            .join("title");
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::create_dir_all(&title_dir).unwrap();
        std::fs::write(title_dir.join("mojangstudios.png"), b"orig-mojang").unwrap();
        std::fs::write(
            tmp.join("options.txt"),
            "darkMojangStudiosBackground:false\nincompatibleResourcePacks:[\"file/skyline-branding.zip\"]\n",
        )
        .unwrap();

        // Java Edition: creates skyline-branding.zip and enables it in options.txt idempotently
        apply_skyline_splash_to_instance(&tmp, "1.21.4", false, None).unwrap();

        let pack_zip = tmp.join("resourcepacks").join(SKYLINE_BRANDING_PACK_NAME);
        assert!(pack_zip.is_file());

        let f = std::fs::File::open(&pack_zip).unwrap();
        let mut z = zip::ZipArchive::new(f).unwrap();
        assert!(z.by_name("assets/minecraft/textures/gui/title/mojangstudios.png").is_ok());
        assert!(z.by_name("assets/minecraft/textures/gui/title/mojang.png").is_ok());

        let opts = std::fs::read_to_string(tmp.join("options.txt")).unwrap();
        assert!(opts.contains("darkMojangStudiosBackground:true"));
        assert!(opts.contains(SKYLINE_BRANDING_PACK_ENTRY));
        assert!(opts.contains("incompatibleResourcePacks:[]"));

        let m1_pack = std::fs::metadata(&pack_zip).unwrap().modified().unwrap();
        let m1_opts = std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(25));
        apply_skyline_splash_to_instance(&tmp, "1.21.4", false, None).unwrap();
        assert_eq!(std::fs::metadata(&pack_zip).unwrap().modified().unwrap(), m1_pack);
        assert_eq!(std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap(), m1_opts);

        // Horizon Rust: patches prepared title artwork directly AND keeps idempotent skyline-branding.zip
        apply_skyline_splash_to_instance(&tmp, "26.3", true, Some(&res)).unwrap();
        assert!(pack_zip.is_file());
        let opts_hz = std::fs::read_to_string(tmp.join("options.txt")).unwrap();
        assert!(opts_hz.contains("darkMojangStudiosBackground:true"));
        assert!(opts_hz.contains(SKYLINE_BRANDING_PACK_ENTRY));

        assert_eq!(
            std::fs::read(title_dir.join("mojangstudios.png")).unwrap(),
            SKYLINE_SPLASH_WIDE_PNG
        );
        assert_eq!(
            std::fs::read(res.join(".skyline-backup").join("title").join("mojangstudios.png")).unwrap(),
            b"orig-mojang"
        );

        let m1_splash = std::fs::metadata(title_dir.join("mojangstudios.png")).unwrap().modified().unwrap();
        let m1_opts_hz = std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(25));
        apply_skyline_splash_to_instance(&tmp, "26.3", true, Some(&res)).unwrap();
        assert_eq!(
            std::fs::metadata(title_dir.join("mojangstudios.png")).unwrap().modified().unwrap(),
            m1_splash
        );
        assert_eq!(std::fs::metadata(tmp.join("options.txt")).unwrap().modified().unwrap(), m1_opts_hz);

        let _ = std::fs::remove_dir_all(&tmp);
        let _ = std::fs::remove_dir_all(&res);
    }
}
