import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, FolderOpen, Download, Sparkles, Cpu, Coffee } from "lucide-react";
import { api, formatBytes } from "../api";
import type {
  GameEngine,
  HorizonBuildInfo,
  Instance,
  McVersionEntry,
  ModLoader,
  ModrinthVersion,
} from "../types";
import { MagneticButton } from "./MagneticButton";

const LOADERS: { id: ModLoader; label: string; desc: string }[] = [
  { id: "Fabric", label: "Fabric", desc: "Быстрый, лёгкий, топ моды" },
  { id: "NeoForge", label: "NeoForge", desc: "Современный Forge 1.20+" },
  { id: "Forge", label: "Forge", desc: "Классические модпаки" },
  { id: "Quilt", label: "Quilt", desc: "Совместим с Fabric" },
  { id: "Vanilla", label: "Vanilla", desc: "Чистый Minecraft" },
];

interface CreateProfileModalProps {
  open: boolean;
  onClose: () => void;
  versions: McVersionEntry[];
  horizonBuilds: HorizonBuildInfo[];
  showSnapshots: boolean;
  defaultMemoryMb: number;
  onCreate: (params: {
    name: string;
    mcVersion: string;
    loader: ModLoader;
    loaderVersion: string | null;
    memoryMb: number;
    engine: GameEngine;
    horizonChannel: string | null;
  }) => Promise<void>;
}

