// Pure helpers for the menu's flower (used by src/_data/menuFlower.js): ASCII
// frames made by `npm run flower` (scripts/menu-flower.ts) with the same shape
// matching as the /books covers. Server-rendered, so the header needs no JS to
// draw it. Kept out of the data file: Eleventy would expose named exports as data.

import { hexToRgb, oklabToRgb, rgbToHex, rgbToOklab } from "../../scripts/covers/palette.ts";
import { glyphRunsHtml } from "./glyphRuns.js";

/** Background cells in the generated frames. A space, not QUIET_GLYPH ("."), which is also an ink glyph. */
const BACKGROUND = " ";

/**
 * OKLCH lightness window for colours without relative-colour support: inside
 * both themes' --fl-l-min / --fl-l-max (global.css), so one fallback keeps 3:1
 * on pinky and on dark (tests/unit/config/menuFlower.test.ts checks).
 */
const FALLBACK_LIGHTNESS = [0.55, 0.64];

/**
 * Renders one frame for a `<pre>` (glyphRuns.js). What keeps the glyphs out of
 * the button's accessible name is the button's aria-label and aria-hidden on
 * <menu-flower> (macros/menu-flower.njk): browsers do count ::before content
 * when they name an element from its content. Background cells have no colour.
 *
 * @param {{lines: string[], colors: string[]}} frame - Rows of glyphs, and per cell a palette index (base 36).
 * @returns {string} The frame's rows joined by line breaks.
 */
export const flowerHtml = (frame) => glyphRunsHtml(frame, "fl", BACKGROUND);

/**
 * The orchid's tones as `.flN` classes. Hue and chroma stay as in the photo;
 * only lightness is held inside the theme's --fl-l-min / --fl-l-max, so every
 * tone keeps 3:1 against the background. Browsers without relative colours get
 * the first `color`: the tone with its lightness clamped into FALLBACK_LIGHTNESS.
 *
 * @param {string[]} palette - The generated art's tones, `#rrggbb`, in palette-index order.
 * @returns {string} The rules, for a hashed inline <style>.
 */
export function flowerCss(palette) {
  const [min, max] = FALLBACK_LIGHTNESS;
  return palette
    .map((hex, index) => {
      const [l, a, b] = rgbToOklab(hexToRgb(hex));
      const fallback = rgbToHex(oklabToRgb([Math.min(Math.max(l, min), max), a, b]));
      return `.fl${index}{color:${fallback};color:oklch(from ${hex} clamp(var(--fl-l-min),l,var(--fl-l-max)) c h)}`;
    })
    .join("");
}
