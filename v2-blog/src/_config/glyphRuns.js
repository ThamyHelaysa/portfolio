// ASCII art as markup, shared by the /books flat covers (bookArt.js) and the
// header flower (menuFlower.js). Each run of one colour is an empty `<i>`
// whose glyphs are generated content (`::before { content: attr(data-g) }`),
// so the art is a picture made of characters, not text nodes. Colours are
// classes: the CSP forbids style="".

/** Escapes text for a double-quoted HTML attribute. */
const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * Renders art rows as one `<i class="{prefix}N" data-g="…">` per run of
 * same-coloured cells, N being the cell's base-36 palette index.
 *
 * @param {{lines: string[], colors: string[]}} art - Rows of glyphs, and per cell a palette index (base 36).
 * @param {string} prefix - Class prefix: "c" gives class="c3".
 * @param {string} [background] - A glyph with no colour: it joins whatever run it follows, so the art stays a few elements per row; a row-leading run of it gets no class.
 * @returns {string} The rows joined by line breaks.
 */
export function glyphRunsHtml(art, prefix, background) {
  return art.lines
    .map((line, row) => {
      let html = "";
      let run = "";
      let runKey = null;
      /** Writes the pending run as one element, then starts a new one. */
      const flush = () => {
        if (!run) return;
        const cls = runKey === background ? "" : ` class="${prefix}${Number.parseInt(runKey, 36)}"`;
        html += `<i${cls} data-g="${escapeHtml(run)}"></i>`;
        run = "";
      };
      for (let col = 0; col < line.length; col++) {
        const glyph = line[col];
        if (glyph === background) {
          if (runKey === null) runKey = background;
          run += glyph;
          continue;
        }
        const key = art.colors[row][col];
        if (key !== runKey) flush();
        runKey = key;
        run += glyph;
      }
      flush();
      return html;
    })
    .join("\n");
}
