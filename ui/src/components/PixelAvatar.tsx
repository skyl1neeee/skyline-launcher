import { useEffect, useRef } from "react";
import type { AccountKind } from "../types";

interface PixelAvatarProps {
  username: string;
  kind: AccountKind;
  size?: number;
  avatarSrc?: string | null;
  skinSrc?: string | null;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const HAIR_PALETTES = [
  ["#291C14", "#3D291C"],
  ["#1A1B26", "#2B2D42"],
  ["#7C3A16", "#A44E1E"],
  ["#D4A359", "#E5BC77"],
  ["#3B1F47", "#572D68"],
  ["#164E3F", "#206B56"],
];

const SKIN_TONES = [
  ["#F3C6A5", "#DFAB86"],
  ["#E8B18B", "#CF966F"],
  ["#C6865C", "#AE6E47"],
  ["#8D5534", "#764325"],
  ["#F7D9C4", "#E6BE9E"],
];

const EYE_COLORS = ["#2EE69B", "#38BDF8", "#6366F1", "#F59E0B", "#10B981"];

function SkinHeadCanvas({
  skinSrc,
  size,
  radius,
  username,
}: {
  skinSrc: string;
  size: number;
  radius: number;
  username: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const inner = Math.max(16, size - 4);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(inner * dpr);
    canvas.height = Math.round(inner * dpr);

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const scale = (img.naturalWidth || 64) / 64;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, inner, inner);
      ctx.imageSmoothingEnabled = false;
      // Base face: UV (8, 8, 8, 8)
      ctx.drawImage(
        img,
        8 * scale,
        8 * scale,
        8 * scale,
        8 * scale,
        0,
        0,
        inner,
        inner
      );
      // Outer hat / visor overlay: UV (40, 8, 8, 8)
      ctx.drawImage(
        img,
        40 * scale,
        8 * scale,
        8 * scale,
        8 * scale,
        0,
        0,
        inner,
        inner
      );
      ctx.restore();
    };
    img.src = skinSrc;
    return () => {
      cancelled = true;
    };
  }, [skinSrc, size]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={`Скин игрока ${username}`}
      style={{
        width: "100%",
        height: "100%",
        borderRadius: radius,
        display: "block",
        imageRendering: "pixelated",
        background: "#0B0E16",
      }}
    />
  );
}

export function PixelAvatar({
  username,
  kind,
  size = 44,
  avatarSrc = null,
  skinSrc = null,
}: PixelAvatarProps) {
  const seed = hashSeed(username || "Player");
  const hair = HAIR_PALETTES[seed % HAIR_PALETTES.length] ?? HAIR_PALETTES[0];
  const skin = SKIN_TONES[(seed >>> 4) % SKIN_TONES.length] ?? SKIN_TONES[0];
  const eye =
    kind === "Microsoft"
      ? "#22C55E"
      : kind === "SkylineCloud"
      ? "#A3FF12"
      : kind === "ElyBy"
      ? "#38BDF8"
      : EYE_COLORS[(seed >>> 8) % EYE_COLORS.length] ?? EYE_COLORS[0];
  const fringeStyle = (seed >>> 12) % 3;

  const accentBorder =
    kind === "Microsoft"
      ? "rgba(34, 197, 94, 0.72)"
      : kind === "SkylineCloud"
      ? "rgba(var(--accent-rgb), 0.72)"
      : kind === "ElyBy"
      ? "rgba(56, 189, 248, 0.6)"
      : "rgba(245, 158, 11, 0.55)";
  const accentGlow =
    kind === "Microsoft"
      ? "rgba(34, 197, 94, 0.24)"
      : kind === "SkylineCloud"
      ? "rgba(var(--accent-rgb), 0.24)"
      : kind === "ElyBy"
      ? "rgba(56, 189, 248, 0.2)"
      : "rgba(245, 158, 11, 0.16)";

  const innerRadius = Math.round(size * 0.22);

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.26),
        padding: 2,
        background: `linear-gradient(135deg, ${accentBorder}, rgba(255,255,255,0.1))`,
        boxShadow: `0 6px 20px ${accentGlow}`,
        flexShrink: 0,
        overflow: "hidden",
      }}
    >
      {avatarSrc ? (
        <img
          src={avatarSrc}
          alt={username}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            borderRadius: innerRadius,
            display: "block",
            background: "#0B0E16",
          }}
        />
      ) : skinSrc ? (
        <SkinHeadCanvas
          skinSrc={skinSrc}
          size={size}
          radius={innerRadius}
          username={username}
        />
      ) : (
        <svg
          viewBox="0 0 8 8"
          width="100%"
          height="100%"
          shapeRendering="crispEdges"
          style={{
            borderRadius: innerRadius,
            display: "block",
            background: skin[0],
          }}
        >
          {/* Face base */}
          <rect x="0" y="0" width="8" height="8" fill={skin[0]} />
          {/* Subtle cheek/chin shading */}
          <rect x="0" y="6" width="8" height="2" fill={skin[1]} opacity="0.55" />
          <rect x="0" y="2" width="1" height="6" fill={skin[1]} opacity="0.35" />
          <rect x="7" y="2" width="1" height="6" fill={skin[1]} opacity="0.35" />

          {/* Hair crown */}
          <rect x="0" y="0" width="8" height="2" fill={hair[0]} />
          <rect x="1" y="0" width="6" height="1" fill={hair[1]} />
          <rect x="0" y="2" width="1" height="2" fill={hair[0]} />
          <rect x="7" y="2" width="1" height="2" fill={hair[0]} />
          {fringeStyle === 0 && <rect x="1" y="2" width="2" height="1" fill={hair[1]} />}
          {fringeStyle === 1 && <rect x="5" y="2" width="2" height="1" fill={hair[1]} />}
          {fringeStyle === 2 && (
            <>
              <rect x="1" y="2" width="1" height="1" fill={hair[1]} />
              <rect x="6" y="2" width="1" height="1" fill={hair[1]} />
            </>
          )}

          {/* Eyes */}
          <rect x="1" y="4" width="1" height="1" fill="#FFFFFF" />
          <rect x="2" y="4" width="1" height="1" fill={eye} />
          <rect x="6" y="4" width="1" height="1" fill="#FFFFFF" />
          <rect x="5" y="4" width="1" height="1" fill={eye} />

          {/* Nose / Mouth */}
          <rect x="3" y="5" width="2" height="1" fill={skin[1]} />
          <rect x="3" y="6" width="2" height="1" fill="#7D4C38" opacity="0.7" />
        </svg>
      )}
    </div>
  );
}
