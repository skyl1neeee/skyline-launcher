import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
  UserPlus,
} from "lucide-react";
import { api } from "../api";
import type { Account, AccountsMutationDto, CatalogSkinItem } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { SkinViewerCanvas } from "../components/SkinViewerCanvas";
import {
  SKIN_PRESETS,
  generatePresetSkinDataUrl,
} from "../utils/skinPresets";

interface SkinsPageProps {
  activeAccount: Account | null;
  skinDataUrls: Record<string, string>;
  onAccountsMutated: (dto: AccountsMutationDto) => void;
  onGoAccounts: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

interface SkinCategoryChip {
  id: string;
  label: string;
  query: string;
}

const SKIN_CATEGORIES: SkinCategoryChip[] = [
  { id: "popular", label: "Популярные", query: "" },
  { id: "anime", label: "Аниме", query: "anime" },
  { id: "knight", label: "Рыцари", query: "knight" },
  { id: "cyber", label: "Киберпанк", query: "cyber" },
  { id: "demon", label: "Демоны", query: "demon" },
  { id: "girl", label: "Девушки", query: "girl" },
  { id: "boy", label: "Парни", query: "boy" },
  { id: "cat", label: "Коты", query: "cat" },
  { id: "hacker", label: "Хакеры", query: "hacker" },
  { id: "warrior", label: "Воины", query: "warrior" },
  { id: "skyline", label: "Фирменные Skyline", query: "__skyline__" },
];

export function SkinsPage({
  activeAccount,
  skinDataUrls,
  onAccountsMutated,
  onGoAccounts,
  onToast,
}: SkinsPageProps) {
  const [skinVariant, setSkinVariant] = useState<"classic" | "slim">(
    activeAccount?.skin_variant === "slim" ? "slim" : "classic"
  );
  const [skinBusy, setSkinBusy] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>("popular");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [items, setItems] = useState<CatalogSkinItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  useEffect(() => {
    setSkinVariant(activeAccount?.skin_variant === "slim" ? "slim" : "classic");
  }, [activeAccount?.id, activeAccount?.skin_variant]);

  const activeSkinSrc = activeAccount ? skinDataUrls[activeAccount.id] || null : null;

  const skylineItems: CatalogSkinItem[] = useMemo(() => {
    return SKIN_PRESETS.map((preset) => ({
      id: `preset-${preset.id}`,
      name: preset.name,
      texture_url: "",
      skin_data_url: generatePresetSkinDataUrl(preset),
      variant: preset.variant,
      source: "Skyline Studio",
    }));
  }, []);

  const loadCatalog = useCallback(
    async (query: string, cursor: string | null, append: boolean) => {
      if (query === "__skyline__") {
        setItems(skylineItems);
        setNextCursor(null);
        setCatalogError(null);
        setLoading(false);
        return;
      }

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setCatalogError(null);
      }

      try {
        const res = await api.searchSkinCatalog(query.trim() || null, cursor, 16);
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setNextCursor(res.next_cursor);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!append) {
          setCatalogError(msg);
          setItems([]);
        } else {
          onToast(msg, true);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [onToast, skylineItems]
  );

  useEffect(() => {
    loadCatalog("", null, false);
  }, [loadCatalog]);

  const handleCategoryClick = (chip: SkinCategoryChip) => {
    setSelectedCategory(chip.id);
    setSearchInput(chip.query === "__skyline__" ? "" : chip.query);
    setActiveQuery(chip.query);
    loadCatalog(chip.query, null, false);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    setSelectedCategory(q === "" ? "popular" : "custom");
    setActiveQuery(q);
    loadCatalog(q, null, false);
  };

  const handleVariantChange = async (next: "classic" | "slim") => {
    setSkinVariant(next);
    if (!activeAccount) return;
    try {
      const dto = await api.setSkinVariant(activeAccount.id, next);
      onAccountsMutated(dto);
    } catch {
      // keep local toggle responsive
    }
  };

  const handlePickSkinFile = async () => {
    if (!activeAccount) {
      onToast("Сначала выберите или создайте аккаунт", true);
      return;
    }
    setSkinBusy(true);
    try {
      const dto = await api.pickAndSetSkin(activeAccount.id, skinVariant);
      if (dto) {
        onAccountsMutated(dto);
        onToast(
          activeAccount.kind === "Microsoft"
            ? "Скин загружен на сервер Mojang и применён к игре!"
            : "Скин установлен для Java и Horizon (Rust)!"
        );
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setSkinBusy(false);
    }
  };

  const handleSyncAccountSkin = async () => {
    if (!activeAccount) return;
    setSkinBusy(true);
    try {
      const dto = await api.syncAccountSkin(activeAccount.id);
      if (dto) {
        onAccountsMutated(dto);
        onToast("Скин подтянут из профиля!");
      } else {
        onToast("Скин на сервере не найден", true);
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setSkinBusy(false);
    }
  };

  const handleClearSkin = async () => {
    if (!activeAccount) return;
    setSkinBusy(true);
    try {
      const dto = await api.clearAccountSkin(activeAccount.id);
      onAccountsMutated(dto);
      onToast("Пользовательский скин сброшен");
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setSkinBusy(false);
    }
  };

  const handleApplyCatalogSkin = async (item: CatalogSkinItem) => {
    if (!activeAccount) {
      onToast("Сначала создайте или выберите аккаунт во вкладке «Аккаунты»", true);
      return;
    }
    setApplyingId(item.id);
    try {
      const targetVariant =
        item.variant === "slim" || item.variant === "classic"
          ? item.variant
          : skinVariant;
      const dto = await api.setSkinFromDataUrl(
        activeAccount.id,
        item.skin_data_url,
        targetVariant
      );
      setSkinVariant(targetVariant);
      onAccountsMutated(dto);
      onToast(
        activeAccount.kind === "Microsoft"
          ? `Скин «${item.name}» загружен в Mojang и готов к запуску!`
          : `Скин «${item.name}» установлен! Откроется и в Java, и в Horizon Rust.`
      );
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Editorial Header */}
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
          <div className="page-kicker">
            ОНЛАЙН-БАЗА СКИНОВ · MINESKIN + MOJANG + ELY.BY
          </div>
          <h1 className="page-title">Скины</h1>
          <p className="page-subtitle">
            Ищите скины из онлайн-базы или по нику игрока, вращайте 3D-превью и применяйте в 1 клик для Java и Horizon (Rust).
          </p>
        </div>
      </div>

      {/* Active Player Skin Studio Bar */}
      {activeAccount ? (
        <SpotlightCard
          style={{
            padding: "16px 20px",
            borderRadius: 20,
            borderColor: "rgba(var(--accent-rgb), 0.28)",
            background:
              "linear-gradient(135deg, rgba(var(--accent-rgb), 0.08), rgba(14, 18, 28, 0.86))",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 18,
              flexWrap: "wrap",
            }}
          >
            <SkinViewerCanvas
              skinSrc={activeSkinSrc}
              username={activeAccount.username}
              variant={skinVariant}
              width={116}
              height={146}
              interactive={true}
            />

            <div
              style={{
                flex: 1,
                minWidth: 240,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <span className="font-display" style={{ fontSize: 19, fontWeight: 700 }}>
                  {activeAccount.username}
                </span>
                <span
                  className="font-mono"
                  style={{
                    fontSize: 10.5,
                    padding: "3px 9px",
                    borderRadius: 999,
                    background: "rgba(255,255,255,0.07)",
                    border: "1px solid rgba(255,255,255,0.14)",
                    color: "var(--accent)",
                  }}
                >
                  {activeAccount.kind === "Microsoft"
                    ? "Mojang / Microsoft"
                    : activeAccount.kind === "ElyBy"
                    ? "Ely.by"
                    : activeAccount.kind === "SkylineCloud"
                    ? "Skyline Cloud"
                    : "Оффлайн"}
                </span>
                <span
                  className="font-mono"
                  style={{ fontSize: 11, color: "var(--text-secondary)" }}
                >
                  {activeSkinSrc
                    ? `Текущий скин: ${skinVariant === "slim" ? "Slim (Alex)" : "Classic (Steve)"}`
                    : "Стандартный скин"}
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div className="studio-tabs-pill" style={{ padding: 3 }}>
                  {(["classic", "slim"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`studio-tab-item ${skinVariant === v ? "active" : ""}`}
                      onClick={() => handleVariantChange(v)}
                      style={{ padding: "5px 12px", fontSize: 12 }}
                    >
                      {v === "classic" ? "Classic" : "Slim"}
                    </button>
                  ))}
                </div>

                <MagneticButton
                  className="studio-btn studio-btn-jade"
                  style={{ padding: "8px 15px", fontSize: 12.5 }}
                  disabled={skinBusy}
                  onClick={handlePickSkinFile}
                >
                  <Upload size={14} />
                  {skinBusy ? "Загрузка..." : "Загрузить .png"}
                </MagneticButton>

                {(activeAccount.kind === "ElyBy" || activeAccount.kind === "Microsoft") && (
                  <button
                    type="button"
                    className="studio-btn"
                    style={{ padding: "8px 14px", fontSize: 12.5 }}
                    disabled={skinBusy}
                    onClick={handleSyncAccountSkin}
                  >
                    <RefreshCw size={14} />
                    {activeAccount.kind === "ElyBy" ? "Подтянуть с Ely.by" : "Подтянуть с Mojang"}
                  </button>
                )}

                {activeSkinSrc && (
                  <button
                    type="button"
                    className="studio-btn studio-btn-danger"
                    style={{ padding: "8px 12px", fontSize: 12.5 }}
                    disabled={skinBusy}
                    onClick={handleClearSkin}
                  >
                    <RotateCcw size={14} />
                    Сбросить
                  </button>
                )}
              </div>
            </div>
          </div>
        </SpotlightCard>
      ) : (
        <SpotlightCard
          style={{
            padding: 18,
            borderRadius: 18,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
            Чтобы применять скины к игре, сначала добавьте или выберите аккаунт.
          </div>
          <MagneticButton
            className="studio-btn studio-btn-jade"
            style={{ padding: "9px 16px" }}
            onClick={onGoAccounts}
          >
            <UserPlus size={15} />
            Перейти к аккаунтам
          </MagneticButton>
        </SpotlightCard>
      )}

      {/* Search & Category Filters */}
      <SpotlightCard style={{ padding: 16, borderRadius: 20 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <form
            onSubmit={handleSearchSubmit}
            style={{ display: "flex", gap: 10, alignItems: "center" }}
          >
            <div style={{ position: "relative", flex: 1 }}>
              <Search
                size={15}
                color="var(--text-muted)"
                style={{
                  position: "absolute",
                  left: 13,
                  top: "50%",
                  transform: "translateY(-50%)",
                  pointerEvents: "none",
                }}
              />
              <input
                className="studio-input"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Поиск по базе скинов или нику игрока (например: knight, anime, dream, Notch)..."
                style={{ paddingLeft: 38 }}
              />
            </div>
            <MagneticButton
              type="submit"
              disabled={loading}
              className="studio-btn studio-btn-jade"
              style={{ padding: "10px 18px" }}
            >
              {loading ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
              Найти
            </MagneticButton>
          </form>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
            {SKIN_CATEGORIES.map((chip) => {
              const active = selectedCategory === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleCategoryClick(chip)}
                  className={`studio-tab-item ${active ? "active" : ""}`}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 999,
                    fontSize: 12,
                    border: active
                      ? "1px solid rgba(var(--accent-rgb), 0.55)"
                      : "1px solid rgba(255,255,255,0.09)",
                    background: active
                      ? "rgba(var(--accent-rgb), 0.14)"
                      : "rgba(255,255,255,0.03)",
                  }}
                >
                  {chip.id === "skyline" && <Sparkles size={12} color="var(--accent)" />}
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>
      </SpotlightCard>

      {/* Catalog Grid */}
      {loading ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            padding: 48,
            color: "var(--text-secondary)",
          }}
        >
          <Loader2 size={20} className="spin" color="var(--accent)" />
          <span>Загружаем скины из онлайн-базы...</span>
        </div>
      ) : catalogError ? (
        <SpotlightCard
          style={{
            padding: 24,
            borderRadius: 18,
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div style={{ fontSize: 13.5, color: "#FDA4AF" }}>{catalogError}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="studio-btn studio-btn-jade"
              onClick={() => loadCatalog(activeQuery, null, false)}
            >
              <RefreshCw size={14} />
              Повторить
            </button>
            <button
              type="button"
              className="studio-btn"
              onClick={() => handleCategoryClick(SKIN_CATEGORIES[SKIN_CATEGORIES.length - 1])}
            >
              <Sparkles size={14} color="var(--accent)" />
              Открыть фирменные скины Skyline
            </button>
          </div>
        </SpotlightCard>
      ) : items.length === 0 ? (
        <SpotlightCard style={{ padding: 28, borderRadius: 18, textAlign: "center" }}>
          <div style={{ fontSize: 14, color: "var(--text-secondary)" }}>
            По запросу «{activeQuery}» ничего не найдено. Попробуйте другой запрос на английском или ник игрока.
          </div>
        </SpotlightCard>
      ) : (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(176px, 1fr))",
              gap: 14,
            }}
          >
            {items.map((item) => {
              const isApplied = Boolean(
                activeSkinSrc && activeSkinSrc === item.skin_data_url
              );
              const isBusy = applyingId === item.id;
              return (
                <SpotlightCard
                  key={item.id}
                  style={{
                    padding: 12,
                    borderRadius: 18,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 10,
                    borderColor: isApplied
                      ? "rgba(var(--accent-rgb), 0.58)"
                      : undefined,
                  }}
                >
                  <SkinViewerCanvas
                    skinSrc={item.skin_data_url}
                    username={item.name}
                    variant={item.variant === "slim" ? "slim" : "classic"}
                    width={126}
                    height={156}
                    compact={true}
                    interactive={true}
                  />

                  <div style={{ width: "100%", textAlign: "center", minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: "#F8FAFC",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={item.name}
                    >
                      {item.name}
                    </div>
                    <div
                      className="font-mono"
                      style={{
                        fontSize: 10,
                        color: "var(--text-muted)",
                        marginTop: 2,
                      }}
                    >
                      {item.source}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy || !activeAccount}
                    onClick={() => handleApplyCatalogSkin(item)}
                    className={`studio-btn ${isApplied ? "" : "studio-btn-jade"}`}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      fontSize: 12,
                    }}
                  >
                    {isBusy ? (
                      <>
                        <Loader2 size={13} className="spin" />
                        Установка...
                      </>
                    ) : isApplied ? (
                      <>
                        <Check size={13} color="var(--accent)" />
                        Установлен
                      </>
                    ) : (
                      "Применить"
                    )}
                  </button>
                </SpotlightCard>
              );
            })}
          </div>

          {nextCursor && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 4 }}>
              <MagneticButton
                className="studio-btn"
                style={{ padding: "10px 24px" }}
                disabled={loadingMore}
                onClick={() => loadCatalog(activeQuery, nextCursor, true)}
              >
                {loadingMore ? (
                  <>
                    <Loader2 size={15} className="spin" />
                    Загрузка...
                  </>
                ) : (
                  "Загрузить ещё скины"
                )}
              </MagneticButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}
