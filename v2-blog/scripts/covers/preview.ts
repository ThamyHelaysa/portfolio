/**
 * Local review sheet for generated book art (not shipped with the site).
 * Shows the original, both palettes, the faces flat on a dark backing and on
 * each site theme, and a CSS-3D mock of the book (what /books will do).
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FACE_BACKING } from "./ascii.ts";
import type { BookArt } from "./build.ts";

const BACKINGS = [
  { name: "backing escuro", background: FACE_BACKING },
  { name: "tema pinky", background: "oklch(97.1% 0.014 343.198)" },
  { name: "tema dark", background: "oklch(21% 0.034 264.665)" },
];

/** The repo's DejaVu Sans Mono, so the preview measures like the glyph masks. */
const FONT_URL = pathToFileURL(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/assets/fonts/dejavu-sans-mono/ttf/DejaVuSansMono.ttf"),
).href;

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}

/** Colored runs of one face. */
function faceHtml(face: { lines: string[]; colors: string[] }, palette: string[], className: string): string {
  const rows = face.lines.map((line, row) => {
    let html = "";
    let run = "";
    let runColor = "";
    const flush = () => {
      if (run) html += `<span style="color:${runColor}">${escapeHtml(run)}</span>`;
      run = "";
    };
    [...line].forEach((char, col) => {
      const color = palette[DIGITS.indexOf(face.colors[row][col])];
      if (color !== runColor) {
        flush();
        runColor = color;
      }
      run += char;
    });
    flush();
    return html;
  });
  return `<pre class="${className}">${rows.join("\n")}</pre>`;
}

function bookFlat(art: BookArt): string {
  return `<div class="flat">
    <div class="spine-wrap">${faceHtml(art.spine, art.detailPalette, "face spine")}</div>
    ${faceHtml(art.cover, art.detailPalette, "face")}
  </div>`;
}

function book3d(art: BookArt): string {
  return `<div class="stage"><div class="book">
    <div class="b-spine">${faceHtml(art.spine, art.detailPalette, "face spine")}</div>
    <div class="b-front">${faceHtml(art.cover, art.detailPalette, "face")}</div>
  </div></div>`;
}

export function renderPreview(entries: { art: BookArt; originalPath: string }[]): string {
  const sections = entries.map(({ art, originalPath }) => {
    const identity = art.palette
      .map((c) => `<li><span class="sw" style="background:${c.hex}"></span>${c.hex} · ${(c.share * 100).toFixed(1)}%</li>`)
      .join("");
    const detail = art.detailPalette.map((hex) => `<span class="chip" style="background:${hex}" title="${hex}"></span>`).join("");
    const flats = BACKINGS.map(
      (b) => `<figure style="background:${b.background}"><figcaption>${b.name}</figcaption>${bookFlat(art)}</figure>`,
    ).join("");
    return `<section>
      <h2>[${escapeHtml(art.id)}] ${escapeHtml(art.title)} <small>${escapeHtml(art.author)}</small></h2>
      <div class="row">
        <img src="${pathToFileURL(originalPath).href}" alt="">
        <div>
          <p class="label">identidade (≤5)</p><ul class="palette">${identity}</ul>
          <p class="label">detalhe (${art.detailPalette.length})</p><div class="chips">${detail}</div>
          <p class="label">tinta da lombada: ${art.spine.ink}${art.spine.inkIsFallback ? " (fallback neutro)" : ""}</p>
        </div>
        <figure style="background:${FACE_BACKING}"><figcaption>css 3d</figcaption>${book3d(art)}</figure>
      </div>
      <div class="row">${flats}</div>
    </section>`;
  });

  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>covers preview</title>
<style>
  body { font: 14px/1.4 system-ui, sans-serif; margin: 24px; background: #fafafa; color: #222; }
  section { margin-bottom: 48px; }
  h2 small { font-weight: normal; color: #777; }
  .row { display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 16px; }
  img { height: 420px; border: 1px solid #ddd; }
  .label { font: 12px monospace; color: #666; margin: 0 0 6px; }
  .palette { list-style: none; padding: 0; margin: 0 0 14px; font-family: monospace; }
  .sw { display: inline-block; width: 22px; height: 22px; margin-right: 8px; vertical-align: middle; border: 1px solid #0002; }
  .chips { display: grid; grid-template-columns: repeat(8, 18px); gap: 3px; margin-bottom: 14px; }
  .chip { width: 18px; height: 18px; border: 1px solid #0002; }
  figure { margin: 0; padding: 16px; border-radius: 8px; }
  figcaption { font: 12px monospace; color: #888; margin-bottom: 8px; }
  @font-face { font-family: "Face"; src: url("${FONT_URL}"); }
  .face { font: 7.5px/7.5px "Face", "DejaVu Sans Mono", ui-monospace, monospace; margin: 0; letter-spacing: 0; }
  .flat { display: flex; gap: 0; }
  .spine-wrap { position: relative; width: 60px; height: 420px; overflow: hidden; }
  .spine { position: absolute; top: 0; left: 0; transform-origin: top left; transform: translateX(60px) rotate(90deg); }
  .stage { perspective: 1400px; padding: 10px 40px; }
  .book { position: relative; transform-style: preserve-3d; transform: rotateY(32deg); width: max-content; }
  .b-front { position: relative; }
  /* The spine hinges on the cover's left edge and folds *backwards*, its
     outer face looking left: sits just left of the cover, rotates -90° about
     its own right edge (rotating about its left edge would push it toward the
     viewer and turn the cover into the back of the book). */
  .b-spine { position: absolute; top: 0; left: -60px; width: 60px; height: 420px; overflow: hidden;
    transform-origin: right center; transform: rotateY(-90deg); backface-visibility: hidden; }
  .b-front { backface-visibility: hidden; }
</style>
${sections.join("\n")}
</html>`;
}
