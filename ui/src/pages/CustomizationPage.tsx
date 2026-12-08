import { Image as ImageIcon, RotateCcw, Sparkles, Layers, Sliders } from "lucide-react";
import type { ThemeSettings } from "../types";
import { SpotlightCard } from "../components/SpotlightCard";
import { MagneticButton } from "../components/MagneticButton";

export const THEME_PRESETS: {
  id: string;
  name: string;
  accent: string;
  secondary: string;
}[] = [
  { id: "antigravity", name: "Antigravity", accent: "#7C9CFF", secondary: "#5B7CFA" },
  { id: "slate-blue", name: "Спокойный синий", accent: "#60A5FA", secondary: "#3B82F6" },
  { id: "soft-emerald", name: "Тихий изумруд", accent: "#34D399", secondary: "#10B981" },
  { id: "muted-violet", name: "Дымчатый аметист", accent: "#A78BFA", secondary: "#8B5CF6" },
  { id: "graphite", name: "Графит", accent: "#94A3B8", secondary: "#64748B" },
  { id: "soft-rose", name: "Мягкий коралл", accent: "#FB7185", secondary: "#F43F5E" },
];

export const DEFAULT_THEME: ThemeSettings = {
  preset_id: "antigravity",
  accent_hex: "#7C9CFF",
  accent_secondary_hex: "#5B7CFA",
  backdrop_style: "antigravity",
  custom_bg_path: null,
  glass_blur: 16,
  glass_opacity: 82,
  bg_blur: 4,
  card_radius: 14,
  metallic_sheen: false,
  spotlight_enabled: true,
  tilt_enabled: false,
  snow_enabled: true,
  smoke_enabled: true,
};

interface CustomizationPageProps {
  theme: ThemeSettings;
  customBgDataUrl: string | null;
  customCursor: boolean;
  reducedMotion: boolean;
  onChangeTheme: (next: ThemeSettings) => void;
  onChangeUx: (patch: { customCursor?: boolean; reducedMotion?: boolean }) => void;
  onPickBackgroundImage: () => Promise<void>;
}

