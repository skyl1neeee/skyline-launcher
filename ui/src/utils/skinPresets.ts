export interface SkinPresetSpec {
  id: string;
  name: string;
  subtitle: string;
  variant: "classic" | "slim";
  palette: {
    skin: string;
    skinShade: string;
    hair: string;
    hairHighlight: string;
    eyes: string;
    shirt: string;
    shirtAccent: string;
    jacket: string;
    pants: string;
    boots: string;
    accent: string;
  };
}

export const SKIN_PRESETS: SkinPresetSpec[] = [
  {
    id: "skyline-vanguard",
    name: "Skyline Vanguard",
    subtitle: "Тёмная броня и неоновый визор",
    variant: "classic",
    palette: {
      skin: "#F2C6A0",
      skinShade: "#D7A37A",
      hair: "#151926",
      hairHighlight: "#29314A",
      eyes: "#A3FF12",
      shirt: "#161B26",
      shirtAccent: "#A3FF12",
      jacket: "#232B3D",
      pants: "#111622",
      boots: "#0B0E16",
      accent: "#A3FF12",
    },
  },
  {
    id: "crimson-ronin",
    name: "Crimson Ronin",
    subtitle: "Карминовый плащ и обсидиан",
    variant: "classic",
    palette: {
      skin: "#F0C3A2",
      skinShade: "#D39D79",
      hair: "#1F141A",
      hairHighlight: "#471D2D",
      eyes: "#FF3B5C",
      shirt: "#2A121B",
      shirtAccent: "#FF3B5C",
      jacket: "#4A1829",
      pants: "#17141C",
      boots: "#0F0C12",
      accent: "#FF3B5C",
    },
  },
  {
    id: "cobalt-runner",
    name: "Cobalt Runner",
    subtitle: "Кибер-куртка и ледяной визор",
    variant: "slim",
    palette: {
      skin: "#F6D4BA",
      skinShade: "#DEB190",
      hair: "#1E293B",
      hairHighlight: "#38BDF8",
      eyes: "#38BDF8",
      shirt: "#0F2740",
      shirtAccent: "#38BDF8",
      jacket: "#163A5F",
      pants: "#131C2E",
      boots: "#0C1322",
      accent: "#38BDF8",
    },
  },
  {
    id: "amber-nomad",
    name: "Amber Nomad",
    subtitle: "Пустынный скаут и золотая отделка",
    variant: "classic",
    palette: {
      skin: "#D99F76",
      skinShade: "#BC7F58",
      hair: "#3A2418",
      hairHighlight: "#603B26",
      eyes: "#FBBF24",
      shirt: "#3B2818",
      shirtAccent: "#FBBF24",
      jacket: "#573B22",
      pants: "#271F1A",
      boots: "#1A130F",
      accent: "#FBBF24",
    },
  },
  {
    id: "emerald-mage",
    name: "Emerald Mage",
    subtitle: "Изумрудный капюшон и руны",
    variant: "slim",
    palette: {
      skin: "#F3CEB2",
      skinShade: "#D8AD8C",
      hair: "#122B24",
      hairHighlight: "#1D4D3E",
      eyes: "#22C55E",
      shirt: "#113328",
      shirtAccent: "#34D399",
      jacket: "#174B3A",
      pants: "#132220",
      boots: "#0B1615",
      accent: "#22C55E",
    },
  },
  {
    id: "violet-phantom",
    name: "Violet Phantom",
    subtitle: "Аметистовый плащ Эндермена",
    variant: "slim",
    palette: {
      skin: "#EBD0BE",
      skinShade: "#CCA993",
      hair: "#211535",
      hairHighlight: "#4C2882",
      eyes: "#C084FC",
      shirt: "#23153C",
      shirtAccent: "#C084FC",
      jacket: "#351F5B",
      pants: "#151126",
      boots: "#0D0A18",
      accent: "#C084FC",
    },
  },
];

/** Pure helper: wraps a deck index cleanly into [0, length - 1]. */
export function wrapDeckIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}

/** Pure helper: computes shortest signed circular offset from activeIndex to index. */
export function circularDeckOffset(
  index: number,
  activeIndex: number,
  length: number
): number {
  if (length <= 1) return 0;
  let diff = index - activeIndex;
  const half = length / 2;
  if (diff > half) diff -= length;
  if (diff < -half) diff += length;
  return diff;
}

