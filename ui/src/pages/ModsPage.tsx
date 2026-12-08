import { useEffect, useMemo, useState } from "react";
import { HorizonModsView } from "../components/HorizonModsView";
import { motion } from "framer-motion";
import {
  Search,
  Download,
  FolderOpen,
  Plus,
  RefreshCw,
  Trash2,
  Check,
  AlertTriangle,
  Package,
  ArrowUpCircle,
} from "lucide-react";
import { api, formatBytes, formatDownloads } from "../api";
import type {
  InstalledMod,
  Instance,
  ModUpdateInfo,
  ModrinthHit,
} from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";

interface ModsPageProps {
  instances: Instance[];
  activeInstance: Instance | null;
  installedMods: InstalledMod[];
  vanillaModsDir: string | null;
  onSelectInstance: (id: string) => void;
  onModsUpdated: (mods: InstalledMod[]) => void;
  onOpenVersionsModal: (projectId: string, title: string, projectType: string) => void;
  onGoProfiles?: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ModsPage({
  instances,
  activeInstance,
  installedMods,
  vanillaModsDir,
  onSelectInstance,
  onModsUpdated,
  onOpenVersionsModal,
  onGoProfiles,
  onToast,
}: ModsPageProps) {
  const [subtab, setSubtab] = useState<"browse" | "installed">("browse");
  const [projectType, setProjectType] = useState<"mod" | "resourcepack" | "shader">("mod");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("downloads");
  const [page, setPage] = useState(0);
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [searching, setSearching] = useState(false);
  const [installingIds, setInstallingIds] = useState<Record<string, boolean>>({});
  const [localFilter, setLocalFilter] = useState("");
  const [updatesMap, setUpdatesMap] = useState<Record<string, ModUpdateInfo>>({});
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const runSearch = async (targetPage = page, targetType = projectType, targetSort = sort) => {
    if (!activeInstance) return;
    setSearching(true);
    try {
      const res = await api.searchMods({
        query,
        mcVersion: activeInstance.mc_version,
        loader: activeInstance.loader,
        projectType: targetType,
        sort: targetSort,
        offset: targetPage * 20,
        limit: 20,
      });
      setHits(res.hits);
      setTotalHits(res.total_hits);
    } catch (e) {
      onToast(String(e), true);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    setUpdatesMap({});
    if (activeInstance && activeInstance.engine !== "RustHorizon") {
      setPage(0);
      runSearch(0, projectType, sort);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeInstance?.id]);

  // Fast lookup map for installed mod status on Modrinth catalog
  const installedIndex = useMemo(() => {
    const byProject = new Map<string, InstalledMod>();
    const byModId = new Map<string, InstalledMod>();
    for (const m of installedMods) {
      if (m.modrinth_project_id) {
        byProject.set(m.modrinth_project_id, m);
      }
      if (m.mod_id) {
        byModId.set(m.mod_id.toLowerCase(), m);
      }
    }
    return { byProject, byModId };
  }, [installedMods]);

  const handleInstall = async (
    projectId: string,
    title: string,
    explicitVersionId: string | null = null
  ) => {
    if (!activeInstance) return;
    setInstallingIds((prev) => ({ ...prev, [projectId]: true }));
    try {
      const res = await api.installMod({
        instanceId: activeInstance.id,
        projectId,
        explicitVersionId,
        projectType,
      });
      onModsUpdated(res.installed_mods);
      setUpdatesMap((prev) => {
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      if (res.installed_files.length === 0) {
        onToast(`«${title}» уже установлен в актуальном виде`);
      } else {
        onToast(`Установлено для «${title}»: ${res.installed_files.join(", ")}`);
      }
    } catch (e) {
      onToast(`Ошибка установки «${title}»: ${e}`, true);
    } finally {
      setInstallingIds((prev) => ({ ...prev, [projectId]: false }));
    }
  };

  const handleCheckUpdates = async () => {
    if (!activeInstance) return;
    setCheckingUpdates(true);
    try {
      const map = await api.checkModUpdates(activeInstance.id);
      setUpdatesMap(map);
      const cnt = Object.keys(map).length;
      onToast(
        cnt > 0
          ? `Найдено обновлений модов: ${cnt}`
          : "Все моды с Modrinth актуальны!"
      );
    } catch (e) {
      onToast(String(e), true);
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleToggle = async (fileName: string) => {
    if (!activeInstance) return;
    try {
      const next = await api.toggleMod(activeInstance.id, fileName);
      onModsUpdated(next);
    } catch (e) {
      onToast(String(e), true);
    }
  };

  const handleRemove = async (modItem: InstalledMod) => {
    if (!activeInstance) return;
    try {
      const next = await api.removeMod(activeInstance.id, modItem.file_name);
      onModsUpdated(next);
      onToast(`Удалён мод «${modItem.name}»`);
    } catch (e) {
      onToast(String(e), true);
    }
  };

  const filteredLocalMods = installedMods.filter((m) => {
    const q = localFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.mod_id.toLowerCase().includes(q) ||
      m.file_name.toLowerCase().includes(q)
    );
  });

  if (activeInstance?.engine === "RustHorizon") {
    return (
      <HorizonModsView
        instances={instances}
        activeInstance={activeInstance}
        onSelectInstance={onSelectInstance}
        onModsUpdated={onModsUpdated}
        onNotify={(msg, isErr) => onToast(msg, Boolean(isErr))}
        onGoProfiles={onGoProfiles ?? (() => {})}
      />
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, height: "100%" }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <div className="page-kicker">MODRINTH ECOSYSTEM &amp; LOCAL MANAGER</div>
          <h1 className="page-title">Моды и дополнения</h1>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {activeInstance && (
            <select
              className="studio-input"
              style={{ width: "auto", minWidth: 220 }}
              value={activeInstance.id}
              onChange={(e) => onSelectInstance(e.target.value)}
            >
              {instances.map((inst) => (
                <option key={inst.id} value={inst.id} style={{ background: "#0B0E17" }}>
                  {inst.name} ({inst.mc_version} • {inst.loader})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Animated Subtabs */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div
          style={{
            display: "inline-flex",
            padding: 4,
            borderRadius: 13,
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          {(
            [
              { id: "browse", label: "Каталог Modrinth" },
              { id: "installed", label: `Мои моды (${installedMods.length})` },
            ] as const
          ).map((t) => {
            const active = subtab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubtab(t.id)}
                style={{
                  position: "relative",
                  padding: "8px 16px",
                  borderRadius: 9,
                  border: "none",
                  background: "transparent",
                  color: active ? "var(--btn-accent-fg, #FFFFFF)" : "var(--text-secondary)",
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                {active && (
                  <motion.div
                    layoutId="mods-subtab-pill"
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
          onClick={handleCheckUpdates}
          disabled={checkingUpdates || !activeInstance}
          style={{ fontSize: 12.5 }}
        >
          <RefreshCw size={14} className={checkingUpdates ? "spin" : ""} />
          {checkingUpdates ? "Проверка..." : "Проверить обновления"}
        </button>
      </div>

      {activeInstance?.loader === "Vanilla" &&
        subtab === "browse" &&
        projectType === "mod" && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 14px",
              borderRadius: 12,
              background: "rgba(245, 158, 11, 0.1)",
              border: "1px solid rgba(245, 158, 11, 0.3)",
              fontSize: 12.5,
              color: "#FDE68A",
            }}
          >
            <AlertTriangle size={16} />
            Активная сборка использует Vanilla (без загрузчика). Чтобы моды заработали в игре, переключитесь на профиль с Fabric, Quilt, NeoForge или Forge.
          </div>
        )}

      {/* BROWSE MODRINTH */}
      {subtab === "browse" ? (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <div style={{ display: "flex", gap: 4 }}>
              {(
                [
                  { id: "mod", label: "Моды" },
                  { id: "resourcepack", label: "Ресурспаки" },
                  { id: "shader", label: "Шейдеры" },
                ] as const
              ).map((pt) => (
                <button
                  key={pt.id}
                  onClick={() => {
                    setProjectType(pt.id);
                    setPage(0);
                    runSearch(0, pt.id, sort);
                  }}
                  className="studio-btn"
                  style={{
                    padding: "8px 13px",
                    fontSize: 12.5,
                    background:
                      projectType === pt.id
                        ? "rgba(var(--accent-rgb), 0.16)"
                        : "rgba(255,255,255,0.04)",
                    borderColor:
                      projectType === pt.id
                        ? "rgba(var(--accent-rgb), 0.45)"
                        : "rgba(255,255,255,0.08)",
                    color: projectType === pt.id ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  {pt.label}
                </button>
              ))}
            </div>

            <div style={{ flex: 1, minWidth: 220, position: "relative" }}>
              <Search
                size={15}
                color="#64748B"
                style={{ position: "absolute", left: 12, top: 12, pointerEvents: "none" }}
              />
              <input
                className="studio-input"
                style={{ paddingLeft: 36 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setPage(0);
                    runSearch(0, projectType, sort);
                  }
                }}
                placeholder="Поиск на Modrinth: sodium, iris, jei, create..."
              />
            </div>

            <select
              className="studio-input"
              style={{ width: 195 }}
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(0);
                runSearch(0, projectType, e.target.value);
              }}
            >
              <option value="downloads" style={{ background: "#0B0E17" }}>
                По загрузкам
              </option>
              <option value="relevance" style={{ background: "#0B0E17" }}>
                По релевантности
              </option>
              <option value="updated" style={{ background: "#0B0E17" }}>
                Недавно обновлённые
              </option>
              <option value="newest" style={{ background: "#0B0E17" }}>
                Новые
              </option>
            </select>

            <MagneticButton
              className="studio-btn studio-btn-jade"
              onClick={() => {
                setPage(0);
                runSearch(0, projectType, sort);
              }}
            >
              Найти
            </MagneticButton>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              paddingRight: 4,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            {searching && (
              <div style={{ padding: 24, textAlign: "center", color: "var(--text-secondary)" }}>
                Загрузка каталога Modrinth...
              </div>
            )}

            {!searching && hits.length === 0 && (
              <div style={{ padding: 28, textAlign: "center", color: "var(--text-secondary)" }}>
                Ничего не найдено для {activeInstance?.mc_version} ({activeInstance?.loader}).
              </div>
            )}

            {!searching &&
              hits.map((hit, idx) => {
                const isBusy = !!installingIds[hit.project_id];
                const installedMatch =
                  installedIndex.byProject.get(hit.project_id) ||
                  (hit.slug ? installedIndex.byModId.get(hit.slug.toLowerCase()) : undefined);
                const updateInfo = updatesMap[hit.project_id];

                return (
                  <motion.div
                    key={hit.project_id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(idx * 0.028, 0.35), duration: 0.25 }}
                  >
                    <SpotlightCard style={{ padding: 14, borderRadius: 16 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 14,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0, flex: 1 }}>
                          {hit.icon_url ? (
                            <img
                              src={hit.icon_url}
                              alt=""
                              style={{
                                width: 52,
                                height: 52,
                                borderRadius: 12,
                                objectFit: "cover",
                                background: "rgba(255,255,255,0.05)",
                                flexShrink: 0,
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                width: 52,
                                height: 52,
                                borderRadius: 12,
                                background: "rgba(255,255,255,0.05)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                              }}
                            >
                              <Package size={22} color="#64748B" />
                            </div>
                          )}

                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <span style={{ fontWeight: 700, fontSize: 15, color: "#F8FAFC" }}>
                                {hit.title}
                              </span>
                              <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                                от {hit.author}
                              </span>
                              <span
                                className="font-mono"
                                style={{ fontSize: 11.5, color: "var(--accent)" }}
                              >
                                ⬇ {formatDownloads(hit.downloads)}
                              </span>

                              {installedMatch && !updateInfo && (
                                <span
                                  className="font-mono"
                                  style={{
                                    fontSize: 10.5,
                                    padding: "2px 8px",
                                    borderRadius: 999,
                                    background: installedMatch.enabled
                                      ? "rgba(var(--accent-rgb), 0.14)"
                                      : "rgba(245, 158, 11, 0.14)",
                                    color: installedMatch.enabled ? "var(--accent)" : "#FBBF24",
                                    border: "1px solid rgba(var(--accent-rgb), 0.25)",
                                  }}
                                >
                                  {installedMatch.enabled ? "✓ Установлено · Вкл" : "Установлено · Выкл"}
                                </span>
                              )}
                            </div>

                            <div
                              style={{
                                fontSize: 12.5,
                                color: "#CBD5E1",
                                marginTop: 4,
                                lineHeight: 1.4,
                                display: "-webkit-box",
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: "vertical",
                                overflow: "hidden",
                              }}
                            >
                              {hit.description}
                            </div>

                            {hit.categories.length > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 7 }}>
                                {hit.categories.slice(0, 5).map((cat) => (
                                  <span
                                    key={cat}
                                    className="font-mono"
                                    style={{
                                      fontSize: 10,
                                      padding: "2px 7px",
                                      borderRadius: 999,
                                      background: "rgba(255,255,255,0.05)",
                                      color: "var(--text-secondary)",
                                    }}
                                  >
                                    {cat}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                          <button
                            className="studio-btn"
                            style={{ padding: "8px 12px", fontSize: 12 }}
                            onClick={() =>
                              onOpenVersionsModal(hit.project_id, hit.title, projectType)
                            }
                          >
                            Версии
                          </button>

                          {updateInfo ? (
                            <MagneticButton
                              className="studio-btn studio-btn-cobalt"
                              disabled={isBusy}
                              onClick={() =>
                                handleInstall(
                                  hit.project_id,
                                  hit.title,
                                  updateInfo.latest_version_id
                                )
                              }
                            >
                              <ArrowUpCircle size={14} />
                              {isBusy
                                ? "Обновление..."
                                : `Обновить ${updateInfo.latest_version_number}`}
                            </MagneticButton>
                          ) : installedMatch ? (
                            <button
                              className="studio-btn"
                              disabled={isBusy}
                              onClick={() => handleInstall(hit.project_id, hit.title, null)}
                              style={{
                                borderColor: "rgba(var(--accent-rgb), 0.3)",
                                color: "var(--accent)",
                              }}
                            >
                              <Check size={14} />
                              Установлено
                            </button>
                          ) : (
                            <MagneticButton
                              className="studio-btn studio-btn-jade"
                              disabled={isBusy}
                              onClick={() => handleInstall(hit.project_id, hit.title, null)}
                            >
                              <Download size={14} />
                              {isBusy ? "Установка..." : "Установить"}
                            </MagneticButton>
                          )}
                        </div>
                      </div>
                    </SpotlightCard>
                  </motion.div>
                );
              })}
          </div>

          {/* Pagination */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button
                className="studio-btn"
                disabled={page === 0 || searching}
                onClick={() => {
                  const next = page - 1;
                  setPage(next);
                  runSearch(next, projectType, sort);
                }}
              >
                ← Назад
              </button>
              <button
                className="studio-btn"
                disabled={(page + 1) * 20 >= totalHits || searching}
                onClick={() => {
                  const next = page + 1;
                  setPage(next);
                  runSearch(next, projectType, sort);
                }}
              >
                Вперёд →
              </button>
            </div>
            <span className="font-mono" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              Страница {page + 1} • Найдено {totalHits}
            </span>
          </div>
        </>
      ) : (
        /* LOCAL INSTALLED MODS MANAGER */
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <div style={{ flex: 1, minWidth: 200, position: "relative" }}>
              <Search
                size={15}
                color="#64748B"
                style={{ position: "absolute", left: 12, top: 12, pointerEvents: "none" }}
              />
              <input
                className="studio-input"
                style={{ paddingLeft: 36 }}
                value={localFilter}
                onChange={(e) => setLocalFilter(e.target.value)}
                placeholder="Фильтр по названию или ID..."
              />
            </div>

            <MagneticButton
              className="studio-btn studio-btn-jade"
              onClick={async () => {
                if (!activeInstance) return;
                try {
                  const res = await api.pickAndImportMods(activeInstance.id);
                  onModsUpdated(res.installed_mods);
                  if (res.imported_count > 0) {
                    onToast(`Добавлено модов: ${res.imported_count}`);
                  }
                } catch (e) {
                  onToast(String(e), true);
                }
              }}
            >
              <Plus size={15} />
              Добавить .jar с ПК
            </MagneticButton>

            {vanillaModsDir && (
              <button
                className="studio-btn"
                onClick={async () => {
                  if (!activeInstance) return;
                  try {
                    const res = await api.importFromVanillaMods(activeInstance.id);
                    onModsUpdated(res.installed_mods);
                    onToast(`Импортировано из .minecraft/mods: ${res.imported_count}`);
                  } catch (e) {
                    onToast(String(e), true);
                  }
                }}
              >
                Импорт из .minecraft
              </button>
            )}

            <button
              className="studio-btn"
              onClick={() => activeInstance && api.openInstanceFolder(activeInstance.id)}
            >
              <FolderOpen size={15} />
              Папка
            </button>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              paddingRight: 4,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            {filteredLocalMods.length === 0 ? (
              <SpotlightCard style={{ padding: 28, textAlign: "center" }}>
                <div style={{ color: "var(--text-secondary)", fontSize: 13.5 }}>
                  В сборке пока нет установленных .jar модов. Перейдите в «Каталог Modrinth» или добавьте файлы с компьютера.
                </div>
              </SpotlightCard>
            ) : (
              filteredLocalMods.map((m, idx) => {
                const upd = m.modrinth_project_id
                  ? updatesMap[m.modrinth_project_id]
                  : undefined;

                return (
                  <motion.div
                    key={m.file_name}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(idx * 0.02, 0.25) }}
                  >
                    <SpotlightCard style={{ padding: "12px 15px", borderRadius: 14 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0, flex: 1 }}>
                          {/* Animated Toggle Switch */}
                          <button
                            onClick={() => handleToggle(m.file_name)}
                            aria-label="Переключить мод"
                            style={{
                              width: 44,
                              height: 24,
                              borderRadius: 999,
                              border: "1px solid rgba(255,255,255,0.12)",
                              background: m.enabled
                                ? "rgba(var(--accent-rgb), 0.35)"
                                : "rgba(255,255,255,0.08)",
                              padding: 2,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: m.enabled ? "flex-end" : "flex-start",
                              flexShrink: 0,
                              transition: "background 0.2s ease",
                            }}
                          >
                            <motion.div
                              layout
                              transition={{ type: "spring", stiffness: 500, damping: 32 }}
                              style={{
                                width: 18,
                                height: 18,
                                borderRadius: "50%",
                                background: m.enabled ? "var(--accent)" : "#64748B",
                              }}
                            />
                          </button>

                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <span
                                style={{
                                  fontWeight: 600,
                                  fontSize: 14,
                                  color: m.enabled ? "#F8FAFC" : "var(--text-muted)",
                                }}
                              >
                                {m.name}
                              </span>
                              <span
                                className="font-mono"
                                style={{ fontSize: 11.5, color: "var(--accent)" }}
                              >
                                v{m.version}
                              </span>
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: 10.5,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(255,255,255,0.06)",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                {m.loader_hint}
                              </span>
                              {!m.enabled && (
                                <span
                                  className="font-mono"
                                  style={{ fontSize: 10.5, color: "#FBBF24" }}
                                >
                                  ВЫКЛЮЧЕН
                                </span>
                              )}
                            </div>

                            <div
                              className="font-mono"
                              style={{
                                fontSize: 11,
                                color: "var(--text-muted)",
                                marginTop: 2,
                              }}
                            >
                              {m.file_name} • {formatBytes(m.size_bytes)}
                            </div>
                            {m.description && (
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "var(--text-secondary)",
                                  marginTop: 3,
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  maxWidth: 620,
                                }}
                              >
                                {m.description}
                              </div>
                            )}
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                          {upd && m.modrinth_project_id && (
                            <button
                              className="studio-btn studio-btn-cobalt"
                              style={{ padding: "7px 11px", fontSize: 12 }}
                              disabled={!!installingIds[m.modrinth_project_id]}
                              onClick={() =>
                                handleInstall(
                                  m.modrinth_project_id!,
                                  m.name,
                                  upd.latest_version_id
                                )
                              }
                            >
                              <ArrowUpCircle size={13} />
                              Обновить ({upd.latest_version_number})
                            </button>
                          )}
                          <button
                            className="studio-btn studio-btn-danger"
                            style={{ padding: "7px 10px" }}
                            onClick={() => handleRemove(m)}
                            title="Удалить мод"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </SpotlightCard>
                  </motion.div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
