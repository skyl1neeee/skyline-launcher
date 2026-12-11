import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { Gamepad2, Play, X } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { api, isTauriRuntime } from "./api";
import type {
  Account,
  CloudFriendItem,
  CloudFriendsStateDto,
  CoopStateDto,
  DiscoveredBuild,
  DiscoveredMinecraftDto,
  DiscoveredVersion,
  FriendNotificationItem,
  GameEngine,
  HorizonBuildInfo,
  InstalledMod,
  Instance,
  JavaInstallation,
  LaunchEventDto,
  LauncherConfig,
  LocalServerStatus,
  McVersionEntry,
  ModLoader,
  ModrinthVersion,
  NavTab,
  ThemeSettings,
} from "./types";
import { BackdropCanvas } from "./components/BackdropCanvas";
import { FluidBackground } from "./components/FluidBackground";
import { AtmosphericEffects } from "./components/AtmosphericEffects";
import { CustomCursor } from "./components/CustomCursor";
import { LaunchStatusBar } from "./components/LaunchStatusBar";
import type { LaunchUiStatus } from "./components/LaunchStatusBar";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import {
  CreateProfileModal,
  EditProfileModal,
  ModVersionsModal,
} from "./components/ProfileModals";
import { HomePage } from "./pages/HomePage";
import { DEFAULT_THEME } from "./themeDefaults";
import { useCloudRealtime } from "./hooks/useCloudRealtime";

