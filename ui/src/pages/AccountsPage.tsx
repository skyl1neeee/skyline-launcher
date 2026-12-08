import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  Check,
  Cloud,
  Copy,
  Crown,
  Dices,
  ExternalLink,
  Eye,
  EyeOff,
  Gamepad2,
  Link2,
  LogIn,
  RotateCcw,
  Shield,
  Trash2,
  Unlink,
  UserPlus,
} from "lucide-react";
import { api } from "../api";
import type { Account, AccountsMutationDto, LinkedAccountDto } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { PixelAvatar } from "../components/PixelAvatar";
import { SkinViewerCanvas } from "../components/SkinViewerCanvas";
import { SwipeCardDeck } from "../components/SwipeCardDeck";
import type { SwipeDeckCardItem } from "../components/SwipeCardDeck";
import { FirstTimeTagModal } from "../components/FirstTimeTagModal";
import { deriveThemeShade } from "../utils/themeColors";

const RANDOM_PREFIXES = ["Obsidian", "Jade", "Nether", "Ender", "Vortex", "Astra", "Frost", "Krypton"];
const RANDOM_SUFFIXES = ["Craft", "Blade", "Fox", "Runner", "Knight", "Core", "Walker", "Pulse"];

interface AccountsPageProps {
  accounts: Account[];
  selectedAccountId: string | null;
  avatarDataUrls: Record<string, string>;
  skinDataUrls: Record<string, string>;
  onCloudRegister: (username: string, password: string, email: string | null) => Promise<void>;
  onCloudLogin: (login: string, password: string) => Promise<void>;
  onCreateOffline: (nick: string) => Promise<Account | null>;
  onLoginEly: (
    login: string,
    pass: string,
    totp: string | null
  ) => Promise<{
    ok: boolean;
    needsTwoFactor: boolean;
    error: string | null;
    account?: Account | null;
  }>;
  onSelectAccount: (id: string) => void;
  onDeleteAccount: (id: string) => void;
  onPickAvatar: (id: string) => Promise<void>;
  onClearAvatar: (id: string) => Promise<void>;
  onAccountsMutated: (dto: AccountsMutationDto) => void;
  onToast: (msg: string, isError?: boolean) => void;
  themeAccentHex?: string;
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
  themeAccentHex = "#7C9CFF",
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
  const [showAddAccount, setShowAddAccount] = useState(accounts.length === 0);
  const [msBusy, setMsBusy] = useState(false);
  const [msError, setMsError] = useState<string | null>(null);
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccountDto[]>([]);
  const [linkBusyId, setLinkBusyId] = useState<string | null>(null);
  const [pendingTagPrompt, setPendingTagPrompt] = useState<{
    accountId: string;
    providerLabel: string;
    suggestedTag: string;
  } | null>(null);
  const syncedIdsRef = useRef<Set<string>>(new Set());

  const activeAccount =
    accounts.find((a) => a.id === selectedAccountId) || accounts[0] || null;

  const activeIsDbConnected = Boolean(
    activeAccount &&
      activeAccount.remote_user_id &&
      (activeAccount.kind === "SkylineCloud" || activeAccount.cloud_access_token)
  );

  const loadLinkedAccounts = async () => {
    if (!activeIsDbConnected) {
      setLinkedAccounts([]);
      return;
    }
    try {
      const list = await api.cloudListLinked();
      setLinkedAccounts(list);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    loadLinkedAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAccount?.id, activeAccount?.remote_user_id, activeAccount?.cloud_access_token]);

  const providerTitle = (kind: Account["kind"] | string) => {
    if (kind === "ElyBy" || kind === "elyby") return "Ely.by";
    if (kind === "Microsoft" || kind === "microsoft") return "Mojang / Microsoft";
    if (kind === "SkylineCloud" || kind === "skyline") return "Skyline Cloud";
    return "Оффлайн";
  };

  const resolveAccountInDb = async (acc: Account) => {
    try {
      const res = await api.cloudOAuthResolve(acc.id);
      if (res.needs_nickname) {
        setPendingTagPrompt({
          accountId: acc.id,
          providerLabel: providerTitle(acc.kind),
          suggestedTag: res.suggested_username || acc.username,
        });
      } else if (res.config) {
        onAccountsMutated({
          config: res.config,
          avatar_data_urls: res.avatar_data_urls || {},
          skin_data_urls: res.skin_data_urls || {},
        });
        setLinkedAccounts(res.linked_accounts);
        const tag =
          res.config.accounts.find((a) => a.id === acc.id)?.cloud_username || acc.username;
        onToast(`Вход в единый профиль @${tag} выполнен!`);
      }
    } catch (e) {
      onToast(`Не удалось связать профиль с БД: ${e}`, true);
    }
  };

