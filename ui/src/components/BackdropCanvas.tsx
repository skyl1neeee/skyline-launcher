import type { ThemeSettings } from "../types";

interface BackdropCanvasProps {
  theme: ThemeSettings;
  customBgDataUrl: string | null;
  spotlightRef: React.RefObject<HTMLDivElement | null>;
}

export function BackdropCanvas({
  theme,
  customBgDataUrl,
  spotlightRef,
}: BackdropCanvasProps) {
  const style = theme.backdrop_style;

  return (
    <div className="ambient-canvas">
      {/* Base Blurred Backdrop Layer */}
      <div className="ambient-backdrop-layer">
        {style === "custom-image" && customBgDataUrl ? (
          <img
            src={customBgDataUrl}
            alt=""
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              opacity: 0.65,
            }}
          />
        ) : style === "skyline" ? (
          <SkylineBackdrop />
        ) : style === "matrix" ? (
          <div
            style={{
              width: "100%",
              height: "100%",
              background:
                "radial-gradient(ellipse 70% 55% at 50% 100%, rgba(var(--accent-rgb), 0.18), transparent 72%), linear-gradient(180deg, #07090E 0%, #0B1018 100%)",
            }}
          />
        ) : style === "obsidian" ? (
          <div
            style={{
              width: "100%",
              height: "100%",
              background:
                "radial-gradient(ellipse 60% 50% at 20% 15%, rgba(var(--accent-rgb), 0.06), #0B0D12 75%)",
            }}
          />
        ) : (
          <AntigravityBackdrop />
        )}
      </div>

      <div className="ambient-mesh" />
      {theme.spotlight_enabled && (
        <div ref={spotlightRef} className="ambient-spotlight" />
      )}
      {(style === "skyline" || style === "matrix") && <div className="ambient-grid" />}
      <div className="ambient-vignette" />
      <div className="ambient-noise" />
    </div>
  );
}

function AntigravityBackdrop() {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        background:
          "linear-gradient(180deg, #0B0D12 0%, #0D1017 55%, #0B0E14 100%)",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse 62% 42% at 50% -8%, rgba(var(--accent-rgb), 0.09), transparent 72%), radial-gradient(ellipse 46% 36% at 84% 100%, rgba(91, 124, 250, 0.045), transparent 70%)",
        }}
      />
    </div>
  );
}

function SkylineBackdrop() {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        background:
          "linear-gradient(180deg, #070B12 0%, #0F1724 44%, #1A2433 74%, #101722 100%)",
      }}
    >
      {/* Horizon Atmospheric Glows (Bokeh Lights matching Image 2) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle 420px at 18% 72%, rgba(251, 191, 36, 0.22), transparent 70%), radial-gradient(circle 460px at 78% 68%, rgba(var(--accent-rgb), 0.22), transparent 72%), radial-gradient(circle 340px at 48% 58%, rgba(56, 189, 248, 0.14), transparent 70%)",
        }}
      />

      {/* Stylized Futuristic Skyline Silhouette */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMax slice"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          opacity: 0.78,
        }}
      >
        {/* Distant Towers */}
        <g fill="#0C121D">
          <rect x="40" y="340" width="95" height="560" />
          <rect x="155" y="260" width="110" height="640" />
          <rect x="295" y="380" width="85" height="520" />
          <rect x="410" y="210" width="120" height="690" />
          <polygon points="470,130 475,210 465,210" />
          <rect x="560" y="310" width="140" height="590" />
          <rect x="730" y="185" width="115" height="715" />
          <polygon points="787,95 794,185 780,185" />
          <rect x="880" y="290" width="130" height="610" />
          <rect x="1040" y="235" width="105" height="665" />
          <rect x="1175" y="330" width="120" height="570" />
          <rect x="1320" y="280" width="110" height="620" />
        </g>

        {/* Foreground Dark Towers */}
        <g fill="#070A11">
          <rect x="0" y="470" width="130" height="430" />
          <rect x="120" y="420" width="90" height="480" />
          <rect x="240" y="510" width="145" height="390" />
          <rect x="500" y="445" width="120" height="455" />
          <rect x="655" y="390" width="95" height="510" />
          <rect x="960" y="450" width="135" height="450" />
          <rect x="1120" y="410" width="110" height="490" />
          <rect x="1260" y="485" width="180" height="415" />
        </g>

        {/* Warm Amber & Acid Lime City Lights */}
        <g opacity="0.65">
          <circle cx="195" cy="490" r="3" fill="#FBBF24" />
          <circle cx="215" cy="510" r="2.5" fill="#FDE68A" />
          <circle cx="445" cy="360" r="3" fill="var(--accent)" />
          <circle cx="465" cy="395" r="2" fill="var(--accent)" />
          <circle cx="485" cy="420" r="3" fill="#FBBF24" />
          <circle cx="760" cy="310" r="3.5" fill="var(--accent)" />
          <circle cx="785" cy="340" r="2.5" fill="#FDE68A" />
          <circle cx="810" cy="370" r="3" fill="var(--accent)" />
          <circle cx="925" cy="430" r="3" fill="#FBBF24" />
          <circle cx="1080" cy="365" r="3" fill="var(--accent)" />
          <circle cx="1215" cy="465" r="3" fill="#FDE68A" />
          <circle cx="1365" cy="420" r="3.5" fill="var(--accent)" />
        </g>

        {/* Soft City Bokeh Orbs */}
        <g opacity="0.32">
          <circle cx="170" cy="680" r="24" fill="#FBBF24" />
          <circle cx="330" cy="720" r="18" fill="var(--accent)" />
          <circle cx="610" cy="740" r="26" fill="#F59E0B" />
          <circle cx="840" cy="690" r="22" fill="var(--accent)" />
          <circle cx="1110" cy="710" r="28" fill="#FBBF24" />
          <circle cx="1300" cy="660" r="20" fill="var(--accent)" />
        </g>
      </svg>
    </div>
  );
}
