import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  Cpu,
  Download,
  FolderOpen,
  Layers,
  Package,
  Plus,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, formatBytes, formatDownloads } from "../api";
import type {
  HorizonExtrasSettings,
  HorizonModsState,
  HorizonRemoteMod,
  InstalledMod,
  Instance,
  ModrinthHit,
} from "../types";
import { SpotlightCard } from "./SpotlightCard";
import { MagneticButton } from "./MagneticButton";

interface HorizonModsViewProps {
  instances: Instance[];
  activeInstance: Instance;
  onSelectInstance: (id: string) => void;
  onModsUpdated: (mods: InstalledMod[]) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onGoProfiles: () => void;
}

type HorizonFilterKind =
  | "ready"
  | "mods"
  | "shaders"
  | "resourcepacks"
  | "datapacks"
  | "native"
  | "all";

const PAGE_SIZE = 24;

function kindBadgeMeta(mod: HorizonRemoteMod): {
  label: string;
  color: string;
  bg: string;
} {
  if (mod.requires_sdk || mod.kind === "native-mod") {
    return {
      label: "Native · нужен SDK",
      color: "#FBBF24",
      bg: "rgba(245, 158, 11, 0.14)",
    };
  }
  if (mod.kind === "shader" || mod.kind === "shaderpack") {
    return {
      label: "Шейдер",
      color: "#A78BFA",
      bg: "rgba(167, 139, 250, 0.14)",
    };
  }
  if (mod.kind === "resourcepack") {
    return {
      label: "Ресурс-пак",
      color: "#60A5FA",
      bg: "rgba(96, 165, 250, 0.14)",
    };
  }
  if (mod.kind === "datapack") {
    return {
      label: "Датапак",
      color: "#34D399",
      bg: "rgba(52, 211, 153, 0.14)",
    };
  }
  if (mod.runtime === "wasm") {
    return {
      label: "WASM · Готов",
      color: "var(--accent)",
      bg: "rgba(var(--accent-rgb), 0.14)",
    };
  }
  return {
    label: "Content · Готов",
    color: "#34D399",
    bg: "rgba(52, 211, 153, 0.14)",
  };
}

