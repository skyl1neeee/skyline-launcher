import { useState } from "react";
import { FolderOpen, RefreshCw, Download, Coffee, MousePointer2, Sparkles } from "lucide-react";
import { api } from "../api";
import type { JavaInstallation, LauncherConfig } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";

interface SettingsPageProps {
  config: LauncherConfig;
  javaInstallations: JavaInstallation[];
  onSaveSettings: (params: {
    defaultMemoryMb: number;
    closeOnLaunch: boolean;
    showSnapshots: boolean;
    customCursor: boolean;
    reducedMotion: boolean;
  }) => Promise<void>;
  onPickDataDir: () => Promise<void>;
  onRescanJava: () => Promise<void>;
  onInstallJava: (major: number) => Promise<void>;
}

export function SettingsPage({
  config,
  javaInstallations,
  onSaveSettings,
  onPickDataDir,
  onRescanJava,
  onInstallJava,
}: SettingsPageProps) {
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);

  const updateField = (patch: Partial<LauncherConfig>) => {
    const next = { ...config, ...patch };
    onSaveSettings({
      defaultMemoryMb: next.default_memory_mb,
      closeOnLaunch: next.close_on_launch,
      showSnapshots: next.show_snapshots,
      customCursor: next.custom_cursor,
      reducedMotion: next.reduced_motion,
    });
  };

  const handleDownloadJava = async (major: number) => {
    setDownloadingJava(major);
    try {
      await onInstallJava(major);
    } finally {
      setDownloadingJava(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div
          className="font-mono"
          style={{ fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}
        >
          RUNTIME & INTERFACE PREFERENCES
        </div>
        <h1
          className="font-display"
          style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}
        >
          Настройки и Java
        </h1>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Data Directory & Memory */}
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <h2 className="font-display" style={{ margin: 0, fontSize: 15.5 }}>
            Хранилище игры и RAM
          </h2>
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                Папка данных лаунчера (версии, ассеты, сборки):
              </div>
              <div
                className="font-mono selectable"
                style={{
                  padding: "9px 12px",
                  borderRadius: 10,
                  background: "rgba(5,7,12,0.7)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  fontSize: 11.5,
                  color: "var(--accent)",
                  wordBreak: "break-all",
                }}
              >
                {config.data_dir}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button className="studio-btn" onClick={onPickDataDir}>
                  Изменить папку...
                </button>
                <button
                  className="studio-btn"
                  onClick={() => api.openFolder(config.data_dir)}
                >
                  <FolderOpen size={14} />
                  Открыть
                </button>
              </div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                  RAM по умолчанию для новых сборок
                </span>
                <span className="font-mono" style={{ fontSize: 12.5, color: "var(--accent)" }}>
                  {config.default_memory_mb} МБ
                </span>
              </div>
              <input
                type="range"
                min={1024}
                max={16384}
                step={512}
                value={config.default_memory_mb}
                onChange={(e) => updateField({ default_memory_mb: Number(e.target.value) })}
                className="studio-range"
              />
            </div>
          </div>
        </SpotlightCard>

        {/* UI / UX & Animations */}
        <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
          <h2 className="font-display" style={{ margin: 0, fontSize: 15.5 }}>
            Интерфейс и поведение
          </h2>
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            <ToggleRow
              icon={<MousePointer2 size={16} color="var(--accent)" />}
              title="Кастомный плавный курсор"
              subtitle="Spring-инерция, свечение и морфинг при наведении"
              checked={config.custom_cursor}
              onChange={(v) => updateField({ custom_cursor: v })}
            />
            <ToggleRow
              icon={<Sparkles size={16} color="#38BDF8" />}
              title="Уменьшить анимации (Reduced Motion)"
              subtitle="Отключает spring-переходы и параллакс"
              checked={config.reduced_motion}
              onChange={(v) => updateField({ reduced_motion: v })}
            />
            <ToggleRow
              icon={<Coffee size={16} color="#FBBF24" />}
              title="Показывать снапшоты Minecraft"
              subtitle="Отображать тестовые версии при создании сборок"
              checked={config.show_snapshots}
              onChange={(v) => updateField({ show_snapshots: v })}
            />
          </div>
        </SpotlightCard>
      </div>

      {/* Java Manager */}
      <SpotlightCard style={{ padding: 20, borderRadius: 20 }}>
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
            <h2 className="font-display" style={{ margin: 0, fontSize: 16 }}>
              Управление Java Runtime
            </h2>
            <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 }}>
              Лаунчер автоматически подбирает нужную версию Java под каждую версию Minecraft (Java 8 для 1.12.2, Java 21/25 для 1.21+ и 26.x).
            </div>
          </div>
          <button className="studio-btn" onClick={onRescanJava}>
            <RefreshCw size={14} />
            Обновить список
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
            gap: 10,
            marginTop: 14,
          }}
        >
          {javaInstallations.map((j) => (
            <div
              key={j.path}
              style={{
                padding: "11px 13px",
                borderRadius: 12,
                background: "rgba(255,255,255,0.035)",
                border: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span className="font-display" style={{ fontSize: 14, fontWeight: 700, color: "var(--accent)" }}>
                  Java {j.major_version}
                </span>
                <span className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                  {j.full_version} • {j.vendor}
                </span>
              </div>
              <div
                className="font-mono"
                style={{
                  fontSize: 10.5,
                  color: "var(--text-muted)",
                  marginTop: 5,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={j.path}
              >
                {j.path}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginTop: 16,
            paddingTop: 14,
            borderTop: "1px solid rgba(255,255,255,0.07)",
          }}
        >
          <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
            Скачать официальный Adoptium Temurin JRE в папку лаунчера:
          </span>
          {[8, 17, 21].map((ver) => (
            <MagneticButton
              key={ver}
              className="studio-btn"
              disabled={downloadingJava !== null}
              onClick={() => handleDownloadJava(ver)}
            >
              <Download size={14} color="var(--accent)" />
              {downloadingJava === ver ? `Скачивание Java ${ver}...` : `Java ${ver}`}
            </MagneticButton>
          ))}
        </div>
      </SpotlightCard>
    </div>
  );
}

function ToggleRow({
  icon,
  title,
  subtitle,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "10px 12px",
        borderRadius: 12,
        border: "1px solid rgba(255,255,255,0.07)",
        background: "rgba(255,255,255,0.025)",
        textAlign: "left",
        width: "100%",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {icon}
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#F8FAFC" }}>{title}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{subtitle}</div>
        </div>
      </div>
      <div
        style={{
          width: 40,
          height: 22,
          borderRadius: 999,
          background: checked ? "rgba(var(--accent-rgb), 0.35)" : "rgba(255,255,255,0.08)",
          padding: 2,
          display: "flex",
          alignItems: "center",
          justifyContent: checked ? "flex-end" : "flex-start",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: checked ? "var(--accent)" : "#64748B",
          }}
        />
      </div>
    </button>
  );
}
