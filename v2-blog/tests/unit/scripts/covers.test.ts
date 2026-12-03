import { describe, expect, it } from "vitest";
import {
  coverColumns,
  EDGE_GLYPHS,
  edgeGlyph,
  FACE_BACKING,
  GLYPH_RAMP,
  overlaySpineText,
  type PixelGrid,
  pickSpineInk,
  spineColumns,
  toAsciiFace,
} from "../../../scripts/covers/ascii.ts";
import { findIsbnProblems } from "../../../scripts/covers/books.ts";
import {
  contrastRatio,
  extractPalette,
  hexToRgb,
  liftLightness,
  oklabToRgb,
  type Rgb,
  rgbToOklab,
} from "../../../scripts/covers/palette.ts";

/** Builds a flat pixel list from [color, count] pairs. */
function pixels(...parts: [Rgb, number][]): Rgb[] {
  return parts.flatMap(([color, count]) => Array.from({ length: count }, () => color));
}

const NAVY: Rgb = [20, 30, 80];
const NAVY_SHADE: Rgb = [24, 34, 86];
const YELLOW: Rgb = [250, 200, 20];
const RED: Rgb = [220, 40, 40];

describe("OKLab round trip", () => {
  it("returns the same sRGB color", () => {
    for (const color of [NAVY, YELLOW, RED, [0, 0, 0], [255, 255, 255]] as Rgb[]) {
      expect(oklabToRgb(rgbToOklab(color))).toEqual(color);
    }
  });
});

describe("extractPalette", () => {
  it("ranks tones by share and never exceeds the cap", () => {
    const palette = extractPalette(
      pixels([NAVY, 500], [YELLOW, 300], [RED, 150], [[0, 160, 80], 30], [[255, 255, 255], 20], [[120, 0, 160], 20], [[0, 200, 255], 20]),
      { maxColors: 5, minShare: 0 },
    );
    expect(palette.length).toBeLessThanOrEqual(5);
    expect(palette[0].hex).toBe("#141e50");
    expect(palette.map((c) => c.share)).toEqual([...palette.map((c) => c.share)].sort((a, b) => b - a));
  });

  it("drops tones under the minimum share", () => {
    const palette = extractPalette(pixels([NAVY, 980], [RED, 20]), { minShare: 0.03 });
    expect(palette.map((c) => c.hex)).toEqual(["#141e50"]);
  });

  it("merges near-identical shades into one tone instead of spending two slots", () => {
    const palette = extractPalette(pixels([NAVY, 400], [NAVY_SHADE, 400], [YELLOW, 200]), { minShare: 0 });
    expect(palette).toHaveLength(2);
    expect(palette[0].share).toBeCloseTo(0.8, 5);
  });

  it("is deterministic", () => {
    const input = pixels([NAVY, 300], [YELLOW, 200], [RED, 100]);
    expect(extractPalette(input)).toEqual(extractPalette(input));
  });

  it("keeps the dominant tone even when nothing clears the threshold", () => {
    const palette = extractPalette(pixels([NAVY, 1]), { minShare: 2 });
    expect(palette).toHaveLength(1);
  });
});

describe("liftLightness", () => {
  it("raises dark tones and leaves hue alone", () => {
    const lifted = rgbToOklab(hexToRgb(liftLightness("#141e50", 0.42)));
    const original = rgbToOklab(NAVY);
    expect(lifted[0]).toBeGreaterThanOrEqual(0.42);
    expect(Math.atan2(lifted[2], lifted[1])).toBeCloseTo(Math.atan2(original[2], original[1]), 1);
  });
});

/** Uniform grid of one color. */
function solid(color: Rgb, width: number, height: number): PixelGrid {
  return { width, height, pixels: Array.from({ length: width * height }, () => color) };
}

