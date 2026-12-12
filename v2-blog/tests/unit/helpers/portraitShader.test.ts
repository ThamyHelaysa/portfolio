import { describe, expect, it } from "vitest";

import art from "../../../src/assets/portrait/art.json" with { type: "json" };
import { portraitCellPass } from "../../../src/_helpers/portraitShader.ts";

describe("portraitCellPass", () => {
  /** Protects the order shared by the shape uniforms, glyph indices and palette. */
  it("uses matching GLSL dimensions and the portrait's unlifted palette", () => {
    const { fragment, tables } = portraitCellPass(art.palette);
    expect(fragment).toContain(`#define GLYPHS ${tables.chars.length}\n`);
    expect(fragment).toContain(`#define QUIET_INDEX ${tables.chars.indexOf(".")}\n`);
    expect(fragment).toContain(`#define PALETTE ${tables.paletteDisplay.length}\n`);
    expect(tables.shapes).toHaveLength(tables.chars.length * 3);
    expect(tables.paletteSize).toBe(7);
    expect(tables.paletteDisplay[0]).toEqual([189 / 255, 150 / 255, 126 / 255]);
    expect(tables.paletteDisplay[4]).toEqual([216 / 255, 177 / 255, 149 / 255]);
    expect(tables.paletteLab[0][0]).toBeCloseTo(0.704, 2);
  });
});
