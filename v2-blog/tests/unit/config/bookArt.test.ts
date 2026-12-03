import { describe, expect, it } from "vitest";

import { flatCoverCss, flatCoverHtml } from "../../../src/_config/bookArt.js";

describe("flatCoverHtml", () => {
  it("emits one element per color run, glyphs as data (generated content, not text)", () => {
    const html = flatCoverHtml({ lines: ["@@.", "./@"], colors: ["001", "110"] });
    expect(html).toBe(
      '<i class="c0" data-g="@@"></i><i class="c1" data-g="."></i>\n' +
        '<i class="c1" data-g="./"></i><i class="c0" data-g="@"></i>',
    );
  });

  it("escapes glyphs that are markup", () => {
    expect(flatCoverHtml({ lines: ['<"&>'], colors: ["0000"] })).toBe('<i class="c0" data-g="&lt;&quot;&amp;&gt;"></i>');
  });

  it("reads base-36 palette indexes", () => {
    expect(flatCoverHtml({ lines: ["#"], colors: ["g"] })).toBe('<i class="c16" data-g="#"></i>');
  });
});

describe("flatCoverCss", () => {
  it("maps each palette tone to its class", () => {
    expect(flatCoverCss(["#111111", "#abcdef"])).toBe(
      ".book-3d-flat .c0{color:#111111}.book-3d-flat .c1{color:#abcdef}",
    );
  });
});
