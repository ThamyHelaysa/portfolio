/**
 * Cover image → colored ASCII grids (cover face + spine face). Pure, no I/O.
 *
 * Every cell gets a character (the background is ASCII too), picked by
 * *shape*: the cell is sampled as a 3×3 grid of "ink" and matched against the
 * measured shape of every printable ASCII glyph (glyph-masks.ts). Curves come
 * out as `( )`, diagonals as `/ \`, baselines as `.`, solid areas as `@ #`.
 * Color: ink-weighted, snapped to the cover's detail palette (≤ 16 tones).
 *
 * Polarity: on a dark cover, bright = ink (light on dark). On a light cover
 * (mean OKLab L above PAPER_THRESHOLD) it flips — dark = ink, like ink on
 * paper — otherwise the paper itself becomes the loudest thing on the face.
 */
import { GLYPH_GRID, GLYPH_MASKS } from "./glyph-masks.ts";
import {
  contrastRatio,
  hexToRgb,
  type Lab,
  nearestPaletteIndex,
  type PaletteColor,
  type Rgb,
  rgbToOklab,
} from "./palette.ts";

/** The lightest glyph; used for the calm band behind the spine title. */
export const QUIET_GLYPH = ".";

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
  /** True when drawn in "paper" polarity (light cover: dark = dense). */
  paper: boolean;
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

// --- shape matching ---------------------------------------------------------

/** Glyphs with less total ink than this can't be seen in a line-height:1 box (e.g. `_`). */
const MIN_GLYPH_INK = 0.05;

/**
 * Characters shape matching may use. Letters and digits are left out on
 * purpose: they match shapes well but read as *text* ("Z2S…") and turn
 * fine texture into letter soup. Override with COVERS_CHARSET to experiment.
 */
export const SHAPE_CHARSET = process.env.COVERS_CHARSET ?? ".,'`^\"-~:;!|/\\()[]{}<>=+*#%@&$ox";

/**
 * Gamma on ink before matching. > 1 pulls mid-tones toward the background so
 * only real marks get heavy glyphs (dark photos otherwise fill up with `$ *`).
 */
export const INK_GAMMA = Number(process.env.COVERS_INK_GAMMA ?? 1.6);

/** Lightness range (OKLab L) under which a face counts as flat (no contrast stretch). */
const FLAT_SPAN = 0.05;

/** Cells whose strongest sub-sample is under this are background: drawn as QUIET_GLYPH. */
export const QUIET_INK = 0.14;

interface ShapeGlyph {
  char: string;
  /** Coverage per sub-cell, normalized per sub-cell by the inkiest glyph there (0–1). */
  shape: number[];
}

/**
 * The glyph set, normalized so every sub-cell spans 0–1 across the set: a
 * fully "inked" sub-cell of the image can then be matched by the glyph that
 * puts the most ink there, not by some impossible 100%-coverage character.
 */
export const SHAPE_GLYPHS: readonly ShapeGlyph[] = (() => {
  const usable = GLYPH_MASKS.filter(
    ([char, mask]) => SHAPE_CHARSET.includes(char) && mask.reduce((a, b) => a + b, 0) > MIN_GLYPH_INK,
  );
  const size = GLYPH_GRID * GLYPH_GRID;
  const max = Array.from({ length: size }, (_, i) => Math.max(...usable.map(([, mask]) => mask[i])));
  return usable.map(([char, mask]) => ({ char, shape: mask.map((v, i) => v / max[i]) }));
})();

/**
 * Sharpens a cell's sub-samples before matching: values are pushed away from
 * the cell's own mean, so a soft edge picks a directional glyph (`/ ( _ |`)
 * instead of a blurry mid-density one. 1 = off.
 */
export const SHAPE_CONTRAST = 1.6;

/** Closest glyph (L2) to a 3×3 ink vector. */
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

function sharpen(ink: number[]): number[] {
  const mean = ink.reduce((a, b) => a + b, 0) / ink.length;
  return ink.map((v) => Math.min(1, Math.max(0, mean + (v - mean) * SHAPE_CONTRAST)));
}

/**
 * Every cell gets a character (the background is ASCII too), chosen by shape:
 * the cell is sampled as a SUB×SUB grid of "ink" (lightness, contrast-stretched
 * per cover; inverted on light covers) and matched against the measured shape
 * of each DejaVu Sans Mono glyph. Its color is the ink-weighted color of those
 * sub-samples, snapped to the detail palette — so an edge takes the color of
 * the line, not a mud of line + background.
 *
 * @param fine the face area at (cols × SUB) × (rows × SUB) pixels
 */
export function toAsciiFace(
  fine: PixelGrid,
  cols: number,
  rows: number,
  detailPalette: readonly PaletteColor[],
  options: { paper?: boolean } = {},
): AsciiFace {
  const sub = GLYPH_GRID;
  if (fine.width !== cols * sub || fine.height !== rows * sub || fine.pixels.length !== fine.width * fine.height) {
    throw new Error(`toAsciiFace: expected a ${cols * sub}×${rows * sub} grid, got ${fine.width}×${fine.height}`);
  }
  if (detailPalette.length > DIGITS.length) throw new Error("toAsciiFace: palette too large");

  const labs = fine.pixels.map(rgbToOklab);
  const Ls = labs.map(luminance);
  const sorted = [...Ls].sort((a, b) => a - b);
  // contrast stretch on the 2nd–98th percentile so a dim photo still uses the whole range
  const lo = sorted[Math.floor(sorted.length * 0.02)];
  const hi = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))];
  const span = Math.max(hi - lo, 1e-6);
  const paper = options.paper ?? Ls.reduce((sum, l) => sum + l, 0) / Ls.length > PAPER_THRESHOLD;
  // A (nearly) flat face has nothing to stretch: use absolute lightness instead,
  // so a plain cover reads as background rather than as solid ink.
  const flat = hi - lo < FLAT_SPAN;
  const inkAt = (i: number) => {
    const level = flat ? Ls[i] : Math.min(Math.max((Ls[i] - lo) / span, 0), 1);
    return (paper ? 1 - level : level) ** INK_GAMMA;
  };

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
      line += Math.max(...ink) < QUIET_INK ? QUIET_GLYPH : matchGlyph(sharpen(ink));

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
  return { cols, rows, lines, colors, paper };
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
