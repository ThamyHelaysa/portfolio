import { describe, expect, it } from "vitest";

import { flowerHtml } from "../../../src/_config/menuFlower.js";

// Glyphs are generated content (CSS `content: attr(data-g)`), as in the /books
// covers: the flower is a picture made of characters, not text.

describe("flowerHtml", () => {
  it("turns a quiet row into spaces, with no colour class", () => {
    expect(flowerHtml({ lines: ["..."], colors: ["000"] })).toBe('<i data-g="   "></i>');
  });

  it("groups runs of one colour into one element, by class", () => {
    expect(flowerHtml({ lines: ["@@$<"], colors: ["0011"] })).toBe(
      '<i class="fl0" data-g="@@"></i><i class="fl1" data-g="$&lt;"></i>',
    );
  });

  it("folds background spaces into the run they follow, to keep the DOM small", () => {
    expect(flowerHtml({ lines: ["@..@"], colors: ["0110"] })).toBe('<i class="fl0" data-g="@  @"></i>');
    expect(flowerHtml({ lines: [".@..$"], colors: ["00011"] })).toBe(
      '<i data-g=" "></i><i class="fl0" data-g="@  "></i><i class="fl1" data-g="$"></i>',
    );
  });

  it("escapes characters that would break the attribute", () => {
    expect(flowerHtml({ lines: ['&<>"'], colors: ["0000"] })).toBe('<i class="fl0" data-g="&amp;&lt;&gt;&quot;"></i>');
  });

  it("joins rows with a line break and leaves no text outside the elements", () => {
    const html = flowerHtml({ lines: ["@", "."], colors: ["0", "0"] });
    expect(html).toBe('<i class="fl0" data-g="@"></i>\n<i data-g=" "></i>');
    expect(html.replace(/<i[^>]*><\/i>/g, "").trim()).toBe("");
  });
});

describe("flower colours", () => {
  it("has one CSS class per tone of the generated art, in the same order", async () => {
    const { readFileSync } = await import("node:fs");
    const art = JSON.parse(readFileSync("src/_data/menuFlower.json", "utf8")) as { palette: string[] };
    const css = readFileSync("src/_includes/css/header.css", "utf8");

    art.palette.forEach((hex, index) => {
      expect(css).toMatch(new RegExp(`\\.fl${index}\\s*{[^}]*${hex}`, "i"));
    });
    expect(css).not.toMatch(new RegExp(`\\.fl${art.palette.length}\\b`));
  });
});