export function CreateProfileModal({
  open,
  onClose,
  versions,
  horizonBuilds,
  showSnapshots,
  defaultMemoryMb,
  onCreate,
}: CreateProfileModalProps) {
  const [engine, setEngine] = useState<GameEngine>("Java");
  const [name, setName] = useState("Новая сборка");
  const [mcVersion, setMcVersion] = useState("1.21.4");
  const [verFilter, setVerFilter] = useState("");
  const [loader, setLoader] = useState<ModLoader>("Fabric");
  const [loaderVersions, setLoaderVersions] = useState<string[]>([]);
  const [loaderVersion, setLoaderVersion] = useState<string>("");
  const [loadingLoaders, setLoadingLoaders] = useState(false);
  const [memoryMb, setMemoryMb] = useState(defaultMemoryMb);
  const [horizonChannel, setHorizonChannel] = useState<string>("local");
  const [submitting, setSubmitting] = useState(false);

  const availableHorizon =
    horizonBuilds.length > 0
      ? horizonBuilds
      : [
          {
            id: "nightly",
            label: "Horizon Nightly (26.3)",
            channel: "nightly",
            mc_version: "26.3",
            date: "Новейшая сборка",
            download_url: "https://dl.playhorizon.dev/nightly/horizon-windows-x64.zip",
            sha256: null,
            installed: false,
            prepared: false,
            root_path: null,
          },
          {
            id: "v0.2.97",
            label: "Horizon Release v0.2.97 (26.3)",
            channel: "v0.2.97",
            mc_version: "26.3",
            date: "Стабильный релиз",
            download_url: "https://dl.playhorizon.dev/v0.2.97/horizon-windows-x64.zip",
            sha256: null,
            installed: false,
            prepared: false,
            root_path: null,
          },
        ];

  useEffect(() => {
    if (!open) return;
    setMemoryMb(defaultMemoryMb);
    const localH = availableHorizon.find((b) => b.installed);
    if (localH) setHorizonChannel(localH.channel);
    else if (availableHorizon[0]) setHorizonChannel(availableHorizon[0].channel);

    const latestRel = versions.find((v) => v.type === "release");
    if (latestRel) {
      setMcVersion(latestRel.id);
      if (engine === "Java") setName(`Fabric ${latestRel.id}`);
    }
  }, [open, defaultMemoryMb, versions]);

  useEffect(() => {
    if (engine === "RustHorizon") {
      const sel = availableHorizon.find((b) => b.channel === horizonChannel);
      const v = sel?.mc_version || "26.3";
      setMcVersion(v);
      setName(`Horizon Rust (${sel?.channel || v})`);
    } else {
      setName(`${loader} ${mcVersion}`);
    }
  }, [engine, horizonChannel]);

  useEffect(() => {
    if (!open || engine === "RustHorizon" || loader === "Vanilla") {
      setLoaderVersions([]);
      setLoaderVersion("");
      return;
    }
    let cancelled = false;
    setLoadingLoaders(true);
    setLoaderVersion("");
    api
      .fetchLoaders(loader, mcVersion)
      .then((list) => {
        if (!cancelled) setLoaderVersions(list);
      })
      .catch(() => {
        if (!cancelled) setLoaderVersions([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingLoaders(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, engine, loader, mcVersion]);

  const filteredVersions = (
    versions.length > 0
      ? versions
      : [
          { id: "26.3", type: "release", url: "", releaseTime: "" },
          { id: "1.21.4", type: "release", url: "", releaseTime: "" },
          { id: "1.21.1", type: "release", url: "", releaseTime: "" },
          { id: "1.20.1", type: "release", url: "", releaseTime: "" },
          { id: "1.16.5", type: "release", url: "", releaseTime: "" },
          { id: "1.12.2", type: "release", url: "", releaseTime: "" },
        ]
  )
    .filter((v) => showSnapshots || v.type === "release")
    .filter((v) =>
      verFilter.trim()
        ? v.id.toLowerCase().includes(verFilter.trim().toLowerCase())
        : true
    )
    .slice(0, 80);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const selH = availableHorizon.find((b) => b.channel === horizonChannel);
      await onCreate({
        name:
          name.trim() ||
          (engine === "RustHorizon"
            ? `Horizon Rust ${selH?.mc_version || "26.3"}`
            : `${loader} ${mcVersion}`),
        mcVersion: engine === "RustHorizon" ? selH?.mc_version || "26.3" : mcVersion,
        loader: engine === "RustHorizon" ? "Vanilla" : loader,
        loaderVersion: engine === "RustHorizon" ? null : loaderVersion || null,
        memoryMb,
        engine,
        horizonChannel: engine === "RustHorizon" ? horizonChannel : null,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <ModalBackdrop onClose={onClose}>
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{
              width: 590,
              maxWidth: "92vw",
              borderRadius: 22,
              padding: 24,
              background: "rgba(12, 16, 26, 0.94)",
            }}
          >
            <div style={modalHeaderStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Sparkles size={18} color="var(--accent)" />
                <h2 className="font-display" style={{ margin: 0, fontSize: 17 }}>
                  Новая сборка / выбор движка
                </h2>
              </div>
              <button onClick={onClose} style={closeBtnStyle}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 18 }}>
              {/* Engine Selector: Java vs Rust (Horizon) */}
              <div>
                <label style={labelStyle}>Движок Minecraft</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setEngine("Java")}
                    style={{
                      padding: "12px 14px",
                      borderRadius: 14,
                      border:
                        engine === "Java"
                          ? "1px solid rgba(56, 189, 248, 0.75)"
                          : "1px solid rgba(255,255,255,0.08)",
                      background:
                        engine === "Java"
                          ? "rgba(56, 189, 248, 0.14)"
                          : "rgba(255,255,255,0.03)",
                      textAlign: "left",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <Coffee size={20} color="#38BDF8" />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: "#F8FAFC" }}>
                        Minecraft Java Edition
                      </div>
                      <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                        Любые версии + Modrinth JAR моды
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEngine("RustHorizon")}
                    style={{
                      padding: "12px 14px",
                      borderRadius: 14,
                      border:
                        engine === "RustHorizon"
                          ? "1px solid rgba(var(--accent-rgb), 0.8)"
                          : "1px solid rgba(255,255,255,0.08)",
                      background:
                        engine === "RustHorizon"
                          ? "rgba(var(--accent-rgb), 0.14)"
                          : "rgba(255,255,255,0.03)",
                      textAlign: "left",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <Cpu size={20} color="var(--accent)" />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: "#F8FAFC" }}>
                        Minecraft на Rust (Horizon)
                      </div>
                      <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                        Нативный Rust + .hmod и Extras
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <label style={labelStyle}>Название профиля</label>
                <input
                  className="studio-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Например: Выживание Fabric"
                />
              </div>

              {engine === "RustHorizon" ? (
                <div>
                  <label style={labelStyle}>Версия / канал Horizon (Rust)</label>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {availableHorizon.map((b) => {
                      const active = horizonChannel === b.channel;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setHorizonChannel(b.channel)}
                          style={{
                            padding: "11px 14px",
                            borderRadius: 12,
                            border: active
                              ? "1px solid rgba(var(--accent-rgb), 0.7)"
                              : "1px solid rgba(255,255,255,0.08)",
                            background: active
                              ? "rgba(var(--accent-rgb), 0.14)"
                              : "rgba(255,255,255,0.03)",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            textAlign: "left",
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 13.5, fontWeight: 600, color: "#F8FAFC" }}>
                              {b.label}
                            </div>
                            <div className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                              MC {b.mc_version} · {b.date}
                            </div>
                          </div>
                          <span
                            className="font-mono"
                            style={{
                              fontSize: 10.5,
                              padding: "3px 9px",
                              borderRadius: 999,
                              background: b.installed
                                ? "rgba(var(--accent-rgb), 0.18)"
                                : "rgba(245, 158, 11, 0.15)",
                              color: b.installed ? "var(--accent)" : "#FBBF24",
                            }}
                          >
                            {b.installed ? "Установлен" : "Автоскачивание при старте"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div>
                      <label style={labelStyle}>Поиск версии Minecraft</label>
                      <input
                        className="studio-input"
                        value={verFilter}
                        onChange={(e) => setVerFilter(e.target.value)}
                        placeholder="1.21.4, 1.20.1, 1.16.5..."
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Версия игры</label>
                      <select
                        className="studio-input"
                        value={mcVersion}
                        onChange={(e) => setMcVersion(e.target.value)}
                      >
                        {filteredVersions.map((v) => (
                          <option key={v.id} value={v.id} style={{ background: "#0B0E17" }}>
                            {v.id} {v.type !== "release" ? `(${v.type})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label style={labelStyle}>Модлоадер</label>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(5, 1fr)",
                        gap: 8,
                      }}
                    >
                      {LOADERS.map((l) => {
                        const active = loader === l.id;
                        return (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => setLoader(l.id)}
                            style={{
                              padding: "10px 8px",
                              borderRadius: 12,
                              border: active
                                ? "1px solid rgba(var(--accent-rgb), 0.7)"
                                : "1px solid rgba(255,255,255,0.08)",
                              background: active
                                ? "rgba(var(--accent-rgb), 0.14)"
                                : "rgba(255,255,255,0.03)",
                              color: active ? "var(--accent)" : "var(--text-primary)",
                              fontWeight: 600,
                              fontSize: 12.5,
                              textAlign: "center",
                            }}
                          >
                            {l.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {loader !== "Vanilla" && (
                    <div>
                      <label style={labelStyle}>
                        Версия {loader} {loadingLoaders ? "(поиск...)" : ""}
                      </label>
                      <select
                        className="studio-input"
                        value={loaderVersion}
                        onChange={(e) => setLoaderVersion(e.target.value)}
                        disabled={loadingLoaders}
                      >
                        <option value="" style={{ background: "#0B0E17" }}>
                          Авто (рекомендуемая)
                        </option>
                        {loaderVersions.slice(0, 40).map((lv) => (
                          <option key={lv} value={lv} style={{ background: "#0B0E17" }}>
                            {lv}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <label style={{ ...labelStyle, marginBottom: 0 }}>Выделение RAM</label>
                      <span className="font-mono" style={{ fontSize: 12.5, color: "var(--accent)" }}>
                        {memoryMb} МБ ({(memoryMb / 1024).toFixed(1)} ГБ)
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1024}
                      max={16384}
                      step={512}
                      value={memoryMb}
                      onChange={(e) => setMemoryMb(Number(e.target.value))}
                      className="studio-range"
                    />
                  </div>
                </>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
                <button className="studio-btn" onClick={onClose}>
                  Отмена
                </button>
                <MagneticButton
                  className="studio-btn studio-btn-jade"
                  disabled={submitting}
                  onClick={handleSubmit}
                >
                  {submitting ? "Создание..." : "Создать сборку"}
                </MagneticButton>
              </div>
            </div>
          </motion.div>
        </ModalBackdrop>
      )}
    </AnimatePresence>
  );
}

interface EditProfileModalProps {
  instance: Instance | null;
  onClose: () => void;
  onSave: (params: {
    id: string;
    name: string;
    memoryMb: number;
    javaPath: string | null;
    jvmArgs: string;
    windowWidth: number | null;
    windowHeight: number | null;
    horizonChannel?: string | null;
    horizonRenderDistance?: number | null;
    horizonCreative?: boolean | null;
    horizonWorld?: string | null;
    autoServer?: string | null;
  }) => Promise<void>;
}

export function EditProfileModal({ instance, onClose, onSave }: EditProfileModalProps) {
  const [name, setName] = useState("");
  const [memoryMb, setMemoryMb] = useState(4096);
  const [javaPath, setJavaPath] = useState("");
  const [jvmArgs, setJvmArgs] = useState("");
  const [winW, setWinW] = useState("");
  const [winH, setWinH] = useState("");
  const [horizonRenderDist, setHorizonRenderDist] = useState(12);
  const [horizonCreative, setHorizonCreative] = useState(false);
  const [horizonWorld, setHorizonWorld] = useState("");
  const [autoServer, setAutoServer] = useState("");

  useEffect(() => {
    if (!instance) return;
    setName(instance.name);
    setMemoryMb(instance.memory_mb);
    setJavaPath(instance.java_path ?? "");
    setJvmArgs(instance.jvm_args);
    setWinW(instance.window_width ? String(instance.window_width) : "");
    setWinH(instance.window_height ? String(instance.window_height) : "");
    setHorizonRenderDist(instance.horizon_render_distance ?? 12);
    setHorizonCreative(Boolean(instance.horizon_creative));
    setHorizonWorld(instance.horizon_world ?? "");
    setAutoServer(instance.auto_server ?? "");
  }, [instance]);

  const pickJava = async () => {
    const picked = await api.pickJavaExe();
    if (picked) setJavaPath(picked);
  };

  const handleSave = async () => {
    if (!instance) return;
    await onSave({
      id: instance.id,
      name,
      memoryMb,
      javaPath: javaPath.trim() || null,
      jvmArgs,
      windowWidth: winW.trim() ? Number(winW) || null : null,
      windowHeight: winH.trim() ? Number(winH) || null : null,
      horizonChannel: instance.horizon_channel ?? null,
      horizonRenderDistance: instance.engine === "RustHorizon" ? horizonRenderDist : null,
      horizonCreative: instance.engine === "RustHorizon" ? horizonCreative : null,
      horizonWorld: horizonWorld.trim() || null,
      autoServer: autoServer.trim() || null,
    });
    onClose();
  };

  return (
    <AnimatePresence>
      {instance && (
        <ModalBackdrop onClose={onClose}>
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{
              width: 540,
              maxWidth: "92vw",
              borderRadius: 22,
              padding: 24,
              background: "rgba(12, 16, 26, 0.95)",
            }}
          >
            <div style={modalHeaderStyle}>
              <h2 className="font-display" style={{ margin: 0, fontSize: 16.5 }}>
                Настройка сборки ({instance.engine === "RustHorizon" ? "Rust Horizon" : "Java"})
              </h2>
              <button onClick={onClose} style={closeBtnStyle}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 18 }}>
              <div>
                <label style={labelStyle}>Название профиля</label>
                <input
                  className="studio-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              {instance.engine === "RustHorizon" ? (
                <>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <label style={{ ...labelStyle, marginBottom: 0 }}>Дальность прорисовки (чанки)</label>
                      <span className="font-mono" style={{ fontSize: 12.5, color: "var(--accent)" }}>
                        {horizonRenderDist} чанков
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={64}
                      step={2}
                      value={horizonRenderDist}
                      onChange={(e) => setHorizonRenderDist(Number(e.target.value))}
                      className="studio-range"
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div>
                      <label style={labelStyle}>Мир при старте (опц.)</label>
                      <input
                        className="studio-input"
                        value={horizonWorld}
                        onChange={(e) => setHorizonWorld(e.target.value)}
                        placeholder="New World"
                      />
                    </div>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        marginTop: 20,
                        fontSize: 13,
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={horizonCreative}
                        onChange={(e) => setHorizonCreative(e.target.checked)}
                      />
                      Режим Творчества (Creative)
                    </label>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <label style={{ ...labelStyle, marginBottom: 0 }}>Память RAM</label>
                      <span className="font-mono" style={{ fontSize: 12.5, color: "var(--accent)" }}>
                        {memoryMb} МБ
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1024}
                      max={16384}
                      step={512}
                      value={memoryMb}
                      onChange={(e) => setMemoryMb(Number(e.target.value))}
                      className="studio-range"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Путь к java.exe (пусто = автоподбор)</label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        className="studio-input font-mono"
                        style={{ fontSize: 12 }}
                        value={javaPath}
                        onChange={(e) => setJavaPath(e.target.value)}
                        placeholder="Авто (подберётся под версию Minecraft)"
                      />
                      <button className="studio-btn" onClick={pickJava}>
                        <FolderOpen size={15} />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label style={labelStyle}>Дополнительные JVM-аргументы</label>
                    <input
                      className="studio-input font-mono"
                      style={{ fontSize: 12 }}
                      value={jvmArgs}
                      onChange={(e) => setJvmArgs(e.target.value)}
                      placeholder="-XX:+UseG1GC"
                    />
                  </div>
                </>
              )}

              <div>
                <label style={labelStyle}>Автовход на сервер (опц., host:port)</label>
                <input
                  className="studio-input font-mono"
                  style={{ fontSize: 12 }}
                  value={autoServer}
                  onChange={(e) => setAutoServer(e.target.value)}
                  placeholder="Например: 127.0.0.1:25566"
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={labelStyle}>Ширина окна (опц.)</label>
                  <input
                    className="studio-input"
                    value={winW}
                    onChange={(e) => setWinW(e.target.value)}
                    placeholder="1280"
                  />
                </div>
                <div>
                  <label style={labelStyle}>Высота окна (опц.)</label>
                  <input
                    className="studio-input"
                    value={winH}
                    onChange={(e) => setWinH(e.target.value)}
                    placeholder="720"
                  />
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
                <button className="studio-btn" onClick={onClose}>
                  Отмена
                </button>
                <MagneticButton className="studio-btn studio-btn-jade" onClick={handleSave}>
                  Сохранить
                </MagneticButton>
              </div>
            </div>
          </motion.div>
        </ModalBackdrop>
      )}
    </AnimatePresence>
  );
}

interface ModVersionsModalProps {
  modal: {
    projectId: string;
    title: string;
    projectType: string;
    loading: boolean;
    versions: ModrinthVersion[];
    error: string | null;
  } | null;
  onClose: () => void;
  onInstallVersion: (projectId: string, title: string, versionId: string, projectType: string) => void;
}

export function ModVersionsModal({
  modal,
  onClose,
  onInstallVersion,
}: ModVersionsModalProps) {
  return (
    <AnimatePresence>
      {modal && (
        <ModalBackdrop onClose={onClose}>
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{
              width: 600,
              maxWidth: "92vw",
              maxHeight: "80vh",
              display: "flex",
              flexDirection: "column",
              borderRadius: 22,
              padding: 24,
              background: "rgba(12, 16, 26, 0.95)",
            }}
          >
            <div style={modalHeaderStyle}>
              <div>
                <div className="font-mono" style={{ fontSize: 10.5, color: "var(--accent)" }}>
                  MODRINTH RELEASES
                </div>
                <h2 className="font-display" style={{ margin: "2px 0 0", fontSize: 16 }}>
                  {modal.title}
                </h2>
              </div>
              <button onClick={onClose} style={closeBtnStyle}>
                <X size={16} />
              </button>
            </div>

            <div style={{ overflowY: "auto", marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              {modal.loading && (
                <div style={{ padding: 24, textAlign: "center", color: "var(--text-secondary)" }}>
                  Загрузка совместимых версий...
                </div>
              )}
              {modal.error && (
                <div style={{ padding: 14, color: "#FDA4AF" }}>{modal.error}</div>
              )}
              {!modal.loading && !modal.error && modal.versions.length === 0 && (
                <div style={{ padding: 20, color: "var(--text-secondary)" }}>
                  Нет совместимых релизов для выбранной версии игры и загрузчика.
                </div>
              )}
              {modal.versions.map((v) => {
                const fileSize = v.files[0] ? formatBytes(v.files[0].size) : "";
                return (
                  <div
                    key={v.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "11px 14px",
                      borderRadius: 12,
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid rgba(255,255,255,0.07)",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13.5, color: "#F8FAFC" }}>
                        {v.name}
                      </div>
                      <div className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
                        {v.version_number} • {v.version_type} • [{v.loaders.join("/")}] • {fileSize}
                      </div>
                    </div>
                    <button
                      className="studio-btn studio-btn-jade"
                      style={{ padding: "7px 12px", fontSize: 12, flexShrink: 0 }}
                      onClick={() => {
                        onInstallVersion(modal.projectId, modal.title, v.id, modal.projectType);
                        onClose();
                      }}
                    >
                      <Download size={13} />
                      Установить
                    </button>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </ModalBackdrop>
      )}
    </AnimatePresence>
  );
}

function ModalBackdrop({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        background: "rgba(4, 6, 12, 0.72)",
        backdropFilter: "blur(10px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {children}
    </motion.div>
  );
}

const modalHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
};

const closeBtnStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  borderRadius: 10,
  border: "1px solid rgba(255,255,255,0.08)",
  background: "rgba(255,255,255,0.04)",
  color: "#94A3B8",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 500,
  color: "var(--text-secondary)",
  marginBottom: 6,
};
