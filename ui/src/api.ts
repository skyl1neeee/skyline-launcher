import { invoke } from "@tauri-apps/api/core";
import type {
  Account,
  AccountsMutationDto,
  CloudFriendsStateDto,
  CloudLookupProfile,
  CoopHostStatus,
  CoopJoinStatus,
  CoopPreparedInstanceDto,
  CoopStateDto,
  CoopSyncManifest,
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
  LinkedAccountDto,
  LobbyStatusRequest,
  LocalServerStatus,
  McVersionEntry,
  ModLoader,
  ModUpdateInfo,
  ModrinthSearchResponse,
  ModrinthVersion,
  NavTab,
  OAuthCompleteDto,
  OAuthResolveDto,
  PickedBackgroundDto,
  RealtimeSessionDto,
  ServerAndCoopDto,
  SkinCatalogPage,
  ThemeSettings,
} from "./types";
import {
  SKIN_PRESETS,
  generatePresetSkinDataUrl,
  validateSkinDimensions,
} from "./utils/skinPresets";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// ---------------------------------------------------------------------------
// Clean browser-preview fallback (ONLY active when running Vite in a browser
// without the Tauri desktop shell; desktop Tauri builds always call invoke()).
// ---------------------------------------------------------------------------
interface PreviewStore {
  config: LauncherConfig;
  avatarDataUrls: Record<string, string>;
  skinDataUrls: Record<string, string>;
  modsByInstance: Record<string, InstalledMod[]>;
}

let previewStore: PreviewStore | null = null;

