import { chromium, expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

test.use({ javaScriptEnabled: false });

const SWIFTSHADER_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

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

test.describe("portrait row spacing", () => {
  test.use({ javaScriptEnabled: true, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

  /** Measures row spacing with repeated glyphs so shape differences can't skew it. */
  test("keeps the resting glyphs evenly spaced at 1×", async ({ page }) => {
    const ready = Promise.withResolvers<void>();
    /** Holds the renderer until the repeated glyphs are in place. */
    await page.route("**/portrait-canvas.js", async (route) => {
      await ready.promise;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });
    const portrait = page.locator(".frontispiece");
    /** Replaces the art with one glyph so each row has the same vertical profile. */
    const rows = await portrait.locator("pre").evaluate((pre) => {
      const lines = pre.textContent!.split("\n");
      /** Keeps each row's original columns and line breaks. */
      pre.textContent = lines.map((line) => "@".repeat(line.length)).join("\n");
      return lines.length;
    });
    ready.resolve();
    const canvas = portrait.locator("canvas:not(.portrait-light)");
    await expect(canvas).toHaveCSS("opacity", "1");

    /** Compares the centre of the painted ink in each row with the ideal pitch. */
    const spacingError = await canvas.evaluate((layer: HTMLCanvasElement, rowCount) => {
      const { width, height } = layer;
      const { data } = layer.getContext("2d")!.getImageData(0, 0, width, height);
      const pitch = height / rowCount;
      let previous = 0, squaredError = 0;
      for (let row = 0; row < rowCount; row++) {
        let ink = 0, weighted = 0;
        for (let y = Math.round(row * pitch); y < Math.round((row + 1) * pitch); y++) {
          for (let x = 0; x < width; x++) {
            const alpha = data[(y * width + x) * 4 + 3];
            ink += alpha;
            weighted += y * alpha;
          }
        }
        const centre = weighted / ink;
        if (row) squaredError += (centre - previous - pitch) ** 2;
        previous = centre;
      }
      return Math.sqrt(squaredError / (rowCount - 1));
    }, rows);
    expect(spacingError).toBeLessThan(0.2);
  });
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
    const browser = await chromium.launch({ args: SWIFTSHADER_ARGS });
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

const warmPortraitTest = test.extend({
  /** Exercises the GPU passes on runners without a hardware renderer. */
  async page({ baseURL }, use) {
    const browser = await chromium.launch({ args: SWIFTSHADER_ARGS });
    const page = await browser.newPage({ baseURL, javaScriptEnabled: true });
    try {
      /** Allows CI to exercise the real passes and inspect the hidden warm-up frame. */
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        const getExtension = WebGL2RenderingContext.prototype.getExtension;
        /** Enables a readable software context for this fixture. */
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type, options) {
          const settings = type === "webgl2" ? { ...options, failIfMajorPerformanceCaveat: false, preserveDrawingBuffer: true } : options;
          return Reflect.apply(getContext, this, [type, settings]);
        } as typeof getContext;
        /** Allows the software browser through the eligibility probe. */
        WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
          return name === "WEBGL_debug_renderer_info" ? null : Reflect.apply(getExtension, this, [name]);
        } as typeof getExtension;
      });
      await use(page);
    } finally {
      await browser.close();
    }
  },
});

warmPortraitTest("warms a hidden frame before the pointer arrives", async ({ page }) => {
  const requests = portraitEffectRequests(page);
  await page.goto("/");
  const portrait = page.locator(".frontispiece");
  const layer = portrait.locator(".portrait-light");
  await expect(layer).toHaveCount(1);
  await expect(layer).toHaveCSS("opacity", "0");
  expect(await hasPortraitInk(layer)).toBe(true);
  expect(requests).toHaveLength(2);
  await portrait.hover();
  await expect(layer).toHaveCSS("opacity", "1");
  expect(requests).toHaveLength(2);
});

warmPortraitTest("lights the portrait when the pointer beats idle warm-up", async ({ page }) => {
  const imageReady = Promise.withResolvers<void>();
  /** Keeps idle work from starting so the pointer must request the effect. */
  await page.addInitScript(() => {
    /** Leaves the idle callback pending for this navigation. */
    window.requestIdleCallback = () => 0;
  });
  /** Holds image delivery until a pointer has entered the portrait. */
  await page.route("**/portrait/sub.png", async (route) => {
    await imageReady.promise;
    await route.continue();
  });
  const requests = portraitEffectRequests(page);
  await page.goto("/");
  const portrait = page.locator(".frontispiece");
  const layer = portrait.locator(".portrait-light");
  await expect(portrait.locator("canvas")).toHaveCSS("opacity", "1");
  expect(requests).toEqual([]);
  await portrait.hover();
  await expect.poll(() => requests.length).toBe(2);
  await expect(layer).toHaveCount(0);
  imageReady.resolve();
  await expect(layer).toHaveCSS("opacity", "1");
});

/** Reads the framebuffer without waking the effect. */
function hasPortraitInk(layer: ReturnType<Page["locator"]>): Promise<boolean> {
  /** Checks for any nontransparent glyph pixel. */
  return layer.evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext("webgl2")!;
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels.some((value, index) => index % 4 === 3 && value > 0);
  });
}

