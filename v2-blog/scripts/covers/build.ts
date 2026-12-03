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
import sharp from "sharp";
import {
  type AsciiFace,
  COVER_ROWS,
  coverColumns,
  GRADIENT_SUBSAMPLES,
  overlaySpineText,
  type PixelGrid,
  pickSpineInk,
  SPINE_ROWS,
  SPINE_SOURCE_FRACTION,
  type SpineFace,
  spineColumns,
  toAsciiFace,
} from "./ascii.ts";
import {
  DETAIL_PALETTE_OPTIONS,
  extractPalette,
  hexToRgb,
  liftLightness,
  type PaletteColor,
  type Rgb,
  rgbToOklab,
} from "./palette.ts";

export const ART_VERSION = 2;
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
  /** Detail palette the faces' `colors` index into (base-36 digits). */
  detailPalette: string[];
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

async function grid(image: sharp.Sharp): Promise<PixelGrid> {
  const { data, info } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels: Rgb[] = [];
  for (let i = 0; i < info.width * info.height; i++) {
    pixels.push([data[i * 3], data[i * 3 + 1], data[i * 3 + 2]]);
  }
  return { width: info.width, height: info.height, pixels };
}

/** Cells grid + GRADIENT_SUBSAMPLES-times finer grid of the same image. */
async function faceGrids(input: Buffer, cols: number, rows: number) {
  const cells = await grid(sharp(input).resize(cols, rows, { fit: "fill", kernel: "cubic" }));
  const fine = await grid(
    sharp(input).resize(cols * GRADIENT_SUBSAMPLES, rows * GRADIENT_SUBSAMPLES, { fit: "fill" }),
  );
  return { cells, fine };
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
  const coverGrids = await faceGrids(oriented, cols, COVER_ROWS);
  const cover = toAsciiFace(coverGrids.cells, coverGrids.fine, detail);
  // the spine follows the cover's polarity so both faces read as one object

  // Spine face: the cover's left edge, turned 90° counter-clockwise so the grid
  // is landscape (CSS turns it back) and the title reads top-to-bottom.
  const strip = await sharp(oriented)
    .extract({ left: 0, top: 0, width: Math.max(1, Math.round(width * SPINE_SOURCE_FRACTION)), height })
    .toBuffer();
  const spineStrip = await sharp(strip).rotate(270).toBuffer();
  const spineGrids = await faceGrids(spineStrip, spineColumns(), SPINE_ROWS);
  const ink = pickSpineInk(identity);
  let inkIndex = detail.findIndex((c) => c.hex === ink.hex);
  if (inkIndex === -1) {
    detail.push({ hex: ink.hex, share: 0, lab: rgbToOklab(hexToRgb(ink.hex)) });
    inkIndex = detail.length - 1;
  }
  const spine = overlaySpineText(
    toAsciiFace(spineGrids.cells, spineGrids.fine, detail, { paper: cover.paper }),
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
