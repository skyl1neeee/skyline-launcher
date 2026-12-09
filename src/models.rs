use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AccountKind {
    Offline,
    ElyBy,
    SkylineCloud,
    Microsoft,
}

impl AccountKind {
    pub fn display_name(&self) -> &'static str {
        match self {
            AccountKind::Offline => "Оффлайн",
            AccountKind::ElyBy => "Ely.by",
            AccountKind::SkylineCloud => "Skyline Cloud",
            AccountKind::Microsoft => "Mojang / Microsoft",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Account {
    pub id: String,
    pub kind: AccountKind,
    pub username: String,
    /// 32-char lowercase hex UUID without hyphens
    pub uuid: String,
    pub ely_login: Option<String>,
    pub access_token: Option<String>,
    pub client_token: Option<String>,
    #[serde(default)]
    pub avatar_path: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub remote_user_id: Option<String>,
    #[serde(default)]
    pub cloud_username: Option<String>,
    #[serde(default)]
    pub cloud_access_token: Option<String>,
    #[serde(default)]
    pub cloud_refresh_token: Option<String>,
    #[serde(default)]
    pub skin_path: Option<String>,
    #[serde(default)]
    pub skin_variant: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum GameEngine {
    #[default]
    Java,
    RustHorizon,
}

impl GameEngine {
    #[allow(dead_code)]
    pub fn short_name(&self) -> &'static str {
        match self {
            GameEngine::Java => "Java Edition",
            GameEngine::RustHorizon => "Rust (Horizon)",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ModLoader {
    Vanilla,
    Fabric,
    Quilt,
    NeoForge,
    Forge,
}

impl ModLoader {
    pub fn short_name(&self) -> &'static str {
        match self {
            ModLoader::Vanilla => "Vanilla",
            ModLoader::Fabric => "Fabric",
            ModLoader::Quilt => "Quilt",
            ModLoader::NeoForge => "NeoForge",
            ModLoader::Forge => "Forge",
        }
    }

    pub fn modrinth_slug(&self) -> Option<&'static str> {
        match self {
            ModLoader::Vanilla => None,
            ModLoader::Fabric => Some("fabric"),
            ModLoader::Quilt => Some("quilt"),
            ModLoader::NeoForge => Some("neoforge"),
            ModLoader::Forge => Some("forge"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub memory_mb: u32,
    pub java_path: Option<String>,
    pub jvm_args: String,
    pub window_width: Option<u32>,
    pub window_height: Option<u32>,
    pub created_at: String,
    #[serde(default)]
    pub engine: GameEngine,
    #[serde(default)]
    pub horizon_channel: Option<String>,
    #[serde(default)]
    pub horizon_render_distance: Option<u32>,
    #[serde(default)]
    pub horizon_creative: bool,
    #[serde(default)]
    pub horizon_world: Option<String>,
    #[serde(default)]
    pub auto_server: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ThemeSettings {
    pub preset_id: String,
    pub accent_hex: String,
    pub accent_secondary_hex: String,
    pub backdrop_style: String,
    pub custom_bg_path: Option<String>,
    pub glass_blur: u32,
    pub glass_opacity: u32,
    pub bg_blur: u32,
    pub card_radius: u32,
    pub metallic_sheen: bool,
    pub spotlight_enabled: bool,
    pub tilt_enabled: bool,
    pub snow_enabled: bool,
    pub smoke_enabled: bool,
}

impl Default for ThemeSettings {
    fn default() -> Self {
        Self {
            preset_id: "antigravity".to_string(),
            accent_hex: "#7C9CFF".to_string(),
            accent_secondary_hex: "#5B7CFA".to_string(),
            backdrop_style: "antigravity".to_string(),
            custom_bg_path: None,
            glass_blur: 16,
            glass_opacity: 82,
            bg_blur: 4,
            card_radius: 14,
            metallic_sheen: false,
            spotlight_enabled: true,
            tilt_enabled: false,
            snow_enabled: true,
            smoke_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FriendEntry {
    pub id: String,
    pub nickname: String,
    pub note: String,
    pub favorite: bool,
    pub last_room_code: Option<String>,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LauncherConfig {
    pub data_dir: PathBuf,
    pub selected_account_id: Option<String>,
    pub selected_instance_id: Option<String>,
    pub accounts: Vec<Account>,
    pub instances: Vec<Instance>,
    pub default_memory_mb: u32,
    pub close_on_launch: bool,
    pub show_snapshots: bool,
    #[serde(default = "default_true")]
    pub custom_cursor: bool,
    #[serde(default)]
    pub reduced_motion: bool,
    #[serde(default)]
    pub theme: ThemeSettings,
    #[serde(default)]
    pub friends: Vec<FriendEntry>,
    #[serde(default)]
    pub favorite_friend_ids: Vec<String>,
    /// Azure application (client) ID used for Microsoft / Mojang sign-in.
    #[serde(default)]
    pub ms_client_id: Option<String>,
}

impl Default for LauncherConfig {
    fn default() -> Self {
        let data_dir = default_data_dir();
        Self {
            data_dir,
            selected_account_id: None,
            selected_instance_id: None,
            accounts: Vec::new(),
            instances: Vec::new(),
            default_memory_mb: 4096,
            close_on_launch: false,
            show_snapshots: false,
            custom_cursor: true,
            reduced_motion: false,
            theme: ThemeSettings::default(),
            friends: Vec::new(),
            favorite_friend_ids: Vec::new(),
            ms_client_id: None,
        }
    }
}

pub fn default_data_dir() -> PathBuf {
    if let Some(base) = directories::BaseDirs::new() {
        base.data_dir().join(".rust-mc-launcher")
    } else {
        PathBuf::from(".rust-mc-launcher")
    }
}

pub fn config_file_path() -> PathBuf {
    if let Some(proj) = directories::ProjectDirs::from("dev", "rustmc", "RustMcLauncher") {
        proj.config_dir().join("config.json")
    } else {
        PathBuf::from("rust-mc-launcher-config.json")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JavaInstallation {
    pub path: PathBuf,
    pub major_version: u32,
    pub full_version: String,
    pub vendor: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledMod {
    pub file_name: String,
    pub file_path: PathBuf,
    pub enabled: bool,
    pub name: String,
    pub version: String,
    pub mod_id: String,
    pub description: String,
    pub loader_hint: String,
    pub size_bytes: u64,
    pub modrinth_project_id: Option<String>,
    pub modrinth_version_id: Option<String>,
    #[serde(default)]
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone)]
pub enum LaunchProgress {
    Stage(String),
    Progress {
        label: String,
        current: usize,
        total: usize,
    },
    Log(String),
    Started,
}