export function CustomizationPage({
  theme,
  customBgDataUrl,
  customCursor,
  reducedMotion,
  onChangeTheme,
  onChangeUx,
  onPickBackgroundImage,
}: CustomizationPageProps) {
  const update = (patch: Partial<ThemeSettings>) => {
    onChangeTheme({ ...theme, ...patch });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <div className="page-kicker">APPEARANCE &amp; MATERIAL ENGINE</div>
          <h1 className="page-title">Кастомизация лаунчера</h1>
        </div>

        <button
          className="studio-btn"
          onClick={() => onChangeTheme({ ...DEFAULT_THEME })}
        >
          <RotateCcw size={14} />
          Сбросить стиль
        </button>
      </div>

      {/* Presets & Custom Accent */}
      <SpotlightCard style={{ padding: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <Sparkles size={16} color="var(--accent)" />
          <h2 className="font-display" style={{ margin: 0, fontSize: 15.5 }}>
            Цветовая палитра акцента
          </h2>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(185px, 1fr))",
            gap: 10,
          }}
        >
          {THEME_PRESETS.map((p) => {
            const active = theme.preset_id === p.id;
            return (
              <button
                key={p.id}
                onClick={() =>
                  update({
                    preset_id: p.id,
                    accent_hex: p.accent,
                    accent_secondary_hex: p.secondary,
                  })
                }
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "11px 12px",
                  borderRadius: 12,
                  border: active
                    ? `1px solid ${p.accent}`
                    : "1px solid rgba(255,255,255,0.1)",
                  background: active
                    ? "rgba(255,255,255,0.09)"
                    : "rgba(255,255,255,0.03)",
                  color: "#F8FAFC",
                  textAlign: "left",
                }}
              >
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 7,
                    background: `linear-gradient(135deg, ${p.accent}, ${p.secondary})`,
                    boxShadow: `0 0 12px ${p.accent}66`,
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>{p.name}</span>
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 16,
            marginTop: 14,
            paddingTop: 14,
            borderTop: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <label style={{ display: "inline-flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span>Основной цвет:</span>
            <input
              type="color"
              value={theme.accent_hex}
              onChange={(e) =>
                update({ preset_id: "custom", accent_hex: e.target.value })
              }
              style={colorInputStyle}
            />
            <span className="font-mono" style={{ fontSize: 12, color: "var(--accent)" }}>
              {theme.accent_hex.toUpperCase()}
            </span>
          </label>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span>Вторичный оттенок:</span>
            <input
              type="color"
              value={theme.accent_secondary_hex}
              onChange={(e) =>
                update({ preset_id: "custom", accent_secondary_hex: e.target.value })
              }
              style={colorInputStyle}
            />
            <span className="font-mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              {theme.accent_secondary_hex.toUpperCase()}
            </span>
          </label>
        </div>
      </SpotlightCard>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Backdrop selector */}
        <SpotlightCard style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
            <Layers size={16} color="var(--accent)" />
            <h2 className="font-display" style={{ margin: 0, fontSize: 15.5 }}>
              Атмосферный фон
            </h2>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {(
              [
                { id: "antigravity", label: "Чистый Antigravity" },
                { id: "obsidian", label: "Глубокий графит" },
                { id: "skyline", label: "Skyline Город" },
                { id: "matrix", label: "Неон-сетка" },
                { id: "custom-image", label: "Свой фон" },
              ] as const
            ).map((bg) => {
              const active = theme.backdrop_style === bg.id;
              const disabled = bg.id === "custom-image" && !customBgDataUrl;
              return (
                <button
                  key={bg.id}
                  disabled={disabled}
                  onClick={() => update({ backdrop_style: bg.id })}
                  className="studio-btn"
                  style={{
                    borderColor: active ? "var(--accent)" : undefined,
                    background: active ? "rgba(var(--accent-rgb), 0.14)" : undefined,
                    color: active ? "var(--accent)" : undefined,
                  }}
                >
                  {bg.label}
                </button>
              );
            })}
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <MagneticButton
              className="studio-btn studio-btn-jade"
              style={{ flex: 1 }}
              onClick={onPickBackgroundImage}
            >
              <ImageIcon size={15} />
              Загрузить свои обои...
            </MagneticButton>
          </div>

          <div style={{ marginTop: 14 }}>
            <div style={sliderHeadStyle}>
              <span>Размытие фона</span>
              <span className="font-mono" style={{ color: "var(--accent)" }}>
                {theme.bg_blur} px
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={24}
              value={theme.bg_blur}
              onChange={(e) => update({ bg_blur: Number(e.target.value) })}
              className="studio-range"
            />
          </div>
        </SpotlightCard>

        {/* Glass & Metallic Material Sliders */}
        <SpotlightCard style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
            <Sliders size={16} color="var(--accent)" />
            <h2 className="font-display" style={{ margin: 0, fontSize: 15.5 }}>
              Стекло, фаски и анимации
            </h2>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div style={sliderHeadStyle}>
                <span>Размытие стекла (Blur)</span>
                <span className="font-mono" style={{ color: "var(--accent)" }}>
                  {theme.glass_blur} px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={36}
                value={theme.glass_blur}
                onChange={(e) => update({ glass_blur: Number(e.target.value) })}
                className="studio-range"
              />
            </div>

            <div>
              <div style={sliderHeadStyle}>
                <span>Плотность панелей</span>
                <span className="font-mono" style={{ color: "var(--accent)" }}>
                  {theme.glass_opacity}%
                </span>
              </div>
              <input
                type="range"
                min={35}
                max={92}
                value={theme.glass_opacity}
                onChange={(e) => update({ glass_opacity: Number(e.target.value) })}
                className="studio-range"
              />
            </div>

            <div>
              <div style={sliderHeadStyle}>
                <span>Скругление карточек</span>
                <span className="font-mono" style={{ color: "var(--accent)" }}>
                  {theme.card_radius} px
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={26}
                value={theme.card_radius}
                onChange={(e) => update({ card_radius: Number(e.target.value) })}
                className="studio-range"
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 4 }}>
              <MiniToggle
                label="Снег в лаунчере"
                checked={theme.snow_enabled ?? true}
                onChange={(v) => update({ snow_enabled: v })}
              />
              <MiniToggle
                label="Дым от курсора"
                checked={theme.smoke_enabled ?? true}
                onChange={(v) => update({ smoke_enabled: v })}
              />
              <MiniToggle
                label="Металл-фаска"
                checked={theme.metallic_sheen}
                onChange={(v) => update({ metallic_sheen: v })}
              />
              <MiniToggle
                label="Свет под курсором"
                checked={theme.spotlight_enabled}
                onChange={(v) => update({ spotlight_enabled: v })}
              />
              <MiniToggle
                label="3D-наклон баннера"
                checked={theme.tilt_enabled}
                onChange={(v) => update({ tilt_enabled: v })}
              />
              <MiniToggle
                label="Кастомный курсор"
                checked={customCursor}
                onChange={(v) => onChangeUx({ customCursor: v })}
              />
              <MiniToggle
                label="Минимум анимаций"
                checked={reducedMotion}
                onChange={(v) => onChangeUx({ reducedMotion: v })}
              />
            </div>
          </div>
        </SpotlightCard>
      </div>
    </div>
  );
}

function MiniToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "8px 11px",
        borderRadius: 10,
        border: checked
          ? "1px solid rgba(var(--accent-rgb), 0.45)"
          : "1px solid rgba(255,255,255,0.08)",
        background: checked
          ? "rgba(var(--accent-rgb), 0.1)"
          : "rgba(255,255,255,0.03)",
        color: checked ? "#F8FAFC" : "var(--text-secondary)",
        fontSize: 12,
        fontWeight: 500,
      }}
    >
      <span>{label}</span>
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: checked ? "var(--accent)" : "#475569",
          boxShadow: checked ? "0 0 8px var(--accent)" : "none",
        }}
      />
    </button>
  );
}

const sliderHeadStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  fontSize: 12.5,
  color: "var(--text-secondary)",
  marginBottom: 6,
};

const colorInputStyle: React.CSSProperties = {
  width: 34,
  height: 26,
  borderRadius: 6,
  border: "1px solid rgba(255,255,255,0.2)",
  background: "transparent",
  padding: 0,
};
