export type NavTab =
  | "home"
  | "profiles"
  | "mods"
  | "skins"
  | "play_together"
  | "friends"
  | "accounts"
  | "customize"
  | "logs"
  | "settings";

export type AccountKind = "Offline" | "ElyBy" | "SkylineCloud" | "Microsoft";
export type GameEngine = "Java" | "RustHorizon";
export type ModLoader = "Vanilla" | "Fabric" | "Quilt" | "NeoForge" | "Forge";

export interface ThemeSettings {
  preset_id: string;
  accent_hex: string;
  accent_secondary_hex: string;
  backdrop_style: "antigravity" | "skyline" | "matrix" | "obsidian" | "custom-image" | string;
  custom_bg_path: string | null;
  glass_blur: number;
  glass_opacity: number;
  bg_blur: number;
  card_radius: number;
  metallic_sheen: boolean;
  spotlight_enabled: boolean;
  tilt_enabled: boolean;
  snow_enabled: boolean;
  smoke_enabled: boolean;
}

export interface Account {
  id: string;
  kind: AccountKind;
  username: string;
  uuid: string;
  ely_login: string | null;
  access_token: string | null;
  client_token: string | null;
  avatar_path?: string | null;
  avatar_url?: string | null;
  skin_path?: string | null;
  skin_variant?: string | null;
  remote_user_id?: string | null;
  cloud_username?: string | null;
  cloud_access_token?: string | null;
  cloud_refresh_token?: string | null;
  created_at: string;
}

export interface LinkedAccountDto {
  id: string;
  provider: "skyline" | "elyby" | "microsoft" | "offline" | string;
  provider_account_id: string;
  provider_username: string;
  created_at: string;
  updated_at: string;
}

export interface OAuthResolveDto {
  needs_nickname: boolean;
  suggested_username: string | null;
  config: LauncherConfig | null;
  avatar_data_urls?: Record<string, string> | null;
  skin_data_urls?: Record<string, string> | null;
  linked_accounts: LinkedAccountDto[];
}

export interface OAuthCompleteDto {
  config: LauncherConfig;
  avatar_data_urls: Record<string, string>;
  skin_data_urls: Record<string, string>;
  linked_accounts: LinkedAccountDto[];
}

export interface RealtimeSessionDto {
  supabase_url: string;
  publishable_key: string;
  access_token: string;
  user_id: string;
  username: string;
}

export interface FriendNotificationItem {
  id: string;
  recipient_id: string;
  sender_id: string;
  sender_username: string;
  kind: "host_started" | "friend_request" | "friend_accepted" | string;
  title: string;
  message: string;
  room_code: string | null;
  mc_version: string | null;
  engine: string | null;
  read: boolean;
  created_at: string;
}

export interface LobbyStatusRequest {
  status: "online" | "hosting" | "playing" | "offline";
  room_name?: string | null;
  room_code?: string | null;
  mc_version?: string | null;
  engine?: string | null;
  loader?: string | null;
  players_count?: number | null;
  max_players?: number | null;
}

export interface CatalogSkinItem {
  id: string;
  name: string;
  texture_url: string;
  skin_data_url: string;
  variant: string;
  source: string;
}

export interface SkinCatalogPage {
  items: CatalogSkinItem[];
  next_cursor: string | null;
}

export interface Instance {
  id: string;
  name: string;
  mc_version: string;
  loader: ModLoader;
  loader_version: string | null;
  memory_mb: number;
  java_path: string | null;
  jvm_args: string;
  window_width: number | null;
  window_height: number | null;
  created_at: string;
  engine: GameEngine;
  horizon_channel?: string | null;
  horizon_render_distance?: number | null;
  horizon_creative?: boolean;
  horizon_world?: string | null;
  auto_server?: string | null;
}

export interface FriendEntry {
  id: string;
  nickname: string;
  note: string;
  favorite: boolean;
  last_room_code: string | null;
  added_at: string;
}

export interface HorizonBuildInfo {
  id: string;
  label: string;
  channel: string;
  mc_version: string;
  date: string;
  download_url: string | null;
  sha256: string | null;
  installed: boolean;
  prepared: boolean;
  root_path: string | null;
}

