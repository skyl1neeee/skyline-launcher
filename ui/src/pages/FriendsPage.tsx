import { useEffect, useState } from "react";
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
} from "lucide-react";
import { api } from "../api";
import type {
  CloudFriendsStateDto,
  CloudLookupProfile,
  CoopStateDto,
  Instance,
} from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { PixelAvatar } from "../components/PixelAvatar";

interface FriendsPageProps {
  cloudFriends: CloudFriendsStateDto;
  favoriteFriendIds: string[];
  coopState: CoopStateDto;
  activeInstance: Instance | null;
  isLaunching: boolean;
  onCoopChange: (state: CoopStateDto) => void;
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
  onLaunchToServer: (addr: string) => Promise<void>;
  onGoAccounts: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function FriendsPage({
  cloudFriends,
  favoriteFriendIds,
  coopState,
  activeInstance,
  isLaunching,
  onCoopChange,
  onRefreshFriends,
  onLookupPlayer,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onToggleFavorite,
  onLaunchToServer,
  onGoAccounts,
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
  const [sendBusy, setSendBusy] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [lookupState, setLookupState] = useState<{
    checkedNick: string;
    profile: CloudLookupProfile | null;
  } | null>(null);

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
    </div>
  );
}
