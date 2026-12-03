/**
 * Cover image → colored ASCII grids (cover face + spine face). Pure, no I/O.
 *
 * Every cell gets a character — the background is ASCII too:
 *  - fill cells: glyph from GLYPH_RAMP by luminance (contrast-stretched per cover)
 *  - edge cells: where the image has a strong contour, a directional glyph
 *    (`| / - \`) replaces the fill glyph, so shapes survive the low resolution
 *  - color: each cell's average color snapped to the cover's detail palette
 *    (≤ 16 tones from the cover itself)
 *
 * Polarity: on a dark cover, bright = dense (light on dark). On a light cover
 * (mean OKLab L above PAPER_THRESHOLD) it flips — dark = dense, like ink on
 * paper — otherwise the paper itself becomes the loudest thing on the face.
 */
import {
  contrastRatio,
  hexToRgb,
  type Lab,
  nearestPaletteIndex,
  type PaletteColor,
  type Rgb,
  rgbToOklab,
} from "./palette.ts";

/** Darkest → brightest. Never blank: the background is drawn too. */
export const GLYPH_RAMP = ".,:;-=+*oxX#%@";
export const EDGE_GLYPHS = { vertical: "|", horizontal: "-", rising: "/", falling: "\\" } as const;

/** Faces are rendered at `line-height: 1`, so one cell is 0.6em × 1em (DejaVu Sans Mono). */
export const FACE_CELL_ASPECT = 0.6;
/** Cover face height in rows. */
export const COVER_ROWS = 42;
/** Spine thickness in rows of its (landscape) grid. */
export const SPINE_ROWS = 6;
/** How much of the cover's left edge the spine is sampled from. */
export const SPINE_SOURCE_FRACTION = 0.14;
/** Fraction of cells (strongest gradients) that may become edge glyphs. */
export const EDGE_SHARE = 0.16;
/** Sub-samples per cell side used for the gradient. */
export const GRADIENT_SUBSAMPLES = 4;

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

/**
 * Per-cell gradient (Sobel on a GRADIENT_SUBSAMPLES-times finer grid, summed per cell).
 * Returns [gx, gy] in physical units (x corrected for the 0.6 cell aspect).
 */
function cellGradients(fine: PixelGrid, cols: number, rows: number): [number, number][] {
  const { width, height, pixels } = fine;
  const L = pixels.map((p) => luminance(rgbToOklab(p)));
  const at = (x: number, y: number) =>
    L[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];

  const sums: [number, number][] = Array.from({ length: cols * rows }, () => [0, 0]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx =
        at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) -
        at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy =
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) -
        at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const cell = Math.floor((y * rows) / height) * cols + Math.floor((x * cols) / width);
      // a fine pixel is FACE_CELL_ASPECT wide per unit of height: rescale gx to physical slope
      sums[cell][0] += gx / FACE_CELL_ASPECT;
      sums[cell][1] += gy;
    }
  }
  return sums;
}

/** Edge glyph for a gradient direction (image y grows downward). */
export function edgeGlyph(gx: number, gy: number): string {
  // The contour runs perpendicular to the gradient.
  const angle = (Math.atan2(gy, gx) * 180) / Math.PI; // -180..180
  const a = ((angle % 180) + 180) % 180; // 0..180, gradient orientation
  if (a < 22.5 || a >= 157.5) return EDGE_GLYPHS.vertical; // gradient → horizontal
  if (a < 67.5) return EDGE_GLYPHS.rising; // gradient ↘ : contour ↗
  if (a < 112.5) return EDGE_GLYPHS.horizontal; // gradient ↓
  return EDGE_GLYPHS.falling; // gradient ↙ : contour ↘
}

/**
 * @param cells averaged color per cell (cols × rows)
 * @param fine  the same area at GRADIENT_SUBSAMPLES× resolution, for contours
 */
export function toAsciiFace(
  cells: PixelGrid,
  fine: PixelGrid,
  detailPalette: readonly PaletteColor[],
  options: { paper?: boolean } = {},
): AsciiFace {
  const { width: cols, height: rows } = cells;
  if (cells.pixels.length !== cols * rows) {
    throw new Error(`toAsciiFace: expected ${cols * rows} cells, got ${cells.pixels.length}`);
  }
  if (detailPalette.length > DIGITS.length) throw new Error("toAsciiFace: palette too large");

  const labs = cells.pixels.map(rgbToOklab);
  const Ls = labs.map(luminance);
  const sorted = [...Ls].sort((a, b) => a - b);
  // contrast stretch on the 2nd–98th percentile so a dim photo still uses the whole ramp
  const lo = sorted[Math.floor(sorted.length * 0.02)];
  const hi = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))];
  const span = Math.max(hi - lo, 1e-6);
  const paper = options.paper ?? Ls.reduce((sum, l) => sum + l, 0) / Ls.length > PAPER_THRESHOLD;

  const gradients = cellGradients(fine, cols, rows);
  const magnitudes = gradients.map(([gx, gy]) => Math.hypot(gx, gy));
  const magnitudeSorted = [...magnitudes].sort((a, b) => b - a);
  const edgeThreshold = Math.max(
    magnitudeSorted[Math.floor(magnitudeSorted.length * EDGE_SHARE)] ?? Infinity,
    1e-3,
  );

  const lines: string[] = [];
  const colors: string[] = [];
  for (let row = 0; row < rows; row++) {
    let line = "";
    let colorRow = "";
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const [gx, gy] = gradients[i];
      if (magnitudes[i] >= edgeThreshold) {
        line += edgeGlyph(gx, gy);
      } else {
        const level = Math.min(Math.max((Ls[i] - lo) / span, 0), 1);
        const t = paper ? 1 - level : level;
        line += GLYPH_RAMP[Math.min(GLYPH_RAMP.length - 1, Math.floor(t * GLYPH_RAMP.length))];
      }
      colorRow += DIGITS[nearestPaletteIndex(labs[i], detailPalette)];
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
      lines[row][col] = row === mid ? " " : GLYPH_RAMP[0];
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
