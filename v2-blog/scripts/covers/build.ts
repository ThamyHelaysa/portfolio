/**
 * Approved cover original → committed art for one book.
 *
 *   media-src/covers/<id>.jpg          approved original (input; media-src/ is gitignored)
 *   src/assets/books/<id>/cover.webp   low-res texture for the 3D book page
 *   src/assets/books/<id>/art.json     palettes + ASCII cover face + ASCII spine face
 *
 * No network: this runs from local originals only, never in the Netlify build.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import {
  type AsciiFace,
  COVER_ROWS,
  coverColumns,
  overlaySpineText,
  type PixelGrid,
  pickSpineInk,
  SPINE_ROWS,
  SPINE_SOURCE,
  type SpineFace,
  spineColumns,
  toAsciiFace,
} from "./ascii.ts";
import { GLYPH_GRID } from "../../src/_helpers/asciiShapes.ts";
import {
  DETAIL_PALETTE_OPTIONS,
  extractPalette,
  hexToRgb,
  liftLightness,
  type PaletteColor,
  type Rgb,
  rgbToOklab,
} from "./palette.ts";

export const ART_VERSION = 4;
/** Texture height in px; the book is never shown larger than this on screen. */
export const TEXTURE_HEIGHT = 512;
const IDENTITY_SAMPLE_SIZE = 96;
const DETAIL_SAMPLE_SIZE = 160;
/** Glyph colors are lifted to at least this OKLab lightness (see liftLightness). */
export const GLYPH_LIGHTNESS_FLOOR = 0.42;

export interface BookArt {
  version: number;
  id: string;
  title: string;
  author: string;
  /** Where the approved original came from (the original itself stays local in media-src/). */
  source: { from: string; origin: string } | null;
  /** Identity palette, ≤ 5, ranked by share. */
  palette: { hex: string; share: number }[];
  /** Detail palette the faces' `colors` index into (base-36 digits), lifted for the dark backing. */
  detailPalette: string[];
  /** The same tones before lifting: what cells are matched against (the 3D shader needs these). */
  detailPaletteRaw: string[];
  cover: AsciiFace;
  spine: SpineFace;
  texture: { src: string; width: number; height: number };
}

export function originalPath(projectRoot: string, id: string): string {
  return path.join(projectRoot, "media-src", "covers", `${id}.jpg`);
}

export function artDirectory(projectRoot: string, id: string): string {
  return path.join(projectRoot, "src", "assets", "books", id);
}

async function grid(image: Sharp): Promise<PixelGrid> {
  const { data, info } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels: Rgb[] = [];
  for (let i = 0; i < info.width * info.height; i++) {
    pixels.push([data[i * 3], data[i * 3 + 1], data[i * 3 + 2]]);
  }
  return { width: info.width, height: info.height, pixels };
}

/** The face area sampled at GLYPH_GRID× per cell side (what shape matching reads). */
async function faceGrid(input: Buffer, cols: number, rows: number): Promise<PixelGrid> {
  return grid(sharp(input).resize(cols * GLYPH_GRID, rows * GLYPH_GRID, { fit: "fill", kernel: "lanczos3" }));
}

export async function buildBookArt(
  projectRoot: string,
  book: { id: string; title: string; author: string },
  source: { from: string; origin: string } | null = null,
): Promise<BookArt> {
  // Bake EXIF orientation once so later extract/rotate act on what the eye sees.
  const { data: oriented, info } = await sharp(originalPath(projectRoot, book.id))
    .rotate()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;

  const identity = extractPalette(
    (await grid(sharp(oriented).resize(IDENTITY_SAMPLE_SIZE, IDENTITY_SAMPLE_SIZE, { fit: "inside" }))).pixels,
  );
  const detail: PaletteColor[] = extractPalette(
    (await grid(sharp(oriented).resize(DETAIL_SAMPLE_SIZE, DETAIL_SAMPLE_SIZE, { fit: "inside" }))).pixels,
    DETAIL_PALETTE_OPTIONS,
  );

  // Cover face
  const cols = coverColumns(width, height);
  const cover = toAsciiFace(await faceGrid(oriented, cols, COVER_ROWS), cols, COVER_ROWS, detail);
  // the spine follows the cover's polarity so both faces read as one object

  // Spine face: the cover's left edge, turned 90° counter-clockwise so the grid
  // is landscape (CSS turns it back) and the title reads top-to-bottom.
  const strip = await sharp(oriented)
    .extract({
      left: Math.round(width * SPINE_SOURCE.from),
      top: 0,
      width: Math.max(1, Math.round(width * (SPINE_SOURCE.to - SPINE_SOURCE.from))),
      height,
    })
    .toBuffer();
  const spineStrip = await sharp(strip).rotate(270).toBuffer();
  const spineCols = spineColumns();
  const spineGrid = await faceGrid(spineStrip, spineCols, SPINE_ROWS);
  const ink = pickSpineInk(identity);
  let inkIndex = detail.findIndex((c) => c.hex === ink.hex);
  if (inkIndex === -1) {
    detail.push({ hex: ink.hex, share: 0, lab: rgbToOklab(hexToRgb(ink.hex)) });
    inkIndex = detail.length - 1;
  }
  const spine = overlaySpineText(
    toAsciiFace(spineGrid, spineCols, SPINE_ROWS, detail, { paper: cover.levels.paper }),
    book,
    { hex: ink.hex, index: inkIndex, isFallback: ink.isFallback },
  );

  const outDir = artDirectory(projectRoot, book.id);
  await mkdir(outDir, { recursive: true });
  const texture = await sharp(oriented)
    .resize({ height: TEXTURE_HEIGHT, withoutEnlargement: true })
    .webp({ quality: 78 })
    .toFile(path.join(outDir, "cover.webp"));

  const art: BookArt = {
    version: ART_VERSION,
    id: book.id,
    title: book.title,
    author: book.author,
    source,
    palette: identity.map(({ hex, share }) => ({ hex, share: Math.round(share * 1000) / 1000 })),
    // ink keeps its checked contrast; every other tone is lifted for the dark backing
    detailPalette: detail.map((c, i) => (i === inkIndex ? c.hex : liftLightness(c.hex, GLYPH_LIGHTNESS_FLOOR))),
    detailPaletteRaw: detail.map((c) => c.hex),
    cover,
    spine,
    texture: {
      src: `/assets/books/${book.id}/cover.webp`,
      width: texture.width,
      height: texture.height,
    },
  };
  await writeFile(path.join(outDir, "art.json"), `${JSON.stringify(art)}\n`);
  return art;
}
