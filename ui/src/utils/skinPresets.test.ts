import test from "node:test";
import assert from "node:assert/strict";
import {
  SKIN_PRESETS,
  circularDeckOffset,
  computeSkinLayoutUV,
  validateSkinDimensions,
  wrapDeckIndex,
} from "./skinPresets";

test("wrapDeckIndex wraps positive and negative indices cleanly", () => {
  assert.equal(wrapDeckIndex(0, 5), 0);
  assert.equal(wrapDeckIndex(5, 5), 0);
  assert.equal(wrapDeckIndex(-1, 5), 4);
  assert.equal(wrapDeckIndex(-6, 5), 4);
  assert.equal(wrapDeckIndex(2, 0), 0);
});

test("circularDeckOffset computes shortest signed distance around ring", () => {
  assert.equal(circularDeckOffset(0, 0, 5), 0);
  assert.equal(circularDeckOffset(1, 0, 5), 1);
  assert.equal(circularDeckOffset(4, 0, 5), -1);
  assert.equal(circularDeckOffset(0, 4, 5), 1);
  assert.equal(circularDeckOffset(3, 4, 5), -1);
});

test("validateSkinDimensions accepts standard, legacy, and HD Minecraft skins", () => {
  assert.deepEqual(validateSkinDimensions(64, 64), {
    valid: true,
    legacy: false,
    scale: 1,
  });
  assert.deepEqual(validateSkinDimensions(64, 32), {
    valid: true,
    legacy: true,
    scale: 1,
  });
  assert.deepEqual(validateSkinDimensions(128, 128), {
    valid: true,
    legacy: false,
    scale: 2,
  });
  assert.equal(validateSkinDimensions(100, 100).valid, false);
  assert.equal(validateSkinDimensions(32, 32).valid, false);
  assert.equal(validateSkinDimensions(64, 48).valid, false);
});

test("computeSkinLayoutUV resolves classic vs slim arms and legacy vs modern overlays", () => {
  const modernClassic = computeSkinLayoutUV("front", "classic", false);
  assert.equal(modernClassic.armWidth, 4);
  assert.deepEqual(modernClassic.head, { sx: 8, sy: 8, sw: 8, sh: 8 });
  assert.notEqual(modernClassic.jacket, null);
  assert.deepEqual(modernClassic.leftArm, { sx: 36, sy: 52, sw: 4, sh: 12 });

  const modernSlimBack = computeSkinLayoutUV("back", "slim", false);
  assert.equal(modernSlimBack.armWidth, 3);
  assert.deepEqual(modernSlimBack.rightArm, { sx: 51, sy: 20, sw: 3, sh: 12 });
  assert.deepEqual(modernSlimBack.leftArm, { sx: 43, sy: 52, sw: 3, sh: 12 });

  const legacyFront = computeSkinLayoutUV("front", "classic", true);
  assert.equal(legacyFront.jacket, null);
  assert.equal(legacyFront.leftSleeve, null);
  assert.deepEqual(legacyFront.leftArm, legacyFront.rightArm);
});

test("SKIN_PRESETS has 6 unique valid presets", () => {
  assert.equal(SKIN_PRESETS.length, 6);
  const ids = new Set(SKIN_PRESETS.map((p) => p.id));
  assert.equal(ids.size, 6);
  for (const preset of SKIN_PRESETS) {
    assert.ok(preset.name.length > 0);
    assert.ok(preset.variant === "classic" || preset.variant === "slim");
  }
});
