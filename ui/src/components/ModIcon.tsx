import { useEffect, useState } from "react";
import { Package } from "lucide-react";

interface ModIconProps {
  src?: string | null;
  fallbackSrc?: string | null;
  size?: number;
  radius?: number;
  accentColor?: string;
  accentBg?: string;
}

export function ModIcon({
  src,
  fallbackSrc,
  size = 40,
  radius = 10,
  accentColor = "var(--accent)",
  accentBg = "rgba(var(--accent-rgb), 0.12)",
}: ModIconProps) {
  const [stage, setStage] = useState<"primary" | "fallback" | "none">(() =>
    src ? "primary" : fallbackSrc ? "fallback" : "none"
  );

  useEffect(() => {
    setStage(src ? "primary" : fallbackSrc ? "fallback" : "none");
  }, [src, fallbackSrc]);

  const activeSrc =
    stage === "primary" ? src : stage === "fallback" ? fallbackSrc : null;

  if (activeSrc) {
    return (
      <img
        src={activeSrc}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => {
          if (stage === "primary" && fallbackSrc && fallbackSrc !== src) {
            setStage("fallback");
          } else {
            setStage("none");
          }
        }}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          objectFit: "cover",
          background: "rgba(255,255,255,0.05)",
          border: "1px solid rgba(255,255,255,0.08)",
          flexShrink: 0,
        }}
      />
    );
  }

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: accentBg,
        border: "1px solid rgba(var(--accent-rgb), 0.22)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: accentColor,
        flexShrink: 0,
      }}
    >
      <Package size={Math.max(14, Math.round(size * 0.44))} />
    </div>
  );
}
