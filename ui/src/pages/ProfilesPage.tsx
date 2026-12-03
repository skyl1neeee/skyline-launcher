import { useState } from "react";
import { motion } from "framer-motion";
import {
  Plus,
  Play,
  FolderOpen,
  Sliders,
  Trash2,
  Check,
  Download,
  Upload,
  Archive,
  Cpu,
  Coffee,
  RefreshCw,
} from "lucide-react";
import { api } from "../api";
import type { HorizonBuildInfo, Instance } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";

interface ProfilesPageProps {
  instances: Instance[];
  horizonBuilds: HorizonBuildInfo[];
  selectedInstanceId: string | null;
  isLaunching: boolean;
  onSelect: (id: string) => void;
  onLaunch: (id: string) => void;
  onOpenCreate: () => void;
  onEdit: (inst: Instance) => void;
  onDelete: (id: string) => void;
  onImportPack: () => Promise<void>;
  onExportPack: (id: string, includeWorlds?: boolean) => Promise<void>;
  onDownloadVersion: (id: string) => Promise<void>;
  onDownloadHorizon: (channel: string, url: string) => Promise<void>;
  onRefreshHorizon: () => Promise<void>;
}

export function ProfilesPage({
  instances,
  horizonBuilds,
  selectedInstanceId,
  isLaunching,
  onSelect,
  onLaunch,
  onOpenCreate,
  onEdit,
  onDelete,
  onImportPack,
  onExportPack,
  onDownloadVersion,
  onDownloadHorizon,
  onRefreshHorizon,
}: ProfilesPageProps) {
  const [filterEngine, setFilterEngine] = useState<"all" | "Java" | "RustHorizon">("all");
  const [includeWorlds, setIncludeWorlds] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyHorizon, setBusyHorizon] = useState<string | null>(null);

  const visible = instances.filter((i) =>
    filterEngine === "all" ? true : (i.engine ?? "Java") === filterEngine
  );

  const activeInst =
    instances.find((i) => i.id === selectedInstanceId) ?? instances[0] ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div
            className="font-mono"
            style={{ fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}
          >
            DUAL ENGINE · JAVA EDITION &amp; HORIZON RUST
          </div>
          <h1
            className="font-display"
            style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}
          >
            Версии, движки и сборки Minecraft
          </h1>
        </div>

        <MagneticButton
          className="studio-btn studio-btn-jade"
          onClick={onOpenCreate}
          style={{ padding: "10px 18px" }}
        >
          <Plus size={16} />
          Создать сборку
        </MagneticButton>
      </div>

      {/* Dedicated Minecraft Build Import & Export Panel */}
      <SpotlightCard
        style={{
          padding: "16px 18px",
          borderRadius: 18,
          borderColor: "rgba(var(--accent-rgb), 0.35)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Archive size={17} color="var(--accent)" />
            <span style={{ fontWeight: 700, fontSize: 14.5 }}>
              Импорт и экспорт сборок Minecraft
            </span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
            Переносите готовые сборки с модами, конфигами, шейдерами и ресурс-паками (поддержка{" "}
            <span className="font-mono">.zip</span>, <span className="font-mono">.mrpack</span> и{" "}
            <span className="font-mono">CurseForge .zip</span>).
          </div>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              marginTop: 8,
              fontSize: 12,
              color: "var(--text-secondary)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={includeWorlds}
              onChange={(e) => setIncludeWorlds(e.target.checked)}
            />
            Включать миры (<span className="font-mono">saves/</span>) при экспорте сборки
          </label>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <MagneticButton
            className="studio-btn"
            disabled={busyId !== null}
            onClick={async () => {
              setBusyId("import");
              try {
                await onImportPack();
              } finally {
                setBusyId(null);
              }
            }}
          >
            <Upload size={15} color="var(--accent)" />
            {busyId === "import" ? "Импорт..." : "Импорт сборки (.zip / .mrpack)"}
          </MagneticButton>

          {activeInst && (
            <MagneticButton
              className="studio-btn studio-btn-cobalt"
              disabled={busyId !== null}
              onClick={async () => {
                setBusyId("export-active");
                try {
                  await onExportPack(activeInst.id, includeWorlds);
                } finally {
                  setBusyId(null);
                }
              }}
            >
              <Archive size={15} />
              {busyId === "export-active" ? "Экспорт..." : `Экспорт: ${activeInst.name}`}
            </MagneticButton>
          )}
        </div>
      </SpotlightCard>

      {/* Engine Filter Strip */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {[
          { id: "all" as const, label: `Все сборки (${instances.length})` },
          {
            id: "Java" as const,
            label: `Minecraft Java (${instances.filter((i) => (i.engine ?? "Java") === "Java").length})`,
          },
          {
            id: "RustHorizon" as const,
            label: `Minecraft на Rust · Horizon (${instances.filter((i) => i.engine === "RustHorizon").length})`,
          },
        ].map((tab) => {
          const active = filterEngine === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setFilterEngine(tab.id)}
              className="studio-btn"
              style={{
                padding: "7px 14px",
                fontSize: 12.5,
                borderColor: active
                  ? "rgba(var(--accent-rgb), 0.7)"
                  : "rgba(255,255,255,0.1)",
                background: active ? "rgba(var(--accent-rgb), 0.16)" : undefined,
                color: active ? "var(--accent)" : undefined,
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Horizon Rust Versions Downloader Card */}
      <SpotlightCard style={{ padding: 18, borderRadius: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            marginBottom: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Cpu size={18} color="var(--accent)" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                Движок Minecraft на Rust (Horizon) — доступные сборки
              </div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Скачайте официальную Windows x64 сборку Horizon или используйте локальный клиент 26.3
              </div>
            </div>
          </div>
          <button className="studio-btn" style={{ padding: "7px 12px" }} onClick={onRefreshHorizon}>
            <RefreshCw size={14} />
            Обновить
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(265px, 1fr))", gap: 10 }}>
          {horizonBuilds.map((hb) => (
            <div
              key={hb.id}
              style={{
                padding: "12px 14px",
                borderRadius: 14,
                background: "rgba(5, 8, 14, 0.56)",
                border: hb.installed
                  ? "1px solid rgba(var(--accent-rgb), 0.35)"
                  : "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13, color: "#F8FAFC" }}>{hb.label}</div>
                <div className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
                  MC {hb.mc_version} · {hb.date}
                </div>
              </div>
              {hb.installed && hb.prepared ? (
                <span
                  className="font-mono"
                  style={{
                    fontSize: 10.5,
                    padding: "4px 9px",
                    borderRadius: 999,
                    background: "rgba(var(--accent-rgb), 0.16)",
                    color: "var(--accent)",
                  }}
                >
                  Готов
                </span>
              ) : hb.download_url ? (
                <button
                  className="studio-btn studio-btn-jade"
                  style={{ padding: "6px 11px", fontSize: 11.5 }}
                  disabled={busyHorizon !== null}
                  onClick={async () => {
                    if (!hb.download_url) return;
                    setBusyHorizon(hb.channel);
                    try {
                      await onDownloadHorizon(hb.channel, hb.download_url);
                    } finally {
                      setBusyHorizon(null);
                    }
                  }}
                >
                  <Download size={13} />
                  {busyHorizon === hb.channel ? "Загрузка..." : hb.installed ? "Подготовить" : "Скачать"}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </SpotlightCard>

      {/* Instance Cards Grid */}
      <motion.div
        initial="hidden"
        animate="show"
        variants={{
          hidden: {},
          show: { transition: { staggerChildren: 0.04 } },
        }}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(345px, 1fr))",
          gap: 14,
        }}
      >
        {visible.map((inst) => {
          const active = inst.id === selectedInstanceId;
          const isRust = inst.engine === "RustHorizon";
          return (
            <motion.div
              key={inst.id}
              variants={{
                hidden: { opacity: 0, y: 12 },
                show: { opacity: 1, y: 0 },
              }}
            >
              <SpotlightCard
                style={{
                  padding: 18,
                  borderRadius: 18,
                  borderColor: active
                    ? "rgba(var(--accent-rgb), 0.55)"
                    : "rgba(255,255,255,0.08)",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  minHeight: 194,
                }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span
                      className="font-mono"
                      style={{
                        fontSize: 10.5,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: isRust
                          ? "rgba(var(--accent-rgb), 0.16)"
                          : "rgba(56, 189, 248, 0.14)",
                        color: isRust ? "var(--accent)" : "#7DD3FC",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      {isRust ? <Cpu size={11} /> : <Coffee size={11} />}
                      {isRust
                        ? `RUST · HORIZON (${inst.horizon_channel || "local"})`
                        : `${inst.loader}${inst.loader_version ? ` ${inst.loader_version}` : ""}`}
                    </span>
                    {active && (
                      <span
                        className="font-mono"
                        style={{
                          fontSize: 10.5,
                          color: "var(--accent)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <Check size={12} /> АКТИВНА
                      </span>
                    )}
                  </div>

                  <div
                    className="font-display"
                    style={{
                      fontSize: 28,
                      fontWeight: 800,
                      marginTop: 12,
                      color: "#F8FAFC",
                      letterSpacing: "-0.02em",
                    }}
                  >
                    {inst.mc_version}
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 600, marginTop: 4 }}>
                    {inst.name}
                  </div>
                  <div
                    className="font-mono"
                    style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 4 }}
                  >
                    {isRust
                      ? `Прорисовка: ${inst.horizon_render_distance ?? 12} чанков · .hmod & Extras`
                      : `RAM: ${inst.memory_mb} МБ · Java Edition`}
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    marginTop: 16,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", gap: 6 }}>
                    {!active ? (
                      <button
                        className="studio-btn"
                        style={{ padding: "7px 12px", fontSize: 12 }}
                        onClick={() => onSelect(inst.id)}
                      >
                        Выбрать
                      </button>
                    ) : (
                      <button
                        className="studio-btn studio-btn-jade"
                        style={{ padding: "7px 13px", fontSize: 12 }}
                        disabled={isLaunching}
                        onClick={() => onLaunch(inst.id)}
                      >
                        <Play size={13} fill="currentColor" />
                        Играть
                      </button>
                    )}

                    <button
                      className="studio-btn"
                      style={{ padding: "7px 10px", fontSize: 11.5 }}
                      title="Скачать / проверить файлы версии"
                      disabled={busyId !== null}
                      onClick={async () => {
                        setBusyId(inst.id);
                        try {
                          await onDownloadVersion(inst.id);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <Download size={13} />
                      {busyId === inst.id ? "..." : "Файлы"}
                    </button>

                    <button
                      className="studio-btn"
                      style={{ padding: "7px 10px", fontSize: 11.5 }}
                      title="Экспорт этой сборки Minecraft (.zip / .mrpack)"
                      onClick={() => onExportPack(inst.id, includeWorlds)}
                    >
                      <Archive size={13} />
                      Экспорт
                    </button>
                  </div>

                  <div style={{ display: "flex", gap: 5 }}>
                    <button
                      className="studio-btn"
                      style={{ padding: "7px 8px" }}
                      title="Папка сборки"
                      onClick={() => api.openInstanceFolder(inst.id)}
                    >
                      <FolderOpen size={14} />
                    </button>
                    <button
                      className="studio-btn"
                      style={{ padding: "7px 8px" }}
                      title="Настроить"
                      onClick={() => onEdit(inst)}
                    >
                      <Sliders size={14} />
                    </button>
                    {instances.length > 1 && (
                      <button
                        className="studio-btn studio-btn-danger"
                        style={{ padding: "7px 8px" }}
                        title="Удалить профиль"
                        onClick={() => onDelete(inst.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </SpotlightCard>
            </motion.div>
          );
        })}
      </motion.div>
    </div>
  );
}
