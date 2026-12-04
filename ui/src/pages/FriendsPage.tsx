import { useEffect, useMemo, useState } from "react";
import {
  Users,
  Wifi,
  Copy,
  Check,
  Play,
  Star,
  Trash2,
  PlugZap,
  Radio,
  Search,
  Square,
  RefreshCw,
  UserPlus,
  Clock,
  X,
  Cloud,
  AlertCircle,
  Server,
  Terminal,
  Send,
  Plus,
} from "lucide-react";
import { api } from "../api";
import type {
  CloudFriendItem,
  CloudFriendsStateDto,
  CloudLookupProfile,
  CoopStateDto,
  CoopTicket,
  CustomServerCommand,
  GameEngine,
  Instance,
  LocalServerStatus,
  McVersionEntry,
  ModLoader,
} from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { PixelAvatar } from "../components/PixelAvatar";

interface FriendsPageProps {
  cloudFriends: CloudFriendsStateDto;
  favoriteFriendIds: string[];
  coopState: CoopStateDto;
  serverState: LocalServerStatus;
  instances: Instance[];
  mcVersions: McVersionEntry[];
  activeInstance: Instance | null;
  isLaunching: boolean;
  onCoopChange: (state: CoopStateDto) => void;
  onServerChange: (state: LocalServerStatus) => void;
  onRefreshFriends: () => Promise<void>;
  onLookupPlayer: (username: string) => Promise<CloudLookupProfile | null>;
  onSendFriendRequest: (
    nick: string,
    note: string,
    roomCode?: string | null
  ) => Promise<void>;
  onRespondFriendRequest: (friendshipId: string, accept: boolean) => Promise<void>;
  onRemoveFriend: (friendshipId: string) => Promise<void>;
  onToggleFavorite: (userId: string) => Promise<void>;
  onLaunchToServer: (addr: string, instanceId?: string) => Promise<void>;
  onQuickCreateInstance: (
    mcVersion: string,
    engine: GameEngine,
    loader: ModLoader
  ) => Promise<string | null>;
  onGoAccounts: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const POPULAR_VERSIONS = ["1.21.4", "1.21.1", "1.20.4", "1.20.1", "1.19.4", "1.16.5", "1.12.2", "26.3"];

function matchesServerVersion(
  inst: Instance,
  mcVersion?: string | null,
  engine?: string | null
): boolean {
  if (!mcVersion) return false;
  if (engine === "RustHorizon" && inst.engine !== "RustHorizon") return false;
  if (engine === "Java" && inst.engine !== "Java") return false;
  return inst.mc_version === mcVersion;
}

export function FriendsPage({
  cloudFriends,
  favoriteFriendIds,
  coopState,
  serverState,
  instances,
  mcVersions,
  activeInstance,
  isLaunching,
  onCoopChange,
  onServerChange,
  onRefreshFriends,
  onLookupPlayer,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onToggleFavorite,
  onLaunchToServer,
  onQuickCreateInstance,
  onGoAccounts,
  onNotify,
}: FriendsPageProps) {
  const [hostMode, setHostMode] = useState<"server" | "lan">("server");
  const [hostPort, setHostPort] = useState("25565");
  const [roomName, setRoomName] = useState("Наш мир Skyline");
  const [worldName, setWorldName] = useState("SkylineWorld");
  const [tryUpnp, setTryUpnp] = useState(true);
  const [onlineMode, setOnlineMode] = useState(false);

  // Server version/engine selection
  const [srvPresetId, setSrvPresetId] = useState<string>(
    activeInstance?.id || "manual"
  );
  const [srvEngine, setSrvEngine] = useState<GameEngine>(
    activeInstance?.engine || "Java"
  );
  const [srvMcVersion, setSrvMcVersion] = useState<string>(
    activeInstance?.mc_version || "1.21.4"
  );
  const [srvLoader, setSrvLoader] = useState<ModLoader>(
    activeInstance?.loader === "Fabric" ? "Fabric" : "Vanilla"
  );
  const [copyMods, setCopyMods] = useState(false);
  const [srvGamemode, setSrvGamemode] = useState("survival");
  const [srvDifficulty, setSrvDifficulty] = useState("normal");
  const [srvPvp, setSrvPvp] = useState(true);
  const [srvMaxPlayers, setSrvMaxPlayers] = useState("20");
  const [srvViewDistance, setSrvViewDistance] = useState("10");
  const [showSrvSettings, setShowSrvSettings] = useState(false);
  const [customCommands, setCustomCommands] = useState<CustomServerCommand[]>([]);
  const [newCmdTrigger, setNewCmdTrigger] = useState("");
  const [newCmdAction, setNewCmdAction] = useState("");
  const [serverCmd, setServerCmd] = useState("");
  const [showConsole, setShowConsole] = useState(false);
  const [hostPlayInstanceId, setHostPlayInstanceId] = useState<string>(
    activeInstance?.id || instances[0]?.id || ""
  );

  // Join card state & version selection
  const [joinCode, setJoinCode] = useState("");
  const [decodedTicket, setDecodedTicket] = useState<CoopTicket | null>(null);
  const [joinPort, setJoinPort] = useState("25566");
  const [joinInstanceId, setJoinInstanceId] = useState<string>(
    activeInstance?.id || instances[0]?.id || ""
  );
  const [quickCreateBusy, setQuickCreateBusy] = useState(false);

  const [detectedPorts, setDetectedPorts] = useState<number[]>([]);
  const [hostBusy, setHostBusy] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [friendNick, setFriendNick] = useState("");
  const [friendNote, setFriendNote] = useState("");
  const [friendRoom, setFriendRoom] = useState("");
  const [sendBusy, setSendBusy] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    friend: CloudFriendItem;
  } | null>(null);
  const [lookupState, setLookupState] = useState<{
    checkedNick: string;
    profile: CloudLookupProfile | null;
  } | null>(null);

  const versionChoices = useMemo(() => {
    const releases = mcVersions
      .filter((v) => v.type === "release")
      .map((v) => v.id);
    const merged = [...POPULAR_VERSIONS];
    for (const r of releases.slice(0, 45)) {
      if (!merged.includes(r)) merged.push(r);
    }
    return merged;
  }, [mcVersions]);

  const selectedServerSourceInstance = useMemo(
    () => instances.find((i) => i.id === srvPresetId) || null,
    [instances, srvPresetId]
  );

  const selectedHostPlayInstance = useMemo(
    () =>
      instances.find((i) => i.id === hostPlayInstanceId) ||
      activeInstance ||
      instances[0] ||
      null,
    [instances, hostPlayInstanceId, activeInstance]
  );

  const selectedJoinInstance = useMemo(
    () =>
      instances.find((i) => i.id === joinInstanceId) ||
      activeInstance ||
      instances[0] ||
      null,
    [instances, joinInstanceId, activeInstance]
  );

  // Keep server & coop status synchronized
  useEffect(() => {
    api.serverGetCustomCommands().then(setCustomCommands).catch(() => {});
  }, []);