export function HorizonModsView({
  instances,
  activeInstance,
  onSelectInstance,
  onModsUpdated,
  onNotify,
}: HorizonModsViewProps) {
  const [subTab, setSubTab] = useState<"catalog" | "installed" | "extras" | "packs">(
    "catalog"
  );
  const [state, setState] = useState<HorizonModsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Horizon official catalog state
  const [catalogQuery, setCatalogQuery] = useState("");
  const [filterKind, setFilterKind] = useState<HorizonFilterKind>("ready");
  const [sortBy, setSortBy] = useState<"ready" | "name" | "newest">("ready");
  const [page, setPage] = useState(0);
  const [installingRemoteId, setInstallingRemoteId] = useState<string | null>(null);

  // Installed filter
  const [localFilter, setLocalFilter] = useState("");

  // Modrinth Shader / ResourcePack search fallback
  const [packType, setPackType] = useState<"shader" | "resourcepack">("shader");
  const [packQuery, setPackQuery] = useState("");
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [searchingPacks, setSearchingPacks] = useState(false);
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);

  const syncSidebarAndHomeMods = async () => {
    try {
      const list = await api.listInstalledMods(activeInstance.id);
      onModsUpdated(list);
    } catch {
      // non-fatal
    }
  };

  const reload = async () => {
    setLoading(true);
    try {
      const s = await api.getHorizonMods(activeInstance.id);
      setState(s);
      await syncSidebarAndHomeMods();
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(0);
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeInstance.id]);

  useEffect(() => {
    if (subTab === "packs" && hits.length === 0) {
      runPackSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, packType]);

  const installedLookup = useMemo(() => {
    const byId = new Map<string, { enabled: boolean; file_name: string }>();
    const byStem = new Map<string, { enabled: boolean; file_name: string }>();
    for (const m of state?.hmods ?? []) {
      const cleanId = m.id.includes(":") ? m.id.split(":").pop() || m.id : m.id;
      byId.set(cleanId.toLowerCase(), { enabled: m.enabled, file_name: m.file_name });
      byStem.set(m.file_name.toLowerCase(), { enabled: m.enabled, file_name: m.file_name });
    }
    return { byId, byStem };
  }, [state?.hmods]);

  const filterCounts = useMemo(() => {
    const all = state?.remote_mods ?? [];
    return {
      ready: all.filter((m) => !m.requires_sdk).length,
      mods: all.filter(
        (m) =>
          !m.requires_sdk &&
          m.kind !== "shader" &&
          m.kind !== "shaderpack" &&
          m.kind !== "resourcepack" &&
          m.kind !== "datapack"
      ).length,
      shaders: all.filter((m) => m.kind === "shader" || m.kind === "shaderpack").length,
      resourcepacks: all.filter((m) => m.kind === "resourcepack").length,
      datapacks: all.filter((m) => m.kind === "datapack").length,
      native: all.filter((m) => m.requires_sdk).length,
      all: all.length,
    };
  }, [state?.remote_mods]);

  const filteredRemoteMods = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    const list = (state?.remote_mods ?? []).filter((m) => {
      if (filterKind === "ready" && m.requires_sdk) return false;
      if (
        filterKind === "mods" &&
        (m.requires_sdk ||
          m.kind === "shader" ||
          m.kind === "shaderpack" ||
          m.kind === "resourcepack" ||
          m.kind === "datapack")
      ) {
        return false;
      }
      if (filterKind === "shaders" && m.kind !== "shader" && m.kind !== "shaderpack") {
        return false;
      }
      if (filterKind === "resourcepacks" && m.kind !== "resourcepack") return false;
      if (filterKind === "datapacks" && m.kind !== "datapack") return false;
      if (filterKind === "native" && !m.requires_sdk) return false;

      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.author.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q)) ||
        m.categories.some((c) => c.toLowerCase().includes(q))
      );
    });

    const sorted = [...list];
    if (sortBy === "name") {
      sorted.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    } else if (sortBy === "newest") {
      sorted.sort((a, b) => b.published.localeCompare(a.published));
    } else {
      sorted.sort((a, b) => {
        if (a.requires_sdk !== b.requires_sdk) return a.requires_sdk ? 1 : -1;
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
    }
    return sorted;
  }, [state?.remote_mods, catalogQuery, filterKind, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredRemoteMods.length / PAGE_SIZE));
  const pagedRemoteMods = useMemo(
    () => filteredRemoteMods.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    [filteredRemoteMods, page]
  );

  const filteredLocalMods = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    return (state?.hmods ?? []).filter((m) => {
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.file_name.toLowerCase().includes(q) ||
        m.kind.toLowerCase().includes(q)
      );
    });
  }, [state?.hmods, localFilter]);

  const updateExtras = async (patch: Partial<HorizonExtrasSettings>) => {
    if (!state) return;
    const next = { ...state.extras, ...patch };
    setState({ ...state, extras: next });
    setSaving(true);
    try {
      const updatedState = await api.saveHorizonExtras(activeInstance.id, next);
      setState(updatedState);
      await syncSidebarAndHomeMods();
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setSaving(false);
    }
  };

  const runPackSearch = async () => {
    setSearchingPacks(true);
    try {
      const resp = await api.searchMods({
        query: packQuery,
        mcVersion: "",
        loader: "Vanilla",
        projectType: packType,
        sort: "downloads",
        offset: 0,
        limit: 18,
      });
      setHits(resp.hits);
    } catch (e) {
      onNotify(String(e), true);
    } finally {
      setSearchingPacks(false);
    }
  };

  const handleInstallRemote = async (rm: HorizonRemoteMod) => {
    setInstallingRemoteId(rm.id);
    try {
      const updated = await api.installHorizonRemoteMod(
        activeInstance.id,
        rm.id,
        rm.download_url,
        rm.kind,
        rm.file_name
      );
      setState(updated);
      await syncSidebarAndHomeMods();
      onNotify(`Установлено для Horizon: ${rm.name}`);
    } catch (e) {
      onNotify(`Ошибка установки «${rm.name}»: ${e}`, true);
    } finally {
      setInstallingRemoteId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, height: "100%" }}>
      {/* Header matching Java ModsPage */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div className="page-kicker">
            HORIZON RUST REGISTRY · {activeInstance.mc_version}
          </div>
          <h1 className="page-title">Моды и дополнения (Rust)</h1>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <select
            className="studio-input"
            style={{ width: "auto", minWidth: 210 }}
            value={activeInstance.id}
            onChange={(e) => onSelectInstance(e.target.value)}
          >
            {instances.map((inst) => (
              <option key={inst.id} value={inst.id} style={{ background: "#0B0E17" }}>
                {inst.name} ({inst.mc_version} •{" "}
                {inst.engine === "RustHorizon" ? "Rust" : inst.loader})
              </option>
            ))}
          </select>

          <button
            className="studio-btn"
            onClick={() => api.openInstanceFolder(activeInstance.id)}
          >
            <FolderOpen size={14} />
            Папка Horizon
          </button>

          <MagneticButton
            className="studio-btn"
            onClick={async () => {
              try {
                const updated = await api.pickAndImportHorizonMods(activeInstance.id);
                setState(updated);
                await syncSidebarAndHomeMods();
                onNotify("Пакеты .hmod обновлены.");
              } catch (e) {
                onNotify(String(e), true);
              }
            }}
          >
            <Plus size={14} />
            Импорт .hmod
          </MagneticButton>
        </div>
      </div>

      {/* Animated Subtabs */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            flexWrap: "wrap",
            gap: 2,
            padding: 4,
            borderRadius: 13,
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          {(
            [
              {
                id: "catalog",
                label: `Каталог Horizon (${state?.remote_mods.length ?? 0})`,
              },
              {
                id: "installed",
                label: `Мои моды (${state?.hmods.length ?? 0})`,
              },
              { id: "extras", label: "Встроенные модули (Extras)" },
              { id: "packs", label: "Modrinth (Шейдеры и Паки)" },
            ] as const
          ).map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                style={{
                  position: "relative",
                  padding: "8px 14px",
                  borderRadius: 9,
                  border: "none",
                  background: "transparent",
                  color: active ? "var(--btn-accent-fg, #FFFFFF)" : "var(--text-secondary)",
                  fontWeight: 600,
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                {active && (
                  <motion.div
                    layoutId="horizon-mods-subtab-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 28 }}
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: 9,
                      background: "linear-gradient(135deg, var(--accent), var(--accent-2))",
                      zIndex: 0,
                    }}
                  />
                )}
                <span style={{ position: "relative", zIndex: 1 }}>{t.label}</span>
              </button>
            );
          })}
        </div>

        <button
          className="studio-btn"
          onClick={reload}
          disabled={loading}
          style={{ fontSize: 12.5 }}
        >
          <RefreshCw size={14} className={loading ? "spin" : ""} />
          {saving ? "Сохранение..." : "Обновить каталог"}
        </button>
      </div>

      {/* TAB 1: Official Horizon Mods Catalog (dl.playhorizon.dev) */}
      {subTab === "catalog" && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            flex: 1,
            minHeight: 0,
          }}
        >
          {/* Search & Sort Bar */}
          <SpotlightCard style={{ padding: 14 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ position: "relative", flex: 1, minWidth: 230 }}>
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
                  value={catalogQuery}
                  onChange={(e) => {
                    setCatalogQuery(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Поиск по каталогу Horizon (Zoom, FPS, Keystrokes, шейдеры, карта...)"
                />
              </div>

              <select
                className="studio-input"
                style={{ width: "auto", minWidth: 205 }}
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as "ready" | "name" | "newest");
                  setPage(0);
                }}
              >
                <option value="ready" style={{ background: "#0B0E17" }}>
                  Сначала готовые (без SDK)
                </option>
                <option value="name" style={{ background: "#0B0E17" }}>
                  По названию (А–Я)
                </option>
                <option value="newest" style={{ background: "#0B0E17" }}>
                  Сначала новые
                </option>
              </select>
            </div>

            {/* Category Filter Chips */}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              {(
                [
                  { id: "ready", label: `Готовые сразу (${filterCounts.ready})` },
                  { id: "mods", label: `Моды WASM/Content (${filterCounts.mods})` },
                  { id: "shaders", label: `Шейдеры (${filterCounts.shaders})` },
                  { id: "resourcepacks", label: `Ресурс-паки (${filterCounts.resourcepacks})` },
                  { id: "datapacks", label: `Датапаки (${filterCounts.datapacks})` },
                  { id: "native", label: `Native / нужен SDK (${filterCounts.native})` },
                  { id: "all", label: `Все (${filterCounts.all})` },
                ] as const
              ).map((chip) => {
                const active = filterKind === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setFilterKind(chip.id);
                      setPage(0);
                    }}
                    className="studio-btn"
                    style={{
                      padding: "5px 11px",
                      fontSize: 11.5,
                      borderColor: active ? "rgba(var(--accent-rgb), 0.5)" : undefined,
                      background: active ? "rgba(var(--accent-rgb), 0.16)" : undefined,
                      color: active ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </SpotlightCard>

          {/* Status Strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 12,
              color: "var(--text-secondary)",
              padding: "0 4px",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <span>
              <Cpu size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              {state?.registry_note || "Загрузка каталога Horizon..."}
            </span>
            <span className="font-mono">
              Показано: {pagedRemoteMods.length} из {filteredRemoteMods.length}
            </span>
          </div>

          {/* Scrollable Catalog Grid */}
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 4 }}>
            {loading && !state ? (
              <div style={{ padding: 36, textAlign: "center", color: "var(--text-secondary)" }}>
                Загружаем официальный каталог модов Horizon (playhorizon.dev)...
              </div>
            ) : pagedRemoteMods.length === 0 ? (
              <SpotlightCard style={{ padding: 32, textAlign: "center" }}>
                <Package size={28} color="var(--text-muted)" />
                <div style={{ fontWeight: 700, marginTop: 8 }}>Моды не найдены</div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
                  Попробуйте изменить поисковый запрос или выбрать категорию «Все».
                </div>
              </SpotlightCard>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(305px, 1fr))",
                  gap: 12,
                }}
              >
                {pagedRemoteMods.map((rm) => {
                  const meta = kindBadgeMeta(rm);
                  const instMatch =
                    installedLookup.byId.get(rm.id.toLowerCase()) ||
                    installedLookup.byStem.get(rm.file_name.toLowerCase());
                  const isInstalled = Boolean(instMatch);
                  const busy = installingRemoteId === rm.id;

                  return (
                    <SpotlightCard
                      key={rm.id}
                      style={{
                        padding: 15,
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: 10,
                        borderColor: isInstalled
                          ? "rgba(var(--accent-rgb), 0.38)"
                          : undefined,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            gap: 8,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 700,
                                fontSize: 14,
                                color: "#F8FAFC",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {rm.name}
                            </div>
                            <div
                              className="font-mono"
                              style={{
                                fontSize: 10.5,
                                color: "var(--text-muted)",
                                marginTop: 2,
                              }}
                            >
                              {rm.author} · v{rm.version} · {formatBytes(rm.size_bytes)}
                            </div>
                          </div>

                          <span
                            className="font-mono"
                            style={{
                              fontSize: 10,
                              padding: "3px 8px",
                              borderRadius: 999,
                              background: meta.bg,
                              color: meta.color,
                              flexShrink: 0,
                            }}
                          >
                            {meta.label}
                          </span>
                        </div>

                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--text-secondary)",
                            marginTop: 8,
                            lineHeight: 1.45,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {rm.description || "Официальное дополнение для Minecraft Horizon Rust."}
                        </div>

                        {rm.tags.length > 0 && (
                          <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 8 }}>
                            {rm.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="font-mono"
                                style={{
                                  fontSize: 10,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(255,255,255,0.05)",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <MagneticButton
                          className={
                            isInstalled
                              ? "studio-btn"
                              : "studio-btn studio-btn-jade"
                          }
                          style={{ flex: 1, padding: "8px 12px", fontSize: 12.5 }}
                          disabled={installingRemoteId !== null}
                          onClick={() => handleInstallRemote(rm)}
                        >
                          {isInstalled ? <Check size={14} /> : <Download size={14} />}
                          {busy
                            ? "Скачивание..."
                            : isInstalled
                            ? "Переустановить ✓"
                            : rm.requires_sdk
                            ? "Скачать (SDK .hmod)"
                            : "Установить"}
                        </MagneticButton>
                      </div>
                    </SpotlightCard>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                gap: 10,
                paddingTop: 2,
              }}
            >
              <button
                className="studio-btn"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                ← Назад
              </button>
              <span className="font-mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Страница {page + 1} / {totalPages}
              </span>
              <button
                className="studio-btn"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              >
                Далее →
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Installed Horizon Mods / Shaders / Packs */}
      {subTab === "installed" && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            flex: 1,
            minHeight: 0,
          }}
        >
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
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
                value={localFilter}
                onChange={(e) => setLocalFilter(e.target.value)}
                placeholder="Фильтр установленных модов, шейдеров и паков..."
              />
            </div>

            <MagneticButton
              className="studio-btn studio-btn-jade"
              onClick={async () => {
                try {
                  const updated = await api.pickAndImportHorizonMods(activeInstance.id);
                  setState(updated);
                  await syncSidebarAndHomeMods();
                  onNotify("Пакеты .hmod обновлены.");
                } catch (e) {
                  onNotify(String(e), true);
                }
              }}
            >
              <Plus size={14} />
              Импортировать .hmod
            </MagneticButton>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 4 }}>
            {loading ? (
              <div style={{ padding: 24, color: "var(--text-secondary)" }}>
                Сканирование папок Horizon...
              </div>
            ) : filteredLocalMods.length === 0 ? (
              <SpotlightCard style={{ padding: 28, textAlign: "center" }}>
                <Sparkles size={26} color="var(--accent)" />
                <div style={{ fontWeight: 700, marginTop: 8 }}>
                  В этой сборке пока нет установленных модов Horizon
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 6 }}>
                  Откройте вкладку «Каталог Horizon», чтобы установить Zoom, FPS Counter, шейдеры
                  или любые другие дополнения в один клик.
                </div>
                <button
                  className="studio-btn studio-btn-jade"
                  style={{ marginTop: 14 }}
                  onClick={() => setSubTab("catalog")}
                >
                  Открыть каталог Horizon
                </button>
              </SpotlightCard>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {filteredLocalMods.map((m) => {
                  return (
                    <SpotlightCard
                      key={`${m.folder || "hmod"}-${m.file_name}`}
                      style={{
                        padding: "12px 16px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                        {m.icon_data_url ? (
                          <img
                            src={m.icon_data_url}
                            alt=""
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 9,
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 9,
                              background: "rgba(var(--accent-rgb), 0.12)",
                              border: "1px solid rgba(var(--accent-rgb), 0.25)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              color: "var(--accent)",
                              flexShrink: 0,
                            }}
                          >
                            <Package size={16} />
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span style={{ fontWeight: 700, fontSize: 14, color: "#F8FAFC" }}>
                              {m.name}
                            </span>
                            <span
                              className="font-mono"
                              style={{
                                fontSize: 10,
                                padding: "2px 8px",
                                borderRadius: 999,
                                background: "rgba(var(--accent-rgb), 0.14)",
                                color: "var(--accent)",
                              }}
                            >
                              {m.kind} · {m.version}
                            </span>
                            {m.folder && m.folder !== "horizon-mods" && (
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: 10,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(255,255,255,0.06)",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                {m.folder}/
                              </span>
                            )}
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
                            {m.description} · {formatBytes(m.size_bytes)} · {m.file_name}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                        <button
                          className={m.enabled ? "studio-btn studio-btn-jade" : "studio-btn"}
                          style={{ padding: "7px 12px", fontSize: 12 }}
                          onClick={async () => {
                            try {
                              const updated = await api.toggleHorizonMod(
                                activeInstance.id,
                                m.id,
                                !m.enabled
                              );
                              setState(updated);
                              await syncSidebarAndHomeMods();
                            } catch (e) {
                              onNotify(String(e), true);
                            }
                          }}
                        >
                          <Power size={13} />
                          {m.enabled ? "Включён" : "Выключен"}
                        </button>
                        <button
                          className="studio-btn studio-btn-danger"
                          style={{ padding: "7px 10px" }}
                          onClick={async () => {
                            try {
                              const updated = await api.removeHorizonMod(
                                activeInstance.id,
                                m.file_name,
                                m.id
                              );
                              setState(updated);
                              await syncSidebarAndHomeMods();
                              onNotify(`Удалено: ${m.name}`);
                            } catch (e) {
                              onNotify(String(e), true);
                            }
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </SpotlightCard>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Horizon Extras (Built-in Rust client modules + Zoom auto-sync) */}
      {subTab === "extras" && state && (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            paddingRight: 4,
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(305px, 1fr))",
              gap: 12,
            }}
          >
            <ToggleFeatureCard
              title="Zoom (Приближение)"
              badge="CAMERA"
              desc="Удерживайте клавишу Z (по умолчанию) для приближения, колесо мыши меняет кратность. Автоматически ставит и включает zoom.hmod."
              enabled={state.extras.zoom}
              onToggle={(v) => updateExtras({ zoom: v })}
            >
              {state.extras.zoom && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
                  <span className="font-mono" style={{ fontSize: 11.5, color: "var(--accent)" }}>
                    {state.extras.zoom_level}x
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    step={1}
                    value={state.extras.zoom_level}
                    onChange={(e) => updateExtras({ zoom_level: Number(e.target.value) })}
                    className="studio-range"
                  />
                </div>
              )}
            </ToggleFeatureCard>

            <ToggleFeatureCard
              title="FPS Overlay"
              badge="HUD"
              desc="Счётчик FPS и просадок 1% Low поверх экрана Horizon (автоустановка fps_overlay.hmod)."
              enabled={state.extras.fps}
              onToggle={(v) => updateExtras({ fps: v })}
            >
              {state.extras.fps && (
                <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center" }}>
                  <select
                    className="studio-input"
                    style={{ fontSize: 11.5, padding: "5px 8px" }}
                    value={state.extras.fps_corner}
                    onChange={(e) => updateExtras({ fps_corner: e.target.value })}
                  >
                    <option value="top_left" style={{ background: "#0B0E17" }}>
                      Левый верх
                    </option>
                    <option value="top_right" style={{ background: "#0B0E17" }}>
                      Правый верх
                    </option>
                    <option value="bottom_left" style={{ background: "#0B0E17" }}>
                      Левый низ
                    </option>
                    <option value="bottom_right" style={{ background: "#0B0E17" }}>
                      Правый низ
                    </option>
                  </select>
                  <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
                    <input
                      type="checkbox"
                      checked={state.extras.fps_lows}
                      onChange={(e) => updateExtras({ fps_lows: e.target.checked })}
                    />
                    1% Low
                  </label>
                </div>
              )}
            </ToggleFeatureCard>

            <ToggleFeatureCard
              title="Horizon Minimap"
              badge="HUD"
              desc="Нативная мини-карта мира на Rust с выбором формы и зума."
              enabled={state.extras.minimap}
              onToggle={(v) => updateExtras({ minimap: v })}
            >
              {state.extras.minimap && (
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    marginTop: 10,
                    alignItems: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <select
                    className="studio-input"
                    style={{ fontSize: 11.5, padding: "5px 8px", width: 110 }}
                    value={state.extras.minimap_shape}
                    onChange={(e) => updateExtras({ minimap_shape: e.target.value })}
                  >
                    <option value="square" style={{ background: "#0B0E17" }}>
                      Квадрат
                    </option>
                    <option value="round" style={{ background: "#0B0E17" }}>
                      Круг
                    </option>
                  </select>
                  <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
                    <input
                      type="checkbox"
                      checked={state.extras.minimap_rotate}
                      onChange={(e) => updateExtras({ minimap_rotate: e.target.checked })}
                    />
                    Вращать
                  </label>
                </div>
              )}
            </ToggleFeatureCard>

            <ToggleFeatureCard
              title="Keystrokes & CPS"
              badge="HUD"
              desc="Отображение нажатий WASD и счётчика кликов в секунду (автоустановка keystrokes.hmod)."
              enabled={state.extras.keystrokes}
              onToggle={(v) => updateExtras({ keystrokes: v })}
            >
              {state.extras.keystrokes && (
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11.5,
                    marginTop: 10,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={state.extras.keystrokes_cps}
                    onChange={(e) => updateExtras({ keystrokes_cps: e.target.checked })}
                  />
                  Показывать CPS (клики/сек)
                </label>
              )}
            </ToggleFeatureCard>

            <ToggleFeatureCard
              title="Dynamic Lights"
              badge="RENDER"
              desc="Динамическое освещение от факелов и светящихся предметов в руках."
              enabled={state.extras.dynamic_lights}
              onToggle={(v) => updateExtras({ dynamic_lights: v })}
            />

            <ToggleFeatureCard
              title="Fullbright"
              badge="RENDER"
              desc="Максимальная видимость в пещерах и тёмных биомах без факелов."
              enabled={state.extras.fullbright}
              onToggle={(v) => updateExtras({ fullbright: v })}
            />

            <ToggleFeatureCard
              title="Mouse Tweaks"
              badge="QOL"
              desc="Удобное перетаскивание стаков и прокрутка колесом в сундуках."
              enabled={state.extras.mouse_tweaks}
              onToggle={(v) => updateExtras({ mouse_tweaks: v })}
            />

            <ToggleFeatureCard
              title="Inventory Sort"
              badge="QOL"
              desc="Мгновенная сортировка инвентаря и сундуков в один клик."
              enabled={state.extras.sort}
              onToggle={(v) => updateExtras({ sort: v })}
            />

            <ToggleFeatureCard
              title="Auto Reconnect"
              badge="NETWORK"
              desc="Автоматическое переподключение к серверу при обрыве связи."
              enabled={state.extras.auto_reconnect}
              onToggle={(v) => updateExtras({ auto_reconnect: v })}
            />

            <ToggleFeatureCard
              title="Discord Rich Presence"
              badge="SOCIAL"
              desc="Отображение активности Minecraft Rust в профиле Discord."
              enabled={state.extras.discord_presence}
              onToggle={(v) => updateExtras({ discord_presence: v })}
            />
          </div>
        </div>
      )}

      {/* TAB 4: Modrinth Shaders & Resource Packs for Horizon */}
      {subTab === "packs" && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            flex: 1,
            minHeight: 0,
          }}
        >
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              className="studio-btn"
              style={{
                borderColor: packType === "shader" ? "rgba(var(--accent-rgb), 0.7)" : undefined,
                background: packType === "shader" ? "rgba(var(--accent-rgb), 0.16)" : undefined,
                color: packType === "shader" ? "var(--accent)" : undefined,
              }}
              onClick={() => {
                setPackType("shader");
                setHits([]);
              }}
            >
              <Layers size={14} /> Шейдеры (shaderpacks)
            </button>
            <button
              className="studio-btn"
              style={{
                borderColor:
                  packType === "resourcepack" ? "rgba(var(--accent-rgb), 0.7)" : undefined,
                background:
                  packType === "resourcepack" ? "rgba(var(--accent-rgb), 0.16)" : undefined,
                color: packType === "resourcepack" ? "var(--accent)" : undefined,
              }}
              onClick={() => {
                setPackType("resourcepack");
                setHits([]);
              }}
            >
              <Sparkles size={14} /> Ресурс-паки (resourcepacks)
            </button>
            <input
              className="studio-input"
              style={{ flex: 1, minWidth: 200 }}
              value={packQuery}
              onChange={(e) => setPackQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && runPackSearch()}
              placeholder="Поиск шейдеров / ресурс-паков на Modrinth..."
            />
            <MagneticButton className="studio-btn studio-btn-jade" onClick={runPackSearch}>
              <Search size={14} />
              Найти
            </MagneticButton>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 4 }}>
            {searchingPacks ? (
              <div style={{ padding: 24, color: "var(--text-secondary)" }}>
                Поиск на Modrinth...
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))",
                  gap: 12,
                }}
              >
                {hits.map((h) => (
                  <SpotlightCard
                    key={h.project_id}
                    style={{
                      padding: 15,
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                      {h.icon_url && (
                        <img
                          src={h.icon_url}
                          alt=""
                          style={{
                            width: 42,
                            height: 42,
                            borderRadius: 10,
                            objectFit: "cover",
                          }}
                        />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{h.title}</div>
                        <div
                          className="font-mono"
                          style={{ fontSize: 10.5, color: "var(--text-secondary)" }}
                        >
                          {h.author} · {formatDownloads(h.downloads)} скач.
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: "var(--text-secondary)",
                            marginTop: 4,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {h.description}
                        </div>
                      </div>
                    </div>

                    <MagneticButton
                      className="studio-btn studio-btn-jade"
                      style={{ width: "100%", padding: "7px 12px", fontSize: 12 }}
                      disabled={installingPackId !== null}
                      onClick={async () => {
                        setInstallingPackId(h.project_id);
                        try {
                          await api.installMod({
                            instanceId: activeInstance.id,
                            projectId: h.project_id,
                            explicitVersionId: null,
                            projectType: packType,
                          });
                          await reload();
                          onNotify(`Установлено для Horizon: ${h.title}`);
                        } catch (e) {
                          onNotify(String(e));
                        } finally {
                          setInstallingPackId(null);
                        }
                      }}
                    >
                      <Download size={13} />
                      {installingPackId === h.project_id
                        ? "Скачивание..."
                        : "Установить в Horizon"}
                    </MagneticButton>
                  </SpotlightCard>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ToggleFeatureCard({
  title,
  badge,
  desc,
  enabled,
  onToggle,
  children,
}: {
  title: string;
  badge: string;
  desc: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <SpotlightCard
      style={{
        padding: 16,
        borderColor: enabled ? "rgba(var(--accent-rgb), 0.42)" : "rgba(255,255,255,0.08)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 10,
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 14, color: "#F8FAFC" }}>{title}</span>
            <span
              className="font-mono"
              style={{
                fontSize: 9.5,
                padding: "2px 6px",
                borderRadius: 999,
                background: enabled ? "rgba(var(--accent-rgb), 0.18)" : "rgba(255,255,255,0.06)",
                color: enabled ? "var(--accent)" : "var(--text-secondary)",
              }}
            >
              {badge}
            </span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>{desc}</div>
        </div>

        <button
          className={enabled ? "studio-btn studio-btn-jade" : "studio-btn"}
          style={{ padding: "6px 11px", fontSize: 11.5, flexShrink: 0 }}
          onClick={() => onToggle(!enabled)}
        >
          {enabled ? "ВКЛ" : "ВЫКЛ"}
        </button>
      </div>
      {children}
    </SpotlightCard>
  );
}