/** Pure helper: validates standard Minecraft skin dimensions (64x64, 64x32, or HD multiples). */
export function validateSkinDimensions(
  width: number,
  height: number
): { valid: boolean; legacy: boolean; scale: number; reason?: string } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 64 || width > 1024) {
    return {
      valid: false,
      legacy: false,
      scale: 1,
      reason: "Ширина скина должна быть от 64 до 1024 пикселей.",
    };
  }
  if (width % 64 !== 0) {
    return {
      valid: false,
      legacy: false,
      scale: 1,
      reason: "Ширина скина должна быть кратна 64 (64, 128, 256...).",
    };
  }
  if (height === width) {
    return { valid: true, legacy: false, scale: width / 64 };
  }
  if (height * 2 === width) {
    return { valid: true, legacy: true, scale: width / 64 };
  }
  return {
    valid: false,
    legacy: false,
    scale: 1,
    reason: "Соотношение сторон скина должно быть 1:1 (64×64) или 2:1 (64×32).",
  };
}

export interface SkinPartUV {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface CharacterLayoutUV {
  head: SkinPartUV;
  hat: SkinPartUV;
  body: SkinPartUV;
  jacket: SkinPartUV | null;
  rightArm: SkinPartUV;
  rightSleeve: SkinPartUV | null;
  leftArm: SkinPartUV;
  leftSleeve: SkinPartUV | null;
  rightLeg: SkinPartUV;
  rightPants: SkinPartUV | null;
  leftLeg: SkinPartUV;
  leftPants: SkinPartUV | null;
  armWidth: number;
}

/**
 * Computes exact Minecraft UV rectangles (in 64px base coordinates) for front or back view,
 * handling both 64x64 modern skins and 64x32 legacy skins, plus classic (4px) vs slim (3px) arms.
 */
export function computeSkinLayoutUV(
  view: "front" | "back",
  variant: "classic" | "slim",
  legacy: boolean
): CharacterLayoutUV {
  const armW = variant === "slim" ? 3 : 4;
  if (view === "front") {
    return {
      head: { sx: 8, sy: 8, sw: 8, sh: 8 },
      hat: { sx: 40, sy: 8, sw: 8, sh: 8 },
      body: { sx: 20, sy: 20, sw: 8, sh: 12 },
      jacket: legacy ? null : { sx: 20, sy: 36, sw: 8, sh: 12 },
      rightArm: { sx: 44, sy: 20, sw: armW, sh: 12 },
      rightSleeve: legacy ? null : { sx: 44, sy: 36, sw: armW, sh: 12 },
      leftArm: legacy
        ? { sx: 44, sy: 20, sw: armW, sh: 12 }
        : { sx: 36, sy: 52, sw: armW, sh: 12 },
      leftSleeve: legacy ? null : { sx: 52, sy: 52, sw: armW, sh: 12 },
      rightLeg: { sx: 4, sy: 20, sw: 4, sh: 12 },
      rightPants: legacy ? null : { sx: 4, sy: 36, sw: 4, sh: 12 },
      leftLeg: legacy
        ? { sx: 4, sy: 20, sw: 4, sh: 12 }
        : { sx: 20, sy: 52, sw: 4, sh: 12 },
      leftPants: legacy ? null : { sx: 4, sy: 52, sw: 4, sh: 12 },
      armWidth: armW,
    };
  }

  // Back view UV layout
  const rightArmBackX = variant === "slim" ? 51 : 52;
  const leftArmBackX = variant === "slim" ? 43 : 44;
  return {
    head: { sx: 24, sy: 8, sw: 8, sh: 8 },
    hat: { sx: 56, sy: 8, sw: 8, sh: 8 },
    body: { sx: 32, sy: 20, sw: 8, sh: 12 },
    jacket: legacy ? null : { sx: 32, sy: 36, sw: 8, sh: 12 },
    rightArm: { sx: rightArmBackX, sy: 20, sw: armW, sh: 12 },
    rightSleeve: legacy ? null : { sx: rightArmBackX, sy: 36, sw: armW, sh: 12 },
    leftArm: legacy
      ? { sx: rightArmBackX, sy: 20, sw: armW, sh: 12 }
      : { sx: leftArmBackX, sy: 52, sw: armW, sh: 12 },
    leftSleeve: legacy
      ? null
      : { sx: leftArmBackX + 16, sy: 52, sw: armW, sh: 12 },
    rightLeg: { sx: 12, sy: 20, sw: 4, sh: 12 },
    rightPants: legacy ? null : { sx: 12, sy: 36, sw: 4, sh: 12 },
    leftLeg: legacy
      ? { sx: 12, sy: 20, sw: 4, sh: 12 }
      : { sx: 28, sy: 52, sw: 4, sh: 12 },
    leftPants: legacy ? null : { sx: 12, sy: 52, sw: 4, sh: 12 },
    armWidth: armW,
  };
}

/**
 * Generates an authentic 64x64 Minecraft skin PNG data URL directly on an offscreen canvas
 * so presets can be applied offline and injected into Horizon Rust & Minecraft Java Edition!
 */
export function generatePresetSkinDataUrl(preset: SkinPresetSpec): string {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const p = preset.palette;
  const fill = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  // === HEAD BASE (0..32, 0..16) ===
  fill(0, 8, 32, 8, p.skin);
  fill(8, 0, 8, 8, p.hair); // top
  fill(16, 0, 8, 8, p.skinShade); // bottom
  // Hair sides & back
  fill(0, 8, 8, 4, p.hair); // right side hair
  fill(16, 8, 8, 4, p.hair); // left side hair
  fill(24, 8, 8, 7, p.hair); // back hair
  fill(25, 9, 6, 3, p.hairHighlight);
  // Front face (8..16, 8..16)
  fill(8, 8, 8, 2, p.hair);
  fill(9, 8, 6, 1, p.hairHighlight);
  fill(8, 10, 1, 2, p.hair);
  fill(15, 10, 1, 2, p.hair);
  // Eyes
  fill(9, 12, 1, 1, "#FFFFFF");
  fill(10, 12, 1, 1, p.eyes);
  fill(14, 12, 1, 1, "#FFFFFF");
  fill(13, 12, 1, 1, p.eyes);
  // Nose & mouth
  fill(11, 13, 2, 1, p.skinShade);
  fill(11, 14, 2, 1, "#7B4A37");
  // Subtle chin shading
  fill(8, 15, 8, 1, p.skinShade);

  // === HAT / VISOR OUTER LAYER (32..64, 0..16) ===
  fill(40, 8, 8, 2, p.hairHighlight);
  fill(40, 10, 2, 1, p.hair);
  fill(46, 10, 2, 1, p.hair);
  // Accent headband pixel
  fill(40, 9, 8, 1, p.shirtAccent);

  // === TORSO BASE (16..40, 16..32) ===
  fill(16, 20, 24, 12, p.shirt);
  fill(20, 16, 8, 4, p.shirt);
  fill(28, 16, 8, 4, p.pants);
  // Chest emblem / stripe on front (20..28, 20..32)
  fill(20, 20, 8, 2, p.jacket);
  fill(23, 22, 2, 7, p.shirtAccent);
  fill(21, 23, 6, 1, p.shirtAccent);
  fill(20, 30, 8, 2, p.jacket);
  // Back emblem (32..40, 20..32)
  fill(34, 22, 4, 5, p.jacket);
  fill(35, 23, 2, 3, p.shirtAccent);

  // === JACKET OUTER LAYER (16..40, 32..48) ===
  fill(20, 36, 2, 11, p.jacket);
  fill(26, 36, 2, 11, p.jacket);
  fill(20, 36, 8, 1, p.shirtAccent);

  // === RIGHT ARM (40..56, 16..32) & LEFT ARM (32..48, 48..64) ===
  const armW = preset.variant === "slim" ? 3 : 4;
  // Right arm base
  fill(40, 20, 16, 8, p.jacket);
  fill(40, 28, 16, 4, p.skin);
  fill(44, 16, armW, 4, p.jacket);
  fill(44 + armW, 16, armW, 4, p.skinShade);
  fill(40, 26, 16, 1, p.shirtAccent); // cuff accent
  // Left arm base
  fill(32, 52, 16, 8, p.jacket);
  fill(32, 60, 16, 4, p.skin);
  fill(36, 48, armW, 4, p.jacket);
  fill(36 + armW, 48, armW, 4, p.skinShade);
  fill(32, 58, 16, 1, p.shirtAccent); // cuff accent

  // === RIGHT LEG (0..16, 16..32) & LEFT LEG (16..32, 48..64) ===
  fill(0, 20, 16, 9, p.pants);
  fill(0, 29, 16, 3, p.boots);
  fill(4, 16, 4, 4, p.pants);
  fill(8, 16, 4, 4, p.boots);
  fill(0, 29, 16, 1, p.shirtAccent);

  fill(16, 52, 16, 9, p.pants);
  fill(16, 61, 16, 3, p.boots);
  fill(20, 48, 4, 4, p.pants);
  fill(24, 48, 4, 4, p.boots);
  fill(16, 61, 16, 1, p.shirtAccent);

  return canvas.toDataURL("image/png");
}
