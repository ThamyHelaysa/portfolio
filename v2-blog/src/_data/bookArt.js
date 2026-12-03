import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { flatCoverCss, flatCoverHtml } from "../_config/bookArt.js";

// Book id → what books.njk needs to show its cover art (src/assets/books/<id>/,
// written by `npm run covers`):
//   url       art.json, fetched by <book-3d> only when it starts the 3D scene
//   flatHtml  the flat ASCII cover, server-rendered so it paints with the page
//             (it is the page's LCP element) and works without JS
//   css       its colors as classes, for a hashed inline <style>
//             (macros/head.njk inlineCss)
const BOOKS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets/books");

export default function bookArt() {
  if (!existsSync(BOOKS_DIR)) return {};
  const books = {};
  for (const id of readdirSync(BOOKS_DIR)) {
    const file = path.join(BOOKS_DIR, id, "art.json");
    if (!existsSync(file)) continue;
    const art = JSON.parse(readFileSync(file, "utf8"));
    books[id] = {
      url: `/assets/books/${id}/art.json`,
      flatHtml: flatCoverHtml(art.cover),
      css: flatCoverCss(art.detailPalette),
    };
  }
  return books;
}
