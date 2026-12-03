// Pure helpers for book pages' cover art (used by src/_data/bookArt.js).
// Kept out of the data file: Eleventy would expose named exports as data.

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * The flat ASCII cover as markup: one `<i class="cN" data-g="…">` per run of
 * same-colored cells, its glyphs drawn by CSS (`::before { content: attr(data-g) }`).
 * The art is a picture made of characters, not text: as generated content it
 * stays out of the accessibility tree and contrast checks (the frame's
 * role="img" + aria-label is its accessible name), exactly like the canvas.
 */
export function flatCoverHtml(cover) {
  return cover.lines
    .map((line, row) => {
      let html = "";
      let start = 0;
      for (let col = 1; col <= line.length; col++) {
        if (col === line.length || cover.colors[row][col] !== cover.colors[row][start]) {
          const index = Number.parseInt(cover.colors[row][start], 36);
          html += `<i class="c${index}" data-g="${escapeHtml(line.slice(start, col))}"></i>`;
          start = col;
        }
      }
      return html;
    })
    .join("\n");
}

/** The cover's colors as classes (the CSP forbids style="" attributes). */
export function flatCoverCss(palette) {
  return palette.map((hex, index) => `.book-3d-flat .c${index}{color:${hex}}`).join("");
}
