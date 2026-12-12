import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { maskPortrait, portraitCrop, portraitGrid } from "../../../scripts/portraitGeometry.ts";

describe("portrait geometry", () => {
  it("crops the upright photo by its fractional offsets and the oval aspect ratio", () => {
    expect(portraitCrop(2316, 3088)).toEqual({ left: 625, top: 309, width: 1345, height: 2162 });
    expect(portraitCrop(1200, 1600)).toEqual({ left: 324, top: 160, width: 697, height: 1120 });
  });

  it("derives the row count and the fine grid from the crop and glyph advance", () => {
    expect(portraitGrid(1345, 2162)).toEqual({ cols: 72, rows: 70, width: 216, height: 210 });
    expect(portraitGrid(100, 100)).toEqual({ cols: 72, rows: 43, width: 216, height: 129 });
  });

  it("blanks cells by their centres, including on a rectangular grid", () => {
    expect(maskPortrait(["++++++", "++++++", "++++++", "++++++"], 6, 4)).toEqual([
      " ++++ ",
      "++++++",
      "++++++",
      " ++++ ",
    ]);
  });

  it("sizes the text so 72 glyph advances fill 90.77% of the oval", () => {
    const css = readFileSync("src/assets/styles/config-theme.css", "utf8");
    const global = readFileSync("src/assets/styles/global.css", "utf8");
    /** Reads the numerical part of a portrait token. */
    const token = (name: string) => Number.parseFloat(css.match(new RegExp(`--portrait-${name}: ([^;]+)`))![1]);
    const { cols } = portraitGrid(1345, 2162);
    expect([token("max-width"), token("max-height"), token("cols"), token("advance")]).toEqual([260, 418, cols, 0.602]);
    expect(global).toContain("font-size: calc(var(--portrait-width) * var(--portrait-art-scale) / (var(--portrait-cols) * var(--portrait-advance)));");
    expect(token("max-width") * token("art-scale") / (cols * token("advance"))).toBeCloseTo(5.445, 3);
  });
});