export interface HorizonExtrasSettings {
  fullbright: boolean;
  dynamic_lights: boolean;
  zoom: boolean;
  zoom_level: number;
  zoom_smooth: boolean;
  fps: boolean;
  fps_corner: string;
  fps_lows: boolean;
  keystrokes: boolean;
  keystrokes_corner: string;
  keystrokes_cps: boolean;
  minimap: boolean;
  minimap_corner: string;
  minimap_size: number;
  minimap_shape: string;
  minimap_zoom: number;
  minimap_rotate: boolean;
  auto_reconnect: boolean;
  mouse_tweaks: boolean;
  mouse_tweaks_wheel: boolean;
  sort: boolean;
  discord_presence: boolean;
}

export interface HorizonModItem {
  id: string;
  file_name: string;
  name: string;
  version: string;
  description: string;
  kind: string;
  enabled: boolean;
  size_bytes: number;
  folder?: string;
  icon_data_url?: string | null;
}

export interface HorizonRemoteMod {
  id: string;
  name: string;
  version: string;
  description: string;
  kind: string;
  runtime: string;
  requires_sdk: boolean;
  author: string;
  categories: string[];
  tags: string[];
  file_name: string;
  size_bytes: number;
  game_version: string;
  published: string;
  download_url: string;
  icon_url?: string | null;
}

export interface HorizonModsState {
  extras: HorizonExtrasSettings;
  hmods: HorizonModItem[];
  registry_online: boolean;
  registry_note: string;
  remote_mods: HorizonRemoteMod[];
}

export interface CoopTicket {
  v: number;
  host_nick: string;
  room_name: string;
  endpoint_id: string;
  addrs: string[];
  relay_url: string | null;
  mc_port: number;
  mc_version?: string | null;
  engine?: string | null;
  loader?: string | null;
  instance_name?: string | null;
  loader_version?: string | null;
  horizon_channel?: string | null;
  mods_count?: number | null;
  packs_count?: number | null;
  pack_sync_ready?: boolean | null;
}

export interface CoopSyncFileEntry {
  rel_path: string;
  kind: string;
  file_name: string;
  size: number;
  sha256: string;
}

export interface CoopSyncManifest {
  instance_name: string;
  engine: string;
  mc_version: string;
  loader: string;
  loader_version?: string | null;
  horizon_channel?: string | null;
  files: CoopSyncFileEntry[];
  enabled_resourcepacks: string[];
  horizon_mods_txt?: string | null;
}

export interface CoopPreparedInstanceDto {
  config: LauncherConfig;
  instance_id: string;
  synced_files: number;
  skipped_files: number;
  total_files: number;
  manifest: CoopSyncManifest;
}

export interface CoopHostStatus {
  active: boolean;
  local_port: number;
  room_code: string | null;
  upnp_addr: string | null;
  upnp_note: string | null;
  active_peers: number;
  total_connections: number;
  status_text: string;
  mc_version?: string | null;
  engine?: string | null;
  loader?: string | null;
  instance_name?: string | null;
  loader_version?: string | null;
  horizon_channel?: string | null;
  mods_count?: number | null;
  packs_count?: number | null;
}

export interface CoopJoinStatus {
  active: boolean;
  host_nick: string;
  room_name: string;
  local_connect_addr: string | null;
  active_streams: number;
  status_text: string;
  mc_version?: string | null;
  engine?: string | null;
  loader?: string | null;
  instance_name?: string | null;
  loader_version?: string | null;
  horizon_channel?: string | null;
  mods_count?: number | null;
  packs_count?: number | null;
}

export interface CoopStateDto {
  host: CoopHostStatus;
  join: CoopJoinStatus;
}

export interface LocalServerStatus {
  active: boolean;
  starting: boolean;
  engine: string;
  mc_version: string;
  loader: string;
  port: number;
  room_name: string;
  world_name: string;
  online_mode: boolean;
  local_connect_addr: string | null;
  server_dir: string | null;
  logs: string[];
  error: string | null;
}

export interface CustomServerCommand {
  trigger: string;
  action: string;
  enabled: boolean;
}

export interface ServerAndCoopDto {
  server: LocalServerStatus;
  coop: CoopStateDto;
}

export interface LauncherConfig {
  data_dir: string;
  selected_account_id: string | null;
  selected_instance_id: string | null;
  accounts: Account[];
  instances: Instance[];
  default_memory_mb: number;
  close_on_launch: boolean;
  show_snapshots: boolean;
  custom_cursor: boolean;
  reduced_motion: boolean;
  theme: ThemeSettings;
  friends: FriendEntry[];
  favorite_friend_ids?: string[];
}