const ProfilesPage = lazy(() =>
  import("./pages/ProfilesPage").then((m) => ({ default: m.ProfilesPage }))
);
const ModsPage = lazy(() =>
  import("./pages/ModsPage").then((m) => ({ default: m.ModsPage }))
);
const SkinsPage = lazy(() =>
  import("./pages/SkinsPage").then((m) => ({ default: m.SkinsPage }))
);
const PlayTogetherPage = lazy(() =>
  import("./pages/PlayTogetherPage").then((m) => ({ default: m.PlayTogetherPage }))
);
const FriendsPage = lazy(() =>
  import("./pages/FriendsPage").then((m) => ({ default: m.FriendsPage }))
);
const AccountsPage = lazy(() =>
  import("./pages/AccountsPage").then((m) => ({ default: m.AccountsPage }))
);
const CustomizationPage = lazy(() =>
  import("./pages/CustomizationPage").then((m) => ({ default: m.CustomizationPage }))
);
const LogsPage = lazy(() =>
  import("./pages/LogsPage").then((m) => ({ default: m.LogsPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);

interface ToastMsg {
  id: number;
  text: string;
  isError: boolean;
}

const PREVIEW_TABS: readonly NavTab[] = [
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

function isBrowserShotMode(): boolean {
  return (
    typeof window !== "undefined" &&
    !isTauriRuntime() &&
    new URLSearchParams(window.location.search).get("shot") === "1"
  );
}

function getInitialPreviewTab(): NavTab {
  if (typeof window === "undefined" || isTauriRuntime()) return "home";
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab && (PREVIEW_TABS as readonly string[]).includes(tab)) {
    return tab as NavTab;
  }
  return "home";
}

function inferLaunchPercent(stage: string, prev: number): number {
  const s = stage.toLowerCase();
  if (!s) return prev;
  if (s.includes("запущен") || s.includes("first frame") || s.includes("sound engine")) {
    return 100;
  }
  if (s.includes("vulkan") || s.includes("ресурс") || s.includes("застав")) {
    return Math.max(prev, 86);
  }
  if (s.includes("wasm") || s.includes("инициализац") || s.includes("загрузчик")) {
    return Math.max(prev, 72);
  }
  if (s.includes("запуск horizon") || s.includes("запуск minecraft")) {
    return Math.max(prev, 62);
  }
  if (s.includes("скин") || s.includes("оформлен")) {
    return Math.max(prev, 52);
  }
  if (s.includes("скачиван") || s.includes("файл") || s.includes("java") || s.includes("библиотек")) {
    return Math.max(prev, 32);
  }
  return Math.max(prev, 14);
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [124, 156, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function hexToRgbTuple(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  return `${r}, ${g}, ${b}`;
}

function accentForegroundForHex(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.68 ? "#090D14" : "#FFFFFF";
}

function applyThemeToDocument(theme: ThemeSettings) {
  const root = document.documentElement.style;
  const accent = theme.accent_hex || "#7C9CFF";
  const accent2 = theme.accent_secondary_hex || "#5B7CFA";
  root.setProperty("--accent", accent);
  root.setProperty("--accent-2", accent2);
  root.setProperty("--accent-rgb", hexToRgbTuple(accent));
  root.setProperty("--accent2-rgb", hexToRgbTuple(accent2));
  root.setProperty("--btn-accent-fg", accentForegroundForHex(accent));
  root.setProperty("--glass-blur", `${theme.glass_blur ?? 16}px`);
  root.setProperty("--glass-alpha", `${((theme.glass_opacity ?? 82) / 100).toFixed(2)}`);
  root.setProperty("--bg-blur", `${theme.bg_blur ?? 4}px`);
  root.setProperty("--card-radius", `${theme.card_radius ?? 14}px`);
  root.setProperty("--sheen-alpha", theme.metallic_sheen ? "0.06" : "0.015");
  root.setProperty(
    "--bevel-border",
    theme.metallic_sheen ? "rgba(255, 255, 255, 0.12)" : "rgba(255, 255, 255, 0.075)"
  );
}

class ScreenErrorBoundary extends Component<
  { tabKey: string; onRecover: () => void; children: ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null };

  static getDerivedStateFromError(err: Error) {
    return { error: err?.message || String(err) };
  }

  componentDidCatch(err: Error, info: ErrorInfo) {
    console.error("Screen render error:", err, info);
  }

  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          className="glass-panel"
          style={{ padding: 24, borderRadius: 18, color: "#FDA4AF" }}
        >
          <div className="font-display" style={{ fontSize: 16, marginBottom: 8 }}>
            Ошибка отображения экрана
          </div>
          <div className="font-mono" style={{ fontSize: 12, marginBottom: 14 }}>
            {this.state.error}
          </div>
          <button
            className="studio-btn"
            onClick={() => {
              this.setState({ error: null });
              this.props.onRecover();
            }}
          >
            На главную
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const spotlightRef = useRef<HTMLDivElement | null>(null);

  const [config, setConfig] = useState<LauncherConfig | null>(null);
  const [customBgDataUrl, setCustomBgDataUrl] = useState<string | null>(null);
  const [javaInstallations, setJavaInstallations] = useState<JavaInstallation[]>([]);
  const [vanillaModsDir, setVanillaModsDir] = useState<string | null>(null);
  const [mcVersions, setMcVersions] = useState<McVersionEntry[]>([]);
  const [horizonBuilds, setHorizonBuilds] = useState<HorizonBuildInfo[]>([]);
  const [coopState, setCoopState] = useState<CoopStateDto>({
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
  });
  const [serverState, setServerState] = useState<LocalServerStatus>({
    active: false,
    starting: false,
    engine: "Java",
    mc_version: "1.21.4",
    loader: "Vanilla",
    port: 25565,
    room_name: "",
    world_name: "SkylineWorld",
    online_mode: false,
    local_connect_addr: null,
    server_dir: null,
    logs: [],
    error: null,
  });
  const [avatarDataUrls, setAvatarDataUrls] = useState<Record<string, string>>({});
  const [skinDataUrls, setSkinDataUrls] = useState<Record<string, string>>({});
  const [discoveredMc, setDiscoveredMc] = useState<DiscoveredMinecraftDto | null>(null);
  const [scanningPc, setScanningPc] = useState(false);
  const [cloudFriends, setCloudFriends] = useState<CloudFriendsStateDto>({
    requires_cloud_auth: true,
    cloud_username: null,
    friends: [],
    incoming: [],
    outgoing: [],
    message: null,
  });
  const [installedMods, setInstalledMods] = useState<InstalledMod[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>(() => getInitialPreviewTab());
  const [cloudAuthChecked, setCloudAuthChecked] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [activeGamesCount, setActiveGamesCount] = useState(0);
  const [launchStage, setLaunchStage] = useState("");
  const [launchStatus, setLaunchStatus] = useState<LaunchUiStatus>("idle");
  const [launchPercent, setLaunchPercent] = useState(0);
  const [launchElapsedSec, setLaunchElapsedSec] = useState(0);
  const [launchProgress, setLaunchProgress] = useState<{
    label: string;
    current: number;
    total: number;
  } | null>(null);
  const [logs, setLogs] = useState<string[]>([
    "Skyline Launcher инициализирован. Выберите сборку, аккаунт и нажмите «ИГРАТЬ».",
  ]);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingInstance, setEditingInstance] = useState<Instance | null>(null);
  const [versionsModal, setVersionsModal] = useState<{
    projectId: string;
    title: string;
    projectType: string;
    loading: boolean;
    versions: ModrinthVersion[];
    error: string | null;
  } | null>(null);

  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [hostInviteBanner, setHostInviteBanner] = useState<FriendNotificationItem | null>(null);
  const [joiningHostBusy, setJoiningHostBusy] = useState(false);
  const [pendingDeepLink, setPendingDeepLink] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const inviteTimerRef = useRef<number | null>(null);
  const themeSaveTimerRef = useRef<number | null>(null);
  const logBufferRef = useRef<string[]>([]);
  const logFlushTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, isError = false) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, isError });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4600);
  }, []);

  const activeInstance = useMemo(() => {
    if (!config) return null;
    return (
      config.instances.find((i) => i.id === config.selected_instance_id) ||
      config.instances[0] ||
      null
    );
  }, [config]);

  const activeAccount = useMemo(() => {
    if (!config) return null;
    return (
      config.accounts.find((a) => a.id === config.selected_account_id) ||
      config.accounts[0] ||
      null
    );
  }, [config]);

  const activeTheme: ThemeSettings = config?.theme ?? DEFAULT_THEME;

  useEffect(() => {
    if (!isLaunching) return;
    setLaunchElapsedSec(0);
    const id = window.setInterval(() => {
      setLaunchElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isLaunching]);

  // Apply live CSS variables whenever theme changes
  useEffect(() => {
    applyThemeToDocument(activeTheme);
    if (activeTheme.spotlight_enabled) {
      document.body.classList.remove("no-global-spotlight");
    } else {
      document.body.classList.add("no-global-spotlight");
    }
  }, [activeTheme]);

  // Initial load + Tauri event listeners
  useEffect(() => {
    api
      .getInitialState()
      .then((state) => {
        const mergedTheme = { ...DEFAULT_THEME, ...(state.config.theme || {}) };
        setConfig({ ...state.config, theme: mergedTheme });
        setCustomBgDataUrl(state.custom_bg_data_url || null);
        setJavaInstallations(state.java_installations);
        setVanillaModsDir(state.vanilla_mods_dir);
        setIsLaunching(state.is_launching);
        setActiveGamesCount(state.active_games ?? 0);
        if (state.coop_state) setCoopState(state.coop_state);
        if (state.server_state) setServerState(state.server_state);
        if (state.avatar_data_urls) setAvatarDataUrls(state.avatar_data_urls);
        if (state.skin_data_urls) setSkinDataUrls(state.skin_data_urls);
        if (state.config.instances.length === 0) {
          setScanningPc(true);
          api
            .scanPcMinecraft()
            .then(setDiscoveredMc)
            .catch(() => {})
            .finally(() => setScanningPc(false));
        }
        if (state.pending_deep_link) {
          setPendingDeepLink(state.pending_deep_link);
          setActiveTab("play_together");
        } else if (state.initial_tab) {
          setActiveTab(state.initial_tab);
        }
      })
      .catch((e) => showToast(`Ошибка инициализации: ${e}`, true));

    const deferTimer = window.setTimeout(() => {
      api
        .fetchVersions()
        .then(setMcVersions)
        .catch(() => {});

      api
        .fetchHorizonReleases()
        .then(setHorizonBuilds)
        .catch(() => {});
    }, 150);

    if (!isTauriRuntime()) {
      return () => {
        window.clearTimeout(deferTimer);
      };
    }

    const flushLogsNow = () => {
      if (logFlushTimerRef.current !== null) {
        window.clearTimeout(logFlushTimerRef.current);
        logFlushTimerRef.current = null;
      }
      if (logBufferRef.current.length === 0) return;
      const chunk = logBufferRef.current;
      logBufferRef.current = [];
      setLogs((prev) => [...prev.slice(-(2200 - Math.min(chunk.length, 2200))), ...chunk]);
    };

    const enqueueLog = (line: string) => {
      logBufferRef.current.push(line);
      if (logFlushTimerRef.current === null) {
        logFlushTimerRef.current = window.setTimeout(flushLogsNow, 120);
      }
    };

    const unlistenLaunch = listen<LaunchEventDto>("launch-event", (ev) => {
      const payload = ev.payload;
      if (payload.kind === "stage") {
        setLaunchStage(payload.stage);
        setLaunchProgress(null);
        setLaunchPercent((p) => inferLaunchPercent(payload.stage, p));
        setLaunchStatus(
          payload.stage.toLowerCase().includes("запущен") ? "running" : "launching"
        );
        enqueueLog(`[Лаунчер] ${payload.stage}`);
      } else if (payload.kind === "progress") {
        setLaunchStage(payload.label);
        setLaunchStatus("launching");
        if (payload.total > 0) {
          setLaunchPercent(Math.round((payload.current / payload.total) * 100));
        }
        setLaunchProgress({
          label: payload.label,
          current: payload.current,
          total: payload.total,
        });
      } else if (payload.kind === "log") {
        enqueueLog(payload.line);
      } else if (payload.kind === "gameState") {
        setActiveGamesCount(payload.active_count);
        if (payload.running) {
          setLaunchStatus("running");
        }
      } else if (payload.kind === "finished") {
        flushLogsNow();
        setIsLaunching(false);
        setLaunchProgress(null);
        setLaunchStatus(payload.ok ? "success" : "error");
        setLaunchPercent(payload.ok ? 100 : 0);
        setLaunchStage(payload.ok ? payload.message : `Ошибка: ${payload.message}`);
        setLogs((prev) => [
          ...prev.slice(-2200),
          payload.ok
            ? `[Лаунчер] ${payload.message}`
            : `[ОШИБКА] ${payload.message}`,
        ]);
        if (!payload.ok) {
          showToast(payload.message, true);
        }
      }
    });

    const unlistenAccount = listen<Account>("account-updated", (ev) => {
      setConfig((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          accounts: prev.accounts.map((a) =>
            a.id === ev.payload.id ? ev.payload : a
          ),
        };
      });
    });

    return () => {
      window.clearTimeout(deferTimer);
      if (logFlushTimerRef.current !== null) {
        window.clearTimeout(logFlushTimerRef.current);
      }
      unlistenLaunch.then((fn) => fn());
      unlistenAccount.then((fn) => fn());
    };
  }, [showToast]);

  useEffect(() => {
    if (!activeInstance) {
      setInstalledMods([]);
      return;
    }
    api
      .listInstalledMods(activeInstance.id)
      .then(setInstalledMods)
      .catch(() => setInstalledMods([]));
  }, [activeInstance?.id]);

  const activeHasCloudSession = Boolean(
    activeAccount &&
      activeAccount.remote_user_id &&
      (activeAccount.kind === "SkylineCloud" || activeAccount.cloud_access_token)
  );
  const isDbAuthenticated = activeHasCloudSession && !cloudFriends.requires_cloud_auth;

  const refreshCloudFriends = useCallback(async () => {
    if (!config) return;
    if (!activeHasCloudSession) {
      setCloudFriends({
        requires_cloud_auth: true,
        cloud_username: null,
        friends: [],
        incoming: [],
        outgoing: [],
        message: null,
      });
      setCloudAuthChecked(true);
      return;
    }
    try {
      const next = await api.cloudFriendsList();
      setCloudFriends(next);
    } catch {
      // Keep current snapshot on transient offline error
    } finally {
      setCloudAuthChecked(true);
    }
  }, [config, activeHasCloudSession, activeAccount?.id, activeAccount?.remote_user_id]);

  useEffect(() => {
    refreshCloudFriends();
    if (!activeHasCloudSession) {
      return;
    }
    const timer = window.setInterval(() => {
      refreshCloudFriends();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [refreshCloudFriends, activeHasCloudSession, activeTab]);

  useEffect(() => {
    if (config && cloudAuthChecked && !isDbAuthenticated && activeTab === "play_together") {
      setActiveTab("home");
    }
  }, [config, cloudAuthChecked, isDbAuthenticated, activeTab]);

  useCloudRealtime({
    enabled: isDbAuthenticated,
    isHosting: serverState.active || coopState.host.active,
    hostingInfo: {
      roomName: serverState.active
        ? serverState.room_name || "Сервер Skyline"
        : coopState.host.room_code
        ? "Мой мир Skyline"
        : "",
      roomCode: coopState.host.room_code,
      mcVersion: serverState.active
        ? serverState.mc_version
        : activeInstance?.mc_version ?? null,
      engine: serverState.active
        ? serverState.engine
        : activeInstance?.engine ?? null,
      loader: activeInstance?.loader ?? null,
    },
    onRefreshFriends: refreshCloudFriends,
    onNotification: useCallback(
      (notif: FriendNotificationItem) => {
        if (notif.kind === "host_started" && notif.room_code) {
          setHostInviteBanner(notif);
          if (inviteTimerRef.current) window.clearTimeout(inviteTimerRef.current);
          inviteTimerRef.current = window.setTimeout(() => {
            setHostInviteBanner((cur) => (cur?.id === notif.id ? null : cur));
          }, 26000);

          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            try {
              new Notification(notif.title, { body: notif.message });
            } catch {
              // ignore
            }
          }
        } else {
          showToast(`${notif.title}: ${notif.message}`);
        }
      },
      [showToast]
    ),
  });

  const handleJoinRoomCodeAndLaunch = async (
    roomCode: string,
    friendName?: string,
    preferredMcVersion?: string | null,
    preferredEngine?: string | null
  ) => {
    if (!roomCode) return;
    setJoiningHostBusy(true);
    try {
      let targetInstanceId: string | undefined;
      try {
        showToast("Синхронизация сборки, модов и ресурс-паков хоста...");
        const prep = await api.coopPrepareHostInstance(roomCode);
        setConfig(prep.config);
        targetInstanceId = prep.instance_id;
        if (prep.synced_files > 0) {
          showToast(`Установлено файлов хоста: ${prep.synced_files}`);
        }
      } catch {
        const fallback =
          config?.instances.find(
            (i) =>
              (!preferredMcVersion || i.mc_version === preferredMcVersion) &&
              (!preferredEngine || i.engine === preferredEngine)
          ) || activeInstance;
        targetInstanceId = fallback?.id;
      }
      const join = await api.coopStartJoin(roomCode, 25566);
      setCoopState((prev) => ({ ...prev, join }));
      showToast(
        `Подключение к ${friendName || join.host_nick} поднято — запускаем игру!`
      );
      await handleLaunch(
        targetInstanceId,
        join.local_connect_addr || "127.0.0.1:25566"
      );
    } catch (e) {
      showToast(String(e), true);
    } finally {
      setJoiningHostBusy(false);
    }
  };

  const handleThemeChange = (nextTheme: ThemeSettings) => {
    setConfig((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    if (themeSaveTimerRef.current) window.clearTimeout(themeSaveTimerRef.current);
    themeSaveTimerRef.current = window.setTimeout(() => {
      api.saveTheme(nextTheme).catch((e) => showToast(String(e), true));
    }, 180);
  };

  const handleUxChange = async (patch: {
    customCursor?: boolean;
    reducedMotion?: boolean;
  }) => {
    if (!config) return;
    const nextCursor = patch.customCursor ?? config.custom_cursor;
    const nextReduced = patch.reducedMotion ?? config.reduced_motion;
    const nextCfg = await api.saveSettings({
      defaultMemoryMb: config.default_memory_mb,
      closeOnLaunch: config.close_on_launch,
      showSnapshots: config.show_snapshots,
      customCursor: nextCursor,
      reducedMotion: nextReduced,
    });
    setConfig(nextCfg);
  };

  const handlePickBackgroundImage = async () => {
    try {
      const res = await api.pickBackgroundImage();
      if (res) {
        setConfig(res.config);
        setCustomBgDataUrl(res.data_url);
        showToast("Фоновое изображение обновлено!");
      }
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleScanPc = useCallback(async () => {
    setScanningPc(true);
    try {
      const res = await api.scanPcMinecraft();
      setDiscoveredMc(res);
      const total = res.builds.length + res.versions.length;
      if (total > 0) {
        showToast(`Найдено на ПК: сборок ${res.builds.length}, версий ${res.versions.length}`);
      } else {
        showToast("Установленные версии и сборки на ПК не найдены");
      }
    } catch (e) {
      showToast(String(e), true);
    } finally {
      setScanningPc(false);
    }
  }, [showToast]);

  const handleImportDiscoveredVersion = async (ver: DiscoveredVersion) => {
    try {
      const next = await api.importDiscoveredVersion(ver);
      setConfig(next);
      showToast(`Версия ${ver.mc_version} добавлена в лаунчер!`);
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleImportDiscoveredBuild = async (build: DiscoveredBuild) => {
    try {
      const next = await api.importDiscoveredBuild(build);
      setConfig(next);
      showToast(`Сборка «${build.name}» импортирована!`);
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleLaunch = async (targetInstanceId?: string, serverOverride?: string) => {
    const id = targetInstanceId || activeInstance?.id;
    if (!id) {
      showToast("Сначала выберите сборку!", true);
      return;
    }
    if (!activeAccount) {
      showToast("Войдите в Skyline Cloud, Ely.by или создайте оффлайн-аккаунт!", true);
      setActiveTab("accounts");
      return;
    }
    setIsLaunching(true);
    setLaunchStatus("launching");
    setLaunchPercent(8);
    setLaunchStage("Подготовка запуска...");
    setLaunchProgress(null);
    setLogs((prev) => [
      ...prev.slice(-2200),
      `=== Запуск сборки (${activeAccount.username} • ${activeAccount.kind}) ===`,
    ]);
    try {
      await api.launchInstance(id, serverOverride ?? null);
    } catch (e) {
      setIsLaunching(false);
      setLaunchStatus("error");
      setLaunchStage(`Ошибка: ${e}`);
      showToast(String(e), true);
    }
  };

  const handleDownloadVersion = async (instanceId: string) => {
    setLaunchStage("Проверка и загрузка файлов версии...");
    try {
      await api.downloadJavaVersionFiles(instanceId);
      setLaunchStage("");
      setLaunchProgress(null);
      showToast("Файлы версии загружены и готовы к запуску!");
    } catch (e) {
      setLaunchStage("");
      showToast(String(e), true);
    }
  };

  const handleDownloadHorizon = async (channel: string, downloadUrl: string) => {
    setLaunchStage(`Скачивание Horizon (${channel})...`);
    try {
      const updated = await api.downloadHorizonBuild(channel, downloadUrl);
      setHorizonBuilds(updated);
      setLaunchStage("");
      showToast(`Сборка Horizon (${channel}) готова!`);
    } catch (e) {
      setLaunchStage("");
      showToast(String(e), true);
    }
  };

  const handleImportPack = async () => {
    try {
      const res = await api.importInstancePack();
      if (res.imported) {
        setConfig(res.config);
        showToast(`Импортирована сборка «${res.new_instance_name || "Сборка"}»`);
      }
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleExportPack = async (instanceId: string, includeWorlds = false) => {
    try {
      const res = await api.exportInstancePack(instanceId, includeWorlds);
      if (res.exported) {
        showToast(`Сборка экспортирована (${res.file_count} файлов)`);
      }
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleSelectInstance = async (id: string) => {
    try {
      const next = await api.selectInstance(id);
      setConfig(next);
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleCreateInstance = async (params: {
    name: string;
    mcVersion: string;
    loader: ModLoader;
    loaderVersion: string | null;
    memoryMb: number;
    engine?: GameEngine;
    horizonChannel?: string | null;
  }) => {
    try {
      const next = await api.createInstance(params);
      setConfig(next);
      showToast(`Сборка «${params.name}» создана`);
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleUpdateInstance = async (params: {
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
    try {
      const next = await api.updateInstance(params);
      setConfig(next);
      showToast("Настройки сборки сохранены");
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleDeleteInstance = async (id: string) => {
    try {
      const next = await api.deleteInstance(id);
      setConfig(next);
      showToast("Профиль удалён");
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const handleOpenVersionsModal = async (
    projectId: string,
    title: string,
    projectType: string
  ) => {
    if (!activeInstance) return;
    setVersionsModal({
      projectId,
      title,
      projectType,
      loading: true,
      versions: [],
      error: null,
    });
    try {
      const versions = await api.getModVersions({
        projectId,
        mcVersion: activeInstance.mc_version,
        loader: activeInstance.loader,
        projectType,
      });
      setVersionsModal((prev) =>
        prev && prev.projectId === projectId
          ? { ...prev, loading: false, versions }
          : prev
      );
    } catch (e) {
      setVersionsModal((prev) =>
        prev && prev.projectId === projectId
          ? { ...prev, loading: false, error: String(e) }
          : prev
      );
    }
  };

  const handleInstallSpecificModVersion = async (
    projectId: string,
    title: string,
    versionId: string,
    projectType: string
  ) => {
    if (!activeInstance) return;
    try {
      const res = await api.installMod({
        instanceId: activeInstance.id,
        projectId,
        explicitVersionId: versionId,
        projectType,
      });
      setInstalledMods(res.installed_mods);
      showToast(`Установлено для «${title}»: ${res.installed_files.join(", ") || "актуально"}`);
    } catch (e) {
      showToast(String(e), true);
    }
  };

  if (!config) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-secondary)",
          fontFamily: "var(--font-display)",
        }}
      >
        Загрузка Skyline Launcher...
      </div>
    );
  }

  const isBrowserShot = isBrowserShotMode();
  const isGameBusy = isLaunching || activeGamesCount > 0;

  return (
    <MotionConfig
      reducedMotion={config.reduced_motion || isBrowserShot ? "always" : "user"}
      transition={isBrowserShot ? { duration: 0 } : undefined}
    >
      <BackdropCanvas
        theme={activeTheme}
        customBgDataUrl={customBgDataUrl}
        spotlightRef={spotlightRef}
      />

      <FluidBackground
        enabled={activeTheme.smoke_enabled ?? true}
        accentHex={activeTheme.accent_hex || "#7C9CFF"}
        accentSecondaryHex={activeTheme.accent_secondary_hex || "#5B7CFA"}
        reducedMotion={config.reduced_motion}
        suspended={isGameBusy}
      />

      <AtmosphericEffects
        snowEnabled={activeTheme.snow_enabled ?? true}
        smokeEnabled={activeTheme.smoke_enabled ?? true}
        accentHex={activeTheme.accent_hex || "#7C9CFF"}
        reducedMotion={config.reduced_motion}
        paused={isGameBusy}
      />

      <CustomCursor
        enabled={config.custom_cursor && !config.reduced_motion}
        accentHex={activeTheme.accent_hex}
        spotlightRef={spotlightRef}
      />

      <div
        style={{
          position: "relative",
          zIndex: 1,
          height: "100%",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <TitleBar
          activeInstance={activeInstance}
          isLaunching={isLaunching}
          launchStage={launchStage}
        />

        <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            activeAccount={activeAccount}
            isDbAuthenticated={isDbAuthenticated}
            avatarDataUrls={avatarDataUrls}
            skinDataUrls={skinDataUrls}
            modsCount={installedMods.filter((m) => m.enabled).length}
            friendsOnlineCount={
              cloudFriends.friends.filter(
                (f) => f.status === "hosting" || f.status === "online" || f.status === "playing"
              ).length + cloudFriends.incoming.length
            }
            isLaunching={isLaunching}
          />

          <main
            style={{
              flex: 1,
              minWidth: 0,
              overflowY: activeTab === "mods" || activeTab === "logs" ? "hidden" : "auto",
              padding: "22px 26px",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <AnimatePresence initial={!isBrowserShot} mode="wait">
              <motion.div
                key={activeTab}
                initial={isBrowserShot ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={
                  isBrowserShot
                    ? { duration: 0 }
                    : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
                }
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <ScreenErrorBoundary
                  tabKey={activeTab}
                  onRecover={() => setActiveTab("home")}
                >
                  <Suspense
                    fallback={
                      <div
                        style={{
                          padding: 28,
                          color: "var(--text-secondary)",
                          fontSize: 13,
                        }}
                      >
                        Загрузка раздела...
                      </div>
                    }
                  >
                  {activeTab === "home" && (
                    <HomePage
                      activeInstance={activeInstance}
                      instances={config.instances}
                      activeAccount={activeAccount}
                      avatarSrc={
                        activeAccount
                          ? avatarDataUrls[activeAccount.id] ||
                            activeAccount.avatar_url ||
                            null
                          : null
                      }
                      skinSrc={
                        activeAccount ? skinDataUrls[activeAccount.id] || null : null
                      }
                      installedMods={installedMods}
                      javaInstallations={javaInstallations}
                      isLaunching={isLaunching}
                      launchStage={launchStage}
                      launchProgress={launchProgress}
                      launchPercent={launchPercent}
                      launchElapsedSec={launchElapsedSec}
                      launchStatus={launchStatus}
                      onDismissLaunchStatus={() => {
                        setLaunchStage("");
                        setLaunchStatus("idle");
                        setLaunchPercent(0);
                      }}
                      tiltEnabled={activeTheme.tilt_enabled}
                      spotlightEnabled={activeTheme.spotlight_enabled}
                      onLaunch={() => handleLaunch()}
                      onSelectInstance={handleSelectInstance}
                      onOpenCreateProfile={() => setCreateModalOpen(true)}
                      onEditProfile={setEditingInstance}
                      onImportPack={handleImportPack}
                      discoveredMc={discoveredMc}
                      scanningPc={scanningPc}
                      onScanPc={handleScanPc}
                      onImportDiscoveredVersion={handleImportDiscoveredVersion}
                      onImportDiscoveredBuild={handleImportDiscoveredBuild}
                      onNavigate={setActiveTab}
                    />
                  )}

                  {activeTab === "profiles" && (
                    <ProfilesPage
                      instances={config.instances}
                      horizonBuilds={horizonBuilds}
                      selectedInstanceId={activeInstance?.id || null}
                      isLaunching={isLaunching}
                      onSelect={handleSelectInstance}
                      onLaunch={(id) => handleLaunch(id)}
                      onOpenCreate={() => setCreateModalOpen(true)}
                      onEdit={setEditingInstance}
                      onDelete={handleDeleteInstance}
                      onImportPack={handleImportPack}
                      onExportPack={handleExportPack}
                      onDownloadVersion={handleDownloadVersion}
                      onDownloadHorizon={handleDownloadHorizon}
                      onRefreshHorizon={async () => {
                        try {
                          setHorizonBuilds(await api.fetchHorizonReleases());
                        } catch (e) {
                          showToast(String(e), true);
                        }
                      }}
                    />
                  )}

                  {activeTab === "mods" && (
                    <ModsPage
                      instances={config.instances}
                      activeInstance={activeInstance}
                      installedMods={installedMods}
                      vanillaModsDir={vanillaModsDir}
                      onSelectInstance={handleSelectInstance}
                      onModsUpdated={setInstalledMods}
                      onOpenVersionsModal={handleOpenVersionsModal}
                      onGoProfiles={() => setActiveTab("profiles")}
                      onToast={showToast}
                    />
                  )}

                  {activeTab === "skins" && (
                    <SkinsPage
                      activeAccount={activeAccount}
                      skinDataUrls={skinDataUrls}
                      onAccountsMutated={(dto) => {
                        setConfig(dto.config);
                        setAvatarDataUrls(dto.avatar_data_urls);
                        if (dto.skin_data_urls) setSkinDataUrls(dto.skin_data_urls);
                      }}
                      onGoAccounts={() => setActiveTab("accounts")}
                      onToast={showToast}
                    />
                  )}

                  {activeTab === "play_together" && isDbAuthenticated && (
                    <PlayTogetherPage
                      coopState={coopState}
                      serverState={serverState}
                      instances={config.instances}
                      mcVersions={mcVersions}
                      activeInstance={activeInstance}
                      isLaunching={isLaunching}
                      initialJoinTarget={pendingDeepLink}
                      onCoopChange={setCoopState}
                      onServerChange={setServerState}
                      onPrepareHostInstance={async (roomCode, manifest) => {
                        const prep = await api.coopPrepareHostInstance(roomCode, manifest);
                        setConfig(prep.config);
                        return prep;
                      }}
                      onLaunchToServer={async (addr, instanceId) => {
                        await handleLaunch(instanceId, addr);
                      }}
                      onQuickCreateInstance={async (mcVersion, engine, loader) => {
                        const name =
                          engine === "RustHorizon"
                            ? `Horizon Rust ${mcVersion}`
                            : `Minecraft ${mcVersion} (${loader})`;
                        const nextCfg = await api.createInstance({
                          name,
                          mcVersion,
                          loader,
                          loaderVersion: null,
                          memoryMb: config.default_memory_mb || 4096,
                          engine,
                          horizonChannel: engine === "RustHorizon" ? "nightly" : null,
                        });
                        setConfig(nextCfg);
                        const created =
                          nextCfg.instances.find((i) => i.id === nextCfg.selected_instance_id) ||
                          nextCfg.instances[nextCfg.instances.length - 1];
                        showToast(`Создан профиль «${created?.name || name}»!`);
                        return created?.id || null;
                      }}
                      onNotify={(m, isErr) => showToast(m, Boolean(isErr))}
                    />
                  )}

                  {activeTab === "friends" && (
                    <FriendsPage
                      cloudFriends={cloudFriends}
                      favoriteFriendIds={config.favorite_friend_ids || []}
                      joiningBusy={joiningHostBusy || isLaunching}
                      onRefreshFriends={refreshCloudFriends}
                      onSearchPlayers={async (query) => {
                        return await api.cloudFriendsSearch(query);
                      }}
                      onSendFriendRequest={async (nick) => {
                        const res = await api.cloudFriendSend(nick, "", null);
                        setCloudFriends(res);
                        showToast(res.message || `Запрос дружбы отправлен игроку «${nick}»`);
                      }}
                      onRespondFriendRequest={async (friendshipId, accept) => {
                        const res = await api.cloudFriendRespond(friendshipId, accept);
                        setCloudFriends(res);
                        showToast(
                          res.message || (accept ? "Заявка принята!" : "Заявка отклонена")
                        );
                      }}
                      onRemoveFriend={async (friendshipId) => {
                        const res = await api.cloudFriendRemove(friendshipId);
                        setCloudFriends(res);
                        showToast(res.message || "Удалено");
                      }}
                      onToggleFavorite={async (userId) => {
                        setConfig(await api.toggleFriendFavorite(userId));
                      }}
                      onJoinFriendHost={async (friend: CloudFriendItem) => {
                        if (!friend.room_code) {
                          showToast("Друг сейчас не хостит открытую сессию", true);
                          return;
                        }
                        await handleJoinRoomCodeAndLaunch(
                          friend.room_code,
                          friend.username,
                          friend.mc_version,
                          friend.engine
                        );
                      }}
                      onGoAccounts={() => setActiveTab("accounts")}
                      onNotify={(m, isErr) => showToast(m, Boolean(isErr))}
                    />
                  )}

                  {activeTab === "accounts" && (
                    <AccountsPage
                      accounts={config.accounts}
                      selectedAccountId={activeAccount?.id || null}
                      avatarDataUrls={avatarDataUrls}
                      skinDataUrls={skinDataUrls}
                      onAccountsMutated={(dto) => {
                        setConfig(dto.config);
                        setAvatarDataUrls(dto.avatar_data_urls);
                        if (dto.skin_data_urls) setSkinDataUrls(dto.skin_data_urls);
                      }}
                      onCloudRegister={async (username, password, email) => {
                        const res = await api.cloudRegister(username, password, email);
                        setConfig(res.config);
                        setAvatarDataUrls(res.avatar_data_urls);
                        if (res.skin_data_urls) setSkinDataUrls(res.skin_data_urls);
                        showToast(`Аккаунт Skyline Cloud «${username}» зарегистрирован!`);
                      }}
                      onCloudLogin={async (login, password) => {
                        const res = await api.cloudLogin(login, password);
                        setConfig(res.config);
                        setAvatarDataUrls(res.avatar_data_urls);
                        if (res.skin_data_urls) setSkinDataUrls(res.skin_data_urls);
                        showToast("Успешный вход в Skyline Cloud!");
                      }}
                      onCreateOffline={async (nick) => {
                        try {
                          const res = await api.createOffline(nick);
                          setConfig(res.config);
                          setAvatarDataUrls(res.avatar_data_urls);
                          if (res.skin_data_urls) setSkinDataUrls(res.skin_data_urls);
                          showToast(`Создан оффлайн-аккаунт «${nick.trim()}»`);
                          return (
                            res.config.accounts.find(
                              (a) => a.id === res.config.selected_account_id
                            ) || null
                          );
                        } catch (e) {
                          showToast(String(e), true);
                          return null;
                        }
                      }}
                      onLoginEly={async (login, pass, totp) => {
                        const res = await api.loginEly(login, pass, totp);
                        let acc: Account | null = null;
                        if (res.ok && res.config) {
                          setConfig(res.config);
                          if (res.avatar_data_urls) {
                            setAvatarDataUrls(res.avatar_data_urls);
                          }
                          if (res.skin_data_urls) {
                            setSkinDataUrls(res.skin_data_urls);
                          }
                          acc =
                            res.config.accounts.find(
                              (a) => a.id === res.config?.selected_account_id
                            ) || null;
                          showToast("Успешный вход через Ely.by!");
                        }
                        return {
                          ok: res.ok,
                          needsTwoFactor: res.needs_two_factor,
                          error: res.error,
                          account: acc,
                        };
                      }}
                      onSelectAccount={async (id) => {
                        try {
                          const res = await api.selectAccount(id);
                          setConfig(res.config);
                          setAvatarDataUrls(res.avatar_data_urls);
                          if (res.skin_data_urls) setSkinDataUrls(res.skin_data_urls);
                        } catch (e) {
                          showToast(String(e), true);
                        }
                      }}
                      onDeleteAccount={async (id) => {
                        try {
                          const res = await api.deleteAccount(id);
                          setConfig(res.config);
                          setAvatarDataUrls(res.avatar_data_urls);
                          if (res.skin_data_urls) setSkinDataUrls(res.skin_data_urls);
                          showToast("Аккаунт удалён");
                        } catch (e) {
                          showToast(String(e), true);
                        }
                      }}
                      onPickAvatar={async (id) => {
                        try {
                          const res = await api.pickAccountAvatar(id);
                          if (res) {
                            setConfig(res.config);
                            setAvatarDataUrls(res.avatar_data_urls);
                            if (res.skin_data_urls) setSkinDataUrls(res.skin_data_urls);
                            showToast("Аватарка обновлена!");
                          }
                        } catch (e) {
                          showToast(String(e), true);
                        }
                      }}
                      onClearAvatar={async (id) => {
                        try {
                          const res = await api.clearAccountAvatar(id);
                          setConfig(res.config);
                          setAvatarDataUrls(res.avatar_data_urls);
                          if (res.skin_data_urls) setSkinDataUrls(res.skin_data_urls);
                          showToast("Аватарка сброшена");
                        } catch (e) {
                          showToast(String(e), true);
                        }
                      }}
                      onToast={showToast}
                      themeAccentHex={activeTheme.accent_hex}
                    />
                  )}

                  {activeTab === "customize" && (
                    <CustomizationPage
                      theme={activeTheme}
                      customBgDataUrl={customBgDataUrl}
                      customCursor={config.custom_cursor}
                      reducedMotion={config.reduced_motion}
                      onChangeTheme={handleThemeChange}
                      onChangeUx={handleUxChange}
                      onPickBackgroundImage={handlePickBackgroundImage}
                    />
                  )}

                  {activeTab === "logs" && (
                    <LogsPage
                      logs={logs}
                      isLaunching={isLaunching}
                      launchStage={launchStage}
                      launchProgress={launchProgress}
                      onClear={() => setLogs([])}
                      onToast={showToast}
                    />
                  )}

                  {activeTab === "settings" && (
                    <SettingsPage
                      config={config}
                      javaInstallations={javaInstallations}
                      onSaveSettings={async (params) => {
                        const next = await api.saveSettings(params);
                        setConfig(next);
                      }}
                      onPickDataDir={async () => {
                        const state = await api.pickDataDir();
                        if (state) {
                          setConfig(state.config);
                          setJavaInstallations(state.java_installations);
                          showToast("Папка данных обновлена");
                        }
                      }}
                      onRescanJava={async () => {
                        const list = await api.rescanJava();
                        setJavaInstallations(list);
                        showToast(`Найдено установок Java: ${list.length}`);
                      }}
                      onInstallJava={async (major) => {
                        try {
                          const list = await api.installAdoptiumJava(major);
                          setJavaInstallations(list);
                          showToast(`Temurin Java ${major} успешно установлена!`);
                        } catch (e) {
                          showToast(String(e), true);
                        }
                      }}
                    />
                  )}
                  </Suspense>
                </ScreenErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>

      {/* Modals */}
      <CreateProfileModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        versions={mcVersions}
        horizonBuilds={horizonBuilds}
        showSnapshots={config.show_snapshots}
        defaultMemoryMb={config.default_memory_mb}
        onCreate={handleCreateInstance}
      />

      <EditProfileModal
        instance={editingInstance}
        onClose={() => setEditingInstance(null)}
        onSave={handleUpdateInstance}
      />

      <ModVersionsModal
        modal={versionsModal}
        onClose={() => setVersionsModal(null)}
        onInstallVersion={handleInstallSpecificModVersion}
      />

      {/* Persistent Docked Launch Status Bar */}
      <AnimatePresence>
        {isLaunching && activeTab !== "home" && activeTab !== "logs" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ type: "spring", stiffness: 300, damping: 28 }}
          >
            <LaunchStatusBar
              variant="docked"
              isLaunching={isLaunching}
              launchStage={launchStage}
              launchProgress={launchProgress}
              launchPercent={launchPercent}
              elapsedSec={launchElapsedSec}
              status={launchStatus}
              instanceName={activeInstance?.name || "Сборка Minecraft"}
              onOpenLogs={() => setActiveTab("logs")}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Push / In-App Host Invite Notification Banner */}
      <AnimatePresence>
        {hostInviteBanner && (
          <motion.div
            key={`invite-${hostInviteBanner.id}`}
            initial={{ opacity: 0, x: 30, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            className="glass-panel"
            style={{
              position: "fixed",
              right: 22,
              top: 62,
              zIndex: 320,
              width: 350,
              padding: "14px 16px",
              borderRadius: 16,
              background: "rgba(16, 21, 31, 0.96)",
              borderColor: "rgba(52, 211, 153, 0.45)",
              boxShadow: "0 18px 44px rgba(0, 0, 0, 0.55)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 10,
                    background: "rgba(52, 211, 153, 0.14)",
                    border: "1px solid rgba(52, 211, 153, 0.34)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#34D399",
                    flexShrink: 0,
                  }}
                >
                  <Gamepad2 size={16} />
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5, color: "#F1F5F9" }}>
                    {hostInviteBanner.title}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 1 }}>
                    {hostInviteBanner.message}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHostInviteBanner(null)}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--text-muted)",
                  cursor: "pointer",
                  padding: 2,
                }}
              >
                <X size={14} />
              </button>
            </div>

            {hostInviteBanner.room_code && (
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  disabled={joiningHostBusy || isLaunching}
                  className="studio-btn studio-btn-jade"
                  style={{ flex: 1, padding: "8px 12px", fontSize: 12.5 }}
                  onClick={() => {
                    const b = hostInviteBanner;
                    setHostInviteBanner(null);
                    if (b.room_code) {
                      handleJoinRoomCodeAndLaunch(
                        b.room_code,
                        b.sender_username,
                        b.mc_version,
                        b.engine
                      );
                    }
                  }}
                >
                  <Play size={13} fill="currentColor" />
                  Быстро подключиться
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 400, damping: 28 }}
            className="glass-panel"
            style={{
              position: "fixed",
              right: 22,
              bottom: 20,
              zIndex: 300,
              maxWidth: 420,
              padding: "12px 16px",
              borderRadius: 14,
              background: toast.isError
                ? "rgba(88, 18, 32, 0.92)"
                : "rgba(18, 22, 31, 0.94)",
              borderColor: toast.isError
                ? "rgba(251, 113, 133, 0.5)"
                : "rgba(var(--accent-rgb), 0.36)",
              color: "#F8FAFC",
              fontSize: 13,
              lineHeight: 1.4,
            }}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
