import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  Check,
  Cloud,
  Copy,
  Crown,
  Dices,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Gamepad2,
  LogIn,
  RotateCcw,
  Search,
  Shield,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from "lucide-react";
import { api } from "../api";
import type { Account, AccountsMutationDto } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { PixelAvatar } from "../components/PixelAvatar";
import { SkinViewerCanvas } from "../components/SkinViewerCanvas";
import { SwipeCardDeck } from "../components/SwipeCardDeck";
import type { SwipeDeckCardItem } from "../components/SwipeCardDeck";
import {
  SKIN_PRESETS,
  generatePresetSkinDataUrl,
} from "../utils/skinPresets";
import type { SkinPresetSpec } from "../utils/skinPresets";

const RANDOM_PREFIXES = ["Obsidian", "Jade", "Nether", "Ender", "Vortex", "Astra", "Frost", "Krypton"];
const RANDOM_SUFFIXES = ["Craft", "Blade", "Fox", "Runner", "Knight", "Core", "Walker", "Pulse"];

interface AccountsPageProps {
  accounts: Account[];
  selectedAccountId: string | null;
  avatarDataUrls: Record<string, string>;
  skinDataUrls: Record<string, string>;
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
  skinDataUrls,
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
  const [deckIndex, setDeckIndex] = useState(0);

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
  const [skinBusy, setSkinBusy] = useState(false);
  const [skinLookupNick, setSkinLookupNick] = useState("");
  const [skinError, setSkinError] = useState<string | null>(null);
  const [skinVariant, setSkinVariant] = useState<"classic" | "slim">("classic");

  const [msDevice, setMsDevice] = useState<{
    device_code: string;
    user_code: string;
    verification_uri: string;
  } | null>(null);
  const [msBusy, setMsBusy] = useState(false);
  const [msError, setMsError] = useState<string | null>(null);

  const activeAccount =
    accounts.find((a) => a.id === selectedAccountId) || accounts[0] || null;

  useEffect(() => {
    if (activeAccount?.skin_variant === "slim") {
      setSkinVariant("slim");
    } else {
      setSkinVariant("classic");
    }
  }, [activeAccount?.id, activeAccount?.skin_variant]);

  const getAvatarSrc = (acc: Account | null): string | null => {
    if (!acc) return null;
    return avatarDataUrls[acc.id] || acc.avatar_url || null;
  };

  const getSkinSrc = (acc: Account | null): string | null => {
    if (!acc) return null;
    return skinDataUrls[acc.id] || null;
  };