/** Left half `a`, right half `b`. */
function split(a: Rgb, b: Rgb, width: number, height: number): PixelGrid {
  const pixels: Rgb[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.push(x < width / 2 ? a : b);
  return { width, height, pixels };
}

describe("toAsciiFace", () => {
  const palette = extractPalette(pixels([NAVY, 600], [YELLOW, 400]), { minShare: 0 });

  it("draws every cell — the background is ASCII too", () => {
    const face = toAsciiFace(solid(NAVY, 4, 3), solid(NAVY, 16, 12), palette);
    expect(face.lines.join("")).not.toMatch(/ /);
    for (const char of face.lines.join("")) expect(GLYPH_RAMP).toContain(char);
  });

  it("turns a strong vertical contour into | glyphs", () => {
    const face = toAsciiFace(split(NAVY, YELLOW, 4, 4), split(NAVY, YELLOW, 16, 16), palette);
    expect(face.lines.every((line) => line.includes(EDGE_GLYPHS.vertical))).toBe(true);
  });

  it("colors cells with their nearest palette tone", () => {
    const face = toAsciiFace(split(NAVY, YELLOW, 4, 1), split(NAVY, YELLOW, 16, 4), palette);
    expect(face.colors[0]).toBe("0011");
  });

  it("flips density on light covers (ink on paper)", () => {
    const white: Rgb = [250, 250, 250];
    const pale = extractPalette(pixels([white, 600], [NAVY, 400]), { minShare: 0 });
    const cells: PixelGrid = { width: 4, height: 1, pixels: [white, white, white, NAVY] };
    const fine = solid(white, 16, 4); // flat gradient: no edge glyphs, only fill
    const face = toAsciiFace(cells, fine, pale, { paper: true });
    expect(face.paper).toBe(true);
    expect(GLYPH_RAMP.indexOf(face.lines[0][3])).toBeGreaterThan(GLYPH_RAMP.indexOf(face.lines[0][0]));
  });

  it("rejects a cell count that doesn't match the grid", () => {
    expect(() => toAsciiFace({ width: 2, height: 2, pixels: [NAVY] }, solid(NAVY, 8, 8), palette)).toThrow(/expected 4 cells/);
  });
});

describe("edgeGlyph", () => {
  it("draws the contour perpendicular to the gradient", () => {
    expect(edgeGlyph(1, 0)).toBe("|");
    expect(edgeGlyph(0, 1)).toBe("-");
    expect(edgeGlyph(1, 1)).toBe("/");
    expect(edgeGlyph(-1, 1)).toBe("\\");
  });
});

describe("spine", () => {
  it("picks an edition tone as ink when it is legible on the backing", () => {
    expect(pickSpineInk(extractPalette(pixels([NAVY, 700], [YELLOW, 300])))).toEqual({ hex: "#fac814", isFallback: false });
  });

  it("falls back to a neutral ink that reaches 4.5:1 on the backing", () => {
    const ink = pickSpineInk(extractPalette(pixels([NAVY, 1000])));
    expect(ink.isFallback).toBe(true);
    expect(contrastRatio(hexToRgb(ink.hex), hexToRgb(FACE_BACKING))).toBeGreaterThanOrEqual(4.5);
  });

  it("writes the title across the middle row in the ink color, on a calm band", () => {
    const face = toAsciiFace(solid(NAVY, 30, 6), solid(NAVY, 120, 24), extractPalette(pixels([NAVY, 10])));
    const spine = overlaySpineText(face, { title: "Ring", author: "Koji Suzuki" }, { hex: "#fac814", index: 5, isFallback: false });
    expect(spine.lines[2]).toContain("Ring  ·  Koji Suzuki");
    expect(spine.colors[2]).toContain("5555");
    expect(spine.lines[1]).toContain(GLYPH_RAMP[0].repeat(10));
  });

  it("keeps a landscape grid as long as the cover is tall", () => {
    expect(spineColumns(42)).toBe(70);
  });
});

describe("coverColumns", () => {
  it("keeps a 2:3 cover proportional on 0.6-wide cells", () => {
    expect(coverColumns(200, 300)).toBe(47);
  });
});

describe("findIsbnProblems", () => {
  it("flags shared and missing ISBNs", () => {
    const book = (id: string, isbn: string | null) => ({ id, isbn, title: "", author: "", file: "" });
    expect(findIsbnProblems([book("012", "9788592795672"), book("019", "9788592795672"), book("105", null)])).toEqual([
      { kind: "missing", ids: ["105"] },
      { kind: "duplicate", ids: ["012", "019"], isbn: "9788592795672" },
    ]);
  });
});
