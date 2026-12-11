import { useEffect, useRef, useState } from "react";

interface AtmosphericEffectsProps {
  snowEnabled: boolean;
  smokeEnabled?: boolean;
  accentHex?: string;
  reducedMotion?: boolean;
  paused?: boolean;
}

interface Snowflake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  swaySpeed: number;
  swayAmp: number;
}

/**
 * Renders the toggleable soft parallax snowfall ("снег в лаунчере") overlay.
 * Background fluid smoke is handled separately by FluidBackground (WebGL).
 */
export function AtmosphericEffects({
  snowEnabled,
  reducedMotion = false,
  paused = false,
}: AtmosphericEffectsProps) {
  const snowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [windowActive, setWindowActive] = useState(() =>
    typeof document !== "undefined" ? !document.hidden : true
  );
  const pointerRef = useRef({
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    active: false,
  });

  useEffect(() => {
    const syncVisibility = () => setWindowActive(!document.hidden);
    const onFocus = () => setWindowActive(!document.hidden);
    const onBlur = () => setWindowActive(false);
    document.addEventListener("visibilitychange", syncVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const p = pointerRef.current;
      if (!p.active) {
        p.x = e.clientX;
        p.y = e.clientY;
        p.vx = 0;
        p.vy = 0;
        p.active = true;
        return;
      }
      p.vx = p.vx * 0.35 + (e.clientX - p.x) * 0.65;
      p.vy = p.vy * 0.35 + (e.clientY - p.y) * 0.65;
      p.x = e.clientX;
      p.y = e.clientY;
    };
    const onLeave = () => {
      pointerRef.current.active = false;
      pointerRef.current.vx = 0;
      pointerRef.current.vy = 0;
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  const shouldPause = paused || !windowActive;

  useEffect(() => {
    const canvas = snowCanvasRef.current;
    if (!canvas || !snowEnabled) {
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }
    if (shouldPause) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const flakeCount = 72;
    const flakes: Snowflake[] = [];
    for (let i = 0; i < flakeCount; i++) {
      const depth = 0.4 + Math.random() * 0.95;
      flakes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: 0,
        vy: 0.42 + depth * 0.85,
        r: 1.05 + depth * 1.85,
        alpha: 0.16 + depth * 0.34,
        phase: Math.random() * Math.PI * 2,
        swaySpeed: 0.012 + Math.random() * 0.018,
        swayAmp: 0.18 + Math.random() * 0.38,
      });
    }

    let rafId = 0;
    let lastDrawAt = 0;
    const motionScale = reducedMotion ? 0.4 : 1;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastDrawAt < 22) return;
      lastDrawAt = now;

      const p = pointerRef.current;
      const mouseSpeed = Math.hypot(p.vx, p.vy);
      p.vx *= 0.86;
      p.vy *= 0.86;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += f.swaySpeed * motionScale * 1.3;

        if (p.active && mouseSpeed > 0.8) {
          const dx = f.x - p.x;
          const dy = f.y - p.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 130 && dist > 1) {
            const k = (1 - dist / 130) * Math.min(mouseSpeed * 0.035, 0.9);
            f.vx += (dx / dist) * k * motionScale;
          }
        }

        f.vx = f.vx * 0.94 + Math.sin(f.phase) * f.swayAmp * 0.08;
        f.x += (f.vx + Math.sin(f.phase) * f.swayAmp) * motionScale * 1.3;
        f.y += f.vy * motionScale * 1.3;

        if (f.y > height + 8) {
          f.y = -8;
          f.x = Math.random() * width;
          f.vx = 0;
        }
        if (f.x < -10) f.x = width + 10;
        if (f.x > width + 10) f.x = -10;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(226, 236, 255, ${f.alpha})`;
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [snowEnabled, reducedMotion, shouldPause]);

  return (
    <canvas
      ref={snowCanvasRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 35,
        opacity: snowEnabled ? 1 : 0,
        transition: "opacity 0.4s ease",
      }}
    />
  );
}
