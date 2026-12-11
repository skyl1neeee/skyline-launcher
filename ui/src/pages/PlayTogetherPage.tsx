import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Gamepad2,
  Play,
  PlugZap,
  Plus,
  Radio,
  Send,
  Server,
  Square,
  Terminal,
  Wifi,
} from "lucide-react";
import { api } from "../api";
import type {
  CoopPreparedInstanceDto,
  CoopStateDto,
  CoopSyncManifest,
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

interface PlayTogetherPageProps {
  coopState: CoopStateDto;
  serverState: LocalServerStatus;
  instances: Instance[];
  mcVersions: McVersionEntry[];
  activeInstance: Instance | null;
  isLaunching: boolean;
  initialJoinTarget?: string | null;
  onCoopChange: (state: CoopStateDto) => void;
  onServerChange: (state: LocalServerStatus) => void;
  onLaunchToServer: (addr: string, instanceId?: string) => Promise<void>;
  onPrepareHostInstance: (
    roomCode: string,
    manifest?: CoopSyncManifest | null
  ) => Promise<CoopPreparedInstanceDto>;
  onQuickCreateInstance: (
    mcVersion: string,
    engine: GameEngine,
    loader: ModLoader
  ) => Promise<string | null>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const POPULAR_VERSIONS = [
  "1.21.4",
  "1.21.1",
  "1.20.4",
  "1.20.1",
  "1.19.4",
  "1.16.5",
  "1.12.2",
  "26.3",
];

function extractTicketCandidate(raw: string): string {
  let decoded = raw;
  try {
    if (/%[0-9A-Fa-f]{2}/.test(raw)) {
      decoded = decodeURIComponent(raw);
    }
  } catch {
    decoded = raw;
  }
  const compact = decoded.replace(/[\s\u200B-\u200D\uFEFF]+/g, "");
  const match = compact.match(/(?:SKY1|SKY)-[A-Za-z0-9\-_=+/]+/i);
  if (!match) return "";
  const val = match[0];
  if (/^sky1-/i.test(val)) return "SKY1-" + val.slice(5);
  return "SKY-" + val.slice(4);
}

export function PlayTogetherPage({
  coopState,
  serverState,
  instances,
  mcVersions,
  activeInstance,
  isLaunching,
  initialJoinTarget,
  onCoopChange,
  onServerChange,
  onLaunchToServer,
  onPrepareHostInstance,
  onQuickCreateInstance,
  onNotify,
}: PlayTogetherPageProps) {
  // Hosting state
  const [hostMode, setHostMode] = useState<"server" | "lan">("server");
  const [hostPort, setHostPort] = useState("25565");
  const [roomName, setRoomName] = useState("Наш мир Skyline");
  const [worldName, setWorldName] = useState("SkylineWorld");
  const [tryUpnp, setTryUpnp] = useState(true);
  const [onlineMode, setOnlineMode] = useState(false);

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
  const [copyMods, setCopyMods] = useState(true);
  const [srvGamemode, setSrvGamemode] = useState("survival");
  const [srvDifficulty, setSrvDifficulty] = useState("normal");
  const [srvPvp, setSrvPvp] = useState(true);
  const [srvMaxPlayers, setSrvMaxPlayers] = useState("20");
  const [showSrvSettings, setShowSrvSettings] = useState(false);
  const [showConsole, setShowConsole] = useState(false);
  const [serverCmd, setServerCmd] = useState("");
  const [customCommands, setCustomCommands] = useState<CustomServerCommand[]>([]);
  const [detectedPorts, setDetectedPorts] = useState<number[]>([]);
  const [hostBusy, setHostBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Join by IP / Link state
  const [joinTarget, setJoinTarget] = useState(initialJoinTarget || "");
  const [decodedTicket, setDecodedTicket] = useState<CoopTicket | null>(null);
  const [hostManifest, setHostManifest] = useState<CoopSyncManifest | null>(null);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [autoSyncHostPack, setAutoSyncHostPack] = useState(true);
  const [joinInstanceId, setJoinInstanceId] = useState<string>(
    activeInstance?.id || instances[0]?.id || ""
  );
  const [joinBusy, setJoinBusy] = useState(false);
  const [quickCreateBusy, setQuickCreateBusy] = useState(false);

  useEffect(() => {
    if (initialJoinTarget && initialJoinTarget.trim()) {
      setJoinTarget(initialJoinTarget.trim());
    }
  }, [initialJoinTarget]);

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

  const selectedJoinInstance = useMemo(
    () =>
      instances.find((i) => i.id === joinInstanceId) ||
      activeInstance ||
      instances[0] ||
      null,
    [instances, joinInstanceId, activeInstance]
  );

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
      serverState.starting ||
      serverState.active ||
      coopState.host.active ||
      coopState.join.active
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

  useEffect(() => {
    const candidate = extractTicketCandidate(joinTarget);
    if (!candidate) {
      setDecodedTicket(null);
      setHostManifest(null);
      setManifestLoading(false);
      return;
    }
    let alive = true;
    api
      .coopDecodeTicket(candidate)
      .then((t) => {
        if (!alive) return;
        setDecodedTicket(t);
        const matchInst = instances.find(
          (i) =>
            (!t.mc_version || i.mc_version === t.mc_version) &&
            (!t.engine || i.engine === t.engine)
        );
        if (matchInst) {
          setJoinInstanceId(matchInst.id);
        }
        if (t.pack_sync_ready) {
          setManifestLoading(true);
          api
            .coopFetchHostManifest(candidate)
            .then((m) => {
              if (alive) setHostManifest(m);
            })
            .catch(() => {
              if (alive) setHostManifest(null);
            })
            .finally(() => {
              if (alive) setManifestLoading(false);
            });
        } else {
          setHostManifest(null);
          setManifestLoading(false);
        }
      })
      .catch(() => {
        if (alive) {
          setDecodedTicket(null);
          setHostManifest(null);
          setManifestLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [joinTarget, instances]);

  const copyText = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onNotify(`${label} скопирован!`);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify("Не удалось скопировать", true);
    }
  };

  const handleStartServerAndHost = async () => {
    const port = Number(hostPort) || 25565;
    if (port < 1024 || port > 65535) {
      onNotify("Укажите порт от 1024 до 65535", true);
      return;
    }
    setHostBusy(true);
    try {
      const effectiveEngine =
        selectedServerSourceInstance?.engine || srvEngine;
      const effectiveVersion =
        selectedServerSourceInstance?.mc_version || srvMcVersion;
      const effectiveLoader: ModLoader =
        selectedServerSourceInstance?.loader === "Fabric"
          ? "Fabric"
          : effectiveEngine === "RustHorizon"
          ? "Vanilla"
          : srvLoader;

      const res = await api.serverStartAndHost({
        engine: effectiveEngine,
        mcVersion: effectiveVersion,
        loader: effectiveLoader,
        loaderVersion: selectedServerSourceInstance?.loader_version ?? null,
        horizonChannel: selectedServerSourceInstance?.horizon_channel ?? null,
        roomName: roomName.trim() || "Сервер Skyline",
        worldName: worldName.trim() || "SkylineWorld",
        port,
        memoryMb: 2048,
        onlineMode,
        tryUpnp,
        sourceInstanceId: selectedServerSourceInstance?.id ?? null,
        copyMods,
        gamemode: srvGamemode,
        difficulty: srvDifficulty,
        pvp: srvPvp,
        maxPlayers: Math.max(2, Number(srvMaxPlayers) || 20),
        viewDistance: 10,
        customCommands,
      });
      onServerChange(res.server);
      onCoopChange(res.coop);
      onNotify("Сервер запущен! Статус обновлён на «Хостит игру», друзья получили уведомление.");
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setHostBusy(false);
    }
  };

  const handleStartLanHost = async () => {
    const port = Number(hostPort) || 25565;
    setHostBusy(true);
    try {
      const host = await api.coopStartHost(
        port,
        roomName.trim() || "Наш мир Skyline",
        tryUpnp,
        activeInstance?.mc_version ?? null,
        activeInstance?.engine ?? null,
        activeInstance?.loader ?? null,
        activeInstance?.id ?? null
      );
      onCoopChange({ ...coopState, host });
      onNotify("Хостинг мира запущен! Статус «Хостит игру» отправлен друзьям.");
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setHostBusy(false);
    }
  };

  const handleStopHosting = async () => {
    setHostBusy(true);
    try {
      const res = await api.serverStop();
      onServerChange(res.server);
      onCoopChange(res.coop);
      onNotify("Сервер остановлен.");
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setHostBusy(false);
    }
  };

  const handleJoinByLinkOrIp = async () => {
    const raw = joinTarget.trim();
    if (!raw) {
      onNotify("Вставьте ссылку/код комнаты или прямой IP сервера", true);
      return;
    }

    setJoinBusy(true);
    try {
      const ticketCode = extractTicketCandidate(raw);
      if (ticketCode) {
        let targetInstId = selectedJoinInstance?.id;
        if (autoSyncHostPack || !targetInstId) {
          onNotify("Синхронизация сборки, модов и ресурс-паков хоста...");
          const prep = await onPrepareHostInstance(ticketCode, hostManifest);
          targetInstId = prep.instance_id;
          setJoinInstanceId(prep.instance_id);
          if (prep.synced_files > 0) {
            onNotify(`Синхронизировано файлов с хостом: ${prep.synced_files}`);
          }
        }
        if (!targetInstId) {
          onNotify("Сначала создайте хотя бы одну сборку Minecraft во вкладке «Сборки»", true);
          return;
        }
        const j = await api.coopStartJoin(ticketCode, 25566);
        onCoopChange({ ...coopState, join: j });
        onNotify(`Подключено к комнате ${j.host_nick}! Запуск игры...`);
        await onLaunchToServer(
          j.local_connect_addr || "127.0.0.1:25566",
          targetInstId
        );
      } else {
        const instId = selectedJoinInstance?.id;
        if (!instId) {
          onNotify("Сначала создайте хотя бы одну сборку Minecraft во вкладке «Сборки»", true);
          return;
        }
        const cleanAddr = raw
          .replace(/^minecraft:\/\//i, "")
          .replace(/^https?:\/\//i, "")
          .split("/")[0]
          .trim();
        if (!cleanAddr) {
          onNotify("Некорректный адрес сервера", true);
          return;
        }
        onNotify(`Подключение к ${cleanAddr}...`);
        await onLaunchToServer(cleanAddr, instId);
      }
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setJoinBusy(false);
    }
  };

  const handleSendCmd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverCmd.trim()) return;
    try {
      const st = await api.serverSendCommand(serverCmd.trim());
      onServerChange(st);
      setServerCmd("");
    } catch (err) {
      onNotify(String(err), true);
    }
  };

  const hostingActive = serverState.active || coopState.host.active;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div className="page-kicker">МУЛЬТИПЛЕЕР И СОВМЕСТНАЯ ИГРА</div>
          <h1 className="page-title">Играть вместе</h1>
        </div>

        <span
          className="font-mono"
          style={{
            fontSize: 11,
            padding: "5px 11px",
            borderRadius: 999,
            background: hostingActive
              ? "rgba(52, 211, 153, 0.14)"
              : "rgba(255,255,255,0.05)",
            border: hostingActive
              ? "1px solid rgba(52, 211, 153, 0.34)"
              : "1px solid rgba(255,255,255,0.08)",
            color: hostingActive ? "#34D399" : "var(--text-secondary)",
          }}
        >
          {hostingActive ? "● ВЫ ХОСТИТЕ ИГРУ" : "ГОТОВ К ИГРЕ"}
        </span>
      </div>

      {/* 2-Column Multiplayer Layout */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
          gap: 16,
          alignItems: "start",
        }}
      >
        {/* LEFT CARD: CREATE & HOST OWN SERVER */}
        <SpotlightCard
          style={{
            padding: 20,
            borderColor: hostingActive
              ? "rgba(52, 211, 153, 0.42)"
              : undefined,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <Server size={18} color="var(--accent)" />
              <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
                Создать свой сервер
              </h2>
            </div>

            {!hostingActive && (
              <div className="studio-tabs-pill">
                <button
                  type="button"
                  onClick={() => setHostMode("server")}
                  className={`studio-tab-item ${hostMode === "server" ? "active" : ""}`}
                  style={{ padding: "5px 10px", fontSize: 11.5 }}
                >
                  Выделенный
                </button>
                <button
                  type="button"
                  onClick={() => setHostMode("lan")}
                  className={`studio-tab-item ${hostMode === "lan" ? "active" : ""}`}
                  style={{ padding: "5px 10px", fontSize: 11.5 }}
                >
                  LAN-мир
                </button>
              </div>
            )}
          </div>

          {!hostingActive ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <div style={fieldLabel}>Название комнаты / сервера</div>
                <input
                  className="studio-input"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Наш мир Skyline"
                />
              </div>

              {hostMode === "server" ? (
                <>
                  <div>
                    <div style={fieldLabel}>Версия / Сборка сервера</div>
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
                      {instances.map((inst) => (
                        <option key={inst.id} value={inst.id} style={{ background: "#0B0E17" }}>
                          Из сборки: {inst.name} ({inst.mc_version} ·{" "}
                          {inst.engine === "RustHorizon" ? "Horizon Rust" : inst.loader})
                        </option>
                      ))}
                      <option value="manual" style={{ background: "#0B0E17" }}>
                        Выбрать версию вручную...
                      </option>
                    </select>
                  </div>

                  {srvPresetId === "manual" && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      <div>
                        <div style={fieldLabel}>Движок</div>
                        <select
                          className="studio-input"
                          value={srvEngine}
                          onChange={(e) => setSrvEngine(e.target.value as GameEngine)}
                        >
                          <option value="Java" style={{ background: "#0B0E17" }}>
                            Java Edition
                          </option>
                          <option value="RustHorizon" style={{ background: "#0B0E17" }}>
                            Horizon Rust (26.3)
                          </option>
                        </select>
                      </div>
                      <div>
                        <div style={fieldLabel}>Версия</div>
                        <select
                          className="studio-input"
                          value={srvMcVersion}
                          onChange={(e) => setSrvMcVersion(e.target.value)}
                        >
                          {versionChoices.map((v) => (
                            <option key={v} value={v} style={{ background: "#0B0E17" }}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 10 }}>
                    <div>
                      <div style={fieldLabel}>Папка мира</div>
                      <input
                        className="studio-input"
                        value={worldName}
                        onChange={(e) => setWorldName(e.target.value)}
                      />
                    </div>
                    <div>
                      <div style={fieldLabel}>Порт</div>
                      <input
                        className="studio-input font-mono"
                        value={hostPort}
                        onChange={(e) => setHostPort(e.target.value)}
                      />
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                    <label style={checkStyle}>
                      <input
                        type="checkbox"
                        checked={copyMods}
                        onChange={(e) => setCopyMods(e.target.checked)}
                      />
                      Копировать моды сборки
                    </label>
                    <label style={checkStyle}>
                      <input
                        type="checkbox"
                        checked={tryUpnp}
                        onChange={(e) => setTryUpnp(e.target.checked)}
                      />
                      Автопроброс UPnP (минимум пинга)
                    </label>
                    <button
                      type="button"
                      className="studio-btn"
                      style={{ padding: "5px 10px", fontSize: 11.5 }}
                      onClick={() => setShowSrvSettings((v) => !v)}
                    >
                      {showSrvSettings ? "Скрыть доп. настройки" : "Настройки мира..."}
                    </button>
                  </div>

                  {showSrvSettings && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        background: "rgba(255,255,255,0.03)",
                        border: "1px solid rgba(255,255,255,0.07)",
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 10,
                      }}
                    >
                      <div>
                        <div style={fieldLabel}>Режим игры</div>
                        <select
                          className="studio-input"
                          value={srvGamemode}
                          onChange={(e) => setSrvGamemode(e.target.value)}
                        >
                          <option value="survival">Выживание</option>
                          <option value="creative">Творческий</option>
                          <option value="adventure">Приключение</option>
                        </select>
                      </div>
                      <div>
                        <div style={fieldLabel}>Сложность</div>
                        <select
                          className="studio-input"
                          value={srvDifficulty}
                          onChange={(e) => setSrvDifficulty(e.target.value)}
                        >
                          <option value="peaceful">Мирная</option>
                          <option value="easy">Лёгкая</option>
                          <option value="normal">Нормальная</option>
                          <option value="hard">Сложная</option>
                        </select>
                      </div>
                      <div>
                        <div style={fieldLabel}>Макс. игроков</div>
                        <input
                          className="studio-input font-mono"
                          value={srvMaxPlayers}
                          onChange={(e) => setSrvMaxPlayers(e.target.value)}
                        />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 6 }}>
                        <label style={checkStyle}>
                          <input
                            type="checkbox"
                            checked={srvPvp}
                            onChange={(e) => setSrvPvp(e.target.checked)}
                          />
                          PvP между игроками
                        </label>
                        <label style={checkStyle}>
                          <input
                            type="checkbox"
                            checked={onlineMode}
                            onChange={(e) => setOnlineMode(e.target.checked)}
                          />
                          Только лицензия (online-mode)
                        </label>
                      </div>
                    </div>
                  )}

                  <MagneticButton
                    className="studio-btn studio-btn-jade"
                    disabled={hostBusy || serverState.starting}
                    style={{ width: "100%", padding: "11px 16px", fontSize: 13.5 }}
                    onClick={handleStartServerAndHost}
                  >
                    <Radio size={15} />
                    {hostBusy || serverState.starting
                      ? "Запуск сервера и туннеля..."
                      : "Запустить сервер и уведомить друзей"}
                  </MagneticButton>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                    Запустите одиночный мир, откройте его для сети (ESC → Открыть для сети) и
                    укажите порт ниже. Друзья увидят статус «Хостит игру» и смогут зайти без VPN.
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                    <div style={{ flex: 1 }}>
                      <div style={fieldLabel}>Локальный порт</div>
                      <input
                        className="studio-input font-mono"
                        value={hostPort}
                        onChange={(e) => setHostPort(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      className="studio-btn"
                      onClick={async () => {
                        const ports = await api.coopProbePorts();
                        setDetectedPorts(ports);
                        if (ports.length > 0) setHostPort(String(ports[0]));
                        else onNotify("Открытые LAN-порты пока не обнаружены");
                      }}
                    >
                      <Wifi size={14} /> Найти порт
                    </button>
                  </div>
                  {detectedPorts.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {detectedPorts.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className="studio-btn"
                          style={{ padding: "4px 9px", fontSize: 11.5 }}
                          onClick={() => setHostPort(String(p))}
                        >
                          Порт {p}
                        </button>
                      ))}
                    </div>
                  )}
                  <MagneticButton
                    className="studio-btn studio-btn-jade"
                    disabled={hostBusy}
                    style={{ width: "100%", padding: "11px 16px", fontSize: 13.5 }}
                    onClick={handleStartLanHost}
                  >
                    <Radio size={15} />
                    {hostBusy ? "Создание комнаты..." : "Начать хостить мир"}
                  </MagneticButton>
                </>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div
                style={{
                  padding: 13,
                  borderRadius: 12,
                  background: "rgba(52, 211, 153, 0.08)",
                  border: "1px solid rgba(52, 211, 153, 0.28)",
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 14, color: "#34D399" }}>
                  Сервер запущен · Друзьям отправлено уведомление
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
                  {coopState.host.status_text} · Подключено друзей: {coopState.host.active_peers}
                </div>
              </div>

              {coopState.host.room_code && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {coopState.host.instance_name && (
                    <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      Сборка для друзей:{" "}
                      <strong style={{ color: "#F1F5F9" }}>
                        {coopState.host.instance_name}
                      </strong>{" "}
                      · Модов: {coopState.host.mods_count ?? 0} · Ресурс-паков:{" "}
                      {coopState.host.packs_count ?? 0}
                    </div>
                  )}
                  <div style={fieldLabel}>Ссылка-приглашение (SKY1-код или skyline://)</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      readOnly
                      className="studio-input font-mono selectable"
                      style={{ fontSize: 11.5 }}
                      value={coopState.host.room_code}
                    />
                    <button
                      type="button"
                      className="studio-btn"
                      onClick={() =>
                        copyText("room", coopState.host.room_code || "", "Код комнаты")
                      }
                      title="Скопировать код SKY1-..."
                    >
                      {copiedKey === "room" ? <Check size={14} /> : <Copy size={14} />}
                      Код
                    </button>
                    <button
                      type="button"
                      className="studio-btn"
                      onClick={() =>
                        copyText(
                          "link",
                          `skyline://join/${coopState.host.room_code || ""}`,
                          "Ссылка skyline://"
                        )
                      }
                      title="Скопировать прямую ссылку skyline://join/..."
                    >
                      {copiedKey === "link" ? <Check size={14} /> : <Copy size={14} />}
                      Ссылка
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <MagneticButton
                  className="studio-btn studio-btn-jade"
                  disabled={isLaunching}
                  style={{ flex: 1 }}
                  onClick={() =>
                    onLaunchToServer(
                      `127.0.0.1:${serverState.active ? serverState.port : coopState.host.local_port}`
                    )
                  }
                >
                  <Play size={14} fill="currentColor" />
                  Зайти на свой сервер
                </MagneticButton>

                {serverState.active && (
                  <button
                    type="button"
                    className="studio-btn"
                    onClick={() => setShowConsole((v) => !v)}
                  >
                    <Terminal size={14} />
                    Консоль
                  </button>
                )}

                <button
                  type="button"
                  className="studio-btn studio-btn-danger"
                  disabled={hostBusy}
                  onClick={handleStopHosting}
                >
                  <Square size={14} />
                  Остановить
                </button>
              </div>

              {showConsole && serverState.active && (
                <div
                  style={{
                    borderRadius: 12,
                    background: "rgba(5, 7, 11, 0.88)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    padding: 10,
                  }}
                >
                  <div
                    className="font-mono selectable"
                    style={{
                      maxHeight: 170,
                      overflowY: "auto",
                      fontSize: 11,
                      lineHeight: 1.45,
                      color: "#CBD5E1",
                      marginBottom: 8,
                    }}
                  >
                    {serverState.logs.slice(-60).map((l, idx) => (
                      <div key={idx}>{l}</div>
                    ))}
                  </div>
                  <form onSubmit={handleSendCmd} style={{ display: "flex", gap: 6 }}>
                    <input
                      className="studio-input font-mono"
                      style={{ fontSize: 12, padding: "6px 10px" }}
                      value={serverCmd}
                      onChange={(e) => setServerCmd(e.target.value)}
                      placeholder="Команда сервера (say, op, gamemode...)"
                    />
                    <button type="submit" className="studio-btn studio-btn-jade" style={{ padding: "6px 10px" }}>
                      <Send size={13} />
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}
        </SpotlightCard>

        {/* RIGHT CARD: JOIN BY DIRECT IP OR LINK */}
        <SpotlightCard style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 14 }}>
            <PlugZap size={18} color="var(--accent)" />
            <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
              Присоединиться к серверу
            </h2>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div style={fieldLabel}>Прямой IP-адрес, домен или ссылка SKY-...</div>
              <input
                className="studio-input font-mono"
                value={joinTarget}
                onChange={(e) => setJoinTarget(e.target.value)}
                placeholder="Например: play.server.ru:25565 или SKY-..."
              />
            </div>

            {decodedTicket && (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: 11,
                  background: "rgba(var(--accent-rgb), 0.08)",
                  border: "1px solid rgba(var(--accent-rgb), 0.25)",
                  fontSize: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ fontWeight: 700, color: "#F1F5F9" }}>
                  Комната друга {decodedTicket.host_nick}: «{decodedTicket.room_name}»
                </div>
                <div style={{ color: "var(--text-secondary)" }}>
                  Сборка: {hostManifest?.instance_name || decodedTicket.instance_name || "По умолчанию"} ·
                  Версия: {hostManifest?.mc_version || decodedTicket.mc_version || "любая"} · Движок:{" "}
                  {(hostManifest?.engine || decodedTicket.engine) === "RustHorizon"
                    ? "Horizon Rust"
                    : hostManifest?.loader || decodedTicket.loader || "Java"}
                </div>
                {manifestLoading ? (
                  <div style={{ color: "var(--accent)", fontSize: 11.5 }}>
                    Загружаем список модов и ресурс-паков хоста...
                  </div>
                ) : hostManifest ? (
                  <div style={{ color: "var(--text-secondary)", fontSize: 11.5 }}>
                    Модов: {hostManifest.files.filter((f) => f.kind === "mod").length} · Ресурс-паков:{" "}
                    {hostManifest.files.filter((f) => f.kind === "resourcepack").length} · Шейдеров:{" "}
                    {hostManifest.files.filter((f) => f.kind === "shaderpack").length}
                    {hostManifest.files.length > 0 && (
                      <div style={{ marginTop: 3, color: "#CBD5E1" }}>
                        Файлы:{" "}
                        {hostManifest.files
                          .slice(0, 5)
                          .map((f) => f.file_name)
                          .join(", ")}
                        {hostManifest.files.length > 5
                          ? ` + ещё ${hostManifest.files.length - 5}`
                          : ""}
                      </div>
                    )}
                  </div>
                ) : (
                  (decodedTicket.mods_count !== undefined || decodedTicket.packs_count !== undefined) && (
                    <div style={{ color: "var(--text-secondary)", fontSize: 11.5 }}>
                      Модов: {decodedTicket.mods_count ?? 0} · Ресурс-паков: {decodedTicket.packs_count ?? 0}
                    </div>
                  )
                )}
                <label style={checkStyle}>
                  <input
                    type="checkbox"
                    checked={autoSyncHostPack}
                    onChange={(e) => setAutoSyncHostPack(e.target.checked)}
                  />
                  Автоматически установить сборку хоста (включая моды и ресурс-паки)
                </label>
              </div>
            )}

            <div>
              <div style={fieldLabel}>Сборка Minecraft для входа</div>
              <div style={{ display: "flex", gap: 8 }}>
                <select
                  className="studio-input"
                  style={{ flex: 1 }}
                  value={selectedJoinInstance?.id || ""}
                  onChange={(e) => setJoinInstanceId(e.target.value)}
                >
                  {instances.map((inst) => (
                    <option key={inst.id} value={inst.id} style={{ background: "#0B0E17" }}>
                      {inst.name} ({inst.mc_version} ·{" "}
                      {inst.engine === "RustHorizon" ? "Rust" : inst.loader})
                    </option>
                  ))}
                </select>

                {decodedTicket?.mc_version &&
                  !instances.some(
                    (i) =>
                      i.mc_version === decodedTicket.mc_version &&
                      (decodedTicket.engine !== "RustHorizon" || i.engine === "RustHorizon")
                  ) && (
                    <button
                      type="button"
                      className="studio-btn"
                      disabled={quickCreateBusy}
                      onClick={async () => {
                        setQuickCreateBusy(true);
                        try {
                          const newId = await onQuickCreateInstance(
                            decodedTicket.mc_version || "1.21.4",
                            decodedTicket.engine === "RustHorizon" ? "RustHorizon" : "Java",
                            (decodedTicket.loader as ModLoader) || "Vanilla"
                          );
                          if (newId) setJoinInstanceId(newId);
                        } finally {
                          setQuickCreateBusy(false);
                        }
                      }}
                    >
                      <Plus size={14} />
                      Создать {decodedTicket.mc_version}
                    </button>
                  )}
              </div>
            </div>

            <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Поддерживаются прямые адреса серверов (<code>ip:port</code>, домены) и приглашения
              Skyline (<code>SKY-...</code>). При входе по коду друга лаунчер сам поднимет
              минимально-пинговый туннель.
            </div>

            <MagneticButton
              className="studio-btn studio-btn-jade"
              disabled={joinBusy || isLaunching || !joinTarget.trim()}
              style={{ width: "100%", padding: "11px 16px", fontSize: 13.5 }}
              onClick={handleJoinByLinkOrIp}
            >
              <Gamepad2 size={16} />
              {joinBusy || isLaunching ? "Подключение..." : "Присоединиться"}
            </MagneticButton>
          </div>
        </SpotlightCard>
      </div>
    </div>
  );
}

const fieldLabel: React.CSSProperties = {
  fontSize: 12,
  color: "var(--text-secondary)",
  marginBottom: 6,
};

const checkStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  fontSize: 12,
  color: "var(--text-secondary)",
  cursor: "pointer",
};
