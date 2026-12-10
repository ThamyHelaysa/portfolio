/**
 * Cover image → colored ASCII grids (cover face + spine face). Pure, no I/O.
 *
 * Every cell gets a character (the background is ASCII too), picked by
 * *shape*: the cell is sampled as a 3×3 grid of "ink" and matched against the
 * measured shape of every printable ASCII glyph (src/_helpers/asciiGlyphMasks.ts). Curves come
 * out as `( )`, diagonals as `/ \`, baselines as `.`, solid areas as `@ #`.
 * Color: ink-weighted, snapped to the cover's detail palette (≤ 16 tones).
 *
 * Polarity: on a dark cover, bright = ink (light on dark). On a light cover
 * (mean OKLab L above PAPER_THRESHOLD) it flips — dark = ink, like ink on
 * paper — otherwise the paper itself becomes the loudest thing on the face.
 */
import {
  GLYPH_GRID,
  inkFromLightness,
  type InkLevels,
  matchGlyph,
  QUIET_GLYPH,
  QUIET_INK,
  sharpen,
} from "../../src/_helpers/asciiShapes.ts";
import {
  contrastRatio,
  hexToRgb,
  type Lab,
  nearestPaletteIndex,
  type PaletteColor,
  type Rgb,
  rgbToOklab,
} from "./palette.ts";

export { matchGlyph, QUIET_GLYPH, SHAPE_GLYPHS } from "../../src/_helpers/asciiShapes.ts";

/** Faces are rendered at `line-height: 1`, so one cell is 0.6em × 1em (DejaVu Sans Mono). */
export const FACE_CELL_ASPECT = 0.6;
/** Cover face height in rows. */
export const COVER_ROWS = 56;
/** Spine thickness in rows of its (landscape) grid. */
export const SPINE_ROWS = 8;
/**
 * Horizontal slice of the cover the spine is sampled from. Starts a little
 * in, so a photo's edge (shadow, page block, table) doesn't become the spine.
 */
export const SPINE_SOURCE = { from: 0.04, to: 0.18 } as const;
/** Mean OKLab lightness above which a cover is drawn in "paper" polarity. */
export const PAPER_THRESHOLD = 0.62;

/** Dark backing the faces are designed against (legibility is checked on it). */
export const FACE_BACKING = "#111114";

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

export function coverColumns(width: number, height: number, rows = COVER_ROWS): number {
  return Math.max(1, Math.round((rows * (width / height)) / FACE_CELL_ASPECT));
}

/** Spine grid is landscape (CSS rotates it 90°): its length runs along the book's height. */
export function spineColumns(rows = COVER_ROWS): number {
  return Math.round(rows / FACE_CELL_ASPECT);
}

export interface AsciiFace {
  cols: number;
  rows: number;
  /** One string per row, `cols` characters each. */
  lines: string[];
  /** One string per row: base-36 index into the art's `detailPalette` for each cell. */
  colors: string[];
  /**
   * How lightness became ink on this face (contrast window + polarity). The
   * 3D shader replays it so the rotating book matches the flat art.
   */
  levels: InkLevels;
}

export interface PixelGrid {
  width: number;
  height: number;
  /** Row-major. */
  pixels: readonly Rgb[];
}

