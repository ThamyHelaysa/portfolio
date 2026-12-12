/**
 * The ASCII shader's character rules as a GLSL chunk: OKLab, lightness to
 * ink, glyph matching and palette snap. Shared by the 3D book (three.js,
 * book-3d-scene) and any raw WebGL2 page, so no three.js and no Lit here.
 *
 * The chunk samples no textures: three.js and raw WebGL2 sample in different
 * GLSL dialects, so each caller reads its own pixels and hands them over.
 * It expects `asciiShaderDefines()` as `#define`s (three.js: `defines`) and
 * `shaderTables()` (bookScene.ts) in its uniforms.
 */
import { INK_GAMMA, QUIET_INK, SHAPE_CONTRAST } from "./asciiShapes.ts";
import { MAX_PALETTE, type ShaderTables } from "./bookScene.ts";

/**
 * The macros ASCII_RULES_GLSL reads, from the constants' one home
 * (asciiShapes.ts, bookScene.ts). Floats keep a decimal point for GLSL.
 */
export function asciiShaderDefines(tables: Pick<ShaderTables, "chars" | "quietIndex">): Record<string, string | number> {
  return {
    GLYPHS: tables.chars.length,
    PALETTE: MAX_PALETTE,
    QUIET_INDEX: tables.quietIndex,
    INK_GAMMA: INK_GAMMA.toFixed(4),
    QUIET_INK: QUIET_INK.toFixed(4),
    SHAPE_CONTRAST: SHAPE_CONTRAST.toFixed(4),
  };
}

/** Uniforms, then `toOklab`, `inkOf`, `matchGlyph` and `snapToPalette`. */
export const ASCII_RULES_GLSL = /* glsl */ `
uniform vec3 uLevels;             // lo, hi, paper (0/1)
uniform vec3 uShapes[GLYPHS * 3]; // 3×3 shape per glyph, row by row (top row first)
uniform vec3 uPaletteLab[PALETTE];
uniform vec3 uPaletteDisplay[PALETTE];
uniform int uPaletteSize;

vec3 toOklab(vec3 c) {
  float l = pow(max(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b, 0.0), 1.0 / 3.0);
  float m = pow(max(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b, 0.0), 1.0 / 3.0);
  float s = pow(max(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  );
}

float inkOf(float L) {
  float level = clamp((L - uLevels.x) / max(uLevels.y - uLevels.x, 1e-6), 0.0, 1.0);
  return pow(uLevels.z > 0.5 ? 1.0 - level : level, INK_GAMMA);
}

// Glyph index for 3×3 ink (top row first), or the caller's background index for quiet cells.
int matchGlyph(float ink[9], int backgroundIndex) {
  float inkMax = 0.0;
  float inkSum = 0.0;
  for (int i = 0; i < 9; i++) {
    inkMax = max(inkMax, ink[i]);
    inkSum += ink[i];
  }
  if (inkMax < QUIET_INK) return backgroundIndex;
  float inkMean = inkSum / 9.0;
  int best = QUIET_INDEX;
  float bestDistance = 1e9;
  for (int g = 0; g < GLYPHS; g++) {
    float d = 0.0;
    for (int r = 0; r < 3; r++) {
      vec3 shape = uShapes[g * 3 + r];
      vec3 v = clamp(inkMean + (vec3(ink[r * 3], ink[r * 3 + 1], ink[r * 3 + 2]) - inkMean) * SHAPE_CONTRAST, 0.0, 1.0);
      vec3 diff = v - shape;
      d += dot(diff, diff);
    }
    if (d < bestDistance) { bestDistance = d; best = g; }
  }
  return best;
}

// display tone of the palette entry nearest (OKLab) to a linear RGB color
vec3 snapToPalette(vec3 color) {
  vec3 lab = toOklab(color);
  int nearest = 0;
  float nearestDistance = 1e9;
  for (int p = 0; p < PALETTE; p++) {
    if (p >= uPaletteSize) break;
    vec3 diff = lab - uPaletteLab[p];
    float d = dot(diff, diff);
    if (d < nearestDistance) { nearestDistance = d; nearest = p; }
  }
  vec3 display = uPaletteDisplay[0];
  for (int p = 0; p < PALETTE; p++) {
    if (p == nearest) display = uPaletteDisplay[p];
  }
  return display;
}
`;