export interface CloudFriendItem {
  friendship_id: string;
  user_id: string;
  username: string;
  mc_uuid: string;
  avatar_url: string | null;
  note: string;
  room_code: string | null;
  status?: "hosting" | "online" | "playing" | "offline" | string;
  room_name?: string | null;
  mc_version?: string | null;
  engine?: string | null;
  loader?: string | null;
  players_count?: number;
  max_players?: number;
  created_at: string;
  updated_at: string;
}

export interface CloudFriendsStateDto {
  requires_cloud_auth: boolean;
  cloud_username: string | null;
  friends: CloudFriendItem[];
  incoming: CloudFriendItem[];
  outgoing: CloudFriendItem[];
  message: string | null;
}

export interface CloudLookupProfile {
  id: string;
  username: string;
  mc_uuid: string;
  avatar_url: string | null;
}

export interface DiscoveredVersion {
  id: string;
  mc_version: string;
  loader: ModLoader;
  loader_version: string | null;
  source: string;
  json_path: string;
  has_jar: boolean;
}

export interface DiscoveredBuild {
  name: string;
  mc_version: string;
  loader: ModLoader;
  loader_version: string | null;
  source: string;
  path: string;
  mods_count: number;
}

export interface DiscoveredMinecraftDto {
  versions: DiscoveredVersion[];
  builds: DiscoveredBuild[];
  scanned_locations: string[];
}

export interface JavaInstallation {
  path: string;
  major_version: number;
  full_version: string;
  vendor: string;
}

export interface InstalledMod {
  file_name: string;
  file_path: string;
  enabled: boolean;
  name: string;
  version: string;
  mod_id: string;
  description: string;
  loader_hint: string;
  size_bytes: number;
  modrinth_project_id: string | null;
  modrinth_version_id: string | null;
  icon_data_url?: string | null;
}

export interface McVersionEntry {
  id: string;
  type: string;
  url: string;
  releaseTime: string;
}

export interface ModrinthHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url: string | null;
  categories: string[];
  latest_version: string | null;
}

export interface ModrinthSearchResponse {
  hits: ModrinthHit[];
  total_hits: number;
}

export interface ModrinthFile {
  hashes: Record<string, string>;
  url: string;
  filename: string;
  primary: boolean;
  size: number;
}

export interface ModrinthVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: string;
  loaders: string[];
  game_versions: string[];
  files: ModrinthFile[];
}

export interface ModUpdateInfo {
  latest_version_id: string;
  latest_version_number: string;
}

export interface InitialStateDto {
  config: LauncherConfig;
  java_installations: JavaInstallation[];
  vanilla_mods_dir: string | null;
  is_launching: boolean;
  active_games?: number;
  initial_tab?: NavTab | null;
  pending_deep_link?: string | null;
  custom_bg_data_url?: string | null;
  horizon_local_available: boolean;
  horizon_local_mc_version: string | null;
  coop_state: CoopStateDto;
  server_state?: LocalServerStatus;
  avatar_data_urls: Record<string, string>;
  skin_data_urls?: Record<string, string>;
}

export interface AccountsMutationDto {
  config: LauncherConfig;
  avatar_data_urls: Record<string, string>;
  skin_data_urls?: Record<string, string>;
}

export interface PickedBackgroundDto {
  config: LauncherConfig;
  data_url: string;
}

export interface ElyLoginDto {
  ok: boolean;
  needs_two_factor: boolean;
  error: string | null;
  config: LauncherConfig | null;
  avatar_data_urls?: Record<string, string> | null;
  skin_data_urls?: Record<string, string> | null;
}

export interface InstallModResultDto {
  installed_files: string[];
  installed_mods: InstalledMod[];
}

export interface ImportModsDto {
  imported_count: number;
  installed_mods: InstalledMod[];
}

export interface ExportPackDto {
  exported: boolean;
  path: string | null;
  file_count: number;
}

export interface ImportPackDto {
  imported: boolean;
  config: LauncherConfig;
  new_instance_name: string | null;
}

export type LaunchEventDto =
  | { kind: "stage"; stage: string }
  | { kind: "progress"; label: string; current: number; total: number }
  | { kind: "log"; line: string }
  | { kind: "finished"; ok: boolean; message: string }
  | { kind: "gameState"; running: boolean; active_count: number };
