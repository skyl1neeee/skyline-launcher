use crate::models::{
    config_file_path, default_data_dir, GameEngine, Instance, LauncherConfig, ModLoader,
};
use chrono::Utc;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub fn load_config() -> LauncherConfig {
    let path = config_file_path();
    if let Ok(content) = std::fs::read_to_string(&path) {
        if let Ok(mut cfg) = serde_json::from_str::<LauncherConfig>(&content) {
            let mut migrated = false;
            if cfg.data_dir.as_os_str().is_empty() {
                cfg.data_dir = default_data_dir();
                migrated = true;
            }
            if cfg.theme.preset_id == "acid-lime"
                && cfg.theme.accent_hex.eq_ignore_ascii_case("#A3FF12")
            {
                cfg.theme = crate::models::ThemeSettings::default();
                migrated = true;
            }
            if !cfg.instances.iter().any(|i| i.engine == GameEngine::RustHorizon) {
                if crate::horizon::detect_local_horizon_root().is_some() {
                    let horizon_starter = create_instance_record(
                        "Horizon Rust 26.3".to_string(),
                        "26.3".to_string(),
                        ModLoader::Vanilla,
                        None,
                        cfg.default_memory_mb,
                        GameEngine::RustHorizon,
                        Some("local".to_string()),
                    );
                    cfg.instances.push(horizon_starter);
                    migrated = true;
                }
            }
            if migrated {
                let _ = save_config(&cfg);
            }
            return cfg;
        }
    }
    let mut cfg = LauncherConfig::default();

    // If Horizon (Rust) runtime is already present alongside launcher, add starter Horizon instance
    if crate::horizon::detect_local_horizon_root().is_some() {
        let horizon_starter = create_instance_record(
            "Horizon Rust 26.3".to_string(),
            "26.3".to_string(),
            ModLoader::Vanilla,
            None,
            cfg.default_memory_mb,
            GameEngine::RustHorizon,
            Some("local".to_string()),
        );
        cfg.selected_instance_id = Some(horizon_starter.id.clone());
        cfg.instances.push(horizon_starter);
    }

    let _ = save_config(&cfg);
    cfg
}

pub fn save_config(cfg: &LauncherConfig) -> Result<(), String> {
    let path = config_file_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать папку настроек: {e}"))?;
    }
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Ошибка сериализации настроек: {e}"))?;
    std::fs::write(&path, json).map_err(|e| format!("Не удалось сохранить настройки: {e}"))
}

pub fn create_instance_record(
    name: String,
    mc_version: String,
    loader: ModLoader,
    loader_version: Option<String>,
    memory_mb: u32,
    engine: GameEngine,
    horizon_channel: Option<String>,
) -> Instance {
    let clean_id = format!(
        "{}-{}",
        sanitize_slug(&name),
        &Uuid::new_v4().simple().to_string()[..8]
    );
    Instance {
        id: clean_id,
        name: name.trim().to_string(),
        mc_version,
        loader: match engine {
            GameEngine::RustHorizon => ModLoader::Vanilla,
            GameEngine::Java => loader,
        },
        loader_version: match engine {
            GameEngine::RustHorizon => None,
            GameEngine::Java => loader_version,
        },
        memory_mb: memory_mb.clamp(512, 32768),
        java_path: None,
        jvm_args: String::new(),
        window_width: None,
        window_height: None,
        created_at: Utc::now().to_rfc3339(),
        engine,
        horizon_channel,
        horizon_render_distance: if engine == GameEngine::RustHorizon {
            Some(12)
        } else {
            None
        },
        horizon_creative: false,
        horizon_world: None,
        auto_server: None,
    }
}

pub fn instance_dir(data_dir: &Path, instance: &Instance) -> PathBuf {
    data_dir.join("instances").join(&instance.id)
}

pub fn instance_mods_dir(data_dir: &Path, instance: &Instance) -> PathBuf {
    match instance.engine {
        GameEngine::RustHorizon => instance_dir(data_dir, instance).join("horizon-mods"),
        GameEngine::Java => instance_dir(data_dir, instance).join("mods"),
    }
}

pub fn open_in_explorer(path: &Path) {
    let _ = std::fs::create_dir_all(path);
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer").arg(path).spawn();
    }
}

pub fn sanitize_slug(s: &str) -> String {
    let mut out = String::new();
    for ch in s.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if (ch == ' ' || ch == '-' || ch == '_') && !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "profile".to_string()
    } else {
        trimmed.chars().take(24).collect()
    }
}