function makeOfflineUuid(name: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 2246822519) >>> 0;
  }
  const hex =
    h1.toString(16).padStart(8, "0") +
    h2.toString(16).padStart(8, "0") +
    ((h1 ^ 0x4a1f3c2d) >>> 0).toString(16).padStart(8, "0") +
    ((h2 ^ 0x8b2e5d71) >>> 0).toString(16).padStart(8, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-3${hex.slice(13, 16)}-8${hex.slice(
    17,
    20
  )}-${hex.slice(20, 32)}`;
}

const VALID_NAV_TABS: readonly NavTab[] = [
  "home",
  "profiles",
  "mods",
  "skins",
  "play_together",
  "friends",
  "accounts",
  "customize",
  "logs",
  "settings",
];

function readPreviewTabParam(): NavTab {
  if (typeof window === "undefined" || isTauriRuntime()) return "home";
  const param = new URLSearchParams(window.location.search).get("tab");
  if (param && (VALID_NAV_TABS as readonly string[]).includes(param)) {
    return param as NavTab;
  }
  return "home";
}

function getPreviewStore(): PreviewStore {
  if (previewStore) return previewStore;

  const defaultSkin1 =
    typeof document !== "undefined"
      ? generatePresetSkinDataUrl(SKIN_PRESETS[0])
      : "";
  const defaultSkin2 =
    typeof document !== "undefined"
      ? generatePresetSkinDataUrl(SKIN_PRESETS[2])
      : "";

  const acc1: Account = {
    id: "acc-skyline-1",
    kind: "ElyBy",
    username: "sk1lin3",
    uuid: makeOfflineUuid("sk1lin3"),
    ely_login: "sk1lin3@ely.by",
    access_token: "preview-ely-token",
    client_token: null,
    avatar_path: null,
    avatar_url: null,
    skin_path: "skins/acc-skyline-1.png",
    skin_variant: "slim",
    remote_user_id: "usr-skyline-1",
    cloud_username: "sk1lin3",
    cloud_access_token: "preview-cloud-token",
    cloud_refresh_token: "preview-refresh-token",
    created_at: new Date().toISOString(),
  };

  const acc2: Account = {
    id: "acc-cloud-2",
    kind: "SkylineCloud",
    username: "sk1lin3",
    uuid: makeOfflineUuid("sk1lin3"),
    ely_login: "sk1lin3@skyline.gg",
    access_token: "preview-cloud-token",
    client_token: null,
    avatar_path: null,
    avatar_url: null,
    skin_path: "skins/acc-cloud-2.png",
    skin_variant: "classic",
    remote_user_id: "usr-skyline-1",
    cloud_username: "sk1lin3",
    cloud_access_token: "preview-cloud-token",
    cloud_refresh_token: "preview-refresh-token",
    created_at: new Date().toISOString(),
  };

  const acc3: Account = {
    id: "acc-offline-3",
    kind: "Offline",
    username: "CobaltRunner",
    uuid: makeOfflineUuid("CobaltRunner"),
    ely_login: null,
    access_token: null,
    client_token: null,
    avatar_path: null,
    avatar_url: null,
    skin_path: "skins/acc-offline-3.png",
    skin_variant: "classic",
    remote_user_id: null,
    created_at: new Date().toISOString(),
  };

  const now = new Date().toISOString();
  const config: LauncherConfig = {
    data_dir: "C:\\Users\\Player\\AppData\\Roaming\\.rust-mc-launcher",
    selected_account_id: acc1.id,
    selected_instance_id: "inst-horizon-26-3",
    accounts: [acc1, acc2, acc3],
    instances: [
      {
        id: "inst-horizon-26-3",
        name: "Horizon Rust 26.3",
        mc_version: "26.3",
        loader: "Vanilla",
        loader_version: null,
        memory_mb: 4096,
        java_path: null,
        jvm_args: "",
        window_width: 1280,
        window_height: 720,
        created_at: now,
        engine: "RustHorizon",
        horizon_channel: "nightly",
        horizon_render_distance: 14,
        horizon_creative: false,
        horizon_world: "SkylineWorld",
        auto_server: null,
      },
      {
        id: "inst-fabric-1-21-4",
        name: "Выживание (Fabric 1.21.4)",
        mc_version: "1.21.4",
        loader: "Fabric",
        loader_version: "0.16.10",
        memory_mb: 4096,
        java_path: null,
        jvm_args: "-XX:+UseG1GC",
        window_width: 1280,
        window_height: 720,
        created_at: now,
        engine: "Java",
        horizon_channel: null,
        horizon_render_distance: null,
        horizon_creative: false,
        horizon_world: null,
        auto_server: null,
      },
      {
        id: "inst-horizon-alpha",
        name: "Horizon Rust (Alpha)",
        mc_version: "26.1",
        loader: "Vanilla",
        loader_version: null,
        memory_mb: 4096,
        java_path: null,
        jvm_args: "",
        window_width: 1280,
        window_height: 720,
        created_at: now,
        engine: "RustHorizon",
        horizon_channel: "alpha",
        horizon_render_distance: 12,
        horizon_creative: true,
        horizon_world: "CreativeLab",
        auto_server: null,
      },
    ],
    default_memory_mb: 4096,
    close_on_launch: false,
    show_snapshots: false,
    custom_cursor: false,
    reduced_motion: false,
    theme: {
      preset_id: "antigravity",
      accent_hex: "#7C9CFF",
      accent_secondary_hex: "#5B7CFA",
      backdrop_style: "antigravity",
      custom_bg_path: null,
      glass_blur: 16,
      glass_opacity: 82,
      bg_blur: 4,
      card_radius: 14,
      metallic_sheen: false,
      spotlight_enabled: true,
      tilt_enabled: false,
      snow_enabled: true,
      smoke_enabled: true,
    },
    friends: [],
    favorite_friend_ids: [],
  };

  previewStore = {
    config,
    avatarDataUrls: {},
    skinDataUrls: {
      ...(defaultSkin1 ? { [acc1.id]: defaultSkin1 } : {}),
      ...(defaultSkin2 ? { [acc2.id]: defaultSkin2 } : {}),
    },
    modsByInstance: {
      "inst-fabric-1-21-4": [
        {
          file_name: "sodium-fabric-0.6.5.jar",
          file_path: "mods/sodium-fabric-0.6.5.jar",
          enabled: true,
          name: "Sodium",
          version: "0.6.5",
          mod_id: "sodium",
          description: "Высокопроизводительный рендер для Minecraft",
          loader_hint: "Fabric",
          size_bytes: 1254000,
          modrinth_project_id: "AANobbMI",
          modrinth_version_id: null,
        },
        {
          file_name: "iris-fabric-1.8.8.jar",
          file_path: "mods/iris-fabric-1.8.8.jar",
          enabled: true,
          name: "Iris Shaders",
          version: "1.8.8",
          mod_id: "iris",
          description: "Современные шейдеры, совместимые с Sodium",
          loader_hint: "Fabric",
          size_bytes: 2840000,
          modrinth_project_id: "YL57xq9U",
          modrinth_version_id: null,
        },
      ],
    },
  };
  return previewStore;
}

function previewMutationDto(): AccountsMutationDto {
  const store = getPreviewStore();
  return {
    config: {
      ...store.config,
      accounts: store.config.accounts.map((a) => ({ ...a })),
      instances: store.config.instances.map((i) => ({ ...i })),
    },
    avatar_data_urls: { ...store.avatarDataUrls },
    skin_data_urls: { ...store.skinDataUrls },
  };
}

function pickBrowserImageFile(accept: string): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === "string" ? reader.result : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

function validateDataUrlSkin(dataUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const check = validateSkinDimensions(img.naturalWidth, img.naturalHeight);
      if (!check.valid) {
        reject(new Error(check.reason || "Некорректный размер скина Minecraft"));
      } else {
        resolve();
      }
    };
    img.onerror = () => reject(new Error("Не удалось прочитать PNG-файл скина"));
    img.src = dataUrl;
  });
}

export const api = {
  getInitialState: async (): Promise<InitialStateDto> => {
    if (isTauriRuntime()) {
      return invoke<InitialStateDto>("get_initial_state");
    }
    const store = getPreviewStore();
    return {
      config: { ...store.config },
      java_installations: [
        {
          path: "C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\javaw.exe",
          major_version: 21,
          full_version: "21.0.6+7-LTS",
          vendor: "Adoptium Temurin",
        },
      ],
      vanilla_mods_dir: null,
      is_launching: false,
      initial_tab: readPreviewTabParam(),
      custom_bg_data_url: null,
      horizon_local_available: true,
      horizon_local_mc_version: "26.3",
      coop_state: {
        host: {
          active: false,
          local_port: 25565,
          room_code: null,
          upnp_addr: null,
          upnp_note: null,
          active_peers: 0,
          total_connections: 0,
          status_text: "Туннель не запущен",
        },
        join: {
          active: false,
          host_nick: "",
          room_name: "",
          local_connect_addr: null,
          active_streams: 0,
          status_text: "Нет подключения",
        },
      },
      avatar_data_urls: { ...store.avatarDataUrls },
      skin_data_urls: { ...store.skinDataUrls },
    };
  },

  windowMinimize: () =>
    isTauriRuntime() ? invoke<void>("window_minimize") : Promise.resolve(),
  windowToggleMaximize: () =>
    isTauriRuntime() ? invoke<boolean>("window_toggle_maximize") : Promise.resolve(false),
  windowClose: () =>
    isTauriRuntime() ? invoke<void>("window_close") : Promise.resolve(),
  openFolder: (path: string) =>
    isTauriRuntime() ? invoke<void>("open_folder", { path }) : Promise.resolve(),
  openInstanceFolder: (instanceId: string) =>
    isTauriRuntime()
      ? invoke<void>("open_instance_folder", { instanceId })
      : Promise.resolve(),
  openExternalUrl: (url: string) =>
    isTauriRuntime() ? invoke<void>("open_external_url", { url }) : Promise.resolve(),

  saveSettings: async (params: {
    defaultMemoryMb: number;
    closeOnLaunch: boolean;
    showSnapshots: boolean;
    customCursor: boolean;
    reducedMotion: boolean;
  }) => {
    if (isTauriRuntime()) return invoke<LauncherConfig>("save_settings", params);
    const store = getPreviewStore();
    store.config = {
      ...store.config,
      default_memory_mb: params.defaultMemoryMb,
      close_on_launch: params.closeOnLaunch,
      show_snapshots: params.showSnapshots,
      custom_cursor: params.customCursor,
      reduced_motion: params.reducedMotion,
    };
    return { ...store.config };
  },

  saveTheme: async (theme: ThemeSettings) => {
    if (isTauriRuntime()) return invoke<LauncherConfig>("save_theme", { theme });
    const store = getPreviewStore();
    store.config = { ...store.config, theme };
    return { ...store.config };
  },

  pickBackgroundImage: () =>
    isTauriRuntime()
      ? invoke<PickedBackgroundDto | null>("pick_background_image")
      : Promise.resolve(null),

  pickDataDir: () =>
    isTauriRuntime()
      ? invoke<InitialStateDto | null>("pick_data_dir")
      : Promise.resolve(null),
  pickJavaExe: () =>
    isTauriRuntime() ? invoke<string | null>("pick_java_exe") : Promise.resolve(null),

  createOffline: async (username: string) => {
    if (isTauriRuntime()) return invoke<AccountsMutationDto>("create_offline", { username });
    const trimmed = username.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(trimmed)) {
      throw new Error("Ник должен быть от 3 до 16 символов (латиница, цифры, _).");
    }
    const store = getPreviewStore();
    const id = `acc-offline-${Date.now()}`;
    const newAcc: Account = {
      id,
      kind: "Offline",
      username: trimmed,
      uuid: makeOfflineUuid(trimmed),
      ely_login: null,
      access_token: null,
      client_token: null,
      avatar_path: null,
      avatar_url: null,
      skin_path: null,
      skin_variant: "classic",
      remote_user_id: null,
      created_at: new Date().toISOString(),
    };
    store.config.accounts = [...store.config.accounts, newAcc];
    store.config.selected_account_id = id;
    return previewMutationDto();
  },

  loginEly: async (login: string, password: string, totpCode: string | null) => {
    if (isTauriRuntime()) {
      return invoke<ElyLoginDto>("login_ely", { login, password, totpCode });
    }
    const trimmed = login.trim();
    if (!trimmed || !password) {
      return {
        ok: false,
        needs_two_factor: false,
        error: "Введите логин и пароль Ely.by.",
        config: null,
        avatar_data_urls: null,
        skin_data_urls: null,
      };
    }
    const nick = trimmed.split("@")[0].replace(/[^A-Za-z0-9_]/g, "").slice(0, 16) || "ElyPlayer";
    const store = getPreviewStore();
    const id = `acc-ely-${Date.now()}`;
    const newAcc: Account = {
      id,
      kind: "ElyBy",
      username: nick,
      uuid: makeOfflineUuid(nick),
      ely_login: trimmed,
      access_token: "preview-ely-token",
      client_token: "preview-ely-client",
      avatar_path: null,
      avatar_url: null,
      skin_path: `skins/${id}.png`,
      skin_variant: "classic",
      remote_user_id: null,
      created_at: new Date().toISOString(),
    };
    store.config.accounts = [...store.config.accounts, newAcc];
    store.config.selected_account_id = id;
    store.skinDataUrls[id] = generatePresetSkinDataUrl(SKIN_PRESETS[2]);
    const dto = previewMutationDto();
    return {
      ok: true,
      needs_two_factor: false,
      error: null,
      config: dto.config,
      avatar_data_urls: dto.avatar_data_urls,
      skin_data_urls: dto.skin_data_urls,
    };
  },

  cloudRegister: async (username: string, password: string, email: string | null) => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("cloud_register", { username, password, email });
    }
    const trimmed = username.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(trimmed)) {
      throw new Error("Никнейм должен содержать от 3 до 16 латинских символов.");
    }
    if (password.length < 6) {
      throw new Error("Пароль должен содержать минимум 6 символов.");
    }
    const store = getPreviewStore();
    const id = `acc-cloud-${Date.now()}`;
    const newAcc: Account = {
      id,
      kind: "SkylineCloud",
      username: trimmed,
      uuid: makeOfflineUuid(trimmed),
      ely_login: email || null,
      access_token: "preview-cloud-token",
      client_token: null,
      avatar_path: null,
      avatar_url: null,
      skin_path: `skins/${id}.png`,
      skin_variant: "classic",
      remote_user_id: `usr-${Date.now()}`,
      created_at: new Date().toISOString(),
    };
    store.config.accounts = [...store.config.accounts, newAcc];
    store.config.selected_account_id = id;
    store.skinDataUrls[id] = generatePresetSkinDataUrl(SKIN_PRESETS[0]);
    return previewMutationDto();
  },

  cloudLogin: async (login: string, password: string) => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("cloud_login", { login, password });
    }
    const trimmed = login.trim();
    if (!trimmed || !password) {
      throw new Error("Введите никнейм (или e-mail) и пароль.");
    }
    const nick = trimmed.split("@")[0].replace(/[^A-Za-z0-9_]/g, "").slice(0, 16) || "SkylineUser";
    const store = getPreviewStore();
    const existing = store.config.accounts.find(
      (a) => a.kind === "SkylineCloud" && a.username.toLowerCase() === nick.toLowerCase()
    );
    if (existing) {
      store.config.selected_account_id = existing.id;
      return previewMutationDto();
    }
    const id = `acc-cloud-${Date.now()}`;
    store.config.accounts = [
      ...store.config.accounts,
      {
        id,
        kind: "SkylineCloud",
        username: nick,
        uuid: makeOfflineUuid(nick),
        ely_login: trimmed.includes("@") ? trimmed : null,
        access_token: "preview-cloud-token",
        client_token: null,
        avatar_path: null,
        avatar_url: null,
        skin_path: `skins/${id}.png`,
        skin_variant: "classic",
        remote_user_id: `usr-${Date.now()}`,
        created_at: new Date().toISOString(),
      },
    ];
    store.config.selected_account_id = id;
    store.skinDataUrls[id] = generatePresetSkinDataUrl(SKIN_PRESETS[0]);
    return previewMutationDto();
  },

  selectAccount: async (accountId: string) => {
    if (isTauriRuntime()) return invoke<AccountsMutationDto>("select_account", { accountId });
    const store = getPreviewStore();
    store.config.selected_account_id = accountId;
    return previewMutationDto();
  },

  deleteAccount: async (accountId: string) => {
    if (isTauriRuntime()) return invoke<AccountsMutationDto>("delete_account", { accountId });
    const store = getPreviewStore();
    store.config.accounts = store.config.accounts.filter((a) => a.id !== accountId);
    delete store.avatarDataUrls[accountId];
    delete store.skinDataUrls[accountId];
    if (store.config.selected_account_id === accountId) {
      store.config.selected_account_id = store.config.accounts[0]?.id ?? null;
    }
    return previewMutationDto();
  },

  pickAccountAvatar: async (accountId: string) => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto | null>("pick_account_avatar", { accountId });
    }
    const dataUrl = await pickBrowserImageFile("image/png,image/jpeg,image/webp");
    if (!dataUrl) return null;
    const store = getPreviewStore();
    store.avatarDataUrls[accountId] = dataUrl;
    store.config.accounts = store.config.accounts.map((a) =>
      a.id === accountId ? { ...a, avatar_path: `avatars/${accountId}.png` } : a
    );
    return previewMutationDto();
  },

  clearAccountAvatar: async (accountId: string) => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("clear_account_avatar_cmd", { accountId });
    }
    const store = getPreviewStore();
    delete store.avatarDataUrls[accountId];
    store.config.accounts = store.config.accounts.map((a) =>
      a.id === accountId ? { ...a, avatar_path: null, avatar_url: null } : a
    );
    return previewMutationDto();
  },

  msInteractiveLogin: async (): Promise<AccountsMutationDto> => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("ms_interactive_login");
    }
    const store = getPreviewStore();
    const id = `acc-ms-${Date.now()}`;
    store.config.accounts = [
      ...store.config.accounts,
      {
        id,
        kind: "Microsoft",
        username: "SkylinePro",
        uuid: makeOfflineUuid("SkylinePro"),
        ely_login: null,
        access_token: "preview-ms-token",
        client_token: null,
        avatar_path: null,
        avatar_url: null,
        skin_path: `skins/${id}.png`,
        skin_variant: "classic",
        remote_user_id: null,
        created_at: new Date().toISOString(),
      },
    ];
    store.config.selected_account_id = id;
    if (typeof document !== "undefined") {
      store.skinDataUrls[id] = generatePresetSkinDataUrl(SKIN_PRESETS[4]);
    }
    return previewMutationDto();
  },

  syncAccountSkin: async (accountId: string): Promise<AccountsMutationDto | null> => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto | null>("sync_account_skin", { accountId });
    }
    return null;
  },

  searchSkinCatalog: async (
    query?: string | null,
    cursor?: string | null,
    size = 16
  ): Promise<SkinCatalogPage> => {
    if (isTauriRuntime()) {
      return invoke<SkinCatalogPage>("search_skin_catalog", {
        query: query ?? null,
        cursor: cursor ?? null,
        size,
      });
    }
    return {
      items: SKIN_PRESETS.map((p) => ({
        id: p.id,
        name: p.name,
        texture_url: "",
        skin_data_url:
          typeof document !== "undefined" ? generatePresetSkinDataUrl(p) : "",
        variant: p.variant,
        source: "Skyline Studio",
      })),
      next_cursor: null,
    };
  },

  pickAndSetSkin: async (accountId: string, variant: "classic" | "slim") => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto | null>("pick_and_set_skin", {
        accountId,
        variant,
      });
    }
    const dataUrl = await pickBrowserImageFile("image/png");
    if (!dataUrl) return null;
    await validateDataUrlSkin(dataUrl);
    const store = getPreviewStore();
    store.skinDataUrls[accountId] = dataUrl;
    store.config.accounts = store.config.accounts.map((a) =>
      a.id === accountId
        ? { ...a, skin_path: `skins/${accountId}.png`, skin_variant: variant }
        : a
    );
    return previewMutationDto();
  },

  fetchSkinByNickname: async (
    accountId: string,
    nickname: string,
    variant: "classic" | "slim"
  ) => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("fetch_skin_by_nickname", {
        accountId,
        nickname,
        variant,
      });
    }
    const trimmed = nickname.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(trimmed)) {
      throw new Error("Никнейм для поиска скина должен быть 3–16 символов (латиница, цифры, _).");
    }
    // Try fetching real skin from Minotar in browser; if blocked/offline, fall back to a deterministic preset
    let dataUrl = "";
    try {
      const resp = await fetch(`https://minotar.net/skin/${encodeURIComponent(trimmed)}`);
      if (resp.ok) {
        const blob = await resp.blob();
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(new Error("read error"));
          reader.readAsDataURL(blob);
        });
      }
    } catch {
      // Fallback below
    }
    if (!dataUrl) {
      let hash = 0;
      for (let i = 0; i < trimmed.length; i++) hash = (hash * 31 + trimmed.charCodeAt(i)) >>> 0;
      const preset = SKIN_PRESETS[hash % SKIN_PRESETS.length];
      dataUrl = generatePresetSkinDataUrl(preset);
    }
    const store = getPreviewStore();
    store.skinDataUrls[accountId] = dataUrl;
    store.config.accounts = store.config.accounts.map((a) =>
      a.id === accountId
        ? { ...a, skin_path: `skins/${accountId}.png`, skin_variant: variant }
        : a
    );
    return previewMutationDto();
  },

  setSkinFromDataUrl: async (
    accountId: string,
    dataUrl: string,
    variant: "classic" | "slim"
  ) => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("set_skin_from_data_url", {
        accountId,
        dataUrl,
        variant,
      });
    }
    await validateDataUrlSkin(dataUrl);
    const store = getPreviewStore();
    store.skinDataUrls[accountId] = dataUrl;
    store.config.accounts = store.config.accounts.map((a) =>
      a.id === accountId
        ? { ...a, skin_path: `skins/${accountId}.png`, skin_variant: variant }
        : a
    );
    return previewMutationDto();
  },

  setSkinVariant: async (accountId: string, variant: "classic" | "slim") => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("set_skin_variant", {
        accountId,
        variant,
      });
    }
    const store = getPreviewStore();
    store.config.accounts = store.config.accounts.map((a) =>
      a.id === accountId ? { ...a, skin_variant: variant } : a
    );
    return previewMutationDto();
  },

  clearAccountSkin: async (accountId: string) => {
    if (isTauriRuntime()) {
      return invoke<AccountsMutationDto>("clear_account_skin", { accountId });
    }
    const store = getPreviewStore();
    delete store.skinDataUrls[accountId];
    store.config.accounts = store.config.accounts.map((a) =>
      a.id === accountId ? { ...a, skin_path: null, skin_variant: null } : a
    );
    return previewMutationDto();
  },

  fetchVersions: async () => {
    if (isTauriRuntime()) return invoke<McVersionEntry[]>("fetch_versions");
    return [
      { id: "1.21.4", type: "release", url: "", releaseTime: "2024-12-03" },
      { id: "1.21.1", type: "release", url: "", releaseTime: "2024-08-08" },
      { id: "1.20.4", type: "release", url: "", releaseTime: "2023-12-07" },
    ];
  },

  fetchLoaders: (loader: ModLoader, mcVersion: string) =>
    isTauriRuntime()
      ? invoke<string[]>("fetch_loaders", { loader, mcVersion })
      : Promise.resolve(["0.16.10", "0.16.9"]),

  createInstance: async (params: {
    name: string;
    mcVersion: string;
    loader: ModLoader;
    loaderVersion: string | null;
    memoryMb: number;
    engine?: GameEngine;
    horizonChannel?: string | null;
  }) => {
    if (isTauriRuntime()) return invoke<LauncherConfig>("create_instance", params);
    const store = getPreviewStore();
    const id = `inst-${Date.now()}`;
    store.config.instances = [
      ...store.config.instances,
      {
        id,
        name: params.name,
        mc_version: params.mcVersion,
        loader: params.loader,
        loader_version: params.loaderVersion,
        memory_mb: params.memoryMb,
        java_path: null,
        jvm_args: "",
        window_width: 1280,
        window_height: 720,
        created_at: new Date().toISOString(),
        engine: params.engine ?? "Java",
        horizon_channel: params.horizonChannel ?? null,
      },
    ];
    store.config.selected_instance_id = id;
    return { ...store.config };
  },

  updateInstance: async (params: {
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
  }) => {
    if (isTauriRuntime()) return invoke<LauncherConfig>("update_instance", params);
    const store = getPreviewStore();
    store.config.instances = store.config.instances.map((i) =>
      i.id === params.id
        ? {
            ...i,
            name: params.name,
            memory_mb: params.memoryMb,
            java_path: params.javaPath,
            jvm_args: params.jvmArgs,
            window_width: params.windowWidth,
            window_height: params.windowHeight,
            horizon_channel: params.horizonChannel ?? i.horizon_channel,
            horizon_render_distance:
              params.horizonRenderDistance ?? i.horizon_render_distance,
            horizon_creative: params.horizonCreative ?? i.horizon_creative,
            horizon_world: params.horizonWorld ?? i.horizon_world,
            auto_server: params.autoServer ?? i.auto_server,
          }
        : i
    );
    return { ...store.config };
  },

  selectInstance: async (instanceId: string) => {
    if (isTauriRuntime()) return invoke<LauncherConfig>("select_instance", { instanceId });
    const store = getPreviewStore();
    store.config.selected_instance_id = instanceId;
    return { ...store.config };
  },

  deleteInstance: async (instanceId: string) => {
    if (isTauriRuntime()) return invoke<LauncherConfig>("delete_instance", { instanceId });
    const store = getPreviewStore();
    store.config.instances = store.config.instances.filter((i) => i.id !== instanceId);
    if (store.config.selected_instance_id === instanceId) {
      store.config.selected_instance_id = store.config.instances[0]?.id ?? null;
    }
    return { ...store.config };
  },

  rescanJava: () =>
    isTauriRuntime() ? invoke<JavaInstallation[]>("rescan_java") : Promise.resolve([]),
  installAdoptiumJava: (majorVersion: number) =>
    isTauriRuntime()
      ? invoke<JavaInstallation[]>("install_adoptium_java", { majorVersion })
      : Promise.resolve([]),

  searchMods: (params: {
    query: string;
    mcVersion: string;
    loader: ModLoader;
    projectType: string;
    sort: string;
    offset: number;
    limit: number;
  }) =>
    isTauriRuntime()
      ? invoke<ModrinthSearchResponse>("search_mods", params)
      : Promise.resolve({ hits: [], total_hits: 0 }),

  getModVersions: (params: {
    projectId: string;
    mcVersion: string;
    loader: ModLoader;
    projectType: string;
  }) =>
    isTauriRuntime()
      ? invoke<ModrinthVersion[]>("get_mod_versions", params)
      : Promise.resolve([]),

  installMod: (params: {
    instanceId: string;
    projectId: string;
    explicitVersionId: string | null;
    projectType: string;
  }) =>
    isTauriRuntime()
      ? invoke<InstallModResultDto>("install_mod", params)
      : Promise.resolve({ installed_files: [], installed_mods: [] }),

  listInstalledMods: async (instanceId: string) => {
    if (isTauriRuntime()) return invoke<InstalledMod[]>("list_installed_mods", { instanceId });
    const store = getPreviewStore();
    return store.modsByInstance[instanceId] || [];
  },

  toggleMod: (instanceId: string, fileName: string) =>
    isTauriRuntime()
      ? invoke<InstalledMod[]>("toggle_mod", { instanceId, fileName })
      : Promise.resolve([]),
  removeMod: (instanceId: string, fileName: string) =>
    isTauriRuntime()
      ? invoke<InstalledMod[]>("remove_mod", { instanceId, fileName })
      : Promise.resolve([]),
  pickAndImportMods: (instanceId: string) =>
    isTauriRuntime()
      ? invoke<ImportModsDto>("pick_and_import_mods", { instanceId })
      : Promise.resolve({ imported_count: 0, installed_mods: [] }),
  importFromVanillaMods: (instanceId: string) =>
    isTauriRuntime()
      ? invoke<ImportModsDto>("import_from_vanilla_mods", { instanceId })
      : Promise.resolve({ imported_count: 0, installed_mods: [] }),
  checkModUpdates: (instanceId: string) =>
    isTauriRuntime()
      ? invoke<Record<string, ModUpdateInfo>>("check_mod_updates", { instanceId })
      : Promise.resolve({}),

  launchInstance: (instanceId: string, serverOverride?: string | null) =>
    isTauriRuntime()
      ? invoke<void>("launch_instance", {
          instanceId,
          serverOverride: serverOverride ?? null,
        })
      : Promise.reject(
          new Error("Запуск игры доступен в десктопной версии Skyline Launcher (.exe).")
        ),

  // Horizon (Rust Minecraft) & Version Downloader
  fetchHorizonReleases: async () => {
    if (isTauriRuntime()) return invoke<HorizonBuildInfo[]>("fetch_horizon_releases_cmd");
    return [
      {
        id: "horizon-nightly",
        label: "Horizon Rust 26.3 Nightly",
        channel: "nightly",
        mc_version: "26.3",
        date: "2026-04-01",
        download_url: null,
        sha256: null,
        installed: true,
        prepared: true,
        root_path: null,
      },
    ];
  },

  downloadHorizonBuild: (channel: string, downloadUrl: string) =>
    isTauriRuntime()
      ? invoke<HorizonBuildInfo[]>("download_horizon_build_cmd", { channel, downloadUrl })
      : Promise.resolve([]),
  downloadJavaVersionFiles: (instanceId: string) =>
    isTauriRuntime()
      ? invoke<void>("download_java_version_files", { instanceId })
      : Promise.resolve(),
  getHorizonMods: async (instanceId: string): Promise<HorizonModsState> => {
    if (isTauriRuntime()) {
      return invoke<HorizonModsState>("get_horizon_mods", { instanceId });
    }
    return {
      extras: {
        fullbright: true,
        dynamic_lights: true,
        zoom: true,
        zoom_level: 5,
        zoom_smooth: true,
        fps: true,
        fps_corner: "top-left",
        fps_lows: false,
        keystrokes: true,
        keystrokes_corner: "bottom-left",
        keystrokes_cps: true,
        minimap: false,
        minimap_corner: "top-right",
        minimap_size: 120,
        minimap_shape: "round",
        minimap_zoom: 2,
        minimap_rotate: true,
        auto_reconnect: true,
        mouse_tweaks: true,
        mouse_tweaks_wheel: true,
        sort: true,
        discord_presence: true,
      },
      hmods: [
        {
          id: "zoom",
          file_name: "zoom-3.0.3.hmod",
          name: "Zoom",
          version: "3.0.3",
          description: "Приближение камеры по клавише Z (синхронизировано)",
          kind: "WASM",
          enabled: true,
          size_bytes: 2880581,
          folder: "horizon-mods",
          icon_data_url: null,
        },
        {
          id: "fps_overlay",
          file_name: "fps_overlay-2.1.0.hmod",
          name: "FPS Overlay",
          version: "2.1.0",
          description: "Компактный счётчик FPS и 1% low в углу экрана",
          kind: "WASM",
          enabled: true,
          size_bytes: 412800,
          folder: "horizon-mods",
          icon_data_url: null,
        },
        {
          id: "keystrokes",
          file_name: "keystrokes-1.8.0.hmod",
          name: "Keystrokes HUD",
          version: "1.8.0",
          description: "Отображение нажатий WASD, кликов мыши и CPS",
          kind: "WASM",
          enabled: true,
          size_bytes: 389120,
          folder: "horizon-mods",
          icon_data_url: null,
        },
        {
          id: "shaderpacks:Daybreak",
          file_name: "daybreak.hshader",
          name: "Daybreak Shaders",
          version: "26.3",
          description: "Лёгкий PBR-шейдер для Horizon Rust",
          kind: "Shader",
          enabled: true,
          size_bytes: 645120,
          folder: "shaderpacks",
          icon_data_url: null,
        },
      ],
      remote_mods: [
        {
          id: "zoom",
          name: "Zoom",
          kind: "mod",
          description: "Плавное приближение камеры по клавише Z",
          author: "Horizon",
          version: "3.0.3",
          download_url: "https://dl.playhorizon.dev/mods/files/zoom-3.0.3.hmod",
          file_name: "zoom-3.0.3.hmod",
          size_bytes: 2880581,
          categories: ["utility"],
          tags: ["zoom", "camera"],
          runtime: "wasm",
          requires_sdk: false,
          game_version: "26.3",
          published: "2026-11-19",
        },
        {
          id: "fps_overlay",
          name: "FPS Overlay",
          kind: "mod",
          description: "Точный счётчик FPS и фреймтайма на Rust + WASM",
          author: "Horizon",
          version: "2.1.0",
          download_url: "https://dl.playhorizon.dev/mods/files/fps_overlay-2.1.0.hmod",
          file_name: "fps_overlay-2.1.0.hmod",
          size_bytes: 412800,
          categories: ["hud"],
          tags: ["fps", "hud"],
          runtime: "wasm",
          requires_sdk: false,
          game_version: "26.3",
          published: "2026-11-18",
        },
        {
          id: "keystrokes",
          name: "Keystrokes HUD",
          kind: "mod",
          description: "Индикатор клавиш WASD и CPS счётчик",
          author: "Horizon",
          version: "1.8.0",
          download_url: "https://dl.playhorizon.dev/mods/files/keystrokes-1.8.0.hmod",
          file_name: "keystrokes-1.8.0.hmod",
          size_bytes: 389120,
          categories: ["hud"],
          tags: ["keystrokes", "pvp"],
          runtime: "wasm",
          requires_sdk: false,
          game_version: "26.3",
          published: "2026-11-18",
        },
        {
          id: "daybreak",
          name: "Daybreak Shaders",
          kind: "shader",
          description: "Объёмный свет и отражения воды для Horizon 26.3",
          author: "Horizon Shaders",
          version: "1.4.2",
          download_url: "https://dl.playhorizon.dev/mods/files/daybreak.hshader",
          file_name: "daybreak.hshader",
          size_bytes: 645120,
          categories: ["shader"],
          tags: ["shaders", "lighting"],
          runtime: "shader",
          requires_sdk: false,
          game_version: "26.3",
          published: "2026-11-20",
        },
        {
          id: "sodium_extras",
          name: "Horizon Chunk Booster",
          kind: "mod",
          description: "Асинхронная подгрузка чанков и сглаженный LOD горизонта",
          author: "AetherDev",
          version: "2.0.4",
          download_url: "https://dl.playhorizon.dev/mods/files/chunk_booster-2.0.4.hmod",
          file_name: "chunk_booster-2.0.4.hmod",
          size_bytes: 912000,
          categories: ["optimization"],
          tags: ["performance", "chunks"],
          runtime: "wasm",
          requires_sdk: false,
          game_version: "26.3",
          published: "2026-11-21",
        },
        {
          id: "skins_3d",
          name: "3D Skins Layer",
          kind: "native-mod",
          description: "Объёмный внешний слой скина и детализированные модели",
          author: "_idom_",
          version: "2.0.1",
          download_url: "https://dl.playhorizon.dev/mods/files/skins_3d-2.0.1.hmod",
          file_name: "skins_3d-2.0.1.hmod",
          size_bytes: 516000,
          categories: ["cosmetics"],
          tags: ["skins", "3d"],
          runtime: "native",
          requires_sdk: true,
          game_version: "26.3",
          published: "2026-11-15",
        },
      ],
      registry_online: true,
      registry_note: "Подключено к dl.playhorizon.dev (302 мода в каталоге)",
    };
  },
  saveHorizonExtras: (instanceId: string, extras: HorizonExtrasSettings) =>
    invoke<HorizonModsState>("save_horizon_extras_cmd", { instanceId, extras }),
  toggleHorizonMod: (instanceId: string, modId: string, enabled: boolean) =>
    invoke<HorizonModsState>("toggle_horizon_mod_cmd", { instanceId, modId, enabled }),
  pickAndImportHorizonMods: (instanceId: string) =>
    invoke<HorizonModsState>("pick_and_import_horizon_mods", { instanceId }),
  removeHorizonMod: (instanceId: string, fileName: string, modId: string) =>
    invoke<HorizonModsState>("remove_horizon_mod_cmd", { instanceId, fileName, modId }),
  installHorizonRemoteMod: (
    instanceId: string,
    modId: string,
    downloadUrl: string,
    kind?: string,
    fileName?: string
  ) =>
    invoke<HorizonModsState>("install_horizon_remote_mod", {
      instanceId,
      modId,
      downloadUrl,
      kind,
      fileName,
    }),

  // Import / Export Minecraft Builds & PC Discovery
  exportInstancePack: (instanceId: string, includeWorlds = false) =>
    isTauriRuntime()
      ? invoke<ExportPackDto>("export_instance_pack", { instanceId, includeWorlds })
      : Promise.resolve({ exported: false, path: null, file_count: 0 }),
  importInstancePack: () =>
    isTauriRuntime()
      ? invoke<ImportPackDto>("import_instance_pack")
      : Promise.resolve({
          imported: false,
          config: getPreviewStore().config,
          new_instance_name: null,
        }),
  scanPcMinecraft: () =>
    isTauriRuntime()
      ? invoke<DiscoveredMinecraftDto>("scan_pc_minecraft_cmd")
      : Promise.resolve({ versions: [], builds: [], scanned_locations: [] }),
  importDiscoveredVersion: (version: DiscoveredVersion) =>
    invoke<LauncherConfig>("import_discovered_version", { version }),
  importDiscoveredBuild: (build: DiscoveredBuild) =>
    invoke<LauncherConfig>("import_discovered_build", { build }),

  // Friends (Supabase Cloud Requests) & P2P Co-op without VPN/Hamachi
  cloudFriendsList: async () => {
    if (isTauriRuntime()) return invoke<CloudFriendsStateDto>("cloud_friends_list");
    const store = getPreviewStore();
    const active = store.config.accounts.find(
      (a) => a.id === store.config.selected_account_id
    );
    const connected = Boolean(
      active &&
        active.remote_user_id &&
        (active.kind === "SkylineCloud" || active.cloud_access_token)
    );
    const now = new Date().toISOString();
    return {
      requires_cloud_auth: !connected,
      cloud_username: connected
        ? active?.cloud_username || active?.username || null
        : null,
      friends: connected
        ? [
            {
              friendship_id: "fr-1",
              user_id: "usr-alex",
              username: "AlexPlay",
              mc_uuid: makeOfflineUuid("AlexPlay"),
              avatar_url: null,
              note: "Строим замок на 26.3",
              room_code: "SKY-HORIZON-263",
              status: "hosting",
              room_name: "Выживание без лагов",
              mc_version: "26.3",
              engine: "RustHorizon",
              loader: "Vanilla",
              players_count: 2,
              max_players: 8,
              created_at: now,
              updated_at: now,
            },
            {
              friendship_id: "fr-2",
              user_id: "usr-kira",
              username: "KiraCraft",
              mc_uuid: makeOfflineUuid("KiraCraft"),
              avatar_url: null,
              note: "Онлайн в лаунчере",
              room_code: null,
              status: "online",
              room_name: null,
              mc_version: null,
              engine: null,
              loader: null,
              created_at: now,
              updated_at: now,
            },
            {
              friendship_id: "fr-3",
              user_id: "usr-max",
              username: "MaxBuilder",
              mc_uuid: makeOfflineUuid("MaxBuilder"),
              avatar_url: null,
              note: "",
              room_code: null,
              status: "offline",
              room_name: null,
              mc_version: null,
              engine: null,
              loader: null,
              created_at: now,
              updated_at: now,
            },
          ]
        : [],
      incoming: connected
        ? [
            {
              friendship_id: "fr-req-1",
              user_id: "usr-mira",
              username: "MiraPixel",
              mc_uuid: makeOfflineUuid("MiraPixel"),
              avatar_url: null,
              note: "Привет! Пойдём в Horizon Rust?",
              room_code: null,
              status: "online",
              created_at: now,
              updated_at: now,
            },
          ]
        : [],
      outgoing: [],
      message: null,
    };
  },
  cloudOAuthResolve: (accountId: string) =>
    invoke<OAuthResolveDto>("cloud_oauth_resolve_cmd", { accountId }),
  cloudOAuthComplete: (accountId: string, nickname: string) =>
    invoke<OAuthCompleteDto>("cloud_oauth_complete_cmd", { accountId, nickname }),
  cloudListLinked: () =>
    isTauriRuntime()
      ? invoke<LinkedAccountDto[]>("cloud_list_linked_cmd")
      : Promise.resolve([
          {
            id: "lnk-elyby-1",
            provider: "elyby",
            provider_account_id: "sk1lin3@ely.by",
            provider_username: "sk1lin3",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          {
            id: "lnk-skyline-2",
            provider: "skyline",
            provider_account_id: "sk1lin3@skyline.gg",
            provider_username: "sk1lin3",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ]),
  cloudLinkAccount: (targetAccountId: string) =>
    invoke<OAuthCompleteDto>("cloud_link_account_cmd", { targetAccountId }),
  cloudUnlinkAccount: (provider: string, providerAccountId: string) =>
    invoke<OAuthCompleteDto>("cloud_unlink_account_cmd", { provider, providerAccountId }),
  cloudFriendsSearch: (query: string) =>
    isTauriRuntime()
      ? invoke<CloudLookupProfile[]>("cloud_friends_search_cmd", { query })
      : Promise.resolve([]),
  cloudSetLobbyStatus: (payload: LobbyStatusRequest) =>
    isTauriRuntime()
      ? invoke<void>("cloud_set_lobby_status_cmd", { payload })
      : Promise.resolve(),
  cloudGetRealtimeSession: () =>
    isTauriRuntime()
      ? invoke<RealtimeSessionDto | null>("cloud_get_realtime_session_cmd")
      : Promise.resolve(null),
  cloudFriendsLookup: (username: string) =>
    isTauriRuntime()
      ? invoke<CloudLookupProfile | null>("cloud_friends_lookup", { username })
      : Promise.resolve(null),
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
  coopGetState: async (): Promise<CoopStateDto> => {
    if (isTauriRuntime()) return invoke<CoopStateDto>("coop_get_state");
    return {
      host: {
        active: false,
        local_port: 25565,
        room_code: null,
        upnp_addr: null,
        upnp_note: "Готов к прямому подключению и P2P",
        active_peers: 0,
        total_connections: 0,
        status_text: "Туннель не запущен",
      },
      join: {
        active: false,
        host_nick: "",
        room_name: "",
        local_connect_addr: null,
        active_streams: 0,
        status_text: "Нет подключения",
      },
    };
  },
  coopProbePorts: () =>
    isTauriRuntime()
      ? invoke<number[]>("coop_probe_ports")
      : Promise.resolve([25565]),
  coopDecodeTicket: (roomCode: string) =>
    invoke<CoopTicket>("coop_decode_ticket", { roomCode }),
  coopFetchHostManifest: (roomCode: string) =>
    invoke<CoopSyncManifest>("coop_fetch_host_manifest", { roomCode }),
  coopPrepareHostInstance: (roomCode: string, manifest?: CoopSyncManifest | null) =>
    invoke<CoopPreparedInstanceDto>("coop_prepare_host_instance", {
      roomCode,
      manifest: manifest ?? null,
    }),
  coopStartHost: (
    localPort: number,
    roomName: string,
    tryUpnp: boolean,
    mcVersion?: string | null,
    engine?: string | null,
    loader?: string | null,
    instanceId?: string | null
  ) =>
    invoke<CoopHostStatus>("coop_start_host", {
      localPort,
      roomName,
      tryUpnp,
      mcVersion: mcVersion ?? null,
      engine: engine ?? null,
      loader: loader ?? null,
      instanceId: instanceId ?? null,
    }),
  coopStopHost: () => invoke<CoopStateDto>("coop_stop_host"),
  coopStartJoin: (roomCode: string, localPort?: number | null) =>
    invoke<CoopJoinStatus>("coop_start_join", { roomCode, localPort: localPort ?? null }),
  coopStopJoin: () => invoke<CoopStateDto>("coop_stop_join"),

  serverGetState: async (): Promise<LocalServerStatus> => {
    if (isTauriRuntime()) return invoke<LocalServerStatus>("server_get_state");
    return {
      active: false,
      starting: false,
      engine: "RustHorizon",
      mc_version: "26.3",
      loader: "Vanilla",
      port: 25565,
      room_name: "Skyline World",
      world_name: "SkylineWorld",
      online_mode: false,
      local_connect_addr: null,
      server_dir: null,
      logs: [],
      error: null,
    };
  },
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
  serverGetCustomCommands: () =>
    isTauriRuntime()
      ? invoke<CustomServerCommand[]>("server_get_custom_commands")
      : Promise.resolve([]),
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
