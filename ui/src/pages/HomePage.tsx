import { motion } from "framer-motion";
import {
  Play,
  Package,
  FolderOpen,
  Sliders,
  Plus,
  Cpu,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  Check,
  Archive,
  Upload,
  Camera,
  RefreshCw,
  Download,
  Shirt,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { api } from "../api";
import type {
  Account,
  DiscoveredBuild,
  DiscoveredMinecraftDto,
  DiscoveredVersion,
  InstalledMod,
  Instance,
  JavaInstallation,
  NavTab,
} from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";
import { PixelAvatar } from "../components/PixelAvatar";
import { wrapDeckIndex } from "../utils/skinPresets";

interface HomePageProps {
  activeInstance: Instance | null;
  instances: Instance[];
  activeAccount: Account | null;
  avatarSrc?: string | null;
  skinSrc?: string | null;
  installedMods: InstalledMod[];
  javaInstallations: JavaInstallation[];
  isLaunching: boolean;
  launchStage: string;
  launchProgress: { label: string; current: number; total: number } | null;
  tiltEnabled: boolean;
  spotlightEnabled: boolean;
  onLaunch: () => void;
  onSelectInstance: (id: string) => void;
  onOpenCreateProfile: () => void;
  onEditProfile: (inst: Instance) => void;
  onImportPack?: () => Promise<void>;
  onExportPack?: (id: string) => Promise<void>;
  discoveredMc?: DiscoveredMinecraftDto | null;
  scanningPc?: boolean;
  onScanPc?: () => Promise<void>;
  onImportDiscoveredVersion?: (ver: DiscoveredVersion) => Promise<void>;
  onImportDiscoveredBuild?: (build: DiscoveredBuild) => Promise<void>;
  onPickAvatar?: (accountId: string) => Promise<void>;
  onOpenSkinStudio?: () => void;
  onNavigate: (tab: NavTab) => void;
}

export function HomePage({
  activeInstance,
  instances,
  activeAccount,
  avatarSrc = null,
  skinSrc = null,
  installedMods,
  javaInstallations,
  isLaunching,
  launchStage,
  launchProgress,
  tiltEnabled,
  spotlightEnabled,
  onLaunch,
  onSelectInstance,
  onOpenCreateProfile,
  onEditProfile,
  onImportPack,
  onExportPack,
  discoveredMc = null,
  scanningPc = false,
  onScanPc,
  onImportDiscoveredVersion,
  onImportDiscoveredBuild,
  onPickAvatar,
  onOpenSkinStudio,
  onNavigate,
}: HomePageProps) {
  const enabledModsCount = installedMods.filter((m) => m.enabled).length;
  const pct =
    launchProgress && launchProgress.total > 0
      ? Math.round((launchProgress.current / launchProgress.total) * 100)
      : null;

  const bestJava = javaInstallations[0];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* First-run Account Onboarding Callout */}
      {!activeAccount && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <SpotlightCard
            style={{
              padding: "14px 18px",
              borderRadius: 16,
              borderColor: "rgba(245, 158, 11, 0.35)",
              background:
                "linear-gradient(120deg, rgba(245,158,11,0.12), rgba(56,189,248,0.06))",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 16,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Sparkles size={20} color="#FBBF24" />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, color: "#FEF08A" }}>
                    Добавьте игровой профиль перед первым запуском
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                    Зарегистрируйтесь в Skyline Cloud, войдите через Ely.by или создайте оффлайн-ник.
                  </div>
                </div>
              </div>
              <MagneticButton
                className="studio-btn studio-btn-amber"
                onClick={() => onNavigate("accounts")}
              >
                Настроить аккаунт
                <ArrowRight size={14} />
              </MagneticButton>
            </div>
          </SpotlightCard>
        </motion.div>
      )}

      {/* Asymmetric Editorial Grid: 62% Hero / 38% Telemetry Stack */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.55fr) minmax(300px, 0.95fr)",
          gap: 18,
          alignItems: "stretch",
        }}
      >
        {/* HERO BUILD SHOWCASE */}
        <SpotlightCard
          tilt={tiltEnabled}
          spotlight={spotlightEnabled}
          style={{
            padding: 28,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            minHeight: 410,
          }}
        >
          {/* Decorative Isometric Horizon Backdrop SVG */}
          <div
            style={{
              position: "absolute",
              right: -24,
              top: -20,
              width: 320,
              height: 320,
              opacity: 0.28,
              pointerEvents: "none",
            }}
          >
            <svg viewBox="0 0 200 200" fill="none">
              <path
                d="M100 18L170 58V138L100 178L30 138V58L100 18Z"
                stroke="var(--accent)"
                strokeWidth="1.3"
              />
              <path
                d="M100 42L148 70V126L100 154L52 126V70L100 42Z"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <path d="M100 18V178M30 58L170 138M170 58L30 138" stroke="rgba(255,255,255,0.22)" />
            </svg>
          </div>

          {activeInstance ? (
            <>
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      className="font-mono"
                      style={{
                        fontSize: 10.5,
                        letterSpacing: "0.14em",
                        color: "var(--accent)",
                        padding: "4px 10px",
                        borderRadius: 999,
                        background: "rgba(var(--accent-rgb), 0.12)",
                        border: "1px solid rgba(var(--accent-rgb), 0.36)",
                      }}
                    >
                      ВЫБРАННАЯ СБОРКА
                    </span>
                    <span
                      className="font-mono"
                      style={{
                        fontSize: 10.5,
                        padding: "4px 10px",
                        borderRadius: 999,
                        background: "rgba(255, 255, 255, 0.08)",
                        color: "#E2E8F0",
                        border: "1px solid rgba(255, 255, 255, 0.2)",
                      }}
                    >
                      {activeInstance.engine === "RustHorizon"
                        ? `RUST ENGINE · ${activeInstance.horizon_channel || "LOCAL"}`
                        : activeInstance.loader.toUpperCase()}
                    </span>
                  </div>

                  <button
                    className="studio-btn"
                    style={{ padding: "6px 11px", fontSize: 12 }}
                    onClick={() => onEditProfile(activeInstance)}
                  >
                    <Sliders size={13} />
                    Параметры
                  </button>
                </div>

                {/* Big Editorial Version Number (Metallic Silver-Lime Bevel) */}
                <div style={{ marginTop: 24 }}>
                  <div
                    className="font-display"
                    style={{
                      fontSize: "clamp(42px, 4.6vw, 64px)",
                      fontWeight: 800,
                      lineHeight: 0.96,
                      letterSpacing: "-0.03em",
                      background:
                        "linear-gradient(155deg, #FFFFFF 12%, #D4D8DF 48%, var(--accent) 100%)",
                      WebkitBackgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                      filter: "drop-shadow(0 6px 18px rgba(0,0,0,0.6))",
                    }}
                  >
                    {activeInstance.mc_version}
                  </div>
                  <h1
                    className="font-display"
                    style={{
                      margin: "12px 0 0",
                      fontSize: 21,
                      fontWeight: 600,
                      color: "#F8FAFC",
                      letterSpacing: "-0.01em",
                    }}
                  >
                    {activeInstance.name}
                  </h1>
                </div>

                {/* Telemetry Pills */}
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 10,
                    marginTop: 22,
                  }}
                >
                  <TelemetryBadge
                    icon={<Cpu size={13} color="var(--accent)" />}
                    label={
                      activeInstance.engine === "RustHorizon"
                        ? `Horizon Rust · ${activeInstance.horizon_render_distance ?? 12} чанков`
                        : `RAM: ${activeInstance.memory_mb} МБ`
                    }
                  />
                  <TelemetryBadge
                    icon={<Package size={13} color="var(--accent)" />}
                    label={
                      activeInstance.engine === "RustHorizon"
                        ? "Моды Horizon (.hmod & Extras)"
                        : `Модов активно: ${enabledModsCount}`
                    }
                  />
                  <TelemetryBadge
                    icon={<ShieldCheck size={13} color="#CBD5E1" />}
                    label={
                      activeInstance.java_path
                        ? "Java: Выбрана вручную"
                        : bestJava
                        ? `Java ${bestJava.major_version} (Авто)`
                        : "Java: Автоподбор"
                    }
                  />
                </div>
              </div>

              {/* Bottom Launch Control Strip */}
              <div style={{ marginTop: 28 }}>
                {(isLaunching || launchStage) && (
                  <div
                    style={{
                      marginBottom: 14,
                      padding: "11px 14px",
                      borderRadius: 14,
                      background: "rgba(7, 9, 14, 0.78)",
                      border: "1px solid rgba(var(--accent-rgb), 0.32)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12.5,
                        marginBottom: launchProgress ? 8 : 0,
                      }}
                    >
                      <span style={{ color: "#E2E8F0" }}>
                        {launchProgress ? launchProgress.label : launchStage}
                      </span>
                      {pct !== null && (
                        <span className="font-mono" style={{ color: "var(--accent)" }}>
                          {launchProgress?.current}/{launchProgress?.total} ({pct}%)
                        </span>
                      )}
                    </div>
                    {pct !== null && (
                      <div
                        style={{
                          height: 6,
                          borderRadius: 999,
                          background: "rgba(255,255,255,0.08)",
                          overflow: "hidden",
                        }}
                      >
                        <motion.div
                          animate={{ width: `${pct}%` }}
                          transition={{ ease: "easeOut", duration: 0.2 }}
                          style={{
                            height: "100%",
                            background: "linear-gradient(90deg, var(--accent), var(--accent-2))",
                            borderRadius: 999,
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                  <MagneticButton
                    cursorMode="play"
                    disabled={isLaunching}
                    onClick={onLaunch}
                    className="studio-btn studio-btn-jade"
                    style={{
                      padding: "15px 34px",
                      borderRadius: 15,
                      fontSize: 15,
                      fontFamily: "var(--font-display)",
                      letterSpacing: "0.04em",
                    }}
                  >
                    <Play size={18} fill="currentColor" />
                    {isLaunching ? "ЗАПУСК..." : "ИГРАТЬ"}
                  </MagneticButton>

                  <MagneticButton
                    className="studio-btn"
                    style={{ padding: "14px 18px", borderRadius: 14 }}
                    onClick={() => onNavigate("mods")}
                  >
                    <Package size={16} color="var(--accent)" />
                    Установить моды
                  </MagneticButton>

                  <button
                    className="studio-btn"
                    style={{ padding: "14px 16px", borderRadius: 14 }}
                    onClick={() => api.openInstanceFolder(activeInstance.id)}
                    title="Открыть папку сборки"
                  >
                    <FolderOpen size={16} />
                  </button>
                  {onExportPack && (
                    <button
                      className="studio-btn"
                      style={{ padding: "14px 15px", borderRadius: 14 }}
                      onClick={() => onExportPack(activeInstance.id)}
                      title="Экспорт сборки Minecraft (.zip / .mrpack)"
                    >
                      <Archive size={15} color="var(--accent)" />
                      Экспорт
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14, margin: "auto 0" }}>
              <div>
                <div
                  className="font-mono"
                  style={{ fontSize: 10.5, letterSpacing: "0.12em", color: "var(--accent)" }}
                >
                  {scanningPc
                    ? "ПОИСК НА КОМПЬЮТЕРЕ..."
                    : (discoveredMc?.builds.length || 0) + (discoveredMc?.versions.length || 0) > 0
                    ? "НАЙДЕНО НА ВАШЕМ ПК"
                    : "ЧИСТАЯ УСТАНОВКА"}
                </div>
                <h2 className="font-display" style={{ margin: "6px 0 4px", fontSize: 22 }}>
                  {scanningPc
                    ? "Ищем сборки и версии Minecraft..."
                    : (discoveredMc?.builds.length || 0) + (discoveredMc?.versions.length || 0) > 0
                    ? "Найдены установленные версии и сборки"
                    : "Установленных версий и сборок не найдено"}
                </h2>
                <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
                  {scanningPc
                    ? "Проверяем .minecraft, PrismLauncher, Modrinth App и CurseForge..."
                    : (discoveredMc?.builds.length || 0) + (discoveredMc?.versions.length || 0) > 0
                    ? "Добавьте найденную сборку или версию в один клик, либо установите новую."
                    : "Установите Minecraft (Java Edition или Horizon Rust) либо импортируйте готовую сборку."}
                </p>
              </div>

              {!scanningPc &&
                ((discoveredMc?.builds.length || 0) > 0 ||
                  (discoveredMc?.versions.length || 0) > 0) && (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 7,
                      maxHeight: 195,
                      overflowY: "auto",
                      paddingRight: 4,
                    }}
                  >
                    {discoveredMc?.builds.map((b, idx) => (
                      <div
                        key={`b-${idx}`}
                        style={{
                          padding: "9px 12px",
                          borderRadius: 12,
                          background: "rgba(5, 8, 14, 0.55)",
                          border: "1px solid rgba(255,255,255,0.09)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: "#F8FAFC" }}>
                            {b.name}
                          </div>
                          <div className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                            {b.mc_version} · {b.loader} · {b.mods_count} модов · {b.source}
                          </div>
                        </div>
                        {onImportDiscoveredBuild && (
                          <button
                            className="studio-btn studio-btn-jade"
                            style={{ padding: "6px 12px", fontSize: 12 }}
                            onClick={() => onImportDiscoveredBuild(b)}
                          >
                            Добавить
                          </button>
                        )}
                      </div>
                    ))}
                    {discoveredMc?.versions.slice(0, 8).map((v, idx) => (
                      <div
                        key={`v-${idx}`}
                        style={{
                          padding: "9px 12px",
                          borderRadius: 12,
                          background: "rgba(5, 8, 14, 0.55)",
                          border: "1px solid rgba(255,255,255,0.09)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: "#F8FAFC" }}>
                            Minecraft {v.id}
                          </div>
                          <div className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                            {v.mc_version} · {v.loader} · {v.source}
                          </div>
                        </div>
                        {onImportDiscoveredVersion && (
                          <button
                            className="studio-btn studio-btn-cobalt"
                            style={{ padding: "6px 12px", fontSize: 12 }}
                            onClick={() => onImportDiscoveredVersion(v)}
                          >
                            Добавить
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <MagneticButton
                  className="studio-btn studio-btn-jade"
                  onClick={onOpenCreateProfile}
                >
                  <Download size={15} />
                  Установить Minecraft
                </MagneticButton>
                {onImportPack && (
                  <button className="studio-btn" onClick={onImportPack}>
                    <Upload size={14} />
                    Импорт .zip / .mrpack
                  </button>
                )}
                {onScanPc && (
                  <button
                    className="studio-btn"
                    disabled={scanningPc}
                    onClick={onScanPc}
                  >
                    <RefreshCw size={14} />
                    Поиск на ПК
                  </button>
                )}
              </div>
            </div>
          )}
        </SpotlightCard>

        {/* RIGHT EDITORIAL STACK */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Active Player Card */}
          <SpotlightCard style={{ padding: 18, borderRadius: 20 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
                gap: 8,
              }}
            >
              <span
                className="font-mono"
                style={{ fontSize: 10.5, letterSpacing: "0.12em", color: "var(--text-muted)" }}
              >
                АКТИВНЫЙ ПРОФИЛЬ
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {activeAccount && (
                  <button
                    className="studio-btn"
                    style={{ padding: "4px 9px", fontSize: 11.5 }}
                    onClick={() => (onOpenSkinStudio ? onOpenSkinStudio() : onNavigate("accounts"))}
                    title="Открыть настройки скина"
                  >
                    <Shirt size={12} color="#FF4D79" />
                    Скин
                  </button>
                )}
                {activeAccount && onPickAvatar && (
                  <button
                    className="studio-btn"
                    style={{ padding: "4px 9px", fontSize: 11.5 }}
                    onClick={() => onPickAvatar(activeAccount.id)}
                    title="Загрузить свою аватарку"
                  >
                    <Camera size={12} />
                    Фото
                  </button>
                )}
              </div>
            </div>

            {activeAccount ? (
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <PixelAvatar
                  username={activeAccount.username}
                  kind={activeAccount.kind}
                  size={56}
                  avatarSrc={avatarSrc}
                  skinSrc={skinSrc}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    className="font-display"
                    style={{
                      fontSize: 16,
                      fontWeight: 700,
                      color: "#F8FAFC",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {activeAccount.username}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      marginTop: 5,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      className="font-mono"
                      style={{
                        fontSize: 10.5,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background:
                          activeAccount.kind === "Microsoft"
                            ? "rgba(34, 197, 94, 0.16)"
                            : activeAccount.kind === "SkylineCloud"
                            ? "rgba(var(--accent-rgb), 0.16)"
                            : activeAccount.kind === "ElyBy"
                            ? "var(--cobalt-soft)"
                            : "var(--amber-soft)",
                        color:
                          activeAccount.kind === "Microsoft"
                            ? "#4ADE80"
                            : activeAccount.kind === "SkylineCloud"
                            ? "var(--accent)"
                            : activeAccount.kind === "ElyBy"
                            ? "#38BDF8"
                            : "#FBBF24",
                      }}
                    >
                      {activeAccount.kind === "Microsoft"
                        ? "Mojang / Microsoft"
                        : activeAccount.kind === "SkylineCloud"
                        ? "Skyline Cloud"
                        : activeAccount.kind === "ElyBy"
                        ? "Ely.by"
                        : "Оффлайн"}
                    </span>
                    <span
                      className="font-mono"
                      style={{
                        fontSize: 10,
                        padding: "2px 7px",
                        borderRadius: 999,
                        background: skinSrc
                          ? "rgba(255, 77, 121, 0.14)"
                          : "rgba(255, 255, 255, 0.06)",
                        color: skinSrc ? "#FDA4AF" : "var(--text-muted)",
                      }}
                    >
                      {skinSrc
                        ? `Скин · ${
                            activeAccount.skin_variant === "slim" ? "Slim" : "Classic"
                          }`
                        : "Без скина"}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                Аккаунт не выбран. Перейдите во вкладку «Аккаунты».
              </div>
            )}
          </SpotlightCard>

          {/* Quick Builds Switcher with Paging Controls */}
          <SpotlightCard
            style={{
              padding: 18,
              borderRadius: 20,
              flex: 1,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 12,
                  gap: 6,
                }}
              >
                <span
                  className="font-mono"
                  style={{ fontSize: 10.5, letterSpacing: "0.12em", color: "var(--text-muted)" }}
                >
                  БЫСТРЫЙ ВЫБОР СБОРОК
                </span>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  {instances.length > 1 && (
                    <div style={{ display: "inline-flex", gap: 4 }}>
                      <button
                        type="button"
                        aria-label="Предыдущая сборка"
                        className="studio-btn"
                        style={{ padding: "4px 6px", borderRadius: 999 }}
                        onClick={() => {
                          const cur = instances.findIndex(
                            (i) => i.id === activeInstance?.id
                          );
                          const prevIdx = wrapDeckIndex(
                            (cur >= 0 ? cur : 0) - 1,
                            instances.length
                          );
                          onSelectInstance(instances[prevIdx].id);
                        }}
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label="Следующая сборка"
                        className="studio-btn"
                        style={{ padding: "4px 6px", borderRadius: 999 }}
                        onClick={() => {
                          const cur = instances.findIndex(
                            (i) => i.id === activeInstance?.id
                          );
                          const nextIdx = wrapDeckIndex(
                            (cur >= 0 ? cur : 0) + 1,
                            instances.length
                          );
                          onSelectInstance(instances[nextIdx].id);
                        }}
                      >
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  )}
                  {onImportPack && (
                    <button
                      className="studio-btn"
                      style={{ padding: "4px 9px", fontSize: 11.5 }}
                      onClick={onImportPack}
                      title="Импорт сборки (.zip / .mrpack)"
                    >
                      <Upload size={12} />
                      Импорт
                    </button>
                  )}
                  <button
                    className="studio-btn"
                    style={{ padding: "4px 10px", fontSize: 11.5 }}
                    onClick={onOpenCreateProfile}
                  >
                    <Plus size={13} />
                    Новая
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {instances.slice(0, 4).map((inst) => {
                  const selected = activeInstance?.id === inst.id;
                  return (
                    <button
                      key={inst.id}
                      onClick={() => onSelectInstance(inst.id)}
                      data-cursor="pointer"
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "10px 12px",
                        borderRadius: 12,
                        border: selected
                          ? "1px solid rgba(var(--accent-rgb), 0.52)"
                          : "1px solid rgba(255,255,255,0.08)",
                        background: selected
                          ? "rgba(var(--accent-rgb), 0.1)"
                          : "rgba(255,255,255,0.03)",
                        textAlign: "left",
                        color: "#F8FAFC",
                        transition: "all 0.18s ease",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {inst.name}
                        </div>
                        <div className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                          {inst.mc_version} •{" "}
                          {inst.engine === "RustHorizon"
                            ? `Rust Horizon (${inst.horizon_channel || "local"})`
                            : inst.loader}
                        </div>
                      </div>
                      {selected && <Check size={15} color="var(--accent)" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                marginTop: 12,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <button
                onClick={() => onNavigate("profiles")}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--accent)",
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: 0,
                  cursor: "pointer",
                }}
              >
                Все сборки ({instances.length})
                <ArrowRight size={13} />
              </button>

              {instances.length > 1 && (
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  {instances.slice(0, 6).map((inst) => {
                    const active = activeInstance?.id === inst.id;
                    return (
                      <button
                        key={inst.id}
                        type="button"
                        aria-label={`Выбрать сборку ${inst.name}`}
                        onClick={() => onSelectInstance(inst.id)}
                        style={{
                          width: active ? 16 : 6,
                          height: 6,
                          borderRadius: 999,
                          border: "none",
                          padding: 0,
                          cursor: "pointer",
                          background: active
                            ? "var(--accent)"
                            : "rgba(255,255,255,0.22)",
                          transition: "all 0.22s ease",
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </SpotlightCard>
        </div>
      </div>

      {/* Bottom Featured Mods Strip */}
      <SpotlightCard spotlight={spotlightEnabled} style={{ padding: 18 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <span
            className="font-mono"
            style={{ fontSize: 10.5, letterSpacing: "0.12em", color: "var(--text-muted)" }}
          >
            УСТАНОВЛЕННЫЕ МОДЫ СБОРКИ ({installedMods.length})
          </span>
          <button
            className="studio-btn"
            style={{ padding: "5px 12px", fontSize: 12 }}
            onClick={() => onNavigate("mods")}
          >
            Каталог Modrinth →
          </button>
        </div>

        {installedMods.length === 0 ? (
          <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
            В этой сборке пока нет модов. Откройте каталог Modrinth и установите Sodium, Iris, JEI или любые другие моды в один клик.
          </div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {installedMods.slice(0, 8).map((m) => (
              <div
                key={m.file_name}
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  background: m.enabled
                    ? "rgba(var(--accent-rgb), 0.1)"
                    : "rgba(255,255,255,0.03)",
                  border: m.enabled
                    ? "1px solid rgba(var(--accent-rgb), 0.28)"
                    : "1px solid rgba(255,255,255,0.07)",
                  fontSize: 12,
                  color: m.enabled ? "#E2E8F0" : "var(--text-muted)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <span>{m.name}</span>
                <span className="font-mono" style={{ fontSize: 10.5, opacity: 0.75 }}>
                  {m.version}
                </span>
              </div>
            ))}
            {installedMods.length > 8 && (
              <div style={{ padding: "6px 10px", fontSize: 12, color: "var(--text-secondary)" }}>
                +{installedMods.length - 8} ещё
              </div>
            )}
          </div>
        )}
      </SpotlightCard>
    </div>
  );
}

function TelemetryBadge({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        padding: "7px 12px",
        borderRadius: 11,
        background: "rgba(255,255,255,0.04)",
        border: "1px solid rgba(255,255,255,0.08)",
        fontSize: 12.5,
        color: "#E2E8F0",
      }}
    >
      {icon}
      <span>{label}</span>
    </div>
  );
}
