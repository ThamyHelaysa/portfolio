import { describe, expect, it } from "vitest";
import {
  coverColumns,
  FACE_BACKING,
  matchGlyph,
  overlaySpineText,
  type PixelGrid,
  pickSpineInk,
  QUIET_GLYPH,
  SHAPE_GLYPHS,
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

/** Builds a grid from rows of characters: "#" = `ink`, anything else = `paper`. */
function drawn(rows: string[], ink: Rgb, paper: Rgb): PixelGrid {
  return {
    width: rows[0].length,
    height: rows.length,
    pixels: rows.flatMap((row) => [...row].map((c) => (c === "#" ? ink : paper))),
  };
}

const WHITE: Rgb = [250, 250, 250];
const WHITE_ROW: Rgb[] = [WHITE, WHITE, WHITE];

describe("glyph set", () => {
  it("leaves out letters, digits and glyphs that don't show at line-height 1", () => {
    const chars = SHAPE_GLYPHS.map((g) => g.char).join("");
    expect(chars).not.toMatch(/[A-Za-np-wyz0-9_]/);
    expect(chars).toContain("@");
    expect(chars).toContain("/");
  });

  it("matches shapes to the glyph that looks like them", () => {
    // a real stroke inks ~70% of a sub-cell, not 100%
    const t = 0.7;
    const column = [0, t, 0, 0, t, 0, 0, t, 0];
    const slash = [0, 0, t, 0, t, 0, t, 0, 0];
    const backslash = [t, 0, 0, 0, t, 0, 0, 0, t];
    // at 3×3, | ( ) [ ] ! are all "a vertical stroke"
    expect("|()[]!").toContain(matchGlyph(column));
    expect(matchGlyph(slash)).toBe("/");
    expect(matchGlyph(backslash)).toBe("\\");
    expect(["@", "#", "&", "%", "$"]).toContain(matchGlyph(new Array(9).fill(1)));
  });
});

describe("toAsciiFace", () => {
  const palette = extractPalette(pixels([WHITE, 700], [NAVY, 300]), { minShare: 0 });

  it("draws every cell; blank areas become the quiet glyph", () => {
    const face = toAsciiFace(solid(WHITE, 12, 6), 4, 2, palette);
    expect(face.lines).toEqual([QUIET_GLYPH.repeat(4), QUIET_GLYPH.repeat(4)]);
  });

  it("draws blank cells with the background glyph it is given", () => {
    expect(toAsciiFace(solid(WHITE, 3, 3), 1, 1, palette, { background: " " }).lines).toEqual([" "]);
  });

  it("draws a dark diagonal on a light cover as /", () => {
    const fine = drawn(["..#", ".#.", "#.."], NAVY, WHITE);
    const face = toAsciiFace(
      { width: 6, height: 3, pixels: [...fine.pixels.slice(0, 3), ...WHITE_ROW, ...fine.pixels.slice(3, 6), ...WHITE_ROW, ...fine.pixels.slice(6), ...WHITE_ROW] },
      2,
      1,
      palette,
      { paper: true },
    );
    expect(face.lines[0][0]).toBe("/");
    expect(face.lines[0][1]).toBe(QUIET_GLYPH);
  });

  it("colors a cell by its ink, not by the paper around it", () => {
    const fine = drawn(["..#", ".#.", "#.."], NAVY, WHITE);
    const face = toAsciiFace(fine, 1, 1, palette, { paper: true });
    expect(palette[Number(face.colors[0])].hex).toBe("#141e50");
  });

  it("detects light covers and flips polarity", () => {
    expect(toAsciiFace(solid(WHITE, 3, 3), 1, 1, palette).levels.paper).toBe(true);
    expect(toAsciiFace(solid(NAVY, 3, 3), 1, 1, palette).levels.paper).toBe(false);
  });

  it("rejects a grid that isn't 3× the cell count", () => {
    expect(() => toAsciiFace(solid(NAVY, 4, 4), 2, 2, palette)).toThrow(/expected a 6×6 grid/);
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
    const face = toAsciiFace(solid(NAVY, 90, 18), 30, 6, extractPalette(pixels([NAVY, 10])));
    const spine = overlaySpineText(face, { title: "Ring", author: "Koji Suzuki" }, { hex: "#fac814", index: 5, isFallback: false });
    expect(spine.lines[2]).toContain("Ring  ·  Koji Suzuki");
    expect(spine.colors[2]).toContain("5555");
    expect(spine.lines[1]).toContain(QUIET_GLYPH.repeat(10));
  });

  it("keeps a landscape grid as long as the cover is tall", () => {
    expect(spineColumns(56)).toBe(93);
  });
});

describe("coverColumns", () => {
  it("keeps a 2:3 cover proportional on 0.6-wide cells", () => {
    expect(coverColumns(200, 300)).toBe(62);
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
