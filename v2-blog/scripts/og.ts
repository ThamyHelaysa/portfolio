import { access, mkdir } from "node:fs/promises";
import Eleventy from "@11ty/eleventy";
import { chromium } from "@playwright/test";

const DREAMER_FONT = "fonts/dreamer-culture-regular.woff2";
const PORTRAIT_MODULE = "/components/portrait-canvas.js";
const ORIGIN = "http://127.0.0.1";
const OUTPUT_DIR = "src/assets/og";
const VIEWPORT = { width: 1200, height: 630 };

/** Renders the private Eleventy template with the site's fonts and resting portrait. */
async function main(): Promise<void> {
  try {
    await access(DREAMER_FONT);
  } catch {
    console.error(`Missing licensed Dreamer Culture font. Place it at ${DREAMER_FONT} before running npm run og.`);
    process.exitCode = 1;
    return;
  }

  const eleventy = new Eleventy({ configPath: "eleventy.config.ts", quietMode: true });
  const templates: { inputPath: string; url: string | false; content?: string }[] = await eleventy.toJSON();
  // A template with permalink: false is available by input path only.
  const html = templates.find(({ inputPath }) => inputPath === "./src/og-preview.njk")?.content;
  const portrait = templates.find(({ url }) => url === PORTRAIT_MODULE)?.content;
  if (!html || !portrait) throw new Error("Eleventy did not render the link-preview template and portrait module.");

  const assets: Record<string, string> = {
    "/assets/css/global.css": "dist/assets/css/global.css",
    "/assets/fonts/licensed/dreamer-culture-regular.woff2": DREAMER_FONT,
    "/assets/fonts/eb-garamond/eb-garamond-italic.woff2": "src/assets/fonts/eb-garamond/eb-garamond-italic.woff2",
    "/assets/fonts/dejavu-sans-mono/dejavu-mono-ascii.woff2": "src/assets/fonts/dejavu-sans-mono/dejavu-mono-ascii.woff2",
  };

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
      colorScheme: "dark",
      reducedMotion: "reduce",
    });
    /** Supplies only the local capture page and the assets it uses. */
    await page.route(`${ORIGIN}/**`, async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      if (pathname === PORTRAIT_MODULE) return route.fulfill({ contentType: "text/javascript", body: portrait });
      const asset = assets[pathname];
      if (asset) return route.fulfill({ path: asset });
      return route.abort();
    });

    await page.goto(ORIGIN);
    /** Requires both named webfonts to load before Chromium can take the screenshot. */
    await page.evaluate(async () => {
      const name = await document.fonts.load('1em "Dreamer Culture"');
      const tagline = await document.fonts.load('italic 1em "EB Garamond"');
      if (!name.length || !tagline.length) throw new Error("Could not load the link-preview fonts.");
    });
    await page.locator(".frontispiece.is-coloured").waitFor();
    await mkdir(OUTPUT_DIR, { recursive: true });
    const output = `${OUTPUT_DIR}/default.png`;
    await page.screenshot({ path: output });
    console.log(`Wrote ${output} (${VIEWPORT.width}×${VIEWPORT.height})`);
  } finally {
    await browser.close();
  }
}

await main();
