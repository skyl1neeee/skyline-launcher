import { useEffect, useRef } from "react";

interface AtmosphericEffectsProps {
  snowEnabled: boolean;
  smokeEnabled: boolean;
  accentHex: string;
  reducedMotion?: boolean;
}

interface WaveBand {
  baseYRatio: number;
  amp: number;
  freq: number;
  speed: number;
  phase: number;
  fillAlpha: number;
  strokeAlpha: number;
  lineWidth: number;
  colorMix: number; // 0 = cool slate, 1 = active accent
}

interface WaveRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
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

/**
 * Renders two ambient interactive canvas layers:
 * 1) Layered interactive sine waves ("волны на фоне") tinted by the active theme accent
 * 2) Soft parallax snowfall ("снег в лаунчере") across the launcher window
 */
export function AtmosphericEffects({
  snowEnabled,
  smokeEnabled,
  accentHex,
  reducedMotion = false,
}: AtmosphericEffectsProps) {
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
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

  // Layered interactive background waves (replaces smoke)
  useEffect(() => {
    const canvas = waveCanvasRef.current;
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

    const bands: WaveBand[] = [
      {
        baseYRatio: 0.48,
        amp: 28,
        freq: 0.0024,
        speed: 0.55,
        phase: 0.4,
        fillAlpha: 0.055,
        strokeAlpha: 0.14,
        lineWidth: 1.2,
        colorMix: 0.55,
      },
      {
        baseYRatio: 0.58,
        amp: 34,
        freq: 0.0031,
        speed: -0.45,
        phase: 1.7,
        fillAlpha: 0.065,
        strokeAlpha: 0.18,
        lineWidth: 1.4,
        colorMix: 0.85,
      },
      {
        baseYRatio: 0.68,
        amp: 26,
        freq: 0.0039,
        speed: 0.68,
        phase: 2.9,
        fillAlpha: 0.08,
        strokeAlpha: 0.24,
        lineWidth: 1.6,
        colorMix: 1.0,
      },
      {
        baseYRatio: 0.78,
        amp: 22,
        freq: 0.0046,
        speed: -0.58,
        phase: 4.1,
        fillAlpha: 0.095,
        strokeAlpha: 0.26,
        lineWidth: 1.5,
        colorMix: 0.72,
      },
      {
        baseYRatio: 0.88,
        amp: 18,
        freq: 0.0054,
        speed: 0.78,
        phase: 5.3,
        fillAlpha: 0.11,
        strokeAlpha: 0.22,
        lineWidth: 1.3,
        colorMix: 0.92,
      },
    ];

    const ripples: WaveRipple[] = [];
    let rafId = 0;
    let time = 0;
    let lastRippleAt = 0;
    const motionScale = reducedMotion ? 0.35 : 1;

    const mixRgb = (mix: number): [number, number, number] => {
      const sr = 148;
      const sg = 163;
      const sb = 196;
      return [
        Math.round(sr + (ar - sr) * mix),
        Math.round(sg + (ag - sg) * mix),
        Math.round(sb + (ab - sb) * mix),
      ];
    };

    const tick = () => {
      const now = performance.now();
      time += 0.014 * motionScale;

      const p = pointerRef.current;
      const speed = Math.hypot(p.vx, p.vy);
      const pointerFresh = p.active && now - p.lastMoveAt < 220;

      if (pointerFresh && speed > 4 && now - lastRippleAt > 95 && ripples.length < 10) {
        lastRippleAt = now;
        ripples.push({
          x: p.x,
          y: p.y,
          radius: 12,
          maxRadius: 150 + Math.min(speed * 2.5, 90),
          alpha: 0.22,
        });
      }

      p.vx *= 0.86;
      p.vy *= 0.86;

      ctx.clearRect(0, 0, width, height);

      const stepX = 18;
      for (const band of bands) {
        const [r, g, b] = mixRgb(band.colorMix);
        const baseY = height * band.baseYRatio;
        const points: Array<{ x: number; y: number }> = [];

        for (let x = -stepX; x <= width + stepX; x += stepX) {
          let y =
            baseY +
            Math.sin(x * band.freq + time * band.speed + band.phase) * band.amp +
            Math.cos(x * band.freq * 0.52 - time * band.speed * 0.7 + band.phase) *
              (band.amp * 0.42);

          // Interactive cursor disturbance along nearby wave crests
          if (p.active) {
            const dx = x - p.x;
            const dy = baseY - p.y;
            const distX = Math.abs(dx);
            const distY = Math.abs(dy);
            if (distX < 260 && distY < 240) {
              const influence =
                (1 - distX / 260) * (1 - distY / 240);
              const push = Math.min(28, 10 + speed * 0.45) * influence * influence;
              y += (dy >= 0 ? 1 : -1) * push;
            }
          }
          points.push({ x, y });
        }

        if (points.length < 2) continue;

        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length - 1; i++) {
          const xc = (points[i].x + points[i + 1].x) * 0.5;
          const yc = (points[i].y + points[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
        }
        const last = points[points.length - 1];
        ctx.lineTo(last.x, last.y);

        // Glowing top wave stroke
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${band.strokeAlpha})`;
        ctx.lineWidth = band.lineWidth;
        ctx.stroke();

        // Soft fill down to bottom of viewport
        ctx.lineTo(last.x, height + 8);
        ctx.lineTo(points[0].x, height + 8);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, baseY - band.amp, 0, height);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${band.fillAlpha})`);
        grad.addColorStop(0.75, `rgba(${r}, ${g}, ${b}, ${band.fillAlpha * 0.25})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Soft interactive water-ripple rings on cursor movement
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.radius += 2.6 * motionScale;
        const progress = rp.radius / rp.maxRadius;
        if (progress >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        const alpha = rp.alpha * (1 - progress);
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${alpha})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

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
        ref={waveCanvasRef}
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