  // Automatically sync skin from Ely.by / Mojang once per session for existing accounts missing a skin.
  useEffect(() => {
    let alive = true;
    for (const acc of accounts) {
      if (
        (acc.kind === "ElyBy" || acc.kind === "Microsoft") &&
        !skinDataUrls[acc.id] &&
        !syncedIdsRef.current.has(acc.id)
      ) {
        syncedIdsRef.current.add(acc.id);
        api
          .syncAccountSkin(acc.id)
          .then((dto) => {
            if (alive && dto) onAccountsMutated(dto);
          })
          .catch(() => {});
      }
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts]);

  // After the first account is added the sign-in cards collapse into a single "Add account" button.
  const accountsCount = accounts.length;
  const prevAccountsCount = useRef(accountsCount);
  useEffect(() => {
    if (accountsCount === 0) {
      setShowAddAccount(true);
    } else if (accountsCount > prevAccountsCount.current) {
      setShowAddAccount(false);
    }
    prevAccountsCount.current = accountsCount;
  }, [accountsCount]);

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
      const created = await onCreateOffline(offlineNick);
      setOfflineNick("");
      if (created && !created.cloud_access_token) {
        await resolveAccountInDb(created);
      }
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
        if (res.account && !res.account.cloud_access_token) {
          await resolveAccountInDb(res.account);
        }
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

  const shades = useMemo(
    () => ({
      skyline: deriveThemeShade(themeAccentHex, 0, 1.0, 0),
      elyby: deriveThemeShade(themeAccentHex, -16, 0.92, 2),
      microsoft: deriveThemeShade(themeAccentHex, 18, 0.88, -1),
      offline: deriveThemeShade(themeAccentHex, -8, 0.5, 4),
    }),
    [themeAccentHex]
  );

  const badgeStyle = (kind: Account["kind"]) => {
    if (kind === "Microsoft") {
      return {
        color: shades.microsoft.hex,
        label: "Mojang / Microsoft",
        spotlight: "ОФИЦИАЛЬНЫЙ АККАУНТ MOJANG • ЛИЦЕНЗИОННЫЙ ВХОД",
        bg: shades.microsoft.spotlightBg,
      };
    }
    if (kind === "SkylineCloud") {
      return {
        color: shades.skyline.hex,
        label: "Skyline Cloud",
        spotlight: "АКТИВНЫЙ SKYLINE CLOUD • СИНХРОНИЗАЦИЯ ПРОФИЛЯ И СКИНА",
        bg: shades.skyline.spotlightBg,
      };
    }
    if (kind === "ElyBy") {
      return {
        color: shades.elyby.hex,
        label: "Ely.by",
        spotlight: "АКТИВНЫЙ ELY.BY ПРОФИЛЬ • AUTHLIB-INJECTOR ВКЛЮЧЁН",
        bg: shades.elyby.spotlightBg,
      };
    }
    return {
      color: shades.offline.hex,
      label: "Оффлайн",
      spotlight: "АКТИВНЫЙ ОФФЛАЙН-ПРОФИЛЬ",
      bg: shades.offline.spotlightBg,
    };
  };

  const deckCards: SwipeDeckCardItem[] = useMemo(
    () => [
      {
        id: "skyline-cloud",
        brandLabel: "Skyline Cloud",
        title: cloudMode === "register" ? "Добро пожаловать" : "С возвращением",
        subtitle:
          cloudMode === "register"
            ? "Регистрация в облаке Skyline — бесплатно и с друзьями"
            : "Войдите в свой аккаунт Skyline Cloud",
        accentColor: shades.skyline.hex,
        accentGlow: shades.skyline.glow,
        headerGradient: shades.skyline.headerGradient,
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
                background: shades.skyline.ctaGradient,
                color: shades.skyline.fg,
                boxShadow: `0 8px 22px ${shades.skyline.glow}`,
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
                color: shades.skyline.hex,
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
        accentColor: shades.elyby.hex,
        accentGlow: shades.elyby.glow,
        headerGradient: shades.elyby.headerGradient,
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
                background: shades.elyby.ctaGradient,
                color: shades.elyby.fg,
                boxShadow: `0 10px 26px ${shades.elyby.glow}`,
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
                color: shades.elyby.hex,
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
        accentColor: shades.microsoft.hex,
        accentGlow: shades.microsoft.glow,
        headerGradient: shades.microsoft.headerGradient,
        brandIcon: <Gamepad2 size={18} />,
        medallionIcon: <LogIn size={22} />,
        renderContent: () => (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div
              style={{
                padding: "14px 16px",
                borderRadius: 16,
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.08)",
                fontSize: 12.5,
                color: "var(--text-secondary)",
                lineHeight: 1.55,
                textAlign: "center",
              }}
            >
              Откроется официальное окно входа Microsoft. После подтверждения скин, UUID и
              сессия подтянутся автоматически.
            </div>

            <button
              type="button"
              disabled={msBusy}
              className="deck-cta"
              style={{
                background: shades.microsoft.ctaGradient,
                color: shades.microsoft.fg,
                boxShadow: `0 10px 26px ${shades.microsoft.glow}`,
              }}
              onClick={async () => {
                setMsBusy(true);
                setMsError(null);
                try {
                  const dto = await api.msInteractiveLogin();
                  onAccountsMutated(dto);
                  setShowAddAccount(false);
                  onToast("Официальный аккаунт Mojang подключён!");
                  const msAcc = dto.config.accounts.find(
                    (a) => a.id === dto.config.selected_account_id
                  );
                  if (msAcc && !msAcc.cloud_access_token) {
                    await resolveAccountInDb(msAcc);
                  }
                } catch (e) {
                  setMsError(e instanceof Error ? e.message : String(e));
                } finally {
                  setMsBusy(false);
                }
              }}
            >
              <LogIn size={15} />
              {msBusy ? "Выполняется вход..." : "Войти через Microsoft"}
            </button>

            {msError && (
              <div style={{ fontSize: 12, color: "#FDA4AF", textAlign: "center" }}>
                {msError}
              </div>
            )}
          </div>
        ),
        renderFooter: () => (
          <span>Официальный вход Microsoft Live OAuth 2.0 (без лишних кодов)</span>
        ),
      },

      {
        id: "offline-profile",
        brandLabel: "Оффлайн",
        title: "Локальный профиль",
        subtitle: "Игра без интернета со своим локальным скином",
        accentColor: shades.offline.hex,
        accentGlow: shades.offline.glow,
        headerGradient: shades.offline.headerGradient,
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
                <Dices size={16} color={shades.offline.hex} />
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
                background: shades.offline.ctaGradient,
                color: shades.offline.fg,
                boxShadow: `0 10px 24px ${shades.offline.glow}`,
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
      msBusy,
      msError,
      offlineNick,
      creatingOffline,
      shades,
    ]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div className="page-kicker">ПРОФИЛИ И АВТОРИЗАЦИЯ</div>
        <h1 className="page-title">Аккаунты</h1>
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

      {/* Sign-in cards: smooth animated expand/collapse from "Add account" button */}
      <AnimatePresence mode="wait" initial={false}>
        {accounts.length > 0 && !showAddAccount ? (
          <motion.div
            key="add-account-collapsed"
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.95 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <MagneticButton
              className="studio-btn studio-btn-jade"
              style={{ padding: "11px 18px", fontSize: 13.5 }}
              onClick={() => setShowAddAccount(true)}
            >
              <UserPlus size={16} />
              Добавить аккаунт
            </MagneticButton>
          </motion.div>
        ) : (
          <motion.div
            key="add-account-deck"
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.96 }}
            transition={{
              type: "spring",
              stiffness: 300,
              damping: 26,
              mass: 0.9,
            }}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            {accounts.length > 0 && (
              <div>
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
            <SwipeCardDeck
              cards={deckCards}
              activeIndex={deckIndex}
              onChangeIndex={setDeckIndex}
            />
          </motion.div>
        )}
      </AnimatePresence>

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

        {/* Unified DB Multi-Linking Panel */}
        {activeAccount && (
          <SpotlightCard
            style={{
              padding: "14px 16px",
              borderRadius: 16,
              marginBottom: 14,
              borderColor: activeIsDbConnected
                ? "rgba(var(--accent-rgb), 0.3)"
                : "rgba(245, 158, 11, 0.3)",
            }}
          >
            {activeIsDbConnected ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Link2 size={15} color="var(--accent)" />
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: "#F1F5F9" }}>
                      Единый профиль БД: @{activeAccount.cloud_username || activeAccount.username}
                    </span>
                    <span
                      className="font-mono"
                      style={{
                        fontSize: 10,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: "rgba(52, 211, 153, 0.14)",
                        color: "#34D399",
                      }}
                    >
                      ПОДКЛЮЧЁН К БД
                    </span>
                  </div>
                  <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                    Привязано способов входа: {linkedAccounts.length || 1}
                  </span>
                </div>

                {linkedAccounts.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {linkedAccounts.map((la) => (
                      <div
                        key={la.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "6px 10px",
                          borderRadius: 10,
                          background: "rgba(255,255,255,0.04)",
                          border: "1px solid rgba(255,255,255,0.08)",
                          fontSize: 12,
                        }}
                      >
                        <span style={{ fontWeight: 600, color: "#F1F5F9" }}>
                          {providerTitle(la.provider)}
                        </span>
                        <span className="font-mono" style={{ color: "var(--text-secondary)", fontSize: 11 }}>
                          {la.provider_username}
                        </span>
                        {linkedAccounts.length > 1 && (
                          <button
                            type="button"
                            title="Отвязать провайдер"
                            disabled={linkBusyId === la.id}
                            onClick={async () => {
                              setLinkBusyId(la.id);
                              try {
                                const dto = await api.cloudUnlinkAccount(
                                  la.provider,
                                  la.provider_account_id
                                );
                                onAccountsMutated({
                                  config: dto.config,
                                  avatar_data_urls: dto.avatar_data_urls,
                                  skin_data_urls: dto.skin_data_urls,
                                });
                                setLinkedAccounts(dto.linked_accounts);
                                onToast(`Провайдер ${providerTitle(la.provider)} отвязан`);
                              } catch (e) {
                                onToast(String(e), true);
                              } finally {
                                setLinkBusyId(null);
                              }
                            }}
                            style={{
                              background: "none",
                              border: "none",
                              color: "#FDA4AF",
                              cursor: "pointer",
                              padding: 2,
                              display: "inline-flex",
                            }}
                          >
                            <Unlink size={12} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Other local accounts available to link */}
                {accounts.some((other) => other.remote_user_id !== activeAccount.remote_user_id) && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                      paddingTop: 6,
                      borderTop: "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                      Привязать другой аккаунт к этому профилю:
                    </span>
                    {accounts
                      .filter((other) => other.remote_user_id !== activeAccount.remote_user_id)
                      .map((other) => (
                        <button
                          key={other.id}
                          type="button"
                          className="studio-btn"
                          style={{ padding: "5px 10px", fontSize: 11.5 }}
                          disabled={linkBusyId === other.id}
                          onClick={async () => {
                            setLinkBusyId(other.id);
                            try {
                              const dto = await api.cloudLinkAccount(other.id);
                              onAccountsMutated({
                                config: dto.config,
                                avatar_data_urls: dto.avatar_data_urls,
                                skin_data_urls: dto.skin_data_urls,
                              });
                              setLinkedAccounts(dto.linked_accounts);
                              onToast(
                                `Аккаунт «${other.username}» (${providerTitle(other.kind)}) привязан к вашему профилю!`
                              );
                            } catch (e) {
                              onToast(String(e), true);
                            } finally {
                              setLinkBusyId(null);
                            }
                          }}
                        >
                          <Link2 size={12} />
                          {linkBusyId === other.id
                            ? "Привязка..."
                            : `${other.username} (${providerTitle(other.kind)})`}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5, color: "#F1F5F9" }}>
                    Профиль «{activeAccount.username}» ещё не привязан к базе данных
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                    Задайте уникальный тег (без пароля), чтобы открыть вкладку «Друзья», «Играть вместе» и мульти-привязку.
                  </div>
                </div>
                <button
                  type="button"
                  className="studio-btn studio-btn-jade"
                  style={{ padding: "8px 14px", fontSize: 12.5 }}
                  onClick={() => resolveAccountInDb(activeAccount)}
                >
                  <Link2 size={14} />
                  Подключить к БД
                </button>
              </div>
            )}
          </SpotlightCard>
        )}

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
                        }}
                      >
                        {meta.label}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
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
      <FirstTimeTagModal
        open={Boolean(pendingTagPrompt)}
        providerLabel={pendingTagPrompt?.providerLabel || ""}
        suggestedTag={pendingTagPrompt?.suggestedTag || ""}
        onSkip={() => setPendingTagPrompt(null)}
        onSubmitTag={async (tag) => {
          if (!pendingTagPrompt) return;
          const dto = await api.cloudOAuthComplete(pendingTagPrompt.accountId, tag);
          onAccountsMutated({
            config: dto.config,
            avatar_data_urls: dto.avatar_data_urls,
            skin_data_urls: dto.skin_data_urls,
          });
          setLinkedAccounts(dto.linked_accounts);
          setPendingTagPrompt(null);
          onToast(`Уникальный тег @${tag} сохранён — доступ в друзья и мультиплеер открыт!`);
        }}
      />
    </div>
  );
}
