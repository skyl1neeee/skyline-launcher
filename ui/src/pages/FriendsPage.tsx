import { useState } from "react";
import {
  Check,
  Clock,
  Cloud,
  Play,
  RefreshCw,
  Search,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type {
  CloudFriendItem,
  CloudFriendsStateDto,
  CloudLookupProfile,
} from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { PixelAvatar } from "../components/PixelAvatar";

interface FriendsPageProps {
  cloudFriends: CloudFriendsStateDto;
  favoriteFriendIds: string[];
  joiningBusy: boolean;
  onRefreshFriends: () => Promise<void>;
  onSearchPlayers: (query: string) => Promise<CloudLookupProfile[]>;
  onSendFriendRequest: (nick: string) => Promise<void>;
  onRespondFriendRequest: (friendshipId: string, accept: boolean) => Promise<void>;
  onRemoveFriend: (friendshipId: string) => Promise<void>;
  onToggleFavorite: (userId: string) => Promise<void>;
  onJoinFriendHost: (friend: CloudFriendItem) => Promise<void>;
  onGoAccounts: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function FriendsPage({
  cloudFriends,
  favoriteFriendIds,
  joiningBusy,
  onRefreshFriends,
  onSearchPlayers,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onToggleFavorite,
  onJoinFriendHost,
  onGoAccounts,
  onNotify,
}: FriendsPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<CloudLookupProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [sendingNick, setSendingNick] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [refreshBusy, setRefreshBusy] = useState(false);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    try {
      const list = await onSearchPlayers(q);
      setSearchResults(list);
      setHasSearched(true);
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setSearching(false);
    }
  };

  const handleAddFriend = async (username: string) => {
    setSendingNick(username);
    try {
      await onSendFriendRequest(username);
      setSearchResults((prev) => prev.filter((p) => p.username !== username));
    } catch (err) {
      onNotify(String(err), true);
    } finally {
      setSendingNick(null);
    }
  };

  const existingUserIds = new Set([
    ...cloudFriends.friends.map((f) => f.user_id),
    ...cloudFriends.incoming.map((f) => f.user_id),
    ...cloudFriends.outgoing.map((f) => f.user_id),
  ]);

  const sortedFriends = [...cloudFriends.friends].sort((a, b) => {
    const aHost = a.status === "hosting" && a.room_code ? 1 : 0;
    const bHost = b.status === "hosting" && b.room_code ? 1 : 0;
    if (aHost !== bHost) return bHost - aHost;
    const aFav = favoriteFriendIds.includes(a.user_id) ? 1 : 0;
    const bFav = favoriteFriendIds.includes(b.user_id) ? 1 : 0;
    if (aFav !== bFav) return bFav - aFav;
    return a.username.localeCompare(b.username);
  });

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
          <div className="page-kicker">СОЦИАЛЬНЫЙ ПРОФИЛЬ</div>
          <h1 className="page-title">Друзья</h1>
        </div>

        {!cloudFriends.requires_cloud_auth && (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              className="font-mono"
              style={{
                fontSize: 11.5,
                padding: "5px 11px",
                borderRadius: 999,
                background: "rgba(var(--accent-rgb), 0.12)",
                border: "1px solid rgba(var(--accent-rgb), 0.28)",
                color: "var(--accent)",
              }}
            >
              @{cloudFriends.cloud_username}
            </span>
            <button
              type="button"
              className="studio-btn"
              disabled={refreshBusy}
              style={{ padding: "7px 12px", fontSize: 12 }}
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
          </div>
        )}
      </div>

      {cloudFriends.requires_cloud_auth ? (
        <SpotlightCard
          style={{
            padding: 26,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: "rgba(var(--accent-rgb), 0.12)",
                border: "1px solid rgba(var(--accent-rgb), 0.26)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--accent)",
              }}
            >
              <Cloud size={20} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, color: "#F1F5F9" }}>
                Подключите профиль к базе данных
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 }}>
                Войдите через Ely.by, Microsoft, оффлайн (задав уникальный тег) или Skyline Cloud
                во вкладке «Аккаунты», чтобы находить друзей, видеть статус хоста и играть вместе.
              </div>
            </div>
          </div>

          <MagneticButton className="studio-btn studio-btn-jade" onClick={onGoAccounts}>
            <Users size={15} />
            Перейти в Аккаунты
          </MagneticButton>
        </SpotlightCard>
      ) : (
        <>
          {/* Search Players by Tag in Database */}
          <SpotlightCard style={{ padding: 18 }}>
            <div
              className="font-mono"
              style={{
                fontSize: 10.5,
                letterSpacing: "0.12em",
                color: "var(--text-muted)",
                marginBottom: 10,
              }}
            >
              ПОИСК ИГРОКОВ ПО НИКНЕЙМУ В БАЗЕ ДАННЫХ
            </div>

            <form
              onSubmit={handleSearch}
              style={{ display: "flex", gap: 10, flexWrap: "wrap" }}
            >
              <div style={{ position: "relative", flex: 1, minWidth: 220 }}>
                <Search
                  size={15}
                  style={{
                    position: "absolute",
                    left: 12,
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--text-muted)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  className="studio-input"
                  style={{ paddingLeft: 36 }}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Введите никнейм (тег) игрока..."
                  maxLength={16}
                />
              </div>

              <MagneticButton
                type="submit"
                disabled={searching || !searchQuery.trim()}
                className="studio-btn studio-btn-jade"
                style={{ padding: "9px 18px" }}
              >
                <Search size={14} />
                {searching ? "Поиск..." : "Найти в БД"}
              </MagneticButton>
            </form>

            {hasSearched && (
              <div style={{ marginTop: 12 }}>
                {searchResults.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                    Игроков с тегом «{searchQuery.trim()}» в базе данных не найдено.
                  </div>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                      gap: 10,
                    }}
                  >
                    {searchResults.map((prof) => {
                      const alreadyConnected = existingUserIds.has(prof.id);
                      return (
                        <div
                          key={prof.id}
                          style={{
                            padding: "10px 12px",
                            borderRadius: 12,
                            background: "rgba(255,255,255,0.03)",
                            border: "1px solid rgba(255,255,255,0.08)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 10,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                            <PixelAvatar
                              username={prof.username}
                              kind="SkylineCloud"
                              size={36}
                              avatarSrc={prof.avatar_url}
                            />
                            <span
                              style={{
                                fontWeight: 600,
                                fontSize: 13.5,
                                color: "#F1F5F9",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              @{prof.username}
                            </span>
                          </div>

                          {alreadyConnected ? (
                            <span
                              className="font-mono"
                              style={{ fontSize: 11, color: "var(--text-muted)" }}
                            >
                              Уже связан
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="studio-btn studio-btn-jade"
                              style={{ padding: "6px 11px", fontSize: 12 }}
                              disabled={sendingNick === prof.username}
                              onClick={() => handleAddFriend(prof.username)}
                            >
                              <UserPlus size={13} />
                              {sendingNick === prof.username ? "..." : "Добавить"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </SpotlightCard>

          {/* Incoming Friend Requests */}
          {cloudFriends.incoming.length > 0 && (
            <SpotlightCard style={{ padding: 18 }}>
              <div
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  letterSpacing: "0.1em",
                  color: "#34D399",
                  marginBottom: 10,
                }}
              >
                ВХОДЯЩИЕ ЗАЯВКИ ({cloudFriends.incoming.length})
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                  gap: 10,
                }}
              >
                {cloudFriends.incoming.map((req) => (
                  <div
                    key={req.friendship_id}
                    style={{
                      padding: "11px 14px",
                      borderRadius: 12,
                      background: "rgba(52, 211, 153, 0.06)",
                      border: "1px solid rgba(52, 211, 153, 0.25)",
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
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: "#F1F5F9" }}>
                          @{req.username}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                          Хочет добавить вас в друзья
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="studio-btn studio-btn-jade"
                        style={{ padding: "6px 10px", fontSize: 12 }}
                        disabled={actionBusyId === req.friendship_id}
                        onClick={async () => {
                          setActionBusyId(req.friendship_id);
                          try {
                            await onRespondFriendRequest(req.friendship_id, true);
                          } catch (err) {
                            onNotify(String(err), true);
                          } finally {
                            setActionBusyId(null);
                          }
                        }}
                      >
                        <Check size={13} /> Принять
                      </button>
                      <button
                        type="button"
                        className="studio-btn studio-btn-danger"
                        style={{ padding: "6px 8px" }}
                        disabled={actionBusyId === req.friendship_id}
                        onClick={async () => {
                          setActionBusyId(req.friendship_id);
                          try {
                            await onRespondFriendRequest(req.friendship_id, false);
                          } catch (err) {
                            onNotify(String(err), true);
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
            </SpotlightCard>
          )}

          {/* Outgoing Friend Requests */}
          {cloudFriends.outgoing.length > 0 && (
            <SpotlightCard style={{ padding: 18 }}>
              <div
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  letterSpacing: "0.1em",
                  color: "var(--text-muted)",
                  marginBottom: 10,
                }}
              >
                ИСХОДЯЩИЕ ЗАЯВКИ ({cloudFriends.outgoing.length})
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                  gap: 10,
                }}
              >
                {cloudFriends.outgoing.map((req) => (
                  <div
                    key={req.friendship_id}
                    style={{
                      padding: "11px 14px",
                      borderRadius: 12,
                      background: "rgba(255,255,255,0.03)",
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
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: "#F1F5F9" }}>
                          @{req.username}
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
                      type="button"
                      className="studio-btn"
                      style={{ padding: "5px 10px", fontSize: 11.5 }}
                      disabled={actionBusyId === req.friendship_id}
                      onClick={async () => {
                        setActionBusyId(req.friendship_id);
                        try {
                          await onRemoveFriend(req.friendship_id);
                        } catch (err) {
                          onNotify(String(err), true);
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
            </SpotlightCard>
          )}

          {/* Accepted Friends Roster with Realtime Host Statuses */}
          <SpotlightCard style={{ padding: 18 }}>
            <div
              className="font-mono"
              style={{
                fontSize: 10.5,
                letterSpacing: "0.1em",
                color: "var(--text-muted)",
                marginBottom: 12,
              }}
            >
              СПИСОК ДРУЗЕЙ ({sortedFriends.length})
            </div>

            {sortedFriends.length === 0 ? (
              <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: "6px 2px" }}>
                У вас пока нет добавленных друзей. Найдите игрока по тегу выше и отправьте заявку.
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(315px, 1fr))",
                  gap: 10,
                }}
              >
                {sortedFriends.map((f) => {
                  const fav = favoriteFriendIds.includes(f.user_id);
                  const isHosting = f.status === "hosting" && Boolean(f.room_code);
                  const isOnline = f.status === "online" || f.status === "playing";

                  return (
                    <div
                      key={f.friendship_id}
                      style={{
                        padding: "13px 15px",
                        borderRadius: 13,
                        background: isHosting
                          ? "rgba(52, 211, 153, 0.06)"
                          : "rgba(255,255,255,0.03)",
                        border: isHosting
                          ? "1px solid rgba(52, 211, 153, 0.35)"
                          : fav
                          ? "1px solid rgba(251, 191, 36, 0.3)"
                          : "1px solid rgba(255,255,255,0.08)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                          <PixelAvatar
                            username={f.username}
                            kind="SkylineCloud"
                            size={40}
                            avatarSrc={f.avatar_url}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 700,
                                fontSize: 14,
                                color: "#F1F5F9",
                                display: "flex",
                                alignItems: "center",
                                gap: 7,
                                flexWrap: "wrap",
                              }}
                            >
                              <span>@{f.username}</span>
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: 10,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: isHosting
                                    ? "rgba(52, 211, 153, 0.16)"
                                    : isOnline
                                    ? "rgba(var(--accent-rgb), 0.14)"
                                    : "rgba(148, 163, 184, 0.12)",
                                  color: isHosting
                                    ? "#34D399"
                                    : isOnline
                                    ? "var(--accent)"
                                    : "var(--text-muted)",
                                }}
                              >
                                {isHosting
                                  ? "● Хостит игру"
                                  : isOnline
                                  ? "● В сети"
                                  : "Не в сети"}
                              </span>
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: "var(--text-secondary)",
                                marginTop: 2,
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {isHosting
                                ? `${f.room_name || "Сервер"}${f.mc_version ? ` · ${f.mc_version}` : ""}`
                                : f.note || "Друг Skyline"}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                          <button
                            type="button"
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
                            type="button"
                            className="studio-btn studio-btn-danger"
                            style={{ padding: "6px 8px" }}
                            disabled={actionBusyId === f.friendship_id}
                            onClick={async () => {
                              setActionBusyId(f.friendship_id);
                              try {
                                await onRemoveFriend(f.friendship_id);
                              } catch (err) {
                                onNotify(String(err), true);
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

                      {isHosting && (
                        <MagneticButton
                          className="studio-btn studio-btn-jade"
                          disabled={joiningBusy}
                          style={{ width: "100%", padding: "8px 14px", fontSize: 12.5 }}
                          onClick={() => onJoinFriendHost(f)}
                        >
                          <Play size={14} fill="currentColor" />
                          {joiningBusy ? "Подключение..." : "Подключиться"}
                        </MagneticButton>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SpotlightCard>
        </>
      )}
    </div>
  );
}
