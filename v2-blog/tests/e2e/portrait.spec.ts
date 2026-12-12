import { chromium, expect, test, type Page } from "@playwright/test";

test.use({ javaScriptEnabled: false });

for (const width of [1440, 390]) {
  test(`shows the portrait without JavaScript at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const portrait = page.getByRole("img", { name: "Portrait of Thamires Helaysa, drawn in ASCII characters" });
    await expect(portrait).toBeVisible();
    await expect(portrait).toMatchAriaSnapshot('- img "Portrait of Thamires Helaysa, drawn in ASCII characters"');
    await expect(portrait.locator("pre")).toHaveAttribute("aria-hidden", "true");
    await expect(portrait.locator("[style]")).toHaveCount(0);

    const ovalWidth = Math.min(260, width * 0.62);
    const box = (await portrait.boundingBox())!;
    expect(box.width).toBeCloseTo(ovalWidth, 0);
    expect(box.height).toBeCloseTo(ovalWidth * 418 / 260, 0);
    const fontSize = await portrait.locator("pre").evaluate((pre) => parseFloat(getComputedStyle(pre).fontSize));
    expect(fontSize).toBeCloseTo(ovalWidth * 0.9077 / (72 * 0.602), 2);
    expect(await page.locator("html").evaluate((html) => html.scrollWidth)).toBe(width);
  });
}

test.describe("portrait in colour", () => {
  test.use({
    javaScriptEnabled: true,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
  });

  test("draws the same portrait at capped resolution on touch", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const moduleReady = Promise.withResolvers<void>();
    /** Holds the module so the gray portrait can be measured before the swap. */
    await page.route("**/portrait-canvas.js", async (route) => {
      await moduleReady.promise;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });
    const portrait = page.getByRole("img", { name: "Portrait of Thamires Helaysa, drawn in ASCII characters" });
    const pre = portrait.locator("pre");
    const canvas = portrait.locator("canvas");
    await expect(pre).toHaveCSS("font-family", /Portrait DejaVu Sans Mono/);
    /** Waits for the portrait face before measuring the gray artwork. */
    await pre.evaluate(async (element) => {
      const { fontSize, fontFamily } = getComputedStyle(element);
      await document.fonts.load(`${fontSize} ${fontFamily}`, "@");
    });
    await expect(pre).toHaveCSS("opacity", "1");
    const grayBox = await pre.boundingBox();
    moduleReady.resolve();

    await expect(canvas).toHaveCSS("opacity", "1");
    await expect(canvas).toHaveCSS("transition-duration", "0s");
    await expect(canvas).toHaveAttribute("aria-hidden", "true");
    await expect(pre).toHaveCSS("opacity", "0");
    expect(await pre.boundingBox()).toEqual(grayBox);
    expect(await canvas.boundingBox()).toEqual(grayBox);
    /** Reads the actual backing resolution and checks for a painted warm tone. */
    const painted = await canvas.evaluate((layer: HTMLCanvasElement) => {
      const { width, height } = layer;
      const { data } = layer.getContext("2d")!.getImageData(0, 0, width, height);
      /** Finds a pixel whose red channel exceeds its blue channel. */
      const hasColour = data.some((red, i) => i % 4 === 0 && data[i + 3] > 0 && red > data[i + 2]);
      return { width, expectedWidth: Math.round(layer.getBoundingClientRect().width * 2), hasColour };
    });
    expect(painted.width).toBe(painted.expectedWidth);
    expect(painted.hasColour).toBe(true);
  });

  for (const [failure, request] of [
    ["font", "**/dejavu-mono-ascii.woff2"],
    ["module", "**/portrait-canvas.js"],
  ]) {
    test(`keeps the gray portrait when the ${failure} fails`, async ({ page }) => {
      /** Simulates a failed request for the portrait's dependency. */
      await page.route(request, (route) => route.abort());
      await page.goto("/");
      /** Settles the font request before checking the fallback. */
      await page.evaluate(async () => { await document.fonts.ready; });
      const portrait = page.getByRole("img", { name: "Portrait of Thamires Helaysa, drawn in ASCII characters" });
      await expect(portrait.locator("pre")).toHaveCSS("opacity", "1");
      await expect(portrait.locator("canvas")).toHaveCSS("opacity", "0");
    });
  }
});

/** Records any fetch of the lazy effect or its source pixels. */
function portraitEffectRequests(page: Page): string[] {
  const requests: string[] = [];
  /** Records the request even if the browser hasn't loaded the resource yet. */
  page.on("request", (request) => {
    if (/\/(?:portrait-light\.js|portrait\/sub\.png)$/.test(request.url())) requests.push(request.url());
  });
  return requests;
}

/** Lets the browser deliver hover work and verifies the static layer stayed visible. */
async function expectStaticPortrait(page: Page, requests: string[]): Promise<void> {
  /** Gives queued imports and a possible first animation frame time to run. */
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const portrait = page.locator(".frontispiece");
  await expect(portrait.locator("canvas")).toHaveCount(1);
  await expect(portrait.locator("canvas")).toHaveCSS("opacity", "1");
  expect(requests).toEqual([]);
}

test.describe("portrait hover fallbacks", () => {
  test.use({ javaScriptEnabled: true });

  /** Reduced motion must keep the colour canvas even over a fine pointer. */
  test("keeps the portrait static with reduced motion", async ({ page }) => {
    const requests = portraitEffectRequests(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.locator(".frontispiece").hover();
    await expectStaticPortrait(page, requests);
  });

  /** A missing WebGL2 context never needs the effect's code or photo. */
  test("keeps the portrait static without WebGL2", async ({ page }) => {
    const requests = portraitEffectRequests(page);
    /** Makes WebGL2 unavailable while preserving the static canvas's 2D context. */
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      /** Blocks GPU contexts only. */
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type, options) {
        return type === "webgl2" ? null : Reflect.apply(getContext, this, [type, options]);
      } as typeof getContext;
    });
    await page.goto("/");
    await page.locator(".frontispiece").hover();
    await expectStaticPortrait(page, requests);
  });

  test.describe("touch", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    /** Tapping the oval must leave the static art in place. */
    test("keeps the portrait static on touch", async ({ page }) => {
      const requests = portraitEffectRequests(page);
      await page.goto("/");
      await page.locator(".frontispiece").tap();
      await expectStaticPortrait(page, requests);
    });
  });

  /** A working software WebGL2 context is still ineligible for continuous rendering. */
  test("keeps the portrait static on SwiftShader", async ({ baseURL }) => {
    const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
    try {
      const page = await browser.newPage({ baseURL });
      const requests = portraitEffectRequests(page);
      await page.goto("/");
      /** Confirms the browser was actually launched with software WebGL2. */
      const renderer = await page.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl2");
        const info = gl?.getExtension("WEBGL_debug_renderer_info");
        return info && gl?.getParameter(info.UNMASKED_RENDERER_WEBGL);
      });
      expect(renderer).toMatch(/swiftshader/i);
      await page.locator(".frontispiece").hover();
      await expectStaticPortrait(page, requests);
    } finally {
      await browser.close();
    }
  });
});
