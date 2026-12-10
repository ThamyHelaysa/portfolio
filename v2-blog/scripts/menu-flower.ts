/**
 * Orchid frames → ASCII for the header's contents button.
 *
 *   npm run flower
 *
 * Reads media-src/menu-flower/{closed,half,open}.png (local, gitignored, like the
 * cover originals) and writes src/_data/menuFlower.json. Each frame goes through
 * the same shape matching as the /books covers (scripts/covers/ascii.ts), so the
 * flower is drawn with the same glyphs. Frames are drawn on black: bright = ink.
 * No network; never runs in the Netlify build.
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { type PixelGrid, toAsciiFace } from "./covers/ascii.ts";
import { hexToRgb, type PaletteColor, type Rgb, rgbToOklab } from "./covers/palette.ts";
import { GLYPH_GRID } from "../src/_helpers/asciiShapes.ts";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_DIR = path.join(PROJECT_ROOT, "media-src", "menu-flower");
const OUTPUT = path.join(PROJECT_ROOT, "src", "_data", "menuFlower.json");

/** Frames, in the order they play when the contents open. */
export const FRAMES = ["closed", "half", "open"] as const;
/** Columns of the art. Copy of --flower-cols (src/assets/styles/config-theme.css, the source of truth). */
export const FLOWER_COLS = 34;
/** Advance of one glyph in the site's mono font, in em. Copy of --flower-advance (config-theme.css). */
export const GLYPH_ADVANCE = 0.61;
/**
 * Background cells. A space, not QUIET_GLYPH: "." is also an ink glyph, and
 * src/_config/menuFlower.js must tell the two apart.
 */
export const FLOWER_BACKGROUND = " ";

/**
 * The orchid's own tones, from the photo: each cell takes the nearest one
 * (OKLab). The header shows them as they are, with only their lightness
 * capped per theme so each keeps 3:1 against the background
 * (src/_includes/css/header.css, .fl0 to .fl6; keep the two lists in sync).
 */
export const FLOWER_PALETTE = ["#e243c1", "#f1beea", "#f77ced", "#cb88bc", "#ba4f82", "#f2c35c", "#5a7e43"];

const PALETTE: PaletteColor[] = FLOWER_PALETTE.map((hex) => ({
  hex,
  share: 0,
  lab: rgbToOklab(hexToRgb(hex)),
}));

/**
 * Rows for a frame of the given size, so the art keeps its proportions at
 * FLOWER_COLS columns of GLYPH_ADVANCE-wide cells.
 *
 * @param width - Frame width in px.
 * @param height - Frame height in px.
 * @returns The number of rows.
 */
export function flowerRows(width: number, height: number): number {
  return Math.max(1, Math.round((FLOWER_COLS * GLYPH_ADVANCE * height) / width));
}

/**
 * Reads one frame at exactly cols × rows cells of GLYPH_GRID × GLYPH_GRID pixels.
 *
 * @param file - The frame's PNG.
 * @param cols - Columns of the art.
 * @param rows - Rows of the art.
 * @returns The pixels, row-major.
 */
async function readFrame(file: string, cols: number, rows: number): Promise<PixelGrid> {
  const { data, info } = await sharp(file)
    .flatten({ background: "#000000" })
    .resize(cols * GLYPH_GRID, rows * GLYPH_GRID, { fit: "fill", kernel: "lanczos3" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels: Rgb[] = [];
  for (let i = 0; i < data.length; i += info.channels) pixels.push([data[i], data[i + 1], data[i + 2]]);
  return { width: info.width, height: info.height, pixels };
}

/** Builds every frame and writes the JSON the header reads. */
async function main(): Promise<void> {
  const missing = FRAMES.filter((name) => !existsSync(path.join(SOURCE_DIR, `${name}.png`)));
  if (missing.length) throw new Error(`Missing ${missing.map((n) => `${n}.png`).join(", ")} in ${SOURCE_DIR}`);

  const first = await sharp(path.join(SOURCE_DIR, `${FRAMES[0]}.png`)).metadata();
  const cols = FLOWER_COLS;
  const rows = flowerRows(first.width ?? 1, first.height ?? 1);

  const frames: Record<string, { lines: string[]; colors: string[] }> = {};
  for (const name of FRAMES) {
    const fine = await readFrame(path.join(SOURCE_DIR, `${name}.png`), cols, rows);
    const face = toAsciiFace(fine, cols, rows, PALETTE, { paper: false, background: FLOWER_BACKGROUND });
    frames[name] = { lines: face.lines, colors: face.colors };
  }

  await writeFile(OUTPUT, `${JSON.stringify({ cols, rows, advance: GLYPH_ADVANCE, palette: FLOWER_PALETTE, frames }, null, 2)}\n`);
  console.log(`menu flower: ${cols}×${rows}, ${FRAMES.length} frames → ${path.relative(PROJECT_ROOT, OUTPUT)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