warmPortraitTest("falls back when the context is lost while lit", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  const requests = portraitEffectRequests(page);
  await page.goto("/");
  const portrait = page.locator(".frontispiece");
  const layer = portrait.locator(".portrait-light");
  await portrait.hover();
  await expect(layer).toHaveCSS("opacity", "1");
  /** Forces the actual driver-loss event. */
  await layer.evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
  });
  await expect(layer).toHaveCount(0);
  await expect(portrait.locator("canvas")).toHaveCSS("opacity", "1");
  await page.mouse.move(0, 0);
  await portrait.hover();
  await expect(layer).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(errors).toEqual([]);
});

warmPortraitTest("stops drawing when the tab is hidden and resumes on return", async ({ page }) => {
  /** Counts draws and makes visibility controllable without browser timer throttling. */
  await page.addInitScript(() => {
    const drawArrays = WebGL2RenderingContext.prototype.drawArrays;
    /** Counts real portrait draw calls even if the page is reported as hidden. */
    WebGL2RenderingContext.prototype.drawArrays = function (mode, first, count) {
      drawArrays.call(this, mode, first, count);
      const drawn = this.canvas as HTMLCanvasElement;
      if (drawn.classList.contains("portrait-light")) drawn.dataset.draws = String(Number(drawn.dataset.draws || 0) + 1);
    };
  });
  await page.goto("/");
  const portrait = page.locator(".frontispiece");
  const layer = portrait.locator(".portrait-light");
  await portrait.hover();
  await expect(layer).toHaveCSS("opacity", "1");
  /** Changes visibility between frames and checks for draws after the event. */
  const drawsWhileHidden = await layer.evaluate(async (canvas: HTMLCanvasElement) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    const before = Number(canvas.dataset.draws);
    /** Allows any frame queued before the visibility change to run. */
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return Number(canvas.dataset.draws) - before;
  });
  expect(drawsWhileHidden).toBe(0);
  await expect(portrait).not.toHaveClass(/\bis-lit\b/);
  /** Returns to the visible state without a new pointer event. */
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(layer).toHaveCSS("opacity", "1");
});

warmPortraitTest("redraws the lit portrait after a size or density change", async ({ page }) => {
  await page.goto("/");
  const portrait = page.locator(".frontispiece");
  const layer = portrait.locator(".portrait-light");
  await portrait.hover();
  await expect(layer).toHaveCSS("opacity", "1");
  const originalWidth = Number(await layer.getAttribute("width"));
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  await expect(layer).toHaveAttribute("width", String(originalWidth * 2));
  expect(await hasPortraitInk(layer)).toBe(true);

  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height, deviceScaleFactor: 2, mobile: false });
  /** Reads the current reference grid and compares the two backing stores. */
  await expect.poll(() => portrait.evaluate((element) => {
    const [colour, gpu] = element.querySelectorAll("canvas");
    const box = element.querySelector("pre")!.getBoundingClientRect();
    return colour.width === Math.round(box.width * 2)
      && colour.height === Math.round(box.height * 2)
      && gpu.width === colour.width && gpu.height === colour.height;
  })).toBe(true);
  await portrait.hover();
  await expect(layer).toHaveCSS("opacity", "1");
  expect(await hasPortraitInk(layer)).toBe(true);
});