  useEffect(() => {
    const refresh = () => {
      api.coopGetState().then(onCoopChange).catch(() => {});
      api.serverGetState().then(onServerChange).catch(() => {});
    };
    refresh();
    const interval =
      serverState.starting || serverState.active || coopState.host.active || coopState.join.active
        ? 1800
        : 3500;
    const t = setInterval(refresh, interval);
    return () => clearInterval(t);
  }, [
    onCoopChange,
    onServerChange,
    serverState.starting,
    serverState.active,
    coopState.host.active,
    coopState.join.active,
  ]);

  // Close friend context menu on outside click / Escape / scroll
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  // Decode room code preview whenever joinCode updates
  useEffect(() => {
    const trimmed = joinCode.trim();
    if (!trimmed) {
      setDecodedTicket(null);
      return;
    }
    let cancelled = false;
    api
      .coopDecodeTicket(trimmed)
      .then((t) => {
        if (!cancelled) {
          setDecodedTicket(t);
          const match = instances.find((i) =>
            matchesServerVersion(i, t.mc_version, t.engine)
          );
          if (match) setJoinInstanceId(match.id);
        }
      })
      .catch(() => {
        if (!cancelled) setDecodedTicket(null);
      });
    return () => {
      cancelled = true;
    };
  }, [joinCode, instances]);

  // Auto-select matching client profile when built-in server starts
  useEffect(() => {
    if (!serverState.active && !serverState.starting) return;
    const match = instances.find((i) =>
      matchesServerVersion(i, serverState.mc_version, serverState.engine)
    );
    if (match) {
      setHostPlayInstanceId(match.id);
    }
  }, [serverState.active, serverState.starting, serverState.mc_version, serverState.engine, instances]);

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const scanPorts = async () => {
    const ports = await api.coopProbePorts();
    setDetectedPorts(ports);
    if (ports.length > 0) {
      setHostPort(String(ports[0]));
      onNotify(`Найден локальный Minecraft-порт: ${ports[0]}`);
    } else {
      onNotify(
        "Локальный мир/сервер не найден. Нажмите «Открыть для сети» в игре или переключитесь на «Встроенный сервер»."
      );
    }
  };

  const handleStartServerAndHost = async () => {
    const p = Number(hostPort) || 25565;
    const src = selectedServerSourceInstance;
    const engine: GameEngine = src ? src.engine : srvEngine;
    const mcVersion = src ? src.mc_version : engine === "RustHorizon" ? "26.3" : srvMcVersion;
    const loader: ModLoader = src
      ? src.loader
      : engine === "RustHorizon"
        ? "Vanilla"
        : srvLoader;
    setHostBusy(true);
    try {
      const res = await api.serverStartAndHost({
        engine,
        mcVersion,
        loader,
        loaderVersion: src?.loader_version ?? null,
        horizonChannel: src?.horizon_channel ?? (engine === "RustHorizon" ? "nightly" : null),
        roomName,
        worldName,
        port: p,
        memoryMb: 2048,
        onlineMode,
        tryUpnp,
        sourceInstanceId: src?.id ?? null,
        copyMods: Boolean(src && copyMods && loader === "Fabric" && engine === "Java"),
        gamemode: srvGamemode,
        difficulty: srvDifficulty,
        pvp: srvPvp,
        maxPlayers: Number(srvMaxPlayers) || 20,
        viewDistance: Number(srvViewDistance) || 10,
        customCommands,
      });
      onServerChange(res.server);
      onCoopChange(res.coop);
      setShowConsole(true);
      onNotify(
        `Сервер ${mcVersion} запущен! С этого ПК: ${res.server.local_connect_addr} · Для друзей: код SKY1-...`
      );
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setHostBusy(false);
    }
  };

  const handleStopServerAndHost = async () => {
    const res = await api.serverStop();
    onServerChange(res.server);
    onCoopChange(res.coop);
    onNotify("Сервер и P2P-комната остановлены.");
  };

  const handleStartLanHost = async () => {
    const p = Number(hostPort) || 25565;
    setHostBusy(true);
    try {
      const host = await api.coopStartHost(
        p,
        roomName,
        tryUpnp,
        activeInstance?.mc_version ?? null,
        activeInstance?.engine ?? null,
        activeInstance?.loader ?? null
      );
      onCoopChange({ ...coopState, host });
      onNotify("P2P-комната LAN создана! Скопируйте код и отправьте другу.");
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setHostBusy(false);
    }
  };

  const handleStopHost = async () => {
    const st = await api.coopStopHost();
    onCoopChange(st);
  };

  const handleJoin = async (codeOverride?: string) => {
    const code = (codeOverride ?? joinCode).trim();
    if (!code) {
      onNotify("Вставьте код комнаты друга SKY1-...", true);
      return;
    }
    setJoinBusy(true);
    try {
      const join = await api.coopStartJoin(code, Number(joinPort) || 25566);
      onCoopChange({ ...coopState, join });
      if (join.mc_version) {
        const match = instances.find((i) =>
          matchesServerVersion(i, join.mc_version, join.engine)
        );
        if (match) setJoinInstanceId(match.id);
      }
      onNotify(`Туннель подключён! Заходите на ${join.local_connect_addr}`);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setJoinBusy(false);
    }
  };

  const handleJoinAndLaunch = async (roomCode: string) => {
    const code = roomCode.trim();
    if (!code) return;
    setJoinCode(code);
    setJoinBusy(true);
    try {
      const join = await api.coopStartJoin(code, Number(joinPort) || 25566);
      onCoopChange({ ...coopState, join });
      const match = join.mc_version
        ? instances.find((i) => matchesServerVersion(i, join.mc_version, join.engine))
        : undefined;
      const targetInst = match || selectedJoinInstance;
      if (match) setJoinInstanceId(match.id);
      if (join.local_connect_addr && targetInst) {
        onNotify(`Туннель к ${join.host_nick} готов (${join.local_connect_addr}), запускаем ${targetInst.name}...`);
        await onLaunchToServer(join.local_connect_addr, targetInst.id);
      } else {
        onNotify(`Туннель подключён! Заходите на ${join.local_connect_addr}`);
      }
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setJoinBusy(false);
    }
  };

  const handleStopJoin = async () => {
    const st = await api.coopStopJoin();
    onCoopChange(st);
  };

  const handleQuickCreateAndJoin = async (
    targetAddr: string,
    mcVersion: string,
    engineRaw?: string | null,
    loaderRaw?: string | null,
    isHostSide?: boolean
  ) => {
    setQuickCreateBusy(true);
    try {
      const engine: GameEngine = engineRaw === "RustHorizon" ? "RustHorizon" : "Java";
      const loader: ModLoader =
        engine === "RustHorizon"
          ? "Vanilla"
          : loaderRaw === "Fabric"
            ? "Fabric"
            : "Vanilla";
      const newId = await onQuickCreateInstance(mcVersion, engine, loader);
      if (newId) {
        if (isHostSide) setHostPlayInstanceId(newId);
        else setJoinInstanceId(newId);
        await onLaunchToServer(targetAddr, newId);
      }
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setQuickCreateBusy(false);
    }
  };

