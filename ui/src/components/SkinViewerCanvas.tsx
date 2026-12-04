import { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { computeSkinLayoutUV } from "../utils/skinPresets";

interface SkinViewerCanvasProps {
  skinSrc: string | null;
  username: string;
  variant?: "classic" | "slim";
  width?: number;
  height?: number;
  interactive?: boolean;
  compact?: boolean;
}

/**
 * Crisp pixel-art interactive Minecraft character renderer (front & back,
 * classic 4px & slim 3px arms, outer hat/jacket/sleeves/pants layers,
 * drag-to-turn & gentle breathing sway). Zero WebGL overhead.
 */
export function SkinViewerCanvas({
  skinSrc,
  username,
  variant = "classic",
  width = 180,
  height = 240,
  interactive = true,
  compact = false,
}: SkinViewerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [view, setView] = useState<"front" | "back">("front");
  const [tiltDeg, setTiltDeg] = useState(0);
  const [skinDims, setSkinDims] = useState<{ w: number; h: number } | null>(null);
  const dragStartRef = useRef<{ x: number; moved: boolean } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const drawBackdropAndShadow = () => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Subtle grounded floor shadow
      const shadowGrad = ctx.createRadialGradient(
        width / 2,
        height - 16,
        6,
        width / 2,
        height - 16,
        width * 0.34
      );
      shadowGrad.addColorStop(0, "rgba(0, 0, 0, 0.55)");
      shadowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.ellipse(width / 2, height - 16, width * 0.34, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    if (!skinSrc) {
      setSkinDims(null);
      drawBackdropAndShadow();
      // Draw stylized dark silhouette placeholder when no skin is set
      ctx.save();
      ctx.scale(dpr, dpr);
      const unit = Math.floor(Math.min((width - 28) / 16, (height - 34) / 32));
      const cx = Math.round(width / 2);
      const topY = Math.round((height - 32 * unit) / 2 - 4);
      const armW = variant === "slim" ? 3 : 4;

      const fillPart = (x: number, y: number, w: number, h: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      };

      fillPart(cx - 4 * unit, topY, 8 * unit, 8 * unit, "#1E2534");
      fillPart(cx - 4 * unit, topY + 8 * unit, 8 * unit, 12 * unit, "#171D2A");
      fillPart(cx - (4 + armW) * unit, topY + 8 * unit, armW * unit, 12 * unit, "#141925");
      fillPart(cx + 4 * unit, topY + 8 * unit, armW * unit, 12 * unit, "#141925");
      fillPart(cx - 4 * unit, topY + 20 * unit, 4 * unit, 12 * unit, "#121722");
      fillPart(cx, topY + 20 * unit, 4 * unit, 12 * unit, "#101520");

      // Subtle glowing eyes
      ctx.fillStyle = "rgba(163, 255, 18, 0.72)";
      ctx.fillRect(cx - 2 * unit, topY + 4 * unit, unit, unit);
      ctx.fillRect(cx + 1 * unit, topY + 4 * unit, unit, unit);
      ctx.restore();
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      const iw = img.naturalWidth || 64;
      const ih = img.naturalHeight || 64;
      setSkinDims({ w: iw, h: ih });

      const legacy = ih * 2 === iw;
      const scale = iw / 64;
      const uv = computeSkinLayoutUV(view, variant, legacy);

      drawBackdropAndShadow();
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.imageSmoothingEnabled = false;

      const unit = Math.floor(
        Math.min((width - 28) / 16, (height - (compact ? 24 : 50)) / 32)
      );
      const cx = Math.round(width / 2);
      const topY = Math.round((height - (compact ? 12 : 34) - 32 * unit) / 2);
      const armW = uv.armWidth;

      const drawRect = (
        part: { sx: number; sy: number; sw: number; sh: number } | null,
        dx: number,
        dy: number,
        dw: number,
        dh: number,
        inflate = 0
      ) => {
        if (!part) return;
        ctx.drawImage(
          img,
          part.sx * scale,
          part.sy * scale,
          part.sw * scale,
          part.sh * scale,
          dx - inflate,
          dy - inflate,
          dw + inflate * 2,
          dh + inflate * 2
        );
      };

      // Slight drop shadow behind character
      ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;

      // Legs
      if (view === "front") {
        drawRect(uv.rightLeg, cx - 4 * unit, topY + 20 * unit, 4 * unit, 12 * unit);
        drawRect(uv.leftLeg, cx, topY + 20 * unit, 4 * unit, 12 * unit);
      } else {
        drawRect(uv.leftLeg, cx - 4 * unit, topY + 20 * unit, 4 * unit, 12 * unit);
        drawRect(uv.rightLeg, cx, topY + 20 * unit, 4 * unit, 12 * unit);
      }

      // Arms
      if (view === "front") {
        drawRect(
          uv.rightArm,
          cx - (4 + armW) * unit,
          topY + 8 * unit,
          armW * unit,
          12 * unit
        );
        drawRect(uv.leftArm, cx + 4 * unit, topY + 8 * unit, armW * unit, 12 * unit);
      } else {
        drawRect(
          uv.leftArm,
          cx - (4 + armW) * unit,
          topY + 8 * unit,
          armW * unit,
          12 * unit
        );
        drawRect(uv.rightArm, cx + 4 * unit, topY + 8 * unit, armW * unit, 12 * unit);
      }

      // Torso & Head
      drawRect(uv.body, cx - 4 * unit, topY + 8 * unit, 8 * unit, 12 * unit);
      drawRect(uv.head, cx - 4 * unit, topY, 8 * unit, 8 * unit);

      // Turn off shadow for outer 3D overlay layers so seams stay razor-sharp
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      const overlayInflate = Math.max(1, Math.round(unit * 0.25));
      if (view === "front") {
        drawRect(
          uv.rightPants,
          cx - 4 * unit,
          topY + 20 * unit,
          4 * unit,
          12 * unit,
          overlayInflate * 0.5
        );
        drawRect(
          uv.leftPants,
          cx,
          topY + 20 * unit,
          4 * unit,
          12 * unit,
          overlayInflate * 0.5
        );
        drawRect(
          uv.rightSleeve,
          cx - (4 + armW) * unit,
          topY + 8 * unit,
          armW * unit,
          12 * unit,
          overlayInflate * 0.5
        );
        drawRect(
          uv.leftSleeve,
          cx + 4 * unit,
          topY + 8 * unit,
          armW * unit,
          12 * unit,
          overlayInflate * 0.5
        );
      } else {
        drawRect(
          uv.leftPants,
          cx - 4 * unit,
          topY + 20 * unit,
          4 * unit,
          12 * unit,
          overlayInflate * 0.5
        );
        drawRect(
          uv.rightPants,
          cx,
          topY + 20 * unit,
          4 * unit,
          12 * unit,
          overlayInflate * 0.5
        );
        drawRect(
          uv.leftSleeve,
          cx - (4 + armW) * unit,
          topY + 8 * unit,
          armW * unit,
          12 * unit,
          overlayInflate * 0.5
        );
        drawRect(
          uv.rightSleeve,
          cx + 4 * unit,
          topY + 8 * unit,
          armW * unit,
          12 * unit,
          overlayInflate * 0.5
        );
      }

      drawRect(
        uv.jacket,
        cx - 4 * unit,
        topY + 8 * unit,
        8 * unit,
        12 * unit,
        overlayInflate * 0.6
      );
      drawRect(
        uv.hat,
        cx - 4 * unit,
        topY,
        8 * unit,
        8 * unit,
        overlayInflate
      );

      // Subtle rim highlight along edges for studio lighting polish
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(cx - 4 * unit, topY, 8 * unit, 1.5);
      ctx.restore();
    };
    img.src = skinSrc;

    return () => {
      cancelled = true;
    };
  }, [skinSrc, view, variant, width, height]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!interactive) return;
    dragStartRef.current = { x: e.clientX, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!interactive || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    if (Math.abs(dx) > 6) {
      dragStartRef.current.moved = true;
    }
    const clamped = Math.max(-24, Math.min(24, dx * 0.35));
    setTiltDeg(clamped);
    if (Math.abs(dx) > 48) {
      setView((prev) => (prev === "front" ? "back" : "front"));
      dragStartRef.current = { x: e.clientX, moved: true };
      setTiltDeg(0);
    }
  };

  const handlePointerUp = () => {
    if (!interactive || !dragStartRef.current) return;
    if (!dragStartRef.current.moved) {
      setView((prev) => (prev === "front" ? "back" : "front"));
    }
    dragStartRef.current = null;
    setTiltDeg(0);
  };

  return (
    <div
      data-testid="skin-viewer-stage"
      data-skin-loaded={skinSrc ? "true" : "false"}
      data-skin-view={view}
      data-skin-variant={variant}
      style={{
        position: "relative",
        width,
        height,
        borderRadius: compact ? 16 : 20,
        background:
          "radial-gradient(ellipse 80% 70% at 50% 35%, rgba(var(--accent-rgb), 0.14), rgba(8, 11, 18, 0.88) 75%)",
        border: "1px solid rgba(255,255,255,0.12)",
        boxShadow:
          "inset 0 1px 0 rgba(255,255,255,0.14), 0 12px 28px rgba(0,0,0,0.38)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        flexShrink: 0,
        cursor: interactive ? "grab" : "default",
        userSelect: "none",
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      title={interactive ? "Нажмите или потяните, чтобы повернуть скин" : username}
    >
      <canvas
        ref={canvasRef}
        aria-label={`Превью скина ${username}`}
        style={{
          width,
          height,
          display: "block",
          imageRendering: "pixelated",
          transform: `perspective(420px) rotateY(${tiltDeg}deg)`,
          transition: dragStartRef.current ? "none" : "transform 0.25s ease-out",
        }}
      />

      {interactive && !compact && (
        <div
          style={{
            position: "absolute",
            bottom: 7,
            left: 7,
            right: 7,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            pointerEvents: "none",
          }}
        >
          <span
            className="font-mono"
            style={{
              fontSize: 9.5,
              padding: "3px 7px",
              borderRadius: 999,
              background: "rgba(7, 9, 14, 0.82)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "var(--text-secondary)",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {skinDims ? `${skinDims.w}×${skinDims.h}` : "DEFAULT"}
          </span>

          <button
            type="button"
            aria-label={view === "front" ? "Показать спину скина" : "Показать перед скина"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setView((prev) => (prev === "front" ? "back" : "front"));
            }}
            style={{
              pointerEvents: "auto",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "3px 8px",
              borderRadius: 999,
              border: "1px solid rgba(255,255,255,0.16)",
              background: "rgba(9, 12, 19, 0.88)",
              color: "#F8FAFC",
              fontSize: 10,
              fontFamily: "var(--font-mono)",
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            <RotateCw size={10} color="var(--accent)" />
            {view === "front" ? "Спереди" : "Сзади"}
          </button>
        </div>
      )}
    </div>
  );
}