function luminance(lab: Lab): number {
  return lab[0];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

// --- shape matching (rules shared with the 3D shader: src/_helpers/asciiShapes.ts) ---

/** Lightness range (OKLab L) under which a face counts as flat (no contrast stretch). */
const FLAT_SPAN = 0.05;

/**
 * Every cell gets a character (the background is ASCII too), chosen by shape:
 * the cell is sampled as a SUB×SUB grid of "ink" (lightness, contrast-stretched
 * per cover; inverted on light covers) and matched against the measured shape
 * of each DejaVu Sans Mono glyph. Its color is the ink-weighted color of those
 * sub-samples, snapped to the detail palette — so an edge takes the color of
 * the line, not a mud of line + background.
 *
 * @param fine the face area at (cols × SUB) × (rows × SUB) pixels
 * @param options.background glyph for blank cells (default QUIET_GLYPH); pass one
 *   outside SHAPE_CHARSET to tell background from an ink `.`
 */
export function toAsciiFace(
  fine: PixelGrid,
  cols: number,
  rows: number,
  detailPalette: readonly PaletteColor[],
  options: { paper?: boolean; background?: string } = {},
): AsciiFace {
  const sub = GLYPH_GRID;
  if (fine.width !== cols * sub || fine.height !== rows * sub || fine.pixels.length !== fine.width * fine.height) {
    throw new Error(`toAsciiFace: expected a ${cols * sub}×${rows * sub} grid, got ${fine.width}×${fine.height}`);
  }
  if (detailPalette.length > DIGITS.length) throw new Error("toAsciiFace: palette too large");

  const labs = fine.pixels.map(rgbToOklab);
  const Ls = labs.map(luminance);
  const sorted = [...Ls].sort((a, b) => a - b);
  // contrast stretch on the 2nd–98th percentile so a dim photo still uses the whole range;
  // a (nearly) flat face has nothing to stretch, so it keeps absolute lightness ([0, 1])
  const p2 = sorted[Math.floor(sorted.length * 0.02)];
  const p98 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))];
  const flat = p98 - p2 < FLAT_SPAN;
  const levels: InkLevels = {
    lo: flat ? 0 : round4(p2),
    hi: flat ? 1 : round4(p98),
    paper: options.paper ?? Ls.reduce((sum, l) => sum + l, 0) / Ls.length > PAPER_THRESHOLD,
  };
  const inkAt = (i: number) => inkFromLightness(Ls[i], levels);

  const lines: string[] = [];
  const colors: string[] = [];
  for (let row = 0; row < rows; row++) {
    let line = "";
    let colorRow = "";
    for (let col = 0; col < cols; col++) {
      const ink: number[] = [];
      const indices: number[] = [];
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const i = (row * sub + sy) * fine.width + col * sub + sx;
          indices.push(i);
          ink.push(inkAt(i));
        }
      }
      line += Math.max(...ink) < QUIET_INK ? (options.background ?? QUIET_GLYPH) : matchGlyph(sharpen(ink));

      // ink-weighted color (plain average when the cell is blank)
      const weight = ink.reduce((a, b) => a + b, 0);
      const lab: [number, number, number] = [0, 0, 0];
      indices.forEach((i, k) => {
        const w = weight > 1e-3 ? ink[k] / weight : 1 / indices.length;
        lab[0] += labs[i][0] * w;
        lab[1] += labs[i][1] * w;
        lab[2] += labs[i][2] * w;
      });
      colorRow += DIGITS[nearestPaletteIndex(lab, detailPalette)];
    }
    lines.push(line);
    colors.push(colorRow);
  }
  return { cols, rows, lines, colors, levels };
}

export interface SpineFace extends AsciiFace {
  /** Title ink; ≥ 4.5:1 against FACE_BACKING. Its index is in `colors` for title cells. */
  ink: string;
  inkIsFallback: boolean;
}

/**
 * Writes the title (and author, if it fits) across the middle of a landscape
 * spine grid. The rows around the text are calmed down to the darkest ramp
 * glyph so the letters don't sit on noise; the background stays ASCII.
 *
 * @param inkIndex index of `ink` in the detail palette
 */
export function overlaySpineText(
  face: AsciiFace,
  text: { title: string; author: string },
  ink: { hex: string; index: number; isFallback: boolean },
): SpineFace {
  const lines = face.lines.map((line) => [...line]);
  const colors = face.colors.map((row) => [...row]);
  const mid = Math.floor(face.rows / 2) - 1;
  const margin = 2;
  const usable = face.cols - margin * 2;

  const title = text.title.length > usable ? `${text.title.slice(0, usable - 1)}…` : text.title;
  const author = text.author;
  const both = `${title}  ·  ${author}`;
  const label = both.length <= usable ? both : title;
  const start = margin + Math.floor((usable - label.length) / 2);

  // quiet band: one row above/below the text keeps the ASCII but at the darkest glyph
  for (const row of [mid - 1, mid, mid + 1]) {
    if (row < 0 || row >= face.rows) continue;
    for (let col = start - 1; col < start + label.length + 1; col++) {
      if (col < 0 || col >= face.cols) continue;
      lines[row][col] = row === mid ? " " : QUIET_GLYPH;
    }
  }
  const inkDigit = DIGITS[ink.index];
  [...label].forEach((char, i) => {
    lines[mid][start + i] = char;
    colors[mid][start + i] = inkDigit;
  });

  return {
    ...face,
    lines: lines.map((chars) => chars.join("")),
    colors: colors.map((chars) => chars.join("")),
    ink: ink.hex,
    inkIsFallback: ink.isFallback,
  };
}

/**
 * Legibility first: the brightest-contrast tone of the cover against the dark
 * backing, unless none reaches 4.5:1 — then a neutral light ink.
 */
export function pickSpineInk(palette: readonly PaletteColor[]): { hex: string; isFallback: boolean } {
  const backing = hexToRgb(FACE_BACKING);
  let best: { hex: string; ratio: number } | null = null;
  for (const color of palette) {
    const ratio = contrastRatio(hexToRgb(color.hex), backing);
    if (!best || ratio > best.ratio) best = { hex: color.hex, ratio };
  }
  if (best && best.ratio >= 4.5) return { hex: best.hex, isFallback: false };
  return { hex: "#f5f5f4", isFallback: true };
}
