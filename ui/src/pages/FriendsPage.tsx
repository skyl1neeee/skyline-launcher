import { useEffect, useState } from "react";
import {
  Users,
  Wifi,
  Copy,
  Check,
  Play,
  Plus,
  Star,
  Trash2,
  PlugZap,
  Radio,
  Search,
  Square,
} from "lucide-react";
import { api } from "../api";
import type { CoopStateDto, FriendEntry, Instance } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";

interface FriendsPageProps {
  friends: FriendEntry[];
  coopState: CoopStateDto;
  activeInstance: Instance | null;
  isLaunching: boolean;
  onCoopChange: (state: CoopStateDto) => void;
  onAddFriend: (nick: string, note: string, roomCode?: string | null) => Promise<void>;
  onRemoveFriend: (id: string) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  onLaunchToServer: (addr: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function FriendsPage({
  friends,
  coopState,
  activeInstance,
  isLaunching,
  onCoopChange,
  onAddFriend,
  onRemoveFriend,
  onToggleFavorite,
  onLaunchToServer,
  onNotify,
}: FriendsPageProps) {
  const [hostPort, setHostPort] = useState("25565");
  const [roomName, setRoomName] = useState("Наш мир Skyline");
  const [tryUpnp, setTryUpnp] = useState(true);
  const [joinCode, setJoinCode] = useState("");
  const [joinPort, setJoinPort] = useState("25566");
  const [detectedPorts, setDetectedPorts] = useState<number[]>([]);
  const [hostBusy, setHostBusy] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [friendNick, setFriendNick] = useState("");
  const [friendNote, setFriendNote] = useState("");
  const [friendRoom, setFriendRoom] = useState("");

  useEffect(() => {
    const t = setInterval(() => {
      api.coopGetState().then(onCoopChange).catch(() => {});
    }, 3500);
    return () => clearInterval(t);
  }, [onCoopChange]);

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
      onNotify("Локальный мир/сервер пока не открыт. Нажмите «Открыть для сети» в игре.");
    }
  };

  const handleStartHost = async () => {
    const p = Number(hostPort) || 25565;
    setHostBusy(true);
    try {
      const host = await api.coopStartHost(p, roomName, tryUpnp);
      onCoopChange({ ...coopState, host });
      onNotify("P2P-комната Skyline создана! Скопируйте код комнаты и отправьте другу.");
    } catch (e) {
      onNotify(String(e));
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
      onNotify("Вставьте код комнаты друга SKY1-...");
      return;
    }
    setJoinBusy(true);
    try {
      const join = await api.coopStartJoin(code, Number(joinPort) || 25566);
      onCoopChange({ ...coopState, join });
      onNotify(`Туннель подключён! Заходите на ${join.local_connect_addr}`);
    } catch (e) {
      onNotify(String(e));
    } finally {
      setJoinBusy(false);
    }
  };

