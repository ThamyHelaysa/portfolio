// The menu's flower: ASCII frames made by `npm run flower` (scripts/menu-flower.ts)
// with the same shape matching as the /books covers. Server-rendered, so the
// header needs no JS to draw it.

const QUIET = ".";
const escapeAttr = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Renders one frame for a `<pre>`. Like the flat covers (bookArt.js), each run
 * of one colour is an empty `<i>` whose glyphs are generated content
 * (`content: attr(data-g)`): the flower is a picture, not text, so it adds
 * nothing to the button's name. The quiet background becomes spaces, folded
 * into whatever run they follow (a space has no colour), so a frame stays a
 * few elements per row. Colours are classes: the CSP forbids style="".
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
      const flush = () => {
        if (!run) return;
        const cls = runKey === QUIET ? "" : ` class="fl${Number.parseInt(runKey, 36)}"`;
        html += `<i${cls} data-g="${escapeAttr(run)}"></i>`;
        run = "";
      };
      for (let col = 0; col < line.length; col++) {
        const glyph = line[col];
        if (glyph === QUIET) {
          if (runKey === null) runKey = QUIET;
          run += " ";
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
