export interface DerivedThemeShade {
  hex: string;
  rgb: string;
  glow: string;
  headerGradient: string;
  ctaGradient: string;
  spotlightBg: string;
  fg: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h * 360, s * 100, l * 100];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;

  if (sn === 0) {
    const v = Math.round(ln * 255);
    return [v, v, v];
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

/**
 * Derives a calm, harmonious shade from the launcher's active theme accent color
 * so every account card / badge feels cohesive when the user changes themes.
 */
export function deriveThemeShade(
  baseHex: string,
  hueShiftDeg: number,
  satScale: number,
  lightShiftPct: number
): DerivedThemeShade {
  const [br, bg, bb] = parseHexToRgb(baseHex || "#7C9CFF");
  const [h, s, l] = rgbToHsl(br, bg, bb);

  const nh = (h + hueShiftDeg + 360) % 360;
  const ns = clamp(s * satScale, 12, 86);
  const nl = clamp(l + lightShiftPct, 44, 78);

  const [r, g, b] = hslToRgb(nh, ns, nl);
  const hex = rgbToHex(r, g, b);
  const rgb = `${r}, ${g}, ${b}`;

  // Slightly deeper secondary stop for gradients & dark header banner
  const [r2, g2, b2] = hslToRgb(nh, clamp(ns * 1.04, 12, 88), clamp(nl - 13, 30, 65));
  const hex2 = rgbToHex(r2, g2, b2);

  const [dr1, dg1, db1] = hslToRgb(nh, clamp(ns * 0.55, 8, 52), 14);
  const [dr2, dg2, db2] = hslToRgb(nh, clamp(ns * 0.62, 10, 58), 20);
  const [dr3, dg3, db3] = hslToRgb(nh, clamp(ns * 0.45, 8, 45), 10);

  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const fg = lum > 0.68 ? "#090D14" : "#FFFFFF";

  return {
    hex,
    rgb,
    glow: `rgba(${rgb}, 0.28)`,
    headerGradient: `linear-gradient(145deg, rgb(${dr1}, ${dg1}, ${db1}) 0%, rgb(${dr2}, ${dg2}, ${db2}) 52%, rgb(${dr3}, ${dg3}, ${db3}) 100%)`,
    ctaGradient: `linear-gradient(135deg, ${hex} 0%, ${hex2} 100%)`,
    spotlightBg: `linear-gradient(125deg, rgba(${rgb}, 0.14), rgba(15, 19, 30, 0.78))`,
    fg,
  };
}
