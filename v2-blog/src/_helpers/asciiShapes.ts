/**
 * Shape-matched ASCII: the rules shared by the covers pipeline
 * (scripts/covers, build time) and the 3D book shader (book-3d-scene, run
 * time), so a cover drawn by either one is drawn the same way.
 *
 * A cell is sampled as a GLYPH_GRID × GLYPH_GRID grid of "ink" and matched
 * (L2) against the measured shape of each glyph in SHAPE_CHARSET.
 */
import { GLYPH_GRID, GLYPH_MASKS } from "./asciiGlyphMasks.ts";

export { GLYPH_GRID };

/**
 * Characters shape matching may use. Letters and digits are left out on
 * purpose: they match shapes well but read as *text* ("Z2S…") and turn fine
 * texture into letter soup.
 */
export const SHAPE_CHARSET = ".,'`^\"-~:;!|/\\()[]{}<>=+*#%@&$ox";

/** The lightest glyph: background cells and the calm band behind a spine title. */
export const QUIET_GLYPH = ".";

/**
 * Gamma on ink before matching. > 1 pulls mid-tones toward the background so
 * only real marks get heavy glyphs (dark photos otherwise fill up with `$ *`).
 */
export const INK_GAMMA = 1.6;

/** Cells whose strongest sub-sample is under this are background (QUIET_GLYPH). */
export const QUIET_INK = 0.14;

/**
 * Pushes a cell's sub-samples away from their own mean before matching, so a
 * soft edge picks a directional glyph (`/ ( |`) instead of a blurry mid-density
 * one. 1 = off.
 */
export const SHAPE_CONTRAST = 1.6;

/** Glyphs with less total ink than this can't be seen in a line-height:1 box (e.g. `_`). */
const MIN_GLYPH_INK = 0.05;

export interface ShapeGlyph {
  char: string;
  /** Coverage per sub-cell, normalized per sub-cell by the inkiest glyph there (0–1). */
  shape: number[];
}

/**
 * The glyph set, normalized so every sub-cell spans 0–1 across the set: a
 * fully "inked" sub-cell can then be matched by the glyph that puts the most
 * ink there, not by some impossible 100%-coverage character.
 */
export const SHAPE_GLYPHS: readonly ShapeGlyph[] = (() => {
  const usable = GLYPH_MASKS.filter(
    ([char, mask]) => SHAPE_CHARSET.includes(char) && mask.reduce((a, b) => a + b, 0) > MIN_GLYPH_INK,
  );
  const size = GLYPH_GRID * GLYPH_GRID;
  const max = Array.from({ length: size }, (_, i) => Math.max(...usable.map(([, mask]) => mask[i])));
  return usable.map(([char, mask]) => ({ char, shape: mask.map((v, i) => v / max[i]) }));
})();

/** Ink-contrast boost applied before matching (see SHAPE_CONTRAST). */
export function sharpen(ink: readonly number[]): number[] {
  const mean = ink.reduce((a, b) => a + b, 0) / ink.length;
  return ink.map((v) => Math.min(1, Math.max(0, mean + (v - mean) * SHAPE_CONTRAST)));
}

/** Closest glyph (L2) to a GLYPH_GRID² ink vector. */
export function matchGlyph(ink: readonly number[]): string {
  let best = SHAPE_GLYPHS[0];
  let bestDistance = Infinity;
  for (const glyph of SHAPE_GLYPHS) {
    let d = 0;
    for (let i = 0; i < ink.length; i++) {
      const diff = ink[i] - glyph.shape[i];
      d += diff * diff;
      if (d >= bestDistance) break;
    }
    if (d < bestDistance) {
      bestDistance = d;
      best = glyph;
    }
  }
  return best.char;
}

/**
 * The lightness window a cover's ink is stretched over. `[0, 1]` means "no
 * stretch" (a flat cover reads as background instead of as solid ink).
 */
export interface InkLevels {
  lo: number;
  hi: number;
  /** Light cover: dark is ink, like ink on paper. */
  paper: boolean;
}

/** Ink (0–1) of one OKLab lightness under a cover's levels, gamma applied. */
export function inkFromLightness(L: number, levels: InkLevels): number {
  const level = Math.min(Math.max((L - levels.lo) / Math.max(levels.hi - levels.lo, 1e-6), 0), 1);
  return (levels.paper ? 1 - level : level) ** INK_GAMMA;
}
