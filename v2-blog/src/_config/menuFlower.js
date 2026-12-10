// The menu's flower: ASCII frames made by `npm run flower` (scripts/menu-flower.ts)
// with the same shape matching as the /books covers. Server-rendered, so the
// header needs no JS to draw it.

/** Background cells in the generated frames. A space, not QUIET_GLYPH ("."), which is also an ink glyph. */
const BACKGROUND = " ";

/** Escapes text for a double-quoted HTML attribute. */
const escapeAttr = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Renders one frame for a `<pre>`. Like the flat covers (bookArt.js), each run
 * of one colour is an empty `<i>` whose glyphs are generated content
 * (`content: attr(data-g)`), so the glyphs aren't text nodes. What keeps them
 * out of the button's accessible name is the button's aria-label and
 * aria-hidden on <menu-flower> (macros/header-card.njk): browsers do count
 * ::before content when they name an element from its content. Background
 * cells are folded into whatever run they follow (a space has no colour), so
 * a frame stays a few elements per row. Colours are classes: the CSP forbids
 * style="".
 *
 * @param {{lines: string[], colors: string[]}} frame - Rows of glyphs, and per cell a palette index (base 36).
 * @returns {string} The frame's rows joined by line breaks.
 */
export function flowerHtml(frame) {
  return frame.lines
    .map((line, row) => {
      let html = "";
      let run = "";
      let runKey = null;
      /** Writes the pending run as one element, then starts a new one. */
      const flush = () => {
        if (!run) return;
        const cls = runKey === BACKGROUND ? "" : ` class="fl${Number.parseInt(runKey, 36)}"`;
        html += `<i${cls} data-g="${escapeAttr(run)}"></i>`;
        run = "";
      };
      for (let col = 0; col < line.length; col++) {
        const glyph = line[col];
        if (glyph === BACKGROUND) {
          if (runKey === null) runKey = BACKGROUND;
          run += BACKGROUND;
          continue;
        }
        const key = frame.colors[row][col];
        if (key !== runKey) flush();
        runKey = key;
        run += glyph;
      }
      flush();
      return html;
    })
    .join("\n");
}
