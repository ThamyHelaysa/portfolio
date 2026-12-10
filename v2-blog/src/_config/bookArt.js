// Pure helpers for book pages' cover art (used by src/_data/bookArt.js).
// Kept out of the data file: Eleventy would expose named exports as data.

import { glyphRunsHtml } from "./glyphRuns.js";

/**
 * The flat ASCII cover as markup (glyphRuns.js): one `<i class="cN">` per run
 * of same-coloured cells. The art stays out of the accessibility tree and
 * contrast checks (the frame's role="img" + aria-label is its accessible
 * name), exactly like the canvas.
 */
export const flatCoverHtml = (cover) => glyphRunsHtml(cover, "c");

/** The cover's colors as classes (the CSP forbids style="" attributes). */
export function flatCoverCss(palette) {
  return palette.map((hex, index) => `.book-3d-flat .c${index}{color:${hex}}`).join("");
}