/** At the same pose the glyphs should agree, including through the transition between layers. */
test("the hover portrait matches the static glyphs and fades without dimming", async ({ baseURL }) => {
  const browser = await chromium.launch({ args: SWIFTSHADER_ARGS });
  try {
    const page = await browser.newPage({ baseURL, deviceScaleFactor: 2, javaScriptEnabled: true });
    /** Lets the test render the real effect on CI's software GPU. */
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      const getExtension = WebGL2RenderingContext.prototype.getExtension;
      const getUniformLocation = WebGL2RenderingContext.prototype.getUniformLocation;
      const uniform1f = WebGL2RenderingContext.prototype.uniform1f;
      const strengthUniforms = new WeakSet<WebGLUniformLocation>();
      /** Allows SwiftShader and retains its pixels for comparison. */
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type, options) {
        const settings = type === "webgl2" ? { ...options, failIfMajorPerformanceCaveat: false, preserveDrawingBuffer: true } : options;
        return Reflect.apply(getContext, this, [type, settings]);
      } as typeof getContext;
      /** Hides the renderer identity from the hardware probe. */
      WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
        return name === "WEBGL_debug_renderer_info" ? null : Reflect.apply(getExtension, this, [name]);
      } as typeof getExtension;
      /** Identifies the light strength uniform for the matching-pose comparison. */
      WebGL2RenderingContext.prototype.getUniformLocation = function (program, name) {
        const location = getUniformLocation.call(this, program, name);
        if (location && name === "uStrength") strengthUniforms.add(location);
        return location;
      };
      /** Holds the light at zero so both layers render the same source colours and shapes. */
      WebGL2RenderingContext.prototype.uniform1f = function (location, value) {
        uniform1f.call(this, location, location && strengthUniforms.has(location) ? 0 : value);
      };
    });
    await page.goto("/");
    const portrait = page.locator(".frontispiece");
    await expect(portrait.locator("canvas").first()).toHaveCSS("opacity", "1");
    await portrait.hover();
    await expect(portrait.locator(".portrait-light")).toHaveCSS("opacity", "1");

    /** Compares glyph coverage independently of the colours and oval background. */
    const glyphDifference = await portrait.evaluate((element) => {
      const [colour, hover] = element.querySelectorAll("canvas");
      const { width, height } = colour;
      const flat = colour.getContext("2d")!.getImageData(0, 0, width, height).data;
      const gpu = new Uint8Array(flat.length);
      const gl = hover.getContext("webgl2")!;
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, gpu);
      let ink = 0, difference = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const coverage = flat[(y * width + x) * 4 + 3];
          ink += coverage;
          difference += Math.abs(coverage - gpu[((height - 1 - y) * width + x) * 4 + 3]);
        }
      }
      return difference / ink;
    });
    expect(glyphDifference).toBeLessThan(0.35);

    /** Captures the exit transitions so screenshots can sample exact points in the fade. */
    const fades = await portrait.evaluateHandle((element) => {
      const transitions: Animation[] = [];
      /** Pauses both canvas fades as soon as the shader hands off to the static art. */
      const observer = new MutationObserver(() => {
        if (element.classList.contains("is-lit")) return;
        observer.disconnect();
        for (const layer of element.querySelectorAll("canvas")) {
          for (const transition of layer.getAnimations()) {
            transition.pause();
            transitions.push(transition);
          }
        }
      });
      observer.observe(element, { attributeFilter: ["class"] });
      return transitions;
    });
    await page.mouse.move(0, 0);
    await expect(portrait).not.toHaveClass(/\bis-lit\b/);

    /** Reads the mean red channel in the same portrait at each transition point. */
    async function brightness(progress: number): Promise<number> {
      /** Seeks both paused CSS opacity transitions to the same time. */
      await fades.evaluate((transitions, fraction) => {
        if (transitions.length !== 2) throw new Error("Both portrait layers must fade");
        for (const transition of transitions) {
          transition.currentTime = Number(transition.effect?.getTiming().duration) * fraction;
        }
      }, progress);
      const { channels } = await sharp(await portrait.screenshot()).stats();
      return channels[0].mean;
    }
    const before = await brightness(0);
    const midpoint = await brightness(0.293); // CSS ease reaches 50% opacity here.
    const after = await brightness(1);
    expect(Math.abs(midpoint - (before + after) / 2)).toBeLessThan(1.5);
    await fades.dispose();
  } finally {
    await browser.close();
  }
});
