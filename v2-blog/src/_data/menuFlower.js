import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { flowerCss, flowerHtml } from "../_config/menuFlower.js";

// The header flower, built once per build from src/assets/menu-flower/art.json
// (written by `npm run flower`; not copied to dist):
//   frames  [{ name, html }] in the order they play when the contents open,
//           each a <pre>'s markup (macros/header-card.njk)
//   css     the tones as classes, for a hashed inline <style> (base.njk inlineCss)
const ART = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets/menu-flower/art.json");

export default function menuFlower() {
  const art = JSON.parse(readFileSync(ART, "utf8"));
  return {
    frames: Object.entries(art.frames).map(([name, frame]) => ({ name, html: flowerHtml(frame) })),
    css: flowerCss(art.palette),
  };
}