  const activeSkinSrc = getSkinSrc(activeAccount);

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
      if (!cloudUsername.trim()) {
        setCloudError("Введите никнейм (3–16 латинских символов).");
        return;
      }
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
        setCloudError(err instanceof Error ? err.message : String(err));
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
        setCloudError(err instanceof Error ? err.message : String(err));
      } finally {
        setCloudBusy(false);
      }
    }
  };

  const handleCreateOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offlineNick.trim()) {
      onToast("Введите никнейм для оффлайн-профиля", true);
      return;
    }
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

  const handlePickSkinFile = async () => {
    if (!activeAccount) {
      onToast("Сначала создайте или выберите аккаунт", true);
      return;
    }
    setSkinBusy(true);
    setSkinError(null);
    try {
      const dto = await api.pickAndSetSkin(activeAccount.id, skinVariant);
      if (dto) {
        onAccountsMutated(dto);
        onToast(
          activeAccount.kind === "Microsoft"
            ? "Скин загружен на сервер Mojang и синхронизирован!"
            : "Скин установлен для Horizon (Rust) и Java Edition!"
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setSkinError(msg);
      onToast(msg, true);
    } finally {
      setSkinBusy(false);
    }
  };

  const handleFetchSkinByNick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAccount) {
      onToast("Сначала выберите аккаунт", true);
      return;
    }
    const nick = skinLookupNick.trim();
    if (!nick) {
      setSkinError("Введите никнейм игрока (Mojang или Ely.by)");
      return;
    }
    setSkinBusy(true);
    setSkinError(null);
    try {
      const dto = await api.fetchSkinByNickname(activeAccount.id, nick, skinVariant);
      onAccountsMutated(dto);
      setSkinLookupNick("");
      onToast(`Скин игрока «${nick}» загружен и применён!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSkinError(msg);
      onToast(msg, true);
    } finally {
      setSkinBusy(false);
    }
  };

  const handleApplyPresetSkin = async (preset: SkinPresetSpec) => {
    if (!activeAccount) {
      onToast("Сначала создайте или выберите аккаунт", true);
      return;
    }
    setSkinBusy(true);
    setSkinError(null);
    try {
      const dataUrl = generatePresetSkinDataUrl(preset);
      const dto = await api.setSkinFromDataUrl(
        activeAccount.id,
        dataUrl,
        preset.variant
      );
      setSkinVariant(preset.variant);
      onAccountsMutated(dto);
      onToast(`Установлен скин «${preset.name}»!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSkinError(msg);
      onToast(msg, true);
    } finally {
      setSkinBusy(false);
    }
  };

  const handleVariantChange = async (next: "classic" | "slim") => {
    setSkinVariant(next);
    if (!activeAccount) return;
    try {
      const dto = await api.setSkinVariant(activeAccount.id, next);
      onAccountsMutated(dto);
    } catch {
      // Keep local variant selection
    }
  };

  const handleClearSkin = async () => {
    if (!activeAccount) return;
    setSkinBusy(true);
    setSkinError(null);
    try {
      const dto = await api.clearAccountSkin(activeAccount.id);
      onAccountsMutated(dto);
      onToast("Пользовательский скин сброшен");
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSkinBusy(false);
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
        color: "var(--accent)",
        label: "Skyline Cloud",
        spotlight: "АКТИВНЫЙ SKYLINE CLOUD • СИНХРОНИЗАЦИЯ ПРОФИЛЯ И СКИНА",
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

  const deckCards: SwipeDeckCardItem[] = useMemo(
    () => [
      {
        id: "skin-studio",
        brandLabel: "Скин-студия",
        title: "Студия скинов",
        subtitle: "Единый скин для Horizon (Rust) и Minecraft Java",
        accentColor: "#FF4D79",
        accentGlow: "rgba(255, 77, 121, 0.34)",
        headerGradient:
          "linear-gradient(145deg, #1E162B 0%, #341933 52%, #191326 100%)",
        brandIcon: <Shirt size={18} />,
        medallionIcon: <Sparkles size={22} />,
        renderContent: () => (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* Top row: Interactive Skin Viewer + Controls */}
            <div style={{ display: "flex", gap: 12, alignItems: "stretch" }}>
              <SkinViewerCanvas
                skinSrc={activeSkinSrc}
                username={activeAccount?.username || "Player"}
                variant={skinVariant}
                width={150}
                height={186}
              />

              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 8,
                  minWidth: 0,
                }}
              >
                {/* Model Toggle */}
                <div>
                  <div
                    className="font-mono"
                    style={{
                      fontSize: 10,
                      letterSpacing: "0.1em",
                      color: "var(--text-muted)",
                      marginBottom: 5,
                    }}
                  >
                    МОДЕЛЬ РУК
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 5,
                      padding: 3,
                      borderRadius: 999,
                      background: "rgba(5, 8, 14, 0.72)",
                      border: "1px solid rgba(255,255,255,0.1)",
                    }}
                  >
                    {(["classic", "slim"] as const).map((v) => {
                      const active = skinVariant === v;
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => handleVariantChange(v)}
                          style={{
                            padding: "6px 8px",
                            borderRadius: 999,
                            border: "none",
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: "pointer",
                            background: active
                              ? "linear-gradient(135deg, #FF4D79, #E11D48)"
                              : "transparent",
                            color: active ? "#FFFFFF" : "var(--text-secondary)",
                            transition: "all 0.2s ease",
                          }}
                        >
                          {v === "classic" ? "Classic" : "Slim"}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Upload PNG CTA */}
                <button
                  type="button"
                  disabled={skinBusy || !activeAccount}
                  onClick={handlePickSkinFile}
                  className="deck-cta"
                  style={{
                    padding: "10px 14px",
                    fontSize: 12,
                    background: "linear-gradient(135deg, #FF4D79 0%, #DB2777 100%)",
                    color: "#FFFFFF",
                    boxShadow: "0 8px 22px rgba(255, 77, 121, 0.34)",
                  }}
                >
                  <Upload size={14} />
                  {skinBusy ? "Загрузка..." : "Загрузить .png"}
                </button>

                {activeSkinSrc ? (
                  <button
                    type="button"
                    disabled={skinBusy}
                    onClick={handleClearSkin}
                    className="studio-btn"
                    style={{
                      width: "100%",
                      borderRadius: 999,
                      padding: "8px 12px",
                      fontSize: 11.5,
                    }}
                  >
                    <RotateCcw size={13} />
                    Сбросить скин
                  </button>
                ) : (
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--text-secondary)",
                      lineHeight: 1.35,
                    }}
                  >
                    Загрузите 64×64 PNG, найдите по нику или выберите готовый стиль ниже.
                  </div>
                )}

                <div
                  className="font-mono"
                  style={{
                    fontSize: 10,
                    color: "#4ADE80",
                    padding: "5px 9px",
                    borderRadius: 10,
                    background: "rgba(34, 197, 94, 0.1)",
                    border: "1px solid rgba(34, 197, 94, 0.24)",
                  }}
                >
                  Horizon Rust + Java: авто-инъекция
                </div>
              </div>
            </div>

            {/* Fetch skin by nickname (Mojang / Ely.by) */}
            <form
              onSubmit={handleFetchSkinByNick}
              style={{ display: "flex", gap: 8, alignItems: "center" }}
            >
              <input
                className="deck-input"
                value={skinLookupNick}
                onChange={(e) => setSkinLookupNick(e.target.value)}
                placeholder="Загрузить скин по нику (Mojang / Ely.by)..."
                maxLength={16}
                style={{ padding: "9px 15px", fontSize: 12.5 }}
              />
              <button
                type="submit"
                disabled={skinBusy || !activeAccount}
                aria-label="Найти скин по нику"
                className="studio-btn"
                style={{
                  borderRadius: 999,
                  padding: "9px 14px",
                  flexShrink: 0,
                  borderColor: "rgba(255, 77, 121, 0.45)",
                }}
              >
                <Search size={14} color="#FF4D79" />
                <Download size={13} />
              </button>
            </form>

            {skinError && (
              <div style={{ fontSize: 11.5, color: "#FDA4AF", textAlign: "center" }}>
                {skinError}
              </div>
            )}

            {/* Built-in Ready-to-Use 64x64 Skin Presets */}
            <div>
              <div
                className="font-mono"
                style={{
                  fontSize: 10,
                  letterSpacing: "0.1em",
                  color: "var(--text-muted)",
                  marginBottom: 6,
                }}
              >
                ГОТОВЫЕ СКИНЫ SKYLINE (1 КЛИК)
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: 6,
                }}
              >
                {SKIN_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={skinBusy || !activeAccount}
                    onClick={() => handleApplyPresetSkin(preset)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "6px 8px",
                      borderRadius: 12,
                      border: "1px solid rgba(255,255,255,0.1)",
                      background: "rgba(255,255,255,0.03)",
                      color: "#E2E8F0",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "border-color 0.2s ease, background 0.2s ease",
                    }}
                    title={`${preset.name} — ${preset.subtitle}`}
                  >
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 4,
                        background: `linear-gradient(135deg, ${preset.palette.accent}, ${preset.palette.jacket})`,
                        border: "1px solid rgba(255,255,255,0.28)",
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {preset.name.split(" ")[1] || preset.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ),
        renderFooter: () => (
          <span>
            Листайте карточки свайпом или стрелками{" "}
            <strong style={{ color: "#F8FAFC" }}>← / →</strong>
          </span>
        ),
      },

      {
        id: "skyline-cloud",
        brandLabel: "Skyline Cloud",
        title: cloudMode === "register" ? "Добро пожаловать" : "С возвращением",
        subtitle:
          cloudMode === "register"
            ? "Регистрация в облаке Skyline — бесплатно и с друзьями"
            : "Войдите в свой аккаунт Skyline Cloud",
        accentColor: "#A3FF12",
        accentGlow: "rgba(163, 255, 18, 0.3)",
        headerGradient:
          "linear-gradient(145deg, #16231C 0%, #1E2B24 52%, #111820 100%)",
        brandIcon: <Crown size={18} />,
        medallionIcon: <Cloud size={22} />,
        renderContent: () => (
          <form
            onSubmit={handleCloudSubmit}
            style={{ display: "flex", flexDirection: "column", gap: 11 }}
          >
            <input
              className="deck-input"
              value={cloudUsername}
              onChange={(e) => setCloudUsername(e.target.value)}
              placeholder={
                cloudMode === "register"
                  ? "Никнейм (3–16 лат. символов)"
                  : "Никнейм или E-mail"
              }
              maxLength={cloudMode === "register" ? 16 : 80}
            />

            {cloudMode === "register" && (
              <input
                className="deck-input"
                type="email"
                value={cloudEmail}
                onChange={(e) => setCloudEmail(e.target.value)}
                placeholder="E-mail (необязательно)"
              />
            )}

            <div style={{ position: "relative" }}>
              <input
                className="deck-input"
                type={showCloudPass ? "text" : "password"}
                value={cloudPassword}
                onChange={(e) => setCloudPassword(e.target.value)}
                placeholder="Пароль (минимум 6 символов)"
                style={{ paddingRight: 42 }}
              />
              <button
                type="button"
                aria-label="Показать или скрыть пароль"
                onClick={() => setShowCloudPass((v) => !v)}
                style={{
                  position: "absolute",
                  right: 12,
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  color: "var(--text-secondary)",
                  padding: 4,
                  cursor: "pointer",
                  display: "inline-flex",
                }}
              >
                {showCloudPass ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            {cloudMode === "register" && (
              <input
                className="deck-input"
                type={showCloudPass ? "text" : "password"}
                value={cloudConfirm}
                onChange={(e) => setCloudConfirm(e.target.value)}
                placeholder="Повторите пароль"
              />
            )}

            {cloudError && (
              <div style={{ fontSize: 12, color: "#FDA4AF", textAlign: "center" }}>
                {cloudError}
              </div>
            )}

            <button
              type="submit"
              disabled={cloudBusy}
              className="deck-cta"
              style={{
                marginTop: 4,
                background:
                  "linear-gradient(135deg, var(--accent) 0%, var(--accent-2) 100%)",
                color: "#061202",
                boxShadow: "0 10px 26px rgba(var(--accent-rgb), 0.34)",
              }}
            >
              {cloudMode === "register" ? <UserPlus size={15} /> : <LogIn size={15} />}
              {cloudBusy
                ? "Подключение..."
                : cloudMode === "register"
                ? "Начать играть"
                : "Войти в аккаунт"}
            </button>
          </form>
        ),
        renderFooter: () => (
          <>
            {cloudMode === "register" ? "Уже есть аккаунт? " : "Ещё нет аккаунта? "}
            <button
              type="button"
              onClick={() => {
                setCloudMode((m) => (m === "register" ? "login" : "register"));
                setCloudError(null);
              }}
              style={{
                background: "none",
                border: "none",
                color: "var(--accent)",
                fontWeight: 700,
                cursor: "pointer",
                padding: 0,
                fontSize: 12.5,
              }}
            >
              {cloudMode === "register" ? "Войти" : "Регистрация"}
            </button>
          </>
        ),
      },

      {
        id: "ely-by",
        brandLabel: "Ely.by",
        title: "Вход через Ely.by",
        subtitle: "Скины, плащи и авторизация Authlib-Injector",
        accentColor: "#38BDF8",
        accentGlow: "rgba(56, 189, 248, 0.32)",
        headerGradient:
          "linear-gradient(145deg, #132238 0%, #1B3352 52%, #0F1A2C 100%)",
        brandIcon: <Shield size={18} />,
        medallionIcon: <Shield size={22} />,
        renderContent: () => (
          <form
            onSubmit={handleElySubmit}
            style={{ display: "flex", flexDirection: "column", gap: 11 }}
          >
            <input
              className="deck-input"
              value={elyLogin}
              onChange={(e) => setElyLogin(e.target.value)}
              placeholder="Email или логин Ely.by"
            />

            <div style={{ position: "relative" }}>
              <input
                className="deck-input"
                type={showPass ? "text" : "password"}
                value={elyPassword}
                onChange={(e) => setElyPassword(e.target.value)}
                placeholder="Пароль Ely.by"
                style={{ paddingRight: 42 }}
              />
              <button
                type="button"
                aria-label="Показать или скрыть пароль Ely.by"
                onClick={() => setShowPass((v) => !v)}
                style={{
                  position: "absolute",
                  right: 12,
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  color: "var(--text-secondary)",
                  padding: 4,
                  cursor: "pointer",
                  display: "inline-flex",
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
                    className="deck-input"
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
                  alignSelf: "center",
                  background: "none",
                  border: "none",
                  color: "var(--text-secondary)",
                  fontSize: 12,
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                + Ввести код 2FA (если включён)
              </button>
            )}

            {elyError && (
              <div style={{ fontSize: 12, color: "#FDA4AF", textAlign: "center" }}>
                {elyError}
              </div>
            )}

            <button
              type="submit"
              disabled={elyBusy}
              className="deck-cta"
              style={{
                marginTop: 4,
                background: "linear-gradient(135deg, #38BDF8 0%, #2563EB 100%)",
                color: "#FFFFFF",
                boxShadow: "0 10px 26px rgba(56, 189, 248, 0.34)",
              }}
            >
              <Shield size={15} />
              {elyBusy ? "Авторизация..." : "Войти через Ely.by"}
            </button>
          </form>
        ),
        renderFooter: () => (
          <>
            Нет профиля Ely.by?{" "}
            <button
              type="button"
              onClick={() => api.openExternalUrl("https://account.ely.by/register")}
              style={{
                background: "none",
                border: "none",
                color: "#38BDF8",
                fontWeight: 700,
                cursor: "pointer",
                padding: 0,
                fontSize: 12.5,
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              Создать на сайте
              <ExternalLink size={12} />
            </button>
          </>
        ),
      },

      {
        id: "mojang-ms",
        brandLabel: "Microsoft",
        title: "Mojang / Microsoft",
        subtitle: "Официальная лицензия и облачные скины Mojang",
        accentColor: "#22C55E",
        accentGlow: "rgba(34, 197, 94, 0.32)",
        headerGradient:
          "linear-gradient(145deg, #12291E 0%, #193D2A 52%, #0E1F17 100%)",
        brandIcon: <Gamepad2 size={18} />,
        medallionIcon: <LogIn size={22} />,
        renderContent: () => (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {msDevice ? (
              <div
                style={{
                  padding: 16,
                  borderRadius: 18,
                  background: "rgba(34, 197, 94, 0.08)",
                  border: "1px solid rgba(34, 197, 94, 0.28)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    fontSize: 12.5,
                    color: "var(--text-secondary)",
                    textAlign: "center",
                  }}
                >
                  Откройте страницу входа Microsoft и введите код подтверждения:
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <code
                    className="font-mono"
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      letterSpacing: "0.1em",
                      color: "#4ADE80",
                    }}
                  >
                    {msDevice.user_code}
                  </code>
                  <button
                    type="button"
                    aria-label="Скопировать код Microsoft"
                    className="studio-btn"
                    style={{ padding: "6px 10px", borderRadius: 999 }}
                    onClick={() => {
                      navigator.clipboard?.writeText(msDevice.user_code).catch(() => {});
                      onToast("Код скопирован!");
                    }}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    type="button"
                    className="studio-btn"
                    style={{ padding: "6px 12px", borderRadius: 999, fontSize: 12 }}
                    onClick={() => api.openExternalUrl(msDevice.verification_uri)}
                  >
                    <ExternalLink size={13} />
                    Открыть
                  </button>
                </div>

                <div style={{ display: "flex", gap: 8, width: "100%", marginTop: 4 }}>
                  <button
                    type="button"
                    disabled={msBusy}
                    className="deck-cta"
                    style={{
                      flex: 1,
                      padding: "10px 14px",
                      fontSize: 12,
                      background: "linear-gradient(135deg, #22C55E 0%, #16A34A 100%)",
                      color: "#05200D",
                    }}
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
                  </button>
                  <button
                    type="button"
                    className="studio-btn"
                    style={{ borderRadius: 999, padding: "10px 14px", fontSize: 12 }}
                    onClick={() => setMsDevice(null)}
                  >
                    Отмена
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div
                  style={{
                    padding: "12px 16px",
                    borderRadius: 16,
                    background: "rgba(255,255,255,0.03)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    fontSize: 12.5,
                    color: "var(--text-secondary)",
                    lineHeight: 1.5,
                    textAlign: "center",
                  }}
                >
                  Поддерживает лицензионные серверы, официальный UUID и загрузку
                  скина напрямую на серверы Mojang.
                </div>
                <button
                  type="button"
                  disabled={msBusy}
                  className="deck-cta"
                  style={{
                    background: "linear-gradient(135deg, #22C55E 0%, #15803D 100%)",
                    color: "#041D0B",
                    boxShadow: "0 10px 26px rgba(34, 197, 94, 0.34)",
                  }}
                  onClick={async () => {
                    setMsBusy(true);
                    setMsError(null);
                    try {
                      const dc = await api.msStartLogin();
                      setMsDevice(dc);
                      navigator.clipboard?.writeText(dc.user_code).catch(() => {});
                      api.openExternalUrl(dc.verification_uri).catch(() => {});
                    } catch (e) {
                      setMsError(e instanceof Error ? e.message : String(e));
                    } finally {
                      setMsBusy(false);
                    }
                  }}
                >
                  <LogIn size={15} />
                  {msBusy ? "Подготовка кода..." : "Войти через Microsoft"}
                </button>
              </>
            )}

            {msError && (
              <div style={{ fontSize: 12, color: "#FDA4AF", textAlign: "center" }}>
                {msError}
              </div>
            )}
          </div>
        ),
        renderFooter: () => (
          <span>Безопасный вход по коду устройства (OAuth 2.0)</span>
        ),
      },

      {
        id: "offline-profile",
        brandLabel: "Оффлайн",
        title: "Локальный профиль",
        subtitle: "Игра без интернета со своим локальным скином",
        accentColor: "#FBBF24",
        accentGlow: "rgba(251, 191, 36, 0.3)",
        headerGradient:
          "linear-gradient(145deg, #2A2012 0%, #3D2C14 52%, #1D160E 100%)",
        brandIcon: <UserPlus size={18} />,
        medallionIcon: <Dices size={22} />,
        renderContent: () => (
          <form
            onSubmit={handleCreateOffline}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div style={{ display: "flex", justifyContent: "center", padding: "2px 0" }}>
              <PixelAvatar
                username={offlineNick.trim() || "SkylinePlayer"}
                kind="Offline"
                size={54}
              />
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <input
                className="deck-input"
                value={offlineNick}
                onChange={(e) => setOfflineNick(e.target.value)}
                placeholder="Никнейм (3–16 лат. символов)"
                maxLength={16}
              />
              <button
                type="button"
                aria-label="Сгенерировать случайный ник"
                className="studio-btn"
                style={{ borderRadius: 999, padding: "0 14px", flexShrink: 0 }}
                onClick={rollNickname}
                title="Сгенерировать случайный ник"
              >
                <Dices size={16} color="#FBBF24" />
              </button>
            </div>

            <div
              style={{
                fontSize: 11.5,
                color: "var(--text-secondary)",
                textAlign: "center",
              }}
            >
              После создания вы сразу сможете выбрать любой скин в «Скин-студии» — он
              заработает и в Horizon Rust, и в Java Edition.
            </div>

            <button
              type="submit"
              disabled={creatingOffline}
              className="deck-cta"
              style={{
                marginTop: 2,
                background: "linear-gradient(135deg, #FBBF24 0%, #D97706 100%)",
                color: "#1B1102",
                boxShadow: "0 10px 24px rgba(245, 158, 11, 0.3)",
              }}
            >
              <UserPlus size={15} />
              {creatingOffline ? "Создание..." : "Создать оффлайн-профиль"}
            </button>
          </form>
        ),
        renderFooter: () => (
          <span>Мгновенный запуск без регистрации</span>
        ),
      },
    ],
    [
      activeAccount,
      activeSkinSrc,
      skinVariant,
      skinBusy,
      skinLookupNick,
      skinError,
      cloudMode,
      cloudUsername,
      cloudEmail,
      cloudPassword,
      cloudConfirm,
      showCloudPass,
      cloudBusy,
      cloudError,
      elyLogin,
      elyPassword,
      showPass,
      elyTotp,
      needs2fa,
      elyBusy,
      elyError,
      msDevice,
      msBusy,
      msError,
      offlineNick,
      creatingOffline,
    ]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div
          className="font-mono"
          style={{ fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}
        >
          ИДЕНТИФИКАЦИЯ, СКИНЫ И КАРТОЧКИ ВХОДА
        </div>
        <h1
          className="font-display"
          style={{ margin: "3px 0 0", fontSize: 21, fontWeight: 700 }}
        >
          Аккаунты и Скин-студия
        </h1>
      </div>

      {/* Active Account Spotlight with Live Skin Preview */}
      {activeAccount && (
        <SpotlightCard
          style={{
            padding: "13px 16px",
            borderRadius: 20,
            background: badgeStyle(activeAccount.kind).bg,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 14,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
              <SkinViewerCanvas
                skinSrc={activeSkinSrc}
                username={activeAccount.username}
                variant={
                  activeAccount.skin_variant === "slim" ? "slim" : "classic"
                }
                width={70}
                height={88}
                interactive={true}
                compact={true}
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
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    marginTop: 4,
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    className="font-display"
                    style={{ fontSize: 21, fontWeight: 700 }}
                  >
                    {activeAccount.username}
                  </span>
                  <span
                    className="font-mono"
                    style={{
                      fontSize: 10.5,
                      padding: "3px 9px",
                      borderRadius: 999,
                      background: activeSkinSrc
                        ? "rgba(255, 77, 121, 0.16)"
                        : "rgba(255, 255, 255, 0.08)",
                      border: activeSkinSrc
                        ? "1px solid rgba(255, 77, 121, 0.42)"
                        : "1px solid rgba(255, 255, 255, 0.14)",
                      color: activeSkinSrc ? "#FDA4AF" : "var(--text-secondary)",
                    }}
                  >
                    {activeSkinSrc
                      ? `Скин: ${
                          activeAccount.skin_variant === "slim" ? "Slim" : "Classic"
                        }`
                      : "Стандартный скин"}
                  </span>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 5,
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
                    type="button"
                    aria-label="Копировать UUID"
                    onClick={() => copyUuid(activeAccount.uuid)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "var(--text-secondary)",
                      padding: 2,
                      display: "inline-flex",
                      cursor: "pointer",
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
              <MagneticButton
                className="studio-btn studio-btn-jade"
                style={{ padding: "9px 14px", fontSize: 12.5 }}
                disabled={avatarBusyId === activeAccount.id}
                onClick={() => handlePickAvatar(activeAccount.id)}
              >
                <Camera size={15} />
                {avatarBusyId === activeAccount.id ? "Загрузка..." : "Аватарка"}
              </MagneticButton>
              {getAvatarSrc(activeAccount) && (
                <button
                  type="button"
                  aria-label="Сбросить аватарку"
                  className="studio-btn"
                  style={{ padding: "9px 11px", fontSize: 12.5 }}
                  disabled={avatarBusyId === activeAccount.id}
                  onClick={() => handleClearAvatar(activeAccount.id)}
                  title="Сбросить аватарку на голову скина"
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
          </div>
        </SpotlightCard>
      )}

      {/* Swipeable / Pageable Photo-3-Inspired Card Deck */}
      <SwipeCardDeck
        cards={deckCards}
        activeIndex={deckIndex}
        onChangeIndex={setDeckIndex}
      />

      {/* Saved Accounts List */}
      <div>
        <div
          className="font-mono"
          style={{
            fontSize: 10.5,
            letterSpacing: "0.12em",
            color: "var(--text-muted)",
            marginBottom: 10,
          }}
        >
          СОХРАНЁННЫЕ АККАУНТЫ ({accounts.length})
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
            gap: 12,
          }}
        >
          {accounts.map((acc) => {
            const active = acc.id === activeAccount?.id;
            const meta = badgeStyle(acc.kind);
            const av = getAvatarSrc(acc);
            const sk = getSkinSrc(acc);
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
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <PixelAvatar
                      username={acc.username}
                      kind={acc.kind}
                      size={44}
                      avatarSrc={av}
                      skinSrc={sk}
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
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <span>{meta.label}</span>
                        {sk && (
                          <span style={{ color: "#FDA4AF" }}>• Скин</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <button
                      type="button"
                      aria-label={`Загрузить аватарку для ${acc.username}`}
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
                        type="button"
                        className="studio-btn"
                        style={{ padding: "6px 10px", fontSize: 12 }}
                        onClick={() => onSelectAccount(acc.id)}
                      >
                        Выбрать
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Удалить аккаунт ${acc.username}`}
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