  const joinTargetMcVer = coopState.join.mc_version || decodedTicket?.mc_version || null;
  const joinTargetEngine = coopState.join.engine || decodedTicket?.engine || null;
  const joinTargetLoader = coopState.join.loader || decodedTicket?.loader || null;
  const hasMatchingJoinProfile = joinTargetMcVer
    ? instances.some((i) => matchesServerVersion(i, joinTargetMcVer, joinTargetEngine))
    : true;
  const hasMatchingHostProfile = serverState.mc_version
    ? instances.some((i) =>
        matchesServerVersion(i, serverState.mc_version, serverState.engine)
      )
    : true;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div
          className="font-mono"
          style={{ fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}
        >
          ВСТРОЕННЫЙ СЕРВЕР + IROH P2P QUIC + UPNP · БЕЗ RADMIN VPN И HAMACHI
        </div>
        <h1
          className="font-display"
          style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}
        >
          Сервер, друзья и совместная игра
        </h1>
      </div>

      {/* Host Server & Join P2P Tunnels */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* HOST SERVER / ROOM */}
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Server size={18} color="var(--accent)" />
              <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
                Открыть сервер (Хост)
              </h2>
            </div>
            {(serverState.active || coopState.host.active) && (
              <span
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  padding: "3px 9px",
                  borderRadius: 999,
                  background: "rgba(var(--accent-rgb), 0.16)",
                  color: "var(--accent)",
                }}
              >
                ОНЛАЙН · {coopState.host.active_peers} подкл.
              </span>
            )}
          </div>

          {/* Mode tabs: Built-in Server vs Existing LAN World */}
          <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
            <button
              type="button"
              className={`studio-btn ${hostMode === "server" ? "studio-btn-jade" : ""}`}
              style={{ flex: 1, padding: "7px 10px", fontSize: 12 }}
              disabled={serverState.active || serverState.starting}
              onClick={() => setHostMode("server")}
            >
              <Server size={13} />
              Встроенный сервер
            </button>
            <button
              type="button"
              className={`studio-btn ${hostMode === "lan" ? "studio-btn-jade" : ""}`}
              style={{ flex: 1, padding: "7px 10px", fontSize: 12 }}
              disabled={serverState.active || serverState.starting}
              onClick={() => setHostMode("lan")}
            >
              <Radio size={13} />
              Мир LAN (порт игры)
            </button>
          </div>

          {hostMode === "server" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
              {!serverState.active && !serverState.starting ? (
                <>
                  <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: 0 }}>
                    Запускает полноценный сервер прямо из лаунчера и открывает его онлайн по P2P.
                    Вы заходите с этого ПК на{" "}
                    <span className="font-mono">127.0.0.1:{hostPort || 25565}</span>, а друзья — по коду{" "}
                    <span className="font-mono">SKY1-...</span>.
                  </p>

                  {/* Preset or manual version */}
                  <div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>
                      Сборка / профиль для сервера
                    </div>
                    <select
                      className="studio-input"
                      value={srvPresetId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSrvPresetId(val);
                        const inst = instances.find((i) => i.id === val);
                        if (inst) {
                          setSrvEngine(inst.engine);
                          setSrvMcVersion(inst.mc_version);
                          setSrvLoader(inst.loader === "Fabric" ? "Fabric" : "Vanilla");
                        }
                      }}
                    >
                      <option value="manual">Выбрать версию Minecraft вручную...</option>
                      {instances.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.name} · {inst.mc_version} (
                          {inst.engine === "RustHorizon" ? "Horizon Rust" : inst.loader})
                        </option>
                      ))}
                    </select>
                  </div>

                  {srvPresetId === "manual" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className={`studio-btn ${srvEngine === "Java" && srvLoader === "Vanilla" ? "studio-btn-cobalt" : ""}`}
                          style={{ flex: 1, padding: "6px 8px", fontSize: 11.5 }}
                          onClick={() => {
                            setSrvEngine("Java");
                            setSrvLoader("Vanilla");
                          }}
                        >
                          Java Vanilla
                        </button>
                        <button
                          type="button"
                          className={`studio-btn ${srvEngine === "Java" && srvLoader === "Fabric" ? "studio-btn-cobalt" : ""}`}
                          style={{ flex: 1, padding: "6px 8px", fontSize: 11.5 }}
                          onClick={() => {
                            setSrvEngine("Java");
                            setSrvLoader("Fabric");
                          }}
                        >
                          Java Fabric
                        </button>
                        <button
                          type="button"
                          className={`studio-btn ${srvEngine === "RustHorizon" ? "studio-btn-cobalt" : ""}`}
                          style={{ flex: 1, padding: "6px 8px", fontSize: 11.5 }}
                          onClick={() => {
                            setSrvEngine("RustHorizon");
                            setSrvMcVersion("26.3");
                            setSrvLoader("Vanilla");
                          }}
                        >
                          Horizon Rust 26.3
                        </button>
                      </div>

                      {srvEngine === "Java" && (
                        <div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>
                            Версия сервера Minecraft
                          </div>
                          <select
                            className="studio-input font-mono"
                            value={srvMcVersion}
                            onChange={(e) => setSrvMcVersion(e.target.value)}
                          >
                            {versionChoices.map((v) => (
                              <option key={v} value={v}>
                                Minecraft {v}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 120px 85px", gap: 8 }}>
                    <input
                      className="studio-input"
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      placeholder="Название сервера"
                    />
                    <input
                      className="studio-input"
                      value={worldName}
                      onChange={(e) => setWorldName(e.target.value)}
                      placeholder="Папка мира"
                      title="Название папки мира"
                    />
                    <input
                      className="studio-input font-mono"
                      value={hostPort}
                      onChange={(e) => setHostPort(e.target.value)}
                      placeholder="25565"
                      title="Порт сервера"
                    />
                  </div>

                  {selectedServerSourceInstance?.engine === "Java" &&
                    selectedServerSourceInstance.loader === "Fabric" && (
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 12,
                          color: "var(--text-secondary)",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={copyMods}
                          onChange={(e) => setCopyMods(e.target.checked)}
                        />
                        Взять серверные моды из сборки «{selectedServerSourceInstance.name}»
                      </label>
                    )}

                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 12,
                      color: "var(--text-secondary)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={tryUpnp}
                      onChange={(e) => setTryUpnp(e.target.checked)}
                    />
                    Также пробросить порт по UPnP (для входа без лаунчера)
                  </label>

                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 12,
                      color: "var(--text-secondary)",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={onlineMode}
                      onChange={(e) => setOnlineMode(e.target.checked)}
                    />
                    Только лицензия Mojang (выкл. = заходят Skyline Cloud и оффлайн-игроки)
                  </label>

                  <button
                    type="button"
                    className="studio-btn"
                    style={{ fontSize: 12, padding: "7px 10px", justifyContent: "space-between" }}
                    onClick={() => setShowSrvSettings((v) => !v)}
                  >
                    <span>Настройки мира и кастомные команды (//wand, /vanish…)</span>
                    <span className="font-mono" style={{ fontSize: 11, color: "var(--accent)" }}>
                      {showSrvSettings ? "Скрыть" : `Команд: ${customCommands.filter((c) => c.enabled).length}`}
                    </span>
                  </button>

                  {showSrvSettings && (
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 12,
                        background: "rgba(5, 8, 14, 0.65)",
                        border: "1px solid rgba(255,255,255,0.08)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                    >
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 70px 70px", gap: 6 }}>
                        <select
                          className="studio-input"
                          style={{ fontSize: 11.5 }}
                          value={srvGamemode}
                          onChange={(e) => setSrvGamemode(e.target.value)}
                          title="Режим игры"
                        >
                          <option value="survival">Выживание</option>
                          <option value="creative">Творческий</option>
                          <option value="adventure">Приключение</option>
                          <option value="spectator">Наблюдатель</option>
                        </select>
                        <select
                          className="studio-input"
                          style={{ fontSize: 11.5 }}
                          value={srvDifficulty}
                          onChange={(e) => setSrvDifficulty(e.target.value)}
                          title="Сложность"
                        >
                          <option value="peaceful">Мирная</option>
                          <option value="easy">Лёгкая</option>
                          <option value="normal">Нормальная</option>
                          <option value="hard">Сложная</option>
                        </select>
                        <input
                          className="studio-input font-mono"
                          style={{ fontSize: 11.5 }}
                          value={srvMaxPlayers}
                          onChange={(e) => setSrvMaxPlayers(e.target.value)}
                          placeholder="20"
                          title="Максимум игроков"
                        />
                        <input
                          className="studio-input font-mono"
                          style={{ fontSize: 11.5 }}
                          value={srvViewDistance}
                          onChange={(e) => setSrvViewDistance(e.target.value)}
                          placeholder="10"
                          title="Прорисовка чанков"
                        />
                      </div>

                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 11.5,
                          color: "var(--text-secondary)",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={srvPvp}
                          onChange={(e) => setSrvPvp(e.target.checked)}
                        />
                        Разрешить PvP между игроками
                      </label>

                      <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                        Кастомные команды в чате (используйте <span className="font-mono">{"{player}"}</span>):
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 130, overflowY: "auto" }}>
                        {customCommands.map((cmd, idx) => (
                          <div
                            key={`${cmd.trigger}-${idx}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              padding: "4px 6px",
                              borderRadius: 8,
                              background: "rgba(255,255,255,0.03)",
                              fontSize: 11.5,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={cmd.enabled}
                              onChange={async (e) => {
                                const next = customCommands.map((c, i) =>
                                  i === idx ? { ...c, enabled: e.target.checked } : c
                                );
                                setCustomCommands(next);
                                await api.serverSetCustomCommands(next).catch(() => {});
                              }}
                            />
                            <span className="font-mono" style={{ color: "var(--accent)", minWidth: 68 }}>
                              {cmd.trigger}
                            </span>
                            <span
                              className="font-mono"
                              style={{
                                flex: 1,
                                color: "var(--text-secondary)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                              title={cmd.action}
                            >
                              {cmd.action === "__TOGGLE_VANISH__" ? "Вкл/выкл невидимость" : cmd.action}
                            </span>
                            <button
                              type="button"
                              className="studio-btn studio-btn-danger"
                              style={{ padding: "2px 6px", fontSize: 10 }}
                              onClick={async () => {
                                const next = customCommands.filter((_, i) => i !== idx);
                                setCustomCommands(next);
                                await api.serverSetCustomCommands(next).catch(() => {});
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "95px 1fr auto", gap: 6 }}>
                        <input
                          className="studio-input font-mono"
                          style={{ fontSize: 11 }}
                          value={newCmdTrigger}
                          onChange={(e) => setNewCmdTrigger(e.target.value)}
                          placeholder="/kit"
                        />
                        <input
                          className="studio-input font-mono"
                          style={{ fontSize: 11 }}
                          value={newCmdAction}
                          onChange={(e) => setNewCmdAction(e.target.value)}
                          placeholder="give {player} diamond_sword 1"
                        />
                        <button
                          type="button"
                          className="studio-btn studio-btn-cobalt"
                          style={{ padding: "5px 10px", fontSize: 11 }}
                          onClick={async () => {
                            const t = newCmdTrigger.trim();
                            const a = newCmdAction.trim();
                            if (!t || !a) return;
                            const next = [
                              ...customCommands,
                              { trigger: t.startsWith("/") ? t : `/${t}`, action: a, enabled: true },
                            ];
                            setCustomCommands(next);
                            setNewCmdTrigger("");
                            setNewCmdAction("");
                            await api.serverSetCustomCommands(next).catch(() => {});
                          }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}

                  <MagneticButton
                    className="studio-btn studio-btn-jade"
                    disabled={hostBusy}
                    onClick={handleStartServerAndHost}
                  >
                    <Wifi size={15} />
                    {hostBusy
                      ? "Запускаем сервер и P2P-туннель..."
                      : `Запустить сервер (${srvPresetId === "manual" ? (srvEngine === "RustHorizon" ? "Horizon 26.3" : `${srvMcVersion} ${srvLoader}`) : selectedServerSourceInstance?.mc_version})`}
                  </MagneticButton>
                </>
              ) : (
                <>
                  {/* Running Server Status + Self-Join Picker + Console */}
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 14,
                      background: "rgba(5, 8, 14, 0.72)",
                      border: "1px solid rgba(var(--accent-rgb), 0.35)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#F8FAFC" }}>
                        {serverState.engine === "RustHorizon" ? "Horizon Rust" : "Java"}{" "}
                        {serverState.mc_version} ({serverState.loader})
                      </div>
                      <button
                        type="button"
                        className="studio-btn"
                        style={{ padding: "4px 8px", fontSize: 11 }}
                        onClick={() => setShowConsole((v) => !v)}
                      >
                        <Terminal size={12} />
                        {showConsole ? "Скрыть логи" : "Логи"}
                      </button>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <div className="font-mono selectable" style={{ fontSize: 13.5, fontWeight: 700, color: "#86EFAC" }}>
                        {serverState.local_connect_addr || `127.0.0.1:${serverState.port}`}
                      </div>
                      <button
                        type="button"
                        className="studio-btn"
                        style={{ padding: "5px 10px", fontSize: 11.5 }}
                        onClick={() =>
                          copyText(
                            serverState.local_connect_addr || `127.0.0.1:${serverState.port}`,
                            "host_local"
                          )
                        }
                      >
                        {copiedKey === "host_local" ? <Check size={12} /> : <Copy size={12} />}
                        {copiedKey === "host_local" ? "Скопировано!" : "IP для себя"}
                      </button>
                    </div>

                    {/* Pick which version/profile to enter YOUR server from THIS PC */}
                    <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 8 }}>
                      <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>
                        Зайти на этот сервер со своего ПК (выберите сборку/версию):
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <select
                          className="studio-input"
                          style={{ flex: 1, fontSize: 12 }}
                          value={selectedHostPlayInstance?.id || ""}
                          onChange={(e) => setHostPlayInstanceId(e.target.value)}
                        >
                          {instances.map((inst) => {
                            const ok = matchesServerVersion(
                              inst,
                              serverState.mc_version,
                              serverState.engine
                            );
                            return (
                              <option key={inst.id} value={inst.id}>
                                {ok ? "✓ " : ""}
                                {inst.name} ({inst.mc_version} ·{" "}
                                {inst.engine === "RustHorizon" ? "Rust" : inst.loader})
                              </option>
                            );
                          })}
                        </select>
                        <MagneticButton
                          className="studio-btn studio-btn-jade"
                          style={{ padding: "8px 12px", flexShrink: 0 }}
                          disabled={!selectedHostPlayInstance || isLaunching || serverState.starting}
                          onClick={() =>
                            onLaunchToServer(
                              serverState.local_connect_addr || `127.0.0.1:${serverState.port}`,
                              selectedHostPlayInstance?.id
                            )
                          }
                        >
                          <Play size={13} fill="currentColor" />
                          Зайти
                        </MagneticButton>
                      </div>
                      {!hasMatchingHostProfile && serverState.mc_version && (
                        <button
                          type="button"
                          className="studio-btn"
                          style={{ marginTop: 6, width: "100%", fontSize: 11.5, padding: "6px 10px" }}
                          disabled={quickCreateBusy || isLaunching}
                          onClick={() =>
                            handleQuickCreateAndJoin(
                              serverState.local_connect_addr || `127.0.0.1:${serverState.port}`,
                              serverState.mc_version,
                              serverState.engine,
                              serverState.loader,
                              true
                            )
                          }
                        >
                          <Plus size={13} />
                          {quickCreateBusy
                            ? "Создаём профиль..."
                            : `Создать профиль ${serverState.mc_version} и сразу зайти`}
                        </button>
                      )}
                    </div>

                    {coopState.host.active && coopState.host.room_code && (
                      <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 8 }}>
                        <div className="font-mono" style={{ fontSize: 10.5, color: "var(--accent)" }}>
                          КОД КОМНАТЫ ДЛЯ ДРУЗЕЙ ОНЛАЙН (SKYLINE P2P)
                        </div>
                        <div style={{ display: "flex", gap: 8, marginTop: 4, alignItems: "center" }}>
                          <input
                            readOnly
                            className="studio-input font-mono selectable"
                            style={{ fontSize: 11 }}
                            value={coopState.host.room_code}
                          />
                          <button
                            className="studio-btn studio-btn-jade"
                            style={{ padding: "9px 12px", flexShrink: 0 }}
                            onClick={() => copyText(coopState.host.room_code ?? "", "room")}
                          >
                            {copiedKey === "room" ? <Check size={14} /> : <Copy size={14} />}
                          </button>
                        </div>
                        {coopState.host.upnp_addr && (
                          <div className="font-mono selectable" style={{ fontSize: 11, color: "#7DD3FC", marginTop: 6 }}>
                            Прямой UPnP адрес: {coopState.host.upnp_addr}
                          </div>
                        )}
                        {coopState.host.upnp_note && (
                          <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 3 }}>
                            {coopState.host.upnp_note}
                          </div>
                        )}
                      </div>
                    )}

                    {showConsole && (
                      <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 8 }}>
                        <div
                          className="font-mono"
                          style={{
                            maxHeight: 115,
                            overflowY: "auto",
                            background: "rgba(0,0,0,0.45)",
                            padding: 8,
                            borderRadius: 8,
                            fontSize: 10.5,
                            color: "#CBD5E1",
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                          }}
                        >
                          {(serverState.logs || []).slice(-24).map((l, i) => (
                            <div key={i} style={{ wordBreak: "break-word" }}>
                              {l}
                            </div>
                          ))}
                        </div>
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!serverCmd.trim()) return;
                            try {
                              const next = await api.serverSendCommand(serverCmd);
                              onServerChange(next);
                              setServerCmd("");
                            } catch (err) {
                              onNotify(String(err), true);
                            }
                          }}
                          style={{ display: "flex", gap: 6, marginTop: 6 }}
                        >
                          <input
                            className="studio-input font-mono"
                            style={{ fontSize: 11.5 }}
                            value={serverCmd}
                            onChange={(e) => setServerCmd(e.target.value)}
                            placeholder="Команда консоли (напр. op Ник)"
                          />
                          <button type="submit" className="studio-btn" style={{ padding: "6px 10px" }}>
                            <Send size={13} />
                          </button>
                        </form>
                      </div>
                    )}
                  </div>

                  <button className="studio-btn studio-btn-danger" onClick={handleStopServerAndHost}>
                    <Square size={14} />
                    Остановить сервер и закрыть комнату
                  </button>
                </>
              )}
            </div>
          ) : (
            /* Existing LAN World P2P Tunnel Mode */
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
              <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: 0 }}>
                Сначала нажмите «Открыть для сети» внутри одиночного мира Minecraft, затем нажмите поиск
                порта и откройте P2P-туннель.
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 130px", gap: 8 }}>
                <input
                  className="studio-input"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Название комнаты"
                />
                <div style={{ display: "flex", gap: 4 }}>
                  <input
                    className="studio-input font-mono"
                    value={hostPort}
                    onChange={(e) => setHostPort(e.target.value)}
                    placeholder="25565"
                  />
                  <button
                    className="studio-btn"
                    style={{ padding: "8px 10px" }}
                    title="Найти открытый LAN порт Minecraft"
                    onClick={scanPorts}
                  >
                    <Search size={14} />
                  </button>
                </div>
              </div>

              {detectedPorts.length > 0 && (
                <div className="font-mono" style={{ fontSize: 11, color: "var(--accent)" }}>
                  Активные локальные порты: {detectedPorts.join(", ")}
                </div>
              )}

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12.5,
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={tryUpnp}
                  onChange={(e) => setTryUpnp(e.target.checked)}
                />
                Также пробросить порт по UPnP (для ванильного входа без лаунчера)
              </label>

              {!coopState.host.active ? (
                <MagneticButton
                  className="studio-btn studio-btn-jade"
                  disabled={hostBusy}
                  onClick={handleStartLanHost}
                >
                  <Wifi size={15} />
                  {hostBusy ? "Поднимаем P2P-узел..." : "Открыть LAN-комнату без VPN"}
                </MagneticButton>
              ) : (
                <button className="studio-btn studio-btn-danger" onClick={handleStopHost}>
                  <Square size={14} />
                  Закрыть комнату
                </button>
              )}

              {coopState.host.active && coopState.host.room_code && (
                <div
                  style={{
                    marginTop: 4,
                    padding: 12,
                    borderRadius: 14,
                    background: "rgba(5, 8, 14, 0.72)",
                    border: "1px solid rgba(var(--accent-rgb), 0.35)",
                  }}
                >
                  <div className="font-mono" style={{ fontSize: 10.5, color: "var(--accent)" }}>
                    КОД КОМНАТЫ ДЛЯ ДРУГА (SKYLINE P2P)
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "center" }}>
                    <input
                      readOnly
                      className="studio-input font-mono selectable"
                      style={{ fontSize: 11 }}
                      value={coopState.host.room_code}
                    />
                    <button
                      className="studio-btn studio-btn-jade"
                      style={{ padding: "9px 12px", flexShrink: 0 }}
                      onClick={() => copyText(coopState.host.room_code ?? "", "room")}
                    >
                      {copiedKey === "room" ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </SpotlightCard>

        {/* JOIN FRIEND / SERVER */}
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <PlugZap size={18} color="#38BDF8" />
              <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
                Подключиться к другу
              </h2>
            </div>
            {coopState.join.active && (
              <span
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  padding: "3px 9px",
                  borderRadius: 999,
                  background: "rgba(56, 189, 248, 0.16)",
                  color: "#7DD3FC",
                }}
              >
                ТУННЕЛЬ ГОТОВ
              </span>
            )}
          </div>

          <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 8 }}>
            Вставьте код комнаты <span className="font-mono">SKY1-...</span> от друга и выберите
            версию игры, на которой хотите зайти.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
            <textarea
              className="studio-input font-mono"
              rows={2}
              style={{ fontSize: 11.5, resize: "none" }}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Вставьте код комнаты SKY1-..."
            />

            {decodedTicket && !coopState.join.active && (
              <div
                style={{
                  padding: "8px 11px",
                  borderRadius: 11,
                  background: "rgba(56, 189, 248, 0.08)",
                  border: "1px solid rgba(56, 189, 248, 0.25)",
                  fontSize: 12,
                  color: "#E0F2FE",
                }}
              >
                Комната «{decodedTicket.room_name}» · хост{" "}
                <span className="font-mono">{decodedTicket.host_nick}</span>
                {decodedTicket.mc_version && (
                  <span>
                    {" "}
                    · версия:{" "}
                    <strong>
                      {decodedTicket.engine === "RustHorizon" ? "Horizon Rust" : "Java"}{" "}
                      {decodedTicket.mc_version} ({decodedTicket.loader || "Vanilla"})
                    </strong>
                  </span>
                )}
              </div>
            )}

            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <div style={{ width: 120 }}>
                <input
                  className="studio-input font-mono"
                  value={joinPort}
                  onChange={(e) => setJoinPort(e.target.value)}
                  placeholder="25566"
                  title="Локальный порт прокси"
                />
              </div>
              {!coopState.join.active ? (
                <MagneticButton
                  className="studio-btn studio-btn-cobalt"
                  style={{ flex: 1 }}
                  disabled={joinBusy}
                  onClick={() => handleJoin()}
                >
                  <PlugZap size={15} />
                  {joinBusy ? "Подключение P2P..." : "Подключиться по коду"}
                </MagneticButton>
              ) : (
                <button className="studio-btn studio-btn-danger" style={{ flex: 1 }} onClick={handleStopJoin}>
                  Отключить туннель
                </button>
              )}
            </div>
          </div>

          {coopState.join.active && coopState.join.local_connect_addr && (
            <div
              style={{
                marginTop: 14,
                padding: 12,
                borderRadius: 14,
                background: "rgba(5, 8, 14, 0.72)",
                border: "1px solid rgba(56, 189, 248, 0.35)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600, color: "#F8FAFC" }}>
                {coopState.join.room_name} · хост {coopState.join.host_nick}
              </div>
              {joinTargetMcVer && (
                <div className="font-mono" style={{ fontSize: 11, color: "#93C5FD" }}>
                  Версия комнаты: {joinTargetEngine === "RustHorizon" ? "Horizon Rust" : "Java"}{" "}
                  {joinTargetMcVer} ({joinTargetLoader || "Vanilla"})
                </div>
              )}
              <div
                className="font-mono selectable"
                style={{ fontSize: 15, fontWeight: 700, color: "#7DD3FC" }}
              >
                {coopState.join.local_connect_addr}
              </div>

              <div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>
                  На какой сборке / версии зайти:
                </div>
                <select
                  className="studio-input"
                  style={{ fontSize: 12 }}
                  value={selectedJoinInstance?.id || ""}
                  onChange={(e) => setJoinInstanceId(e.target.value)}
                >
                  {instances.map((inst) => {
                    const ok = matchesServerVersion(inst, joinTargetMcVer, joinTargetEngine);
                    return (
                      <option key={inst.id} value={inst.id}>
                        {ok ? "✓ " : ""}
                        {inst.name} ({inst.mc_version} ·{" "}
                        {inst.engine === "RustHorizon" ? "Horizon Rust" : inst.loader})
                      </option>
                    );
                  })}
                </select>
              </div>

              {!hasMatchingJoinProfile && joinTargetMcVer && (
                <button
                  type="button"
                  className="studio-btn studio-btn-cobalt"
                  style={{ fontSize: 12, padding: "7px 10px" }}
                  disabled={quickCreateBusy || isLaunching}
                  onClick={() =>
                    handleQuickCreateAndJoin(
                      coopState.join.local_connect_addr ?? "",
                      joinTargetMcVer,
                      joinTargetEngine,
                      joinTargetLoader,
                      false
                    )
                  }
                >
                  <Plus size={13} />
                  {quickCreateBusy
                    ? "Создаём профиль..."
                    : `Создать профиль ${joinTargetMcVer} и зайти`}
                </button>
              )}

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="studio-btn"
                  style={{ padding: "8px 12px" }}
                  onClick={() => copyText(coopState.join.local_connect_addr ?? "", "addr")}
                >
                  {copiedKey === "addr" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedKey === "addr" ? "Скопировано!" : "Копировать IP"}
                </button>
                <MagneticButton
                  className="studio-btn studio-btn-jade"
                  style={{ flex: 1 }}
                  disabled={!selectedJoinInstance || isLaunching}
                  onClick={() =>
                    onLaunchToServer(
                      coopState.join.local_connect_addr ?? "",
                      selectedJoinInstance?.id
                    )
                  }
                >
                  <Play size={14} fill="currentColor" />
                  Запустить {selectedJoinInstance?.name || "игру"} и зайти
                </MagneticButton>
              </div>
            </div>
          )}
        </SpotlightCard>
      </div>

      {/* Cloud Friends & Friend Requests (Supabase DB) */}
      <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 14,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Users size={18} color="var(--accent)" />
            <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
              Друзья ({cloudFriends.friends.length})
            </h2>
            {!cloudFriends.requires_cloud_auth && cloudFriends.incoming.length > 0 && (
              <span
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  padding: "3px 9px",
                  borderRadius: 999,
                  background: "rgba(var(--accent-rgb), 0.18)",
                  color: "var(--accent)",
                }}
              >
                Входящие заявки: {cloudFriends.incoming.length}
              </span>
            )}
            {cloudFriends.cloud_username && (
              <span
                className="font-mono"
                style={{ fontSize: 11, color: "var(--text-secondary)" }}
              >
                • Профиль БД: {cloudFriends.cloud_username}
              </span>
            )}
          </div>

          {!cloudFriends.requires_cloud_auth && (
            <button
              className="studio-btn"
              style={{ padding: "6px 12px", fontSize: 12 }}
              disabled={refreshBusy}
              onClick={async () => {
                setRefreshBusy(true);
                try {
                  await onRefreshFriends();
                } finally {
                  setRefreshBusy(false);
                }
              }}
            >
              <RefreshCw size={13} className={refreshBusy ? "spin" : ""} />
              Обновить
            </button>
          )}
        </div>

        {cloudFriends.requires_cloud_auth ? (
          <div
            style={{
              padding: 16,
              borderRadius: 16,
              background: "rgba(var(--accent-rgb), 0.06)",
              border: "1px solid rgba(var(--accent-rgb), 0.25)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Cloud size={20} color="var(--accent)" />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14, color: "#F8FAFC" }}>
                  Требуется аккаунт Skyline Cloud для добавления друзей
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                  Перед отправкой запроса лаунчер проверяет наличие ника в удалённой базе данных
                  Supabase и отправляет другу заявку на подтверждение.
                </div>
              </div>
            </div>
            <MagneticButton className="studio-btn studio-btn-jade" onClick={onGoAccounts}>
              <Cloud size={14} />
              Войти / Регистрация
            </MagneticButton>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* Search & Send Friend Request Form */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setRequestError(null);
                const nick = friendNick.trim();
                if (!nick) {
                  setRequestError("Введите никнейм игрока из базы данных.");
                  return;
                }
                setSendBusy(true);
                try {
                  await onSendFriendRequest(nick, friendNote, friendRoom || null);
                  setFriendNick("");
                  setFriendNote("");
                  setFriendRoom("");
                  setLookupState(null);
                } catch (err) {
                  const msg = String(err);
                  setRequestError(msg);
                  onNotify(msg, true);
                } finally {
                  setSendBusy(false);
                }
              }}
              style={{ display: "flex", flexDirection: "column", gap: 10 }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "175px 1fr 180px auto auto",
                  gap: 8,
                }}
              >
                <input
                  className="studio-input"
                  value={friendNick}
                  onChange={(e) => {
                    setFriendNick(e.target.value);
                    setRequestError(null);
                    if (lookupState && e.target.value.trim() !== lookupState.checkedNick) {
                      setLookupState(null);
                    }
                  }}
                  placeholder="Ник игрока в БД"
                />
                <input
                  className="studio-input"
                  value={friendNote}
                  onChange={(e) => setFriendNote(e.target.value)}
                  placeholder="Заметка (сервер / сборка)"
                />
                <input
                  className="studio-input font-mono"
                  value={friendRoom}
                  onChange={(e) => setFriendRoom(e.target.value)}
                  placeholder="Код SKY1-... (опц.)"
                />
                <button
                  type="button"
                  className="studio-btn"
                  disabled={lookupBusy || !friendNick.trim()}
                  onClick={async () => {
                    const nick = friendNick.trim();
                    if (!nick) return;
                    setRequestError(null);
                    setLookupBusy(true);
                    try {
                      const prof = await onLookupPlayer(nick);
                      setLookupState({ checkedNick: nick, profile: prof });
                    } catch (err) {
                      setRequestError(String(err));
                    } finally {
                      setLookupBusy(false);
                    }
                  }}
                  title="Проверить наличие ника в базе данных"
                >
                  <Search size={14} />
                  {lookupBusy ? "Поиск..." : "Проверить"}
                </button>
                <MagneticButton
                  type="submit"
                  className="studio-btn studio-btn-jade"
                  disabled={sendBusy}
                >
                  <UserPlus size={14} />
                  {sendBusy ? "Отправка..." : "Отправить запрос"}
                </MagneticButton>
              </div>

              {lookupState && (
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 12,
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    fontSize: 12.5,
                    background: lookupState.profile
                      ? "rgba(var(--accent-rgb), 0.1)"
                      : "rgba(244, 63, 94, 0.1)",
                    border: lookupState.profile
                      ? "1px solid rgba(var(--accent-rgb), 0.3)"
                      : "1px solid rgba(244, 63, 94, 0.3)",
                    color: lookupState.profile ? "#D9F99D" : "#FDA4AF",
                  }}
                >
                  {lookupState.profile ? (
                    <>
                      <PixelAvatar
                        username={lookupState.profile.username}
                        kind="SkylineCloud"
                        size={28}
                        avatarSrc={lookupState.profile.avatar_url}
                      />
                      <span>
                        Игрок <strong>{lookupState.profile.username}</strong> найден в базе данных —
                        можно отправить заявку в друзья.
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle size={15} />
                      <span>
                        Игрок <strong>{lookupState.checkedNick}</strong> не найден в базе данных
                        Skyline Cloud.
                      </span>
                    </>
                  )}
                </div>
              )}

              {requestError && (
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: 12,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12.5,
                    background: "rgba(244, 63, 94, 0.12)",
                    border: "1px solid rgba(244, 63, 94, 0.35)",
                    color: "#FDA4AF",
                  }}
                >
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>{requestError}</span>
                </div>
              )}
            </form>

            {/* Incoming Requests */}
            {cloudFriends.incoming.length > 0 && (
              <div>
                <div
                  className="font-mono"
                  style={{
                    fontSize: 10.5,
                    letterSpacing: "0.1em",
                    color: "var(--accent)",
                    marginBottom: 8,
                  }}
                >
                  ВХОДЯЩИЕ ЗАЯВКИ ({cloudFriends.incoming.length})
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
                    gap: 10,
                  }}
                >
                  {cloudFriends.incoming.map((req) => (
                    <div
                      key={req.friendship_id}
                      style={{
                        padding: "11px 14px",
                        borderRadius: 14,
                        background: "rgba(var(--accent-rgb), 0.08)",
                        border: "1px solid rgba(var(--accent-rgb), 0.35)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <PixelAvatar
                          username={req.username}
                          kind="SkylineCloud"
                          size={38}
                          avatarSrc={req.avatar_url}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: "#F8FAFC" }}>
                            {req.username}
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: "var(--text-secondary)",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {req.note || "Хочет добавить вас в друзья"}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          className="studio-btn studio-btn-jade"
                          style={{ padding: "6px 10px", fontSize: 12 }}
                          disabled={actionBusyId === req.friendship_id}
                          onClick={async () => {
                            setActionBusyId(req.friendship_id);
                            try {
                              await onRespondFriendRequest(req.friendship_id, true);
                            } catch (e) {
                              onNotify(String(e), true);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                        >
                          <Check size={13} />
                          Принять
                        </button>
                        <button
                          className="studio-btn studio-btn-danger"
                          style={{ padding: "6px 9px" }}
                          disabled={actionBusyId === req.friendship_id}
                          onClick={async () => {
                            setActionBusyId(req.friendship_id);
                            try {
                              await onRespondFriendRequest(req.friendship_id, false);
                            } catch (e) {
                              onNotify(String(e), true);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          title="Отклонить"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Outgoing Requests */}
            {cloudFriends.outgoing.length > 0 && (
              <div>
                <div
                  className="font-mono"
                  style={{
                    fontSize: 10.5,
                    letterSpacing: "0.1em",
                    color: "var(--text-muted)",
                    marginBottom: 8,
                  }}
                >
                  ОТПРАВЛЕННЫЕ ЗАЯВКИ ({cloudFriends.outgoing.length})
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))",
                    gap: 10,
                  }}
                >
                  {cloudFriends.outgoing.map((req) => (
                    <div
                      key={req.friendship_id}
                      style={{
                        padding: "11px 14px",
                        borderRadius: 14,
                        background: "rgba(5, 8, 14, 0.52)",
                        border: "1px solid rgba(255,255,255,0.08)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <PixelAvatar
                          username={req.username}
                          kind="SkylineCloud"
                          size={36}
                          avatarSrc={req.avatar_url}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: "#F8FAFC" }}>
                            {req.username}
                          </div>
                          <div
                            className="font-mono"
                            style={{
                              fontSize: 10.5,
                              color: "#FBBF24",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            <Clock size={11} /> Ожидает подтверждения
                          </div>
                        </div>
                      </div>
                      <button
                        className="studio-btn"
                        style={{ padding: "5px 10px", fontSize: 11.5 }}
                        disabled={actionBusyId === req.friendship_id}
                        onClick={async () => {
                          setActionBusyId(req.friendship_id);
                          try {
                            await onRemoveFriend(req.friendship_id);
                          } catch (e) {
                            onNotify(String(e), true);
                          } finally {
                            setActionBusyId(null);
                          }
                        }}
                      >
                        Отменить
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Accepted Friends Roster */}
            <div>
              <div
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  letterSpacing: "0.1em",
                  color: "var(--text-muted)",
                  marginBottom: 8,
                }}
              >
                ПОДТВЕРЖДЁННЫЕ ДРУЗЬЯ ({cloudFriends.friends.length})
              </div>
              {cloudFriends.friends.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: "6px 2px" }}>
                  Пока нет подтверждённых друзей. Введите ник игрока из базы Skyline Cloud выше и
                  отправьте заявку в друзья.
                </div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
                    gap: 10,
                  }}
                >
                  {[...cloudFriends.friends]
                    .sort(
                      (a, b) =>
                        Number(favoriteFriendIds.includes(b.user_id)) -
                        Number(favoriteFriendIds.includes(a.user_id))
                    )
                    .map((f) => {
                      const fav = favoriteFriendIds.includes(f.user_id);
                      return (
                        <div
                          key={f.friendship_id}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({
                              x: Math.min(e.clientX, window.innerWidth - 250),
                              y: Math.min(e.clientY, window.innerHeight - 210),
                              friend: f,
                            });
                          }}
                          title="ПКМ — меню подключения к серверу друга"
                          style={{
                            padding: "12px 14px",
                            borderRadius: 14,
                            background: "rgba(5, 8, 14, 0.55)",
                            border: fav
                              ? "1px solid rgba(251, 191, 36, 0.4)"
                              : "1px solid rgba(255,255,255,0.08)",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 10,
                            cursor: "context-menu",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                            <PixelAvatar
                              username={f.username}
                              kind="SkylineCloud"
                              size={40}
                              avatarSrc={f.avatar_url}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: 14, color: "#F8FAFC" }}>
                                {f.username}
                              </div>
                              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                                {f.note || "Друг Skyline Cloud"}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 5 }}>
                            {f.room_code && (
                              <button
                                className="studio-btn studio-btn-cobalt"
                                style={{ padding: "6px 10px", fontSize: 11.5 }}
                                onClick={() => {
                                  setJoinCode(f.room_code || "");
                                  handleJoin(f.room_code || "");
                                }}
                              >
                                Войти
                              </button>
                            )}
                            <button
                              className="studio-btn"
                              style={{ padding: "6px 8px" }}
                              onClick={() => onToggleFavorite(f.user_id)}
                              title="Избранный друг"
                            >
                              <Star
                                size={13}
                                color={fav ? "#FBBF24" : "#94A3B8"}
                                fill={fav ? "#FBBF24" : "none"}
                              />
                            </button>
                            <button
                              className="studio-btn studio-btn-danger"
                              style={{ padding: "6px 8px" }}
                              disabled={actionBusyId === f.friendship_id}
                              onClick={async () => {
                                setActionBusyId(f.friendship_id);
                                try {
                                  await onRemoveFriend(f.friendship_id);
                                } catch (e) {
                                  onNotify(String(e), true);
                                } finally {
                                  setActionBusyId(null);
                                }
                              }}
                              title="Удалить из друзей"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )}
      </SpotlightCard>

      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            left: contextMenu.x,
            top: contextMenu.y,
            zIndex: 9999,
            minWidth: 235,
            padding: 6,
            borderRadius: 14,
            background: "rgba(12, 16, 26, 0.96)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "0 18px 40px rgba(0, 0, 0, 0.55)",
            backdropFilter: "blur(16px)",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div
            style={{
              padding: "6px 10px 7px",
              borderBottom: "1px solid rgba(255,255,255,0.08)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span style={{ fontWeight: 700, fontSize: 12.5, color: "#F8FAFC" }}>
              {contextMenu.friend.username}
            </span>
            <span
              className="font-mono"
              style={{
                fontSize: 10,
                padding: "2px 7px",
                borderRadius: 999,
                background: contextMenu.friend.room_code
                  ? "rgba(34, 197, 94, 0.16)"
                  : "rgba(148, 163, 184, 0.12)",
                color: contextMenu.friend.room_code ? "#86EFAC" : "#94A3B8",
              }}
            >
              {contextMenu.friend.room_code ? "СЕРВЕР ОНЛАЙН" : "ОФФЛАЙН"}
            </span>
          </div>

          {contextMenu.friend.room_code ? (
            <>
              <button
                type="button"
                className="studio-btn studio-btn-jade"
                style={{ justifyContent: "flex-start", padding: "8px 10px", fontSize: 12 }}
                disabled={joinBusy || isLaunching}
                onClick={() => {
                  const code = contextMenu.friend.room_code || "";
                  setContextMenu(null);
                  handleJoinAndLaunch(code);
                }}
              >
                <Play size={13} fill="currentColor" />
                Подключиться и зайти в игру
              </button>
              <button
                type="button"
                className="studio-btn"
                style={{ justifyContent: "flex-start", padding: "7px 10px", fontSize: 12 }}
                disabled={joinBusy}
                onClick={() => {
                  const code = contextMenu.friend.room_code || "";
                  setContextMenu(null);
                  setJoinCode(code);
                  handleJoin(code);
                }}
              >
                <PlugZap size={13} color="#38BDF8" />
                Только поднять туннель
              </button>
            </>
          ) : (
            <div
              style={{
                padding: "7px 10px",
                fontSize: 11.5,
                color: "var(--text-muted)",
              }}
            >
              У друга сейчас нет открытого сервера
            </div>
          )}

          <div style={{ height: 1, background: "rgba(255,255,255,0.08)", margin: "2px 0" }} />

          <button
            type="button"
            className="studio-btn"
            style={{ justifyContent: "flex-start", padding: "7px 10px", fontSize: 12 }}
            onClick={() => {
              const uid = contextMenu.friend.user_id;
              setContextMenu(null);
              onToggleFavorite(uid);
            }}
          >
            <Star size={13} color="#FBBF24" />
            {favoriteFriendIds.includes(contextMenu.friend.user_id)
              ? "Убрать из избранного"
              : "В избранное"}
          </button>

          <button
            type="button"
            className="studio-btn studio-btn-danger"
            style={{ justifyContent: "flex-start", padding: "7px 10px", fontSize: 12 }}
            onClick={async () => {
              const fid = contextMenu.friend.friendship_id;
              setContextMenu(null);
              setActionBusyId(fid);
              try {
                await onRemoveFriend(fid);
              } catch (e) {
                onNotify(String(e), true);
              } finally {
                setActionBusyId(null);
              }
            }}
          >
            <Trash2 size={13} />
            Удалить из друзей
          </button>
        </div>
      )}
    </div>
  );
}
