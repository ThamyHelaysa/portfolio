import { GLYPH_GRID } from "../src/_helpers/asciiShapes.ts";
import { CELL_ASPECT } from "../src/_helpers/bookScene.ts";

// The CSS portrait tokens mirror these dimensions and cell metrics.
const OVAL_WIDTH = 260;
const OVAL_HEIGHT = 418;
const PORTRAIT_COLS = 72;
const CROP_LEFT = 0.27;
const CROP_TOP = 0.10;
const CROP_HEIGHT = 0.70;

/** Computes the crop rectangle in upright photo coordinates. */
export function portraitCrop(width: number, height: number) {
  const cropHeight = height * CROP_HEIGHT;
  return {
    left: Math.round(width * CROP_LEFT),
    top: Math.round(height * CROP_TOP),
    width: Math.round(cropHeight * OVAL_WIDTH / OVAL_HEIGHT),
    height: Math.round(cropHeight),
  };
}

/** Sizes the character grid and its fine pixel grid for a crop. */
export function portraitGrid(cropWidth: number, cropHeight: number) {
  const cols = PORTRAIT_COLS;
  const rows = Math.round(cols * CELL_ASPECT * cropHeight / cropWidth);
  return { cols, rows, width: cols * GLYPH_GRID, height: rows * GLYPH_GRID };
}

/** Blanks every character whose centre falls outside the inscribed ellipse. */
export function maskPortrait(lines: string[], cols: number, rows: number): string[] {
  return lines.map((line, row) => {
    const y = (2 * row + 1) / rows - 1;
    return [...line].map((glyph, col) => {
      const x = (2 * col + 1) / cols - 1;
      return x * x + y * y <= 1 ? glyph : " ";
    }).join("");
  });
}
