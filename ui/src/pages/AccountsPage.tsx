import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  Check,
  Cloud,
  Copy,
  Dices,
  ExternalLink,
  Eye,
  EyeOff,
  LogIn,
  RotateCcw,
  Shield,
  Trash2,
  UserPlus,
} from "lucide-react";
import { api } from "../api";
import type { Account, AccountsMutationDto } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { PixelAvatar } from "../components/PixelAvatar";

const RANDOM_PREFIXES = ["Obsidian", "Jade", "Nether", "Ender", "Vortex", "Astra", "Frost", "Krypton"];
const RANDOM_SUFFIXES = ["Craft", "Blade", "Fox", "Runner", "Knight", "Core", "Walker", "Pulse"];

interface AccountsPageProps {
  accounts: Account[];
  selectedAccountId: string | null;
  avatarDataUrls: Record<string, string>;
  onCloudRegister: (username: string, password: string, email: string | null) => Promise<void>;
  onCloudLogin: (login: string, password: string) => Promise<void>;
  onCreateOffline: (nick: string) => Promise<void>;
  onLoginEly: (
    login: string,
    pass: string,
    totp: string | null
  ) => Promise<{ ok: boolean; needsTwoFactor: boolean; error: string | null }>;
  onSelectAccount: (id: string) => void;
  onDeleteAccount: (id: string) => void;
  onPickAvatar: (id: string) => Promise<void>;
  onClearAvatar: (id: string) => Promise<void>;
  onAccountsMutated: (dto: AccountsMutationDto) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function AccountsPage({
  accounts,
  selectedAccountId,
  avatarDataUrls,
  onCloudRegister,
  onCloudLogin,
  onCreateOffline,
  onLoginEly,
  onSelectAccount,
  onDeleteAccount,
  onPickAvatar,
  onClearAvatar,
  onAccountsMutated,
  onToast,
}: AccountsPageProps) {
  const [cloudMode, setCloudMode] = useState<"register" | "login">("register");
  const [cloudUsername, setCloudUsername] = useState("");
  const [cloudEmail, setCloudEmail] = useState("");
  const [cloudPassword, setCloudPassword] = useState("");
  const [cloudConfirm, setCloudConfirm] = useState("");
  const [showCloudPass, setShowCloudPass] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [offlineNick, setOfflineNick] = useState("");
  const [creatingOffline, setCreatingOffline] = useState(false);

  const [elyLogin, setElyLogin] = useState("");
  const [elyPassword, setElyPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [elyTotp, setElyTotp] = useState("");
  const [needs2fa, setNeeds2fa] = useState(false);
  const [elyBusy, setElyBusy] = useState(false);
  const [elyError, setElyError] = useState<string | null>(null);

  const [avatarBusyId, setAvatarBusyId] = useState<string | null>(null);
  const [skinBusyId, setSkinBusyId] = useState<string | null>(null);
  const [skinVariant, setSkinVariant] = useState<"classic" | "slim">("classic");
  const [msDevice, setMsDevice] = useState<{
    device_code: string;
    user_code: string;
    verification_uri: string;
  } | null>(null);
  const [msBusy, setMsBusy] = useState(false);
  const [msError, setMsError] = useState<string | null>(null);
  const [showAddAccount, setShowAddAccount] = useState<boolean>(accounts.length === 0);
  const [authProvider, setAuthProvider] = useState<"cloud" | "microsoft" | "ely" | "offline">("cloud");
  const [skinHeads, setSkinHeads] = useState<Record<string, string>>({});

  useEffect(() => {
    if (accounts.length === 0) {
      setShowAddAccount(true);
    }
  }, [accounts.length]);

  useEffect(() => {
    let cancelled = false;
    accounts.forEach((acc) => {
      if (!acc.skin_path && (acc.kind === "ElyBy" || acc.kind === "Microsoft")) {
        api.syncAccountSkin(acc.id).then((dto) => {
          if (!cancelled && dto) {
            onAccountsMutated(dto);
          }
        }).catch(() => {});
        return;
      }
      if (!acc.skin_path) return;
      api.getSkinDataUrl(acc.id).then((dataUrl) => {
        if (cancelled || !dataUrl) return;
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          const canvas = document.createElement("canvas");
          canvas.width = 64;
          canvas.height = 64;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.imageSmoothingEnabled = false;
          // Base head (8,8,8,8) + helmet overlay (40,8,8,8)
          ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
          ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
          const headUrl = canvas.toDataURL("image/png");
          setSkinHeads((prev) => ({ ...prev, [acc.id]: headUrl }));
        };
        img.src = dataUrl;
      }).catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [accounts]);

  const activeAccount =
    accounts.find((a) => a.id === selectedAccountId) || accounts[0] || null;

  const getAvatarSrc = (acc: Account | null): string | null => {
    if (!acc) return null;
    return avatarDataUrls[acc.id] || skinHeads[acc.id] || acc.avatar_url || null;
  };

  const rollNickname = () => {
    const p = RANDOM_PREFIXES[Math.floor(Math.random() * RANDOM_PREFIXES.length)];
    const s = RANDOM_SUFFIXES[Math.floor(Math.random() * RANDOM_SUFFIXES.length)];
    const num = Math.floor(10 + Math.random() * 89);
    setOfflineNick(`${p}${s}${num}`.slice(0, 16));
  };

  const handleCloudSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudError(null);

    if (cloudMode === "register") {
      if (cloudPassword.length < 6) {
        setCloudError("Пароль должен содержать минимум 6 символов.");
        return;
      }
      if (cloudPassword !== cloudConfirm) {
        setCloudError("Пароли не совпадают.");
        return;
      }
      setCloudBusy(true);
      try {
        await onCloudRegister(
          cloudUsername.trim(),
          cloudPassword,
          cloudEmail.trim() ? cloudEmail.trim() : null
        );
        setCloudUsername("");
        setCloudEmail("");
        setCloudPassword("");
        setCloudConfirm("");
      } catch (err) {
        setCloudError(String(err));
      } finally {
        setCloudBusy(false);
      }
    } else {
      if (!cloudUsername.trim() || !cloudPassword) {
        setCloudError("Введите логин (или e-mail) и пароль.");
        return;
      }
      setCloudBusy(true);
      try {
        await onCloudLogin(cloudUsername.trim(), cloudPassword);
        setCloudUsername("");
        setCloudPassword("");
      } catch (err) {
        setCloudError(String(err));
      } finally {
        setCloudBusy(false);
      }
    }
  };

  const handleCreateOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingOffline(true);
    try {
      await onCreateOffline(offlineNick);
      setOfflineNick("");
    } finally {
      setCreatingOffline(false);
    }
  };

  const handleElySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setElyBusy(true);
    setElyError(null);
    try {
      const res = await onLoginEly(
        elyLogin,
        elyPassword,
        elyTotp.trim() ? elyTotp.trim() : null
      );
      if (res.ok) {
        setElyPassword("");
        setElyTotp("");
        setNeeds2fa(false);
      } else {
        if (res.needsTwoFactor) setNeeds2fa(true);
        setElyError(res.error);
      }
    } finally {
      setElyBusy(false);
    }
  };

  const handlePickAvatar = async (accountId: string) => {
    setAvatarBusyId(accountId);
    try {
      await onPickAvatar(accountId);
    } finally {
      setAvatarBusyId(null);
    }
  };

  const handleClearAvatar = async (accountId: string) => {
    setAvatarBusyId(accountId);
    try {
      await onClearAvatar(accountId);
    } finally {
      setAvatarBusyId(null);
    }
  };

  const copyUuid = async (uuid: string) => {
    try {
      await navigator.clipboard.writeText(uuid);
      onToast("UUID скопирован в буфер обмена");
    } catch {
      onToast("Не удалось скопировать UUID", true);
    }
  };

  const badgeStyle = (kind: Account["kind"]) => {
    if (kind === "Microsoft") {
      return {
        color: "#22C55E",
        label: "Mojang / Microsoft",
        spotlight: "ОФИЦИАЛЬНЫЙ АККАУНТ MOJANG • ЛИЦЕНЗИОННЫЙ ВХОД",
        bg: "linear-gradient(125deg, rgba(34,197,94,0.14), rgba(15,19,30,0.78))",
      };
    }
    if (kind === "SkylineCloud") {
      return {
        color: "#A3FF12",
        label: "Skyline Cloud",
        spotlight: "АКТИВНЫЙ SKYLINE CLOUD • СИНХРОНИЗАЦИЯ С SUPABASE БД",
        bg: "linear-gradient(125deg, rgba(var(--accent-rgb), 0.14), rgba(15,19,30,0.78))",
      };
    }
    if (kind === "ElyBy") {
      return {
        color: "#38BDF8",
        label: "Ely.by",
        spotlight: "АКТИВНЫЙ ELY.BY ПРОФИЛЬ • AUTHLIB-INJECTOR ВКЛЮЧЁН",
        bg: "linear-gradient(125deg, rgba(56,189,248,0.12), rgba(15,19,30,0.75))",
      };
    }
    return {
      color: "#FBBF24",
      label: "Оффлайн",
      spotlight: "АКТИВНЫЙ ОФФЛАЙН-ПРОФИЛЬ",
      bg: "linear-gradient(125deg, rgba(245,158,11,0.12), rgba(15,19,30,0.75))",
    };
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div
          className="font-mono"
          style={{ fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}
        >
          ИДЕНТИФИКАЦИЯ И ПРОФИЛЬ
        </div>
        <h1
          className="font-display"
          style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}
        >
          Аккаунты: Skyline Cloud, Оффлайн и Ely.by
        </h1>
      </div>

      {/* Active Account Spotlight + Custom Avatar */}
      {activeAccount && (
        <SpotlightCard
          style={{
            padding: 18,
            borderRadius: 20,
            background: badgeStyle(activeAccount.kind).bg,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
              <PixelAvatar
                username={activeAccount.username}
                kind={activeAccount.kind}
                size={66}
                avatarSrc={getAvatarSrc(activeAccount)}
              />
              <div style={{ minWidth: 0 }}>
                <div
                  className="font-mono"
                  style={{
                    fontSize: 10.5,
                    color: badgeStyle(activeAccount.kind).color,
                  }}
                >
                  {badgeStyle(activeAccount.kind).spotlight}
                </div>
                <div
                  className="font-display"
                  style={{ fontSize: 21, fontWeight: 700, marginTop: 2 }}
                >
                  {activeAccount.username}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 4,
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    className="font-mono"
                    style={{ fontSize: 11.5, color: "var(--text-secondary)" }}
                  >
                    UUID: {activeAccount.uuid}
                  </span>
                  <button
                    onClick={() => copyUuid(activeAccount.uuid)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "var(--text-secondary)",
                      padding: 2,
                      display: "inline-flex",
                    }}
                    title="Копировать UUID"
                  >
                    <Copy size={13} />
                  </button>
                  {activeAccount.ely_login && (
                    <span
                      className="font-mono"
                      style={{ fontSize: 11, color: "var(--text-muted)" }}
                    >
                      • {activeAccount.ely_login}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <select
                className="studio-input"
                value={skinVariant}
                onChange={(e) => setSkinVariant(e.target.value as "classic" | "slim")}
                style={{ width: 112, padding: "8px 10px", fontSize: 12 }}
                title="Модель скина"
              >
                <option value="classic">Classic</option>
                <option value="slim">Slim (Alex)</option>
              </select>
              <MagneticButton
                className="studio-btn"
                style={{ padding: "9px 14px", fontSize: 12.5 }}
                disabled={skinBusyId === activeAccount.id}
                onClick={async () => {
                  setSkinBusyId(activeAccount.id);
                  try {
                    const dto = await api.pickAndSetSkin(activeAccount.id, skinVariant);
                    if (dto) {
                      onAccountsMutated(dto);
                      onToast(
                        activeAccount.kind === "Microsoft"
                          ? "Скин загружен на сервер Mojang!"
                          : "Скин сохранён локально!"
                      );
                    }
                  } catch (e) {
                    onToast(`Ошибка смены скина: ${e instanceof Error ? e.message : String(e)}`);
                  } finally {
                    setSkinBusyId(null);
                  }
                }}
              >
                {skinBusyId === activeAccount.id ? "Загрузка..." : "Сменить скин (.png)"}
              </MagneticButton>
              <MagneticButton
                className="studio-btn studio-btn-jade"
                style={{ padding: "9px 14px", fontSize: 12.5 }}
                disabled={avatarBusyId === activeAccount.id}
                onClick={() => handlePickAvatar(activeAccount.id)}
              >
                <Camera size={15} />
                {avatarBusyId === activeAccount.id ? "Загрузка..." : "Сменить аватарку"}
              </MagneticButton>
              {getAvatarSrc(activeAccount) && (
                <button
                  className="studio-btn"
                  style={{ padding: "9px 11px", fontSize: 12.5 }}
                  disabled={avatarBusyId === activeAccount.id}
                  onClick={() => handleClearAvatar(activeAccount.id)}
                  title="Сбросить аватарку на пиксельную"
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
          </div>
        </SpotlightCard>
      )}

      {/* Add Account Toggle / Auth Forms */}
      {accounts.length > 0 && !showAddAccount ? (
        <div style={{ display: "flex", justifyContent: "flex-start" }}>
          <MagneticButton
            className="studio-btn studio-btn-jade"
            style={{ padding: "11px 18px", fontSize: 13.5 }}
            onClick={() => setShowAddAccount(true)}
          >
            <UserPlus size={16} />
            Добавить аккаунт
          </MagneticButton>
        </div>
      ) : (
        <>
          {accounts.length > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)", letterSpacing: "0.08em" }}>
                ДОБАВЛЕНИЕ НОВОГО АККАУНТА
              </div>
              <button
                type="button"
                className="studio-btn"
                style={{ padding: "7px 12px", fontSize: 12 }}
                onClick={() => setShowAddAccount(false)}
              >
                Скрыть
              </button>
            </div>
          )}

          {/* Minimalist Provider Carousel / Tabs */}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              className="studio-btn"
              style={{ padding: "8px 10px", fontSize: 12 }}
              onClick={() => {
                const order: Array<"cloud" | "microsoft" | "ely" | "offline"> = ["cloud", "microsoft", "ely", "offline"];
                const idx = order.indexOf(authProvider);
                setAuthProvider(order[(idx + order.length - 1) % order.length]);
              }}
              title="Предыдущий способ"
            >
              ‹
            </button>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, flex: 1 }}>
              {([
                { id: "cloud", label: "Skyline Cloud", sub: "Облако", color: "#A3FF12" },
                { id: "microsoft", label: "Mojang", sub: "Лицензия", color: "#22C55E" },
                { id: "ely", label: "Ely.by", sub: "Скины", color: "#38BDF8" },
                { id: "offline", label: "Оффлайн", sub: "Локально", color: "#FBBF24" },
              ] as const).map((p) => {
                const active = authProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setAuthProvider(p.id)}
                    style={{
                      padding: "10px 12px",
                      borderRadius: 12,
                      textAlign: "left",
                      cursor: "pointer",
                      border: active ? `1px solid ${p.color}` : "1px solid rgba(255,255,255,0.08)",
                      background: active ? "rgba(255,255,255,0.07)" : "rgba(14,18,28,0.45)",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 600, color: active ? p.color : "var(--text-primary)" }}>
                      {p.label}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-secondary)" }}>{p.sub}</div>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="studio-btn"
              style={{ padding: "8px 10px", fontSize: 12 }}
              onClick={() => {
                const order: Array<"cloud" | "microsoft" | "ely" | "offline"> = ["cloud", "microsoft", "ely", "offline"];
                const idx = order.indexOf(authProvider);
                setAuthProvider(order[(idx + 1) % order.length]);
              }}
              title="Следующий способ"
            >
              ›
            </button>
          </div>

      {/* Primary Cloud Auth Card (Supabase Remote DB) */}
      {authProvider === "cloud" && (
      <SpotlightCard
        style={{
          padding: 20,
          borderRadius: 20,
          borderColor: "rgba(var(--accent-rgb), 0.28)",
          background:
            "linear-gradient(135deg, rgba(var(--accent-rgb), 0.06), rgba(14, 18, 28, 0.72))",
        }}
      >
        <form onSubmit={handleCloudSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <PixelAvatar
                username={cloudUsername.trim() || "Skyline"}
                kind="SkylineCloud"
                size={44}
              />
              <div>
                <div
                  className="font-mono"
                  style={{
                    fontSize: 10.5,
                    color: "var(--accent)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Cloud size={12} /> УДАЛЁННАЯ БД • SUPABASE CLOUD
                </div>
                <h2 className="font-display" style={{ margin: "2px 0 0", fontSize: 17 }}>
                  {cloudMode === "register"
                    ? "Регистрация в Skyline Cloud"
                    : "Вход в Skyline Cloud"}
                </h2>
              </div>
            </div>

            <div
              style={{
                display: "inline-flex",
                padding: 3,
                borderRadius: 12,
                background: "rgba(0, 0, 0, 0.35)",
                border: "1px solid rgba(255,255,255,0.09)",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setCloudMode("register");
                  setCloudError(null);
                }}
                style={{
                  padding: "6px 14px",
                  borderRadius: 9,
                  border: "none",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  background:
                    cloudMode === "register" ? "rgba(var(--accent-rgb), 0.2)" : "transparent",
                  color: cloudMode === "register" ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                Регистрация
              </button>
              <button
                type="button"
                onClick={() => {
                  setCloudMode("login");
                  setCloudError(null);
                }}
                style={{
                  padding: "6px 14px",
                  borderRadius: 9,
                  border: "none",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  background:
                    cloudMode === "login" ? "rgba(var(--accent-rgb), 0.2)" : "transparent",
                  color: cloudMode === "login" ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                Вход
              </button>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: cloudMode === "register" ? "1fr 1fr" : "1fr 1fr",
              gap: 12,
            }}
          >
            <div>
              <input
                className="studio-input"
                value={cloudUsername}
                onChange={(e) => setCloudUsername(e.target.value)}
                placeholder={
                  cloudMode === "register"
                    ? "Никнейм (3–16 лат. символов)"
                    : "Никнейм или E-mail"
                }
                maxLength={cloudMode === "register" ? 16 : 80}
              />
            </div>

            {cloudMode === "register" && (
              <div>
                <input
                  className="studio-input"
                  type="email"
                  value={cloudEmail}
                  onChange={(e) => setCloudEmail(e.target.value)}
                  placeholder="E-mail (необязательно)"
                />
              </div>
            )}

            <div style={{ position: "relative" }}>
              <input
                className="studio-input"
                type={showCloudPass ? "text" : "password"}
                value={cloudPassword}
                onChange={(e) => setCloudPassword(e.target.value)}
                placeholder="Пароль (минимум 6 символов)"
                style={{ paddingRight: 40 }}
              />
              <button
                type="button"
                onClick={() => setShowCloudPass((v) => !v)}
                style={{
                  position: "absolute",
                  right: 10,
                  top: 8,
                  background: "none",
                  border: "none",
                  color: "var(--text-secondary)",
                  padding: 4,
                }}
              >
                {showCloudPass ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            {cloudMode === "register" && (
              <div>
                <input
                  className="studio-input"
                  type={showCloudPass ? "text" : "password"}
                  value={cloudConfirm}
                  onChange={(e) => setCloudConfirm(e.target.value)}
                  placeholder="Повторите пароль"
                />
              </div>
            )}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ fontSize: 12, color: cloudError ? "#FDA4AF" : "var(--text-secondary)" }}>
              {cloudError
                ? cloudError
                : "Никнейм, UUID и загруженная аватарка сохраняются в облачной базе и подгружаются на любом ПК."}
            </div>

            <MagneticButton
              type="submit"
              disabled={cloudBusy}
              className="studio-btn studio-btn-jade"
              style={{ padding: "10px 20px", minWidth: 200 }}
            >
              {cloudMode === "register" ? <UserPlus size={15} /> : <LogIn size={15} />}
              {cloudBusy
                ? "Подключение..."
                : cloudMode === "register"
                ? "Зарегистрироваться"
                : "Войти по паролю"}
            </MagneticButton>
          </div>
        </form>
      </SpotlightCard>
      )}

      {/* Create Offline Account */}
      {authProvider === "offline" && (
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <form onSubmit={handleCreateOffline} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div className="font-mono" style={{ fontSize: 10.5, color: "#FBBF24" }}>
                  ЛОКАЛЬНЫЙ ПРОФИЛЬ
                </div>
                <h2 className="font-display" style={{ margin: "2px 0 0", fontSize: 16 }}>
                  Создать оффлайн-аккаунт
                </h2>
              </div>
              <PixelAvatar
                username={offlineNick.trim() || "Steve"}
                kind="Offline"
                size={42}
              />
            </div>

            <div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="studio-input"
                  value={offlineNick}
                  onChange={(e) => setOfflineNick(e.target.value)}
                  placeholder="Никнейм (3–16 лат. символов)"
                  maxLength={16}
                />
                <button
                  type="button"
                  className="studio-btn"
                  onClick={rollNickname}
                  title="Сгенерировать случайный ник"
                >
                  <Dices size={16} />
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 6 }}>
                Работает без интернета; поддерживается загрузка локальной аватарки.
              </div>
            </div>

            <MagneticButton
              type="submit"
              disabled={creatingOffline}
              className="studio-btn studio-btn-amber"
              style={{ width: "100%", padding: "11px 16px" }}
            >
              <UserPlus size={15} />
              {creatingOffline ? "Создание..." : "Создать оффлайн-аккаунт"}
            </MagneticButton>
          </form>
        </SpotlightCard>
      )}

        {/* Login via Ely.by */}
      {authProvider === "ely" && (
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <form onSubmit={handleElySubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div className="font-mono" style={{ fontSize: 10.5, color: "#38BDF8" }}>
                  СКИНЫ, ПЛАЩИ И СЕРВЕРЫ
                </div>
                <h2 className="font-display" style={{ margin: "2px 0 0", fontSize: 16 }}>
                  Войти через Ely.by
                </h2>
              </div>
              <button
                type="button"
                className="studio-btn"
                style={{ padding: "5px 10px", fontSize: 11.5 }}
                onClick={() => api.openExternalUrl("https://account.ely.by/register")}
              >
                Регистрация
                <ExternalLink size={12} />
              </button>
            </div>

            <input
              className="studio-input"
              value={elyLogin}
              onChange={(e) => setElyLogin(e.target.value)}
              placeholder="Email или логин Ely.by"
            />

            <div style={{ position: "relative" }}>
              <input
                className="studio-input"
                type={showPass ? "text" : "password"}
                value={elyPassword}
                onChange={(e) => setElyPassword(e.target.value)}
                placeholder="Пароль Ely.by"
                style={{ paddingRight: 42 }}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                style={{
                  position: "absolute",
                  right: 10,
                  top: 8,
                  background: "none",
                  border: "none",
                  color: "var(--text-secondary)",
                  padding: 4,
                }}
              >
                {showPass ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            <AnimatePresence>
              {(needs2fa || elyTotp) && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                >
                  <input
                    className="studio-input"
                    value={elyTotp}
                    onChange={(e) => setElyTotp(e.target.value)}
                    placeholder="Код 2FA (6 цифр из аутентификатора)"
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {!needs2fa && !elyTotp && (
              <button
                type="button"
                onClick={() => setNeeds2fa(true)}
                style={{
                  alignSelf: "flex-start",
                  background: "none",
                  border: "none",
                  color: "var(--text-secondary)",
                  fontSize: 11.5,
                  padding: 0,
                }}
              >
                + Ввести код 2FA (если включён)
              </button>
            )}

            {elyError && (
              <div style={{ fontSize: 12, color: "#FDA4AF" }}>{elyError}</div>
            )}

            <MagneticButton
              type="submit"
              disabled={elyBusy}
              className="studio-btn studio-btn-cobalt"
              style={{ width: "100%", padding: "11px 16px" }}
            >
              <Shield size={15} />
              {elyBusy ? "Авторизация..." : "Войти через Ely.by"}
            </MagneticButton>
          </form>
        </SpotlightCard>
      )}

        {/* Login via Official Mojang / Microsoft */}
      {authProvider === "microsoft" && (
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div className="font-mono" style={{ fontSize: 10.5, color: "#22C55E" }}>
                ОФИЦИАЛЬНАЯ ЛИЦЕНЗИЯ
              </div>
              <h2 className="font-display" style={{ margin: "2px 0 0", fontSize: 16 }}>
                Войти через Mojang / Microsoft
              </h2>
            </div>

            {msDevice ? (
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: "rgba(34,197,94,0.08)",
                  border: "1px solid rgba(34,197,94,0.28)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                  Откройте страницу входа Microsoft и введите код:
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <code
                    className="font-mono"
                    style={{
                      fontSize: 18,
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      color: "#4ADE80",
                    }}
                  >
                    {msDevice.user_code}
                  </code>
                  <button
                    type="button"
                    className="studio-btn"
                    style={{ padding: "5px 9px", fontSize: 11.5 }}
                    onClick={() => {
                      navigator.clipboard.writeText(msDevice.user_code);
                      onToast("Код скопирован!");
                    }}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    type="button"
                    className="studio-btn studio-btn-jade"
                    style={{ padding: "5px 10px", fontSize: 11.5 }}
                    onClick={() => api.openExternalUrl(msDevice.verification_uri)}
                  >
                    <ExternalLink size={13} />
                    Открыть
                  </button>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <MagneticButton
                    type="button"
                    disabled={msBusy}
                    className="studio-btn studio-btn-jade"
                    style={{ flex: 1, padding: "9px 12px" }}
                    onClick={async () => {
                      setMsBusy(true);
                      setMsError(null);
                      try {
                        const res = await api.msPollLogin(msDevice.device_code);
                        if (res.status === "authorized" && res.accounts) {
                          onAccountsMutated(res.accounts);
                          setMsDevice(null);
                          onToast("Официальный аккаунт Mojang подключён!");
                        } else if (res.status === "expired") {
                          setMsDevice(null);
                          setMsError(res.message || "Срок действия кода истёк");
                        } else {
                          onToast("Ожидаем подтверждения в браузере...");
                        }
                      } catch (e) {
                        setMsError(e instanceof Error ? e.message : String(e));
                      } finally {
                        setMsBusy(false);
                      }
                    }}
                  >
                    {msBusy ? "Проверка..." : "Я вошёл — проверить"}
                  </MagneticButton>
                  <button
                    type="button"
                    className="studio-btn"
                    style={{ padding: "9px 12px" }}
                    onClick={() => setMsDevice(null)}
                  >
                    Отмена
                  </button>
                </div>
              </div>
            ) : (
              <MagneticButton
                type="button"
                disabled={msBusy}
                className="studio-btn studio-btn-jade"
                style={{ width: "100%", padding: "11px 16px" }}
                onClick={async () => {
                  setMsBusy(true);
                  setMsError(null);
                  try {
                    const dc = await api.msStartLogin();
                    setMsDevice(dc);
                    navigator.clipboard.writeText(dc.user_code).catch(() => {});
                    api.openExternalUrl(dc.verification_uri).catch(() => {});
                  } catch (e) {
                    setMsError(e instanceof Error ? e.message : String(e));
                  } finally {
                    setMsBusy(false);
                  }
                }}
              >
                <LogIn size={15} />
                {msBusy ? "Подготовка..." : "Войти через Microsoft"}
              </MagneticButton>
            )}

            {msError && (
              <div style={{ fontSize: 12, color: "#FDA4AF" }}>{msError}</div>
            )}
          </div>
        </SpotlightCard>
      )}

        </>
      )}

      {/* Saved Accounts List */}
      <div>
        <div
          className="font-mono"
          style={{ fontSize: 10.5, letterSpacing: "0.12em", color: "var(--text-muted)", marginBottom: 10 }}
        >
          СОХРАНЁННЫЕ АККАУНТЫ ({accounts.length})
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(305px, 1fr))",
            gap: 12,
          }}
        >
          {accounts.map((acc) => {
            const active = acc.id === activeAccount?.id;
            const meta = badgeStyle(acc.kind);
            const av = getAvatarSrc(acc);
            return (
              <SpotlightCard
                key={acc.id}
                style={{
                  padding: 14,
                  borderRadius: 16,
                  borderColor: active
                    ? "rgba(var(--accent-rgb), 0.55)"
                    : "rgba(255,255,255,0.08)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <PixelAvatar
                      username={acc.username}
                      kind={acc.kind}
                      size={44}
                      avatarSrc={av}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 14,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {acc.username}
                      </div>
                      <div
                        className="font-mono"
                        style={{
                          fontSize: 10.5,
                          color: meta.color,
                        }}
                      >
                        {meta.label}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <button
                      className="studio-btn"
                      style={{ padding: "6px 8px" }}
                      disabled={avatarBusyId === acc.id}
                      onClick={() => handlePickAvatar(acc.id)}
                      title="Загрузить свою аватарку"
                    >
                      <Camera size={13} />
                    </button>
                    {active ? (
                      <span
                        className="font-mono"
                        style={{
                          fontSize: 10.5,
                          color: "var(--accent)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "0 4px",
                        }}
                      >
                        <Check size={13} /> Активен
                      </span>
                    ) : (
                      <button
                        className="studio-btn"
                        style={{ padding: "6px 10px", fontSize: 12 }}
                        onClick={() => onSelectAccount(acc.id)}
                      >
                        Выбрать
                      </button>
                    )}
                    <button
                      className="studio-btn studio-btn-danger"
                      style={{ padding: "6px 8px" }}
                      onClick={() => onDeleteAccount(acc.id)}
                      title="Удалить"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      </div>
    </div>
  );
}
