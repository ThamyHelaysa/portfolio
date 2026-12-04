import { describe, expect, it } from "vitest";

import { inkFromLightness, INK_GAMMA, QUIET_GLYPH, SHAPE_GLYPHS } from "../../../src/_helpers/asciiShapes.ts";
import {
  CELL_ASPECT,
  gridFor,
  hexToLinear,
  linearToOklab,
  MAX_CELL_PX,
  MAX_PALETTE,
  MIN_CELL_PX,
  quietestTone,
  SCENE_ROWS,
  shaderTables,
} from "../../../src/_helpers/bookScene.ts";

describe("gridFor", () => {
  it("splits a roomy canvas into SCENE_ROWS rows of 0.602-wide cells", () => {
    const grid = gridFor(600, 800);
    expect(grid.rows).toBe(SCENE_ROWS);
    expect(grid.cellWidth / grid.cellHeight).toBeCloseTo(CELL_ASPECT, 1);
    expect(grid.cols * grid.cellWidth).toBeCloseTo(600, 5); // fills the canvas exactly
  });

  it("never draws cells smaller than a glyph can be read at", () => {
    const grid = gridFor(150, 200);
    expect(grid.cellHeight).toBeGreaterThanOrEqual(MIN_CELL_PX);
    expect(grid.rows).toBeLessThan(SCENE_ROWS);
  });

  it("caps cell size on very large canvases", () => {
    expect(gridFor(3000, 4000).cellHeight).toBeLessThanOrEqual(MAX_CELL_PX + 0.5);
  });
});

describe("color helpers", () => {
  it("agree with OKLab's anchors", () => {
    expect(linearToOklab(hexToLinear("#ffffff"))[0]).toBeCloseTo(1, 3);
    expect(linearToOklab(hexToLinear("#000000"))[0]).toBeCloseTo(0, 3);
  });
});

describe("shaderTables", () => {
  const art = { detailPalette: ["#ffeedd", "#887766"], detailPaletteRaw: ["#ffeedd", "#443322"] };

  it("feeds the shader the same glyph set as the covers pipeline", () => {
    const tables = shaderTables(art);
    expect(tables.chars).toBe(SHAPE_GLYPHS.map((g) => g.char).join(""));
    expect(tables.chars[tables.quietIndex]).toBe(QUIET_GLYPH);
    expect(tables.shapes).toHaveLength(SHAPE_GLYPHS.length * 3);
    expect(tables.shapes.slice(0, 3).flat()).toEqual(SHAPE_GLYPHS[0].shape);
  });

  it("matches on the raw tones and displays the lifted ones, padded to a fixed size", () => {
    const tables = shaderTables(art);
    expect(tables.paletteSize).toBe(2);
    expect(tables.paletteLab).toHaveLength(MAX_PALETTE);
    expect(tables.paletteDisplay).toHaveLength(MAX_PALETTE);
    expect(tables.paletteLab[1]).toEqual(linearToOklab(hexToLinear("#443322")));
    expect(tables.paletteDisplay[1]).toEqual([0x88 / 255, 0x77 / 255, 0x66 / 255]);
    expect(tables.paletteLab[MAX_PALETTE - 1]).toEqual(tables.paletteLab[1]);
  });

  it("rejects palettes that don't line up", () => {
    expect(() => shaderTables({ detailPalette: ["#fff"], detailPaletteRaw: [] })).toThrow(/differ in length/);
  });
});

describe("inkFromLightness", () => {
  const dark = { lo: 0.2, hi: 0.8, paper: false };

  it("stretches over the cover's levels and applies the gamma", () => {
    expect(inkFromLightness(0.2, dark)).toBe(0);
    expect(inkFromLightness(0.8, dark)).toBe(1);
    expect(inkFromLightness(0.5, dark)).toBeCloseTo(0.5 ** INK_GAMMA, 6);
  });

  it("flips on paper covers: dark is ink", () => {
    expect(inkFromLightness(0.2, { ...dark, paper: true })).toBe(1);
    expect(inkFromLightness(0.8, { ...dark, paper: true })).toBe(0);
  });
});

describe("quietestTone", () => {
  const palette = [
    { hex: "#f2e6d0", share: 0.6 },
    { hex: "#1a1a1a", share: 0.3 },
  ];

  it("picks the tone that draws the least ink, per polarity", () => {
    expect(quietestTone({ palette, cover: { levels: { lo: 0, hi: 1, paper: false } } } as never)).toBe("#1a1a1a");
    expect(quietestTone({ palette, cover: { levels: { lo: 0, hi: 1, paper: true } } } as never)).toBe("#f2e6d0");
  });
});
