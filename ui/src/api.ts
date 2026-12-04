import { invoke } from "@tauri-apps/api/core";
import type {
  AccountsMutationDto,
  CloudFriendsStateDto,
  CloudLookupProfile,
  CoopHostStatus,
  CoopJoinStatus,
  CoopStateDto,
  CoopTicket,
  CustomServerCommand,
  DiscoveredBuild,
  DiscoveredMinecraftDto,
  DiscoveredVersion,
  ElyLoginDto,
  ExportPackDto,
  GameEngine,
  HorizonBuildInfo,
  HorizonExtrasSettings,
  HorizonModsState,
  ImportModsDto,
  ImportPackDto,
  InitialStateDto,
  InstallModResultDto,
  InstalledMod,
  JavaInstallation,
  LauncherConfig,
  LocalServerStatus,
  McVersionEntry,
  ModLoader,
  ModUpdateInfo,
  ModrinthSearchResponse,
  ModrinthVersion,
  PickedBackgroundDto,
  ServerAndCoopDto,
  ThemeSettings,
} from "./types";

export const api = {
  getInitialState: () => invoke<InitialStateDto>("get_initial_state"),

  windowMinimize: () => invoke<void>("window_minimize"),
  windowToggleMaximize: () => invoke<boolean>("window_toggle_maximize"),
  windowClose: () => invoke<void>("window_close"),
  openFolder: (path: string) => invoke<void>("open_folder", { path }),
  openInstanceFolder: (instanceId: string) =>
    invoke<void>("open_instance_folder", { instanceId }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),

  saveSettings: (params: {
    defaultMemoryMb: number;
    closeOnLaunch: boolean;
    showSnapshots: boolean;
    customCursor: boolean;
    reducedMotion: boolean;
  }) => invoke<LauncherConfig>("save_settings", params),

  saveTheme: (theme: ThemeSettings) =>
    invoke<LauncherConfig>("save_theme", { theme }),

  pickBackgroundImage: () =>
    invoke<PickedBackgroundDto | null>("pick_background_image"),

  pickDataDir: () => invoke<InitialStateDto | null>("pick_data_dir"),
  pickJavaExe: () => invoke<string | null>("pick_java_exe"),

  createOffline: (username: string) =>
    invoke<AccountsMutationDto>("create_offline", { username }),
  loginEly: (login: string, password: string, totpCode: string | null) =>
    invoke<ElyLoginDto>("login_ely", { login, password, totpCode }),
  cloudRegister: (username: string, password: string, email: string | null) =>
    invoke<AccountsMutationDto>("cloud_register", { username, password, email }),
  cloudLogin: (login: string, password: string) =>
    invoke<AccountsMutationDto>("cloud_login", { login, password }),
  selectAccount: (accountId: string) =>
    invoke<AccountsMutationDto>("select_account", { accountId }),
  deleteAccount: (accountId: string) =>
    invoke<AccountsMutationDto>("delete_account", { accountId }),
  pickAccountAvatar: (accountId: string) =>
    invoke<AccountsMutationDto | null>("pick_account_avatar", { accountId }),
  clearAccountAvatar: (accountId: string) =>
    invoke<AccountsMutationDto>("clear_account_avatar_cmd", { accountId }),
  msStartLogin: () =>
    invoke<{
      device_code: string;
      user_code: string;
      verification_uri: string;
      expires_in: number;
      interval: number;
    }>("ms_start_login"),
  msPollLogin: (deviceCode: string) =>
    invoke<{
      status: string;
      accounts: AccountsMutationDto | null;
      message: string | null;
    }>("ms_poll_login", { deviceCode }),
  pickAndSetSkin: (accountId: string, variant: "classic" | "slim") =>
    invoke<AccountsMutationDto | null>("pick_and_set_skin", {
      accountId,
      variant,
    }),
  getSkinDataUrl: (accountId: string) =>
    invoke<string | null>("get_skin_data_url", { accountId }),
  syncAccountSkin: (accountId: string) =>
    invoke<AccountsMutationDto | null>("sync_account_skin", { accountId }),

  fetchVersions: () => invoke<McVersionEntry[]>("fetch_versions"),
  fetchLoaders: (loader: ModLoader, mcVersion: string) =>
    invoke<string[]>("fetch_loaders", { loader, mcVersion }),

  createInstance: (params: {
    name: string;
    mcVersion: string;
    loader: ModLoader;
    loaderVersion: string | null;
    memoryMb: number;
    engine?: GameEngine;
    horizonChannel?: string | null;
  }) => invoke<LauncherConfig>("create_instance", params),

  updateInstance: (params: {
    id: string;
    name: string;
    memoryMb: number;
    javaPath: string | null;
    jvmArgs: string;
    windowWidth: number | null;
    windowHeight: number | null;
    horizonChannel?: string | null;
    horizonRenderDistance?: number | null;
    horizonCreative?: boolean | null;
    horizonWorld?: string | null;
    autoServer?: string | null;
  }) => invoke<LauncherConfig>("update_instance", params),

  selectInstance: (instanceId: string) =>
    invoke<LauncherConfig>("select_instance", { instanceId }),
  deleteInstance: (instanceId: string) =>
    invoke<LauncherConfig>("delete_instance", { instanceId }),

  rescanJava: () => invoke<JavaInstallation[]>("rescan_java"),
  installAdoptiumJava: (majorVersion: number) =>
    invoke<JavaInstallation[]>("install_adoptium_java", { majorVersion }),

  searchMods: (params: {
    query: string;
    mcVersion: string;
    loader: ModLoader;
    projectType: string;
    sort: string;
    offset: number;
    limit: number;
  }) => invoke<ModrinthSearchResponse>("search_mods", params),

  getModVersions: (params: {
    projectId: string;
    mcVersion: string;
    loader: ModLoader;
    projectType: string;
  }) => invoke<ModrinthVersion[]>("get_mod_versions", params),

  installMod: (params: {
    instanceId: string;
    projectId: string;
    explicitVersionId: string | null;
    projectType: string;
  }) => invoke<InstallModResultDto>("install_mod", params),

  listInstalledMods: (instanceId: string) =>
    invoke<InstalledMod[]>("list_installed_mods", { instanceId }),
  toggleMod: (instanceId: string, fileName: string) =>
    invoke<InstalledMod[]>("toggle_mod", { instanceId, fileName }),
  removeMod: (instanceId: string, fileName: string) =>
    invoke<InstalledMod[]>("remove_mod", { instanceId, fileName }),
  pickAndImportMods: (instanceId: string) =>
    invoke<ImportModsDto>("pick_and_import_mods", { instanceId }),
  importFromVanillaMods: (instanceId: string) =>
    invoke<ImportModsDto>("import_from_vanilla_mods", { instanceId }),
  checkModUpdates: (instanceId: string) =>
    invoke<Record<string, ModUpdateInfo>>("check_mod_updates", { instanceId }),

  launchInstance: (instanceId: string, serverOverride?: string | null) =>
    invoke<void>("launch_instance", { instanceId, serverOverride: serverOverride ?? null }),

  // Horizon (Rust Minecraft) & Version Downloader
  fetchHorizonReleases: () => invoke<HorizonBuildInfo[]>("fetch_horizon_releases_cmd"),
  downloadHorizonBuild: (channel: string, downloadUrl: string) =>
    invoke<HorizonBuildInfo[]>("download_horizon_build_cmd", { channel, downloadUrl }),
  downloadJavaVersionFiles: (instanceId: string) =>
    invoke<void>("download_java_version_files", { instanceId }),
  getHorizonMods: (instanceId: string) =>
    invoke<HorizonModsState>("get_horizon_mods", { instanceId }),
  saveHorizonExtras: (instanceId: string, extras: HorizonExtrasSettings) =>
    invoke<HorizonExtrasSettings>("save_horizon_extras_cmd", { instanceId, extras }),
  toggleHorizonMod: (instanceId: string, modId: string, enabled: boolean) =>
    invoke<HorizonModsState>("toggle_horizon_mod_cmd", { instanceId, modId, enabled }),
  pickAndImportHorizonMods: (instanceId: string) =>
    invoke<HorizonModsState>("pick_and_import_horizon_mods", { instanceId }),
  removeHorizonMod: (instanceId: string, fileName: string, modId: string) =>
    invoke<HorizonModsState>("remove_horizon_mod_cmd", { instanceId, fileName, modId }),
  installHorizonRemoteMod: (instanceId: string, modId: string, downloadUrl: string) =>
    invoke<HorizonModsState>("install_horizon_remote_mod", { instanceId, modId, downloadUrl }),

  // Import / Export Minecraft Builds & PC Discovery
  exportInstancePack: (instanceId: string, includeWorlds = false) =>
    invoke<ExportPackDto>("export_instance_pack", { instanceId, includeWorlds }),
  importInstancePack: () => invoke<ImportPackDto>("import_instance_pack"),
  scanPcMinecraft: () => invoke<DiscoveredMinecraftDto>("scan_pc_minecraft_cmd"),
  importDiscoveredVersion: (version: DiscoveredVersion) =>
    invoke<LauncherConfig>("import_discovered_version", { version }),
  importDiscoveredBuild: (build: DiscoveredBuild) =>
    invoke<LauncherConfig>("import_discovered_build", { build }),

  // Friends (Supabase Cloud Requests) & P2P Co-op without VPN/Hamachi
  cloudFriendsList: () => invoke<CloudFriendsStateDto>("cloud_friends_list"),
  cloudFriendsLookup: (username: string) =>
    invoke<CloudLookupProfile | null>("cloud_friends_lookup", { username }),
  cloudFriendSend: (targetUsername: string, note: string, roomCode?: string | null) =>
    invoke<CloudFriendsStateDto>("cloud_friend_send", {
      targetUsername,
      note,
      roomCode: roomCode ?? null,
    }),
  cloudFriendRespond: (friendshipId: string, accept: boolean) =>
    invoke<CloudFriendsStateDto>("cloud_friend_respond", { friendshipId, accept }),
  cloudFriendRemove: (friendshipId: string) =>
    invoke<CloudFriendsStateDto>("cloud_friend_remove", { friendshipId }),
  toggleFriendFavorite: (userId: string) =>
    invoke<LauncherConfig>("toggle_friend_favorite", { userId }),
  coopGetState: () => invoke<CoopStateDto>("coop_get_state"),
  coopProbePorts: () => invoke<number[]>("coop_probe_ports"),
  coopDecodeTicket: (roomCode: string) =>
    invoke<CoopTicket>("coop_decode_ticket", { roomCode }),
  coopStartHost: (
    localPort: number,
    roomName: string,
    tryUpnp: boolean,
    mcVersion?: string | null,
    engine?: string | null,
    loader?: string | null
  ) =>
    invoke<CoopHostStatus>("coop_start_host", {
      localPort,
      roomName,
      tryUpnp,
      mcVersion: mcVersion ?? null,
      engine: engine ?? null,
      loader: loader ?? null,
    }),
  coopStopHost: () => invoke<CoopStateDto>("coop_stop_host"),
  coopStartJoin: (roomCode: string, localPort?: number | null) =>
    invoke<CoopJoinStatus>("coop_start_join", { roomCode, localPort: localPort ?? null }),
  coopStopJoin: () => invoke<CoopStateDto>("coop_stop_join"),

  serverGetState: () => invoke<LocalServerStatus>("server_get_state"),
  serverStartAndHost: (params: {
    engine: GameEngine;
    mcVersion: string;
    loader: ModLoader;
    loaderVersion?: string | null;
    horizonChannel?: string | null;
    roomName: string;
    worldName: string;
    port: number;
    memoryMb: number;
    onlineMode: boolean;
    tryUpnp: boolean;
    sourceInstanceId?: string | null;
    copyMods: boolean;
    gamemode?: string;
    difficulty?: string;
    pvp?: boolean;
    maxPlayers?: number;
    viewDistance?: number;
    customCommands?: CustomServerCommand[];
  }) =>
    invoke<ServerAndCoopDto>("server_start_and_host", {
      engine: params.engine,
      mcVersion: params.mcVersion,
      loader: params.loader,
      loaderVersion: params.loaderVersion ?? null,
      horizonChannel: params.horizonChannel ?? null,
      roomName: params.roomName,
      worldName: params.worldName,
      port: params.port,
      memoryMb: params.memoryMb,
      onlineMode: params.onlineMode,
      tryUpnp: params.tryUpnp,
      sourceInstanceId: params.sourceInstanceId ?? null,
      copyMods: params.copyMods,
      gamemode: params.gamemode ?? null,
      difficulty: params.difficulty ?? null,
      pvp: params.pvp ?? null,
      maxPlayers: params.maxPlayers ?? null,
      viewDistance: params.viewDistance ?? null,
      customCommands: params.customCommands ?? null,
    }),
  serverStop: () => invoke<ServerAndCoopDto>("server_stop"),
  serverSendCommand: (command: string) =>
    invoke<LocalServerStatus>("server_send_command", { command }),
  serverGetCustomCommands: () => invoke<CustomServerCommand[]>("server_get_custom_commands"),
  serverSetCustomCommands: (commands: CustomServerCommand[]) =>
    invoke<CustomServerCommand[]>("server_set_custom_commands", { commands }),
};

export function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
  return `${(bytes / 1024).toFixed(1)} КБ`;
}
