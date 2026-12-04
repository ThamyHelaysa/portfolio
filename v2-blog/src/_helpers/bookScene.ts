/**
 * Pure math for the 3D ASCII book (no three.js, no DOM), kept apart from
 * book-3d-scene so it can be unit-tested: grid sizing, the art.json contract
 * the scene reads, and the uniforms the ASCII shader is fed.
 */
import { GLYPH_GRID, inkFromLightness, QUIET_GLYPH, SHAPE_GLYPHS } from "./asciiShapes.ts";
import type { InkLevels } from "./asciiShapes.ts";

/** What the scene reads from src/assets/books/<id>/art.json (written by `npm run covers`). */
export interface BookSceneArt {
  id: string;
  title: string;
  /** Identity palette, most used first. */
  palette: { hex: string; share: number }[];
  /** Display tones (lifted for the dark backing), indexed like detailPaletteRaw. */
  detailPalette: string[];
  /** Tones cells are matched against. */
  detailPaletteRaw: string[];
  cover: {
    cols: number;
    rows: number;
    lines: string[];
    colors: string[];
    levels: InkLevels;
  };
  texture: { src: string; width: number; height: number };
}

/** Width/height of a DejaVu Sans Mono cell at line-height 1 (advance 0.602em). */
export const CELL_ASPECT = 0.602;
/** Rows the canvas is divided into: the book itself takes ~3/4 of the height. */
export const SCENE_ROWS = 72;
/** Smallest/largest cell height in device pixels: below ~6 px a glyph stops reading as one. */
export const MIN_CELL_PX = 6;
export const MAX_CELL_PX = 14;

export interface Grid {
  cols: number;
  rows: number;
  /** One cell, in device pixels. */
  cellWidth: number;
  cellHeight: number;
}

/**
 * Character grid for a canvas of `width × height` device pixels: SCENE_ROWS
 * rows unless that would make cells too small or too large to read.
 */
export function gridFor(width: number, height: number): Grid {
  const cellHeight = Math.min(MAX_CELL_PX, Math.max(MIN_CELL_PX, height / SCENE_ROWS));
  const cellWidth = cellHeight * CELL_ASPECT;
  const cols = Math.max(1, Math.floor(width / cellWidth));
  const rows = Math.max(1, Math.floor(height / cellHeight));
  return { cols, rows, cellWidth: width / cols, cellHeight: height / rows };
}

/** sRGB hex → linear RGB (what three hands a shader after decoding an sRGB texture). */
export function hexToLinear(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
}

/** sRGB hex → sRGB 0–1 (written straight to the canvas by the final pass). */
export function hexToUnit(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Linear RGB → OKLab (same constants as scripts/covers/palette.ts). */
export function linearToOklab([r, g, b]: readonly number[]): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Uniform arrays have a fixed GLSL size; palettes are padded up to it. */
export const MAX_PALETTE = 20;

export interface ShaderTables {
  /** Glyphs in atlas order (index i in the shader = chars[i]). */
  chars: string;
  /** Index of QUIET_GLYPH in `chars`. */
  quietIndex: number;
  /** GLYPHS × 3 vec3 (each glyph's 3×3 shape, row by row). */
  shapes: [number, number, number][];
  /** MAX_PALETTE OKLab tones to match against (padding repeats tone 0). */
  paletteLab: [number, number, number][];
  /** MAX_PALETTE sRGB display tones (0–1), same order. */
  paletteDisplay: [number, number, number][];
  paletteSize: number;
}

export function shaderTables(art: Pick<BookSceneArt, "detailPalette" | "detailPaletteRaw">): ShaderTables {
  if (GLYPH_GRID !== 3) throw new Error("shaderTables: the shader samples a 3×3 grid");
  if (art.detailPaletteRaw.length !== art.detailPalette.length) {
    throw new Error("shaderTables: detailPalette and detailPaletteRaw differ in length");
  }
  const size = Math.min(art.detailPaletteRaw.length, MAX_PALETTE);
  const pad = <T>(list: T[]): T[] => Array.from({ length: MAX_PALETTE }, (_, i) => list[Math.min(i, size - 1)]);

  return {
    chars: SHAPE_GLYPHS.map((g) => g.char).join(""),
    quietIndex: SHAPE_GLYPHS.findIndex((g) => g.char === QUIET_GLYPH),
    shapes: SHAPE_GLYPHS.flatMap((g) => [
      [g.shape[0], g.shape[1], g.shape[2]],
      [g.shape[3], g.shape[4], g.shape[5]],
      [g.shape[6], g.shape[7], g.shape[8]],
    ] as [number, number, number][]),
    paletteLab: pad(art.detailPaletteRaw.slice(0, size).map((hex) => linearToOklab(hexToLinear(hex)))),
    paletteDisplay: pad(art.detailPalette.slice(0, size).map(hexToUnit)),
    paletteSize: size,
  };
}

/** Thickness of the book relative to its cover width (spine ≈ 1/5 of the cover). */
export const BOOK_DEPTH_RATIO = 0.2;
/** One full turn, in ms: slow enough to read as an object, not a spinner. */
export const TURN_MS = 16_000;

/**
 * Back cover tone: the identity color that produces the *least* ink under this
 * cover's levels, so the back reads as a calm field of `.` instead of a slab of
 * `@` louder than the front (the dominant tone often is ink on a dark cover).
 */
export function quietestTone(art: Pick<BookSceneArt, "palette" | "cover">): string {
  let best = art.palette[0]?.hex ?? "#222222";
  let bestInk = Infinity;
  for (const { hex } of art.palette) {
    const ink = inkFromLightness(linearToOklab(hexToLinear(hex))[0], art.cover.levels);
    if (ink < bestInk) {
      bestInk = ink;
      best = hex;
    }
  }
  return best;
}
