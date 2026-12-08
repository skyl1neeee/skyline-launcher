import { useEffect, useRef } from "react";

interface AtmosphericEffectsProps {
  snowEnabled: boolean;
  smokeEnabled: boolean;
  accentHex: string;
  reducedMotion?: boolean;
}

interface SmokeWisp {
  x: number;
  y: number;
  baseVx: number;
  baseVy: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  rot: number;
  vr: number;
  phase: number;
  tinted: boolean;
  life: number;
  maxLife: number; // -1 for persistent ambient wisps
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
  depth: number;
}

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [124, 156, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function buildSmokeSprite(r: number, g: number, b: number, peakAlpha: number): HTMLCanvasElement {
  const size = 160;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");
  if (!ctx) return off;

  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${peakAlpha})`);
  grad.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, ${peakAlpha * 0.68})`);
  grad.addColorStop(0.58, `rgba(${r}, ${g}, ${b}, ${peakAlpha * 0.28})`);
  grad.addColorStop(0.84, `rgba(${r}, ${g}, ${b}, ${peakAlpha * 0.07})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return off;
}

/**
 * Renders two ambient interactive canvas layers:
 * 1) Fluid cursor-parting smoke ("дым, разъезжающийся от мышки") behind matte cards
 * 2) Soft parallax snowfall ("снег в лаунчере") across the launcher window
 */
export function AtmosphericEffects({
  snowEnabled,
  smokeEnabled,
  accentHex,
  reducedMotion = false,
}: AtmosphericEffectsProps) {
  const smokeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const snowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    active: false,
    lastMoveAt: 0,
  });

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const p = pointerRef.current;
      const now = performance.now();
      if (!p.active) {
        p.x = e.clientX;
        p.y = e.clientY;
        p.vx = 0;
        p.vy = 0;
        p.active = true;
        p.lastMoveAt = now;
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.vx = p.vx * 0.35 + dx * 0.65;
      p.vy = p.vy * 0.35 + dy * 0.65;
      p.x = e.clientX;
      p.y = e.clientY;
      p.lastMoveAt = now;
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

  // Fluid smoke canvas effect (parts away cleanly around the mouse cursor)
  useEffect(() => {
    const canvas = smokeCanvasRef.current;
    if (!canvas || !smokeEnabled) {
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const [ar, ag, ab] = parseHexToRgb(accentHex);
    const neutralSprite = buildSmokeSprite(168, 184, 214, 0.21);
    const accentSprite = buildSmokeSprite(ar, ag, ab, 0.23);

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const ambientCount = 58;
    const wisps: SmokeWisp[] = [];
    for (let i = 0; i < ambientCount; i++) {
      const bvx = (Math.random() - 0.5) * 0.32;
      const bvy = -0.08 - Math.random() * 0.2;
      wisps.push({
        x: Math.random() * width,
        y: Math.random() * height,
        baseVx: bvx,
        baseVy: bvy,
        vx: bvx,
        vy: bvy,
        radius: 105 + Math.random() * 145,
        alpha: 0.24 + Math.random() * 0.34,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.005,
        phase: Math.random() * Math.PI * 2,
        tinted: i % 3 === 0,
        life: 0,
        maxLife: -1,
      });
    }

    let rafId = 0;
    let time = 0;
    const motionScale = reducedMotion ? 0.35 : 1;

    const tick = () => {
      time += 0.012 * motionScale;
      const p = pointerRef.current;
      const speed = Math.hypot(p.vx, p.vy);
      const pointerFresh = p.active && performance.now() - p.lastMoveAt < 180;

      // Spawn delicate dispersing side-wake wisps when cursor glides through the mist
      if (pointerFresh && speed > 3.2 && wisps.length < 105) {
        const nx = p.vx / (speed || 1);
        const ny = p.vy / (speed || 1);
        // Perpendicular split directions so smoke parts left & right of cursor
        for (const side of [-1, 1]) {
          const px = -ny * side;
          const py = nx * side;
          const push = Math.min(speed * 0.14, 4.2);
          wisps.push({
            x: p.x + px * 10 + (Math.random() - 0.5) * 14,
            y: p.y + py * 10 + (Math.random() - 0.5) * 14,
            baseVx: 0,
            baseVy: -0.14,
            vx: px * push + (Math.random() - 0.5) * 0.7 - nx * 0.35,
            vy: py * push + (Math.random() - 0.5) * 0.7 - ny * 0.35,
            radius: 56 + Math.random() * 54,
            alpha: 0.38,
            rot: Math.random() * Math.PI * 2,
            vr: side * (0.012 + Math.random() * 0.014),
            phase: Math.random() * Math.PI * 2,
            tinted: Math.random() < 0.42,
            life: 0,
            maxLife: 68 + Math.random() * 34,
          });
        }
      }

      // Decay stored pointer velocity smoothly
      p.vx *= 0.84;
      p.vy *= 0.84;

      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = "screen";

      const pushRadius = 225;

      for (let i = wisps.length - 1; i >= 0; i--) {
        const w = wisps[i];

        if (w.maxLife > 0) {
          w.life += motionScale;
          w.radius += 0.65 * motionScale;
          if (w.life >= w.maxLife) {
            wisps.splice(i, 1);
            continue;
          }
        }

        // Curl drift
        const swirlX = Math.sin(time + w.phase + w.y * 0.004) * 0.012;
        const swirlY = Math.cos(time * 0.8 + w.phase + w.x * 0.004) * 0.008;

        // Cursor repulsion + vortex parting ("разъезжается от мышки")
        if (p.active) {
          const dx = w.x - p.x;
          const dy = w.y - p.y;
          const dist = Math.hypot(dx, dy);
          if (dist < pushRadius && dist > 1) {
            const falloff = 1 - dist / pushRadius;
            const force = falloff * falloff * (0.42 + Math.min(speed, 28) * 0.065);
            const rx = dx / dist;
            const ry = dy / dist;
            // Radial outward push + subtle swirl tangent
            w.vx += (rx * force - ry * force * 0.24) * motionScale;
            w.vy += (ry * force + rx * force * 0.24) * motionScale;
          }
        }

        w.vx = (w.vx + swirlX) * 0.965 + w.baseVx * 0.035;
        w.vy = (w.vy + swirlY) * 0.965 + w.baseVy * 0.035;
        w.x += w.vx * motionScale;
        w.y += w.vy * motionScale;
        w.rot += w.vr * motionScale;

        // Wrap ambient wisps seamlessly around screen edges
        if (w.maxLife < 0) {
          if (w.x < -w.radius) w.x = width + w.radius;
          if (w.x > width + w.radius) w.x = -w.radius;
          if (w.y < -w.radius) w.y = height + w.radius;
          if (w.y > height + w.radius) w.y = -w.radius;
        }

        const lifeFade =
          w.maxLife > 0
            ? Math.sin((w.life / w.maxLife) * Math.PI)
            : 1;
        const finalAlpha = w.alpha * lifeFade;
        if (finalAlpha <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = finalAlpha;
        ctx.translate(w.x, w.y);
        ctx.rotate(w.rot);
        ctx.scale(1.22, 0.84);
        const sprite = w.tinted ? accentSprite : neutralSprite;
        ctx.drawImage(sprite, -w.radius, -w.radius, w.radius * 2, w.radius * 2);
        ctx.restore();
      }

      ctx.globalCompositeOperation = "source-over";
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [smokeEnabled, accentHex, reducedMotion]);

  // Toggleable snowfall canvas layer
  useEffect(() => {
    const canvas = snowCanvasRef.current;
    if (!canvas || !snowEnabled) {
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const flakeCount = 88;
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
        depth,
      });
    }

    let rafId = 0;
    const motionScale = reducedMotion ? 0.4 : 1;

    const tick = () => {
      const p = pointerRef.current;
      const mouseSpeed = Math.hypot(p.vx, p.vy);

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += f.swaySpeed * motionScale;

        // Subtle wind breeze away from moving cursor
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
        f.x += (f.vx + Math.sin(f.phase) * f.swayAmp) * motionScale;
        f.y += f.vy * motionScale;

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

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [snowEnabled, reducedMotion]);

  return (
    <>
      <canvas
        ref={smokeCanvasRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          zIndex: 0,
          opacity: smokeEnabled ? 1 : 0,
          transition: "opacity 0.4s ease",
        }}
      />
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
    </>
  );
}