  const handleStopJoin = async () => {
    const st = await api.coopStopJoin();
    onCoopChange(st);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div
          className="font-mono"
          style={{ fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}
        >
          IROH P2P QUIC + UPNP · БЕЗ RADMIN VPN И HAMACHI
        </div>
        <h1
          className="font-display"
          style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}
        >
          Друзья и совместная игра
        </h1>
      </div>

      {/* Host & Join P2P Tunnels */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* HOST ROOM */}
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Radio size={18} color="var(--accent)" />
              <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
                Создать комнату (Хост)
              </h2>
            </div>
            {coopState.host.active && (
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

          <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 8 }}>
            Откройте мир для сети (LAN) в Minecraft или локальный сервер и запустите P2P-туннель.
            Друзья подключатся напрямую по коду комнаты без Radmin VPN и Hamachi.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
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
                  title="Найти порт Minecraft"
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
                onClick={handleStartHost}
              >
                <Wifi size={15} />
                {hostBusy ? "Поднимаем P2P-узел..." : "Открыть комнату без VPN"}
              </MagneticButton>
            ) : (
              <button className="studio-btn studio-btn-danger" onClick={handleStopHost}>
                <Square size={14} />
                Закрыть комнату
              </button>
            )}
          </div>

          {coopState.host.active && coopState.host.room_code && (
            <div
              style={{
                marginTop: 14,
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
              {coopState.host.upnp_addr && (
                <div
                  className="font-mono selectable"
                  style={{ fontSize: 11, color: "#7DD3FC", marginTop: 8 }}
                >
                  Прямой UPnP адрес: {coopState.host.upnp_addr}
                </div>
              )}
              {coopState.host.upnp_note && (
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 4 }}>
                  {coopState.host.upnp_note}
                </div>
              )}
            </div>
          )}
        </SpotlightCard>

        {/* JOIN FRIEND */}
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
            Вставьте код комнаты <span className="font-mono">SKY1-...</span> от друга. Лаунчер
            поднимет локальный адрес для входа в сетевую игру (Java или Horizon Rust).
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
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <div style={{ width: 140 }}>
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
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600, color: "#F8FAFC" }}>
                {coopState.join.room_name} · хост {coopState.join.host_nick}
              </div>
              <div
                className="font-mono selectable"
                style={{ fontSize: 15, fontWeight: 700, color: "#7DD3FC", marginTop: 4 }}
              >
                {coopState.join.local_connect_addr}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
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
                  disabled={!activeInstance || isLaunching}
                  onClick={() => onLaunchToServer(coopState.join.local_connect_addr ?? "")}
                >
                  <Play size={14} fill="currentColor" />
                  Запустить {activeInstance?.mc_version || "игру"} и зайти
                </MagneticButton>
              </div>
            </div>
          )}
        </SpotlightCard>
      </div>

      {/* Saved Friends Roster */}
      <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <Users size={18} color="var(--accent)" />
          <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
            Список друзей ({friends.length})
          </h2>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onAddFriend(friendNick, friendNote, friendRoom || null);
            setFriendNick("");
            setFriendNote("");
            setFriendRoom("");
          }}
          style={{
            display: "grid",
            gridTemplateColumns: "180px 1fr 220px auto",
            gap: 8,
            marginBottom: 14,
          }}
        >
          <input
            className="studio-input"
            value={friendNick}
            onChange={(e) => setFriendNick(e.target.value)}
            placeholder="Ник друга"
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
            placeholder="Код комнаты SKY1-... (опц.)"
          />
          <MagneticButton type="submit" className="studio-btn studio-btn-jade">
            <Plus size={14} />
            Добавить
          </MagneticButton>
        </form>

        {friends.length === 0 ? (
          <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: "8px 2px" }}>
            Добавьте друзей по нику, чтобы быстро сохранять их коды комнат и заходить в один клик.
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))", gap: 10 }}>
            {[...friends]
              .sort((a, b) => Number(b.favorite) - Number(a.favorite))
              .map((f) => (
                <div
                  key={f.id}
                  style={{
                    padding: "12px 14px",
                    borderRadius: 14,
                    background: "rgba(5, 8, 14, 0.55)",
                    border: f.favorite
                      ? "1px solid rgba(251, 191, 36, 0.4)"
                      : "1px solid rgba(255,255,255,0.08)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: "#F8FAFC" }}>
                      {f.nickname}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      {f.note || "Друг Skyline"}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 5 }}>
                    {f.last_room_code && (
                      <button
                        className="studio-btn studio-btn-cobalt"
                        style={{ padding: "6px 10px", fontSize: 11.5 }}
                        onClick={() => {
                          setJoinCode(f.last_room_code || "");
                          handleJoin(f.last_room_code || "");
                        }}
                      >
                        Войти
                      </button>
                    )}
                    <button
                      className="studio-btn"
                      style={{ padding: "6px 8px" }}
                      onClick={() => onToggleFavorite(f.id)}
                      title="Избранный друг"
                    >
                      <Star
                        size={13}
                        color={f.favorite ? "#FBBF24" : "#94A3B8"}
                        fill={f.favorite ? "#FBBF24" : "none"}
                      />
                    </button>
                    <button
                      className="studio-btn studio-btn-danger"
                      style={{ padding: "6px 8px" }}
                      onClick={() => onRemoveFriend(f.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </SpotlightCard>
    </div>
  );
}
