import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { flowerCss, flowerHtml } from "../../../src/_config/menuFlower.js";
import menuFlower from "../../../src/_data/menuFlower.js";

// Glyphs are generated content (CSS `content: attr(data-g)`), as in the /books
// covers: the flower is a picture made of characters, not text.

describe("flowerHtml", () => {
  it("turns a background row into one element with no colour class", () => {
    expect(flowerHtml({ lines: ["   "], colors: ["000"] })).toBe('<i data-g="   "></i>');
  });

  it("draws a . as ink: it is a shape glyph, not the background", () => {
    expect(flowerHtml({ lines: ["."], colors: ["2"] })).toBe('<i class="fl2" data-g="."></i>');
  });

  it("groups runs of one colour into one element, by class", () => {
    expect(flowerHtml({ lines: ["@@$<"], colors: ["0011"] })).toBe(
      '<i class="fl0" data-g="@@"></i><i class="fl1" data-g="$&lt;"></i>',
    );
  });

  it("folds background spaces into the run they follow, to keep the DOM small", () => {
    expect(flowerHtml({ lines: ["@  @"], colors: ["0110"] })).toBe('<i class="fl0" data-g="@  @"></i>');
    expect(flowerHtml({ lines: [" @  $"], colors: ["00011"] })).toBe(
      '<i data-g=" "></i><i class="fl0" data-g="@  "></i><i class="fl1" data-g="$"></i>',
    );
  });

  it("escapes characters that would break the attribute", () => {
    expect(flowerHtml({ lines: ['&<>"'], colors: ["0000"] })).toBe('<i class="fl0" data-g="&amp;&lt;&gt;&quot;"></i>');
  });

  it("joins rows with a line break and leaves no text outside the elements", () => {
    const html = flowerHtml({ lines: ["@", " "], colors: ["0", "0"] });
    expect(html).toBe('<i class="fl0" data-g="@"></i>\n<i data-g=" "></i>');
    expect(html.replace(/<i[^>]*><\/i>/g, "").trim()).toBe("");
  });
});

const art = JSON.parse(readFileSync("src/assets/menu-flower/art.json", "utf8")) as {
  cols: number;
  advance: number;
  palette: string[];
  frames: Record<string, unknown>;
};

/**
 * Reads a custom property's value from a CSS file.
 *
 * @param file - Path from the project root.
 * @param name - The property, with its leading dashes.
 * @returns Every value it is given in the file, in order.
 */
function tokens(file: string, name: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(new RegExp(`${name}:\\s*([^;]+);`, "g"))].map((m) => m[1].trim());
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("flower size", () => {
  it("was generated for the columns and glyph advance the CSS tokens lay out", () => {
    expect([art.cols, art.advance]).toEqual([
      Number(tokens("src/assets/styles/config-theme.css", "--flower-cols")[0]),
      Number(tokens("src/assets/styles/config-theme.css", "--flower-advance")[0]),
    ]);
  });
});

describe("flowerCss", () => {
  it("gives each tone its class: a plain fallback, then the tone clamped to the theme's lightness window", () => {
    expect(flowerCss(["#ba4f82", "#f2c35c"])).toBe(
      ".fl0{color:#ba4f82;color:oklch(from #ba4f82 clamp(var(--fl-l-min),l,var(--fl-l-max)) c h)}" +
        ".fl1{color:#b18400;color:oklch(from #f2c35c clamp(var(--fl-l-min),l,var(--fl-l-max)) c h)}",
    );
  });
});

describe("menuFlower data", () => {
  it("lists the art's frames in the JSON's order, each rendered, with one class per tone", () => {
    const data = menuFlower();
    expect(data.frames.map((frame) => frame.name)).toEqual(Object.keys(art.frames));
    for (const frame of data.frames) expect(frame.html).toMatch(/^<i[ >]/);
    expect(data.css.match(/\.fl\d+\{/g)).toHaveLength(art.palette.length);
  });
});

describe("flower fallback colours", () => {
  const css = flowerCss(art.palette);
  // Each theme's page background: global.css names a ramp step, term-palette.css holds its hex.
  const backgrounds = tokens("src/assets/styles/global.css", "--color-bg-default").map((value) => {
    const step = /var\((--color-[\w-]+)\)/.exec(value)?.[1] ?? "";
    return tokens("src/_includes/css/term-palette.css", step)[0];
  });

  it("reads both theme backgrounds", () => {
    expect(backgrounds).toHaveLength(2);
    for (const hex of backgrounds) expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  });

  art.palette.forEach((photo, index) => {
    it(`.fl${index} (${photo}) keeps 3:1 on both themes without relative colours`, () => {
      const fallback = new RegExp(`\\.fl${index}\\{color:(#[0-9a-f]{6});`, "i").exec(css)?.[1];
      expect(fallback).toBeDefined();
      for (const background of backgrounds) {
        expect(contrast(fallback!, background), `${fallback} on ${background}`).toBeGreaterThanOrEqual(3);
      }
    });
  });
});
