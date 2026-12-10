import { expect, test } from "@playwright/test";

// The header is a catalogue card: the name links home, and the flower opens
// the contents as a modal dialog through invoker commands, so it needs no JS
// where the browser supports them.

test("--flower-cols glyphs of the flower's font span --flower-width, and it starts closed", async ({ page }) => {
  await page.goto("/");
  const flower = page.locator("header menu-flower");
  await expect(flower.locator("pre:visible")).toHaveCount(1);
  await expect(flower.locator("pre:visible")).toHaveAttribute("data-frame-name", "closed");

  const { token, probe } = await flower.evaluate(async (el) => {
    await document.fonts.ready;
    const style = getComputedStyle(el);
    const pre = [...el.querySelectorAll("pre")].find((p) => p.checkVisibility())!;
    const span = document.createElement("span");
    span.textContent = "x".repeat(Number(style.getPropertyValue("--flower-cols")));
    pre.append(span);
    const width = span.getBoundingClientRect().width;
    span.remove();
    return { token: Number.parseFloat(style.getPropertyValue("--flower-width")), probe: width };
  });

  expect(token).toBeGreaterThan(0);
  expect(Math.abs(probe - token)).toBeLessThanOrEqual(1);
});

test("the flower opens the contents as a modal, and Esc brings focus back", async ({ page }) => {
  await page.goto("/");
  const open = page.getByRole("button", { name: "Open contents" });

  await open.click();
  const contents = page.getByRole("dialog", { name: "Contents" });
  await expect(contents).toBeVisible();
  expect(await contents.evaluate((el) => el.matches(":modal"))).toBe(true);
  await expect(page.getByRole("button", { name: "Close contents" })).toBeFocused();
  for (const label of ["Home", "Work", "About", "Blog"]) {
    await expect(contents.getByRole("link", { name: label })).toBeVisible();
  }
  await expect(contents.locator("menu-flower pre:visible")).toHaveAttribute("data-frame-name", "open");

  await page.keyboard.press("Escape");
  await expect(contents).toBeHidden();
  await expect(open).toBeFocused();
  await expect(page.locator("header menu-flower pre:visible")).toHaveAttribute("data-frame-name", "closed");
});

test("the close flower closes the contents", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open contents" }).click();

  await page.getByRole("button", { name: "Close contents" }).click();

  await expect(page.getByRole("dialog", { name: "Contents" })).toBeHidden();
});

test("with reduced motion, the flower goes straight to the last frame", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  await page.getByRole("button", { name: "Open contents" }).click();

  expect(await page.locator("#contents menu-flower pre:not([hidden])").getAttribute("data-frame-name")).toBe("open");
});

test("a Summon from the keyboard closes the contents and opens the Terminal", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open contents" }).click();
  const contents = page.getByRole("dialog", { name: "Contents" });
  await expect(contents).toBeVisible();

  await page.keyboard.press("Control+Shift+C");

  await expect(contents).toBeHidden();
  await expect(page.locator("terminal-overlay")).toHaveAttribute("open", "");
  await expect(page.getByRole("dialog", { name: "Terminal" })).toBeVisible();
});

test("without JS, the flower still opens the contents", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");

  await page.getByRole("button", { name: "Open contents" }).click();

  await expect(page.getByRole("dialog", { name: "Contents" })).toBeVisible();
  await context.close();
});

test("the page behind doesn't scroll while the contents are open", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open contents" }).click();

  const overflow = await page.evaluate(() => getComputedStyle(document.documentElement).overflow);
  expect(overflow).toBe("hidden");
});

for (const theme of ["pinky", "dark"]) {
  test(`${theme}: every tone of the flower keeps 3:1 against the background`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await page.goto("/");

    const ratios = await page.evaluate(() => {
      // Any CSS colour → sRGB bytes, through a canvas (handles oklch and relative colours).
      const ctx = document.createElement("canvas").getContext("2d")!;
      const bytes = (css: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      /** One sRGB byte → linear light (WCAG). */
      const channel = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      /** WCAG relative luminance of sRGB bytes. */
      const luminance = (rgb: number[]) => {
        const [r, g, b] = rgb.map(channel);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const background = bytes(getComputedStyle(document.querySelector("header")!).backgroundColor);
      const classes = [...new Set([...document.querySelectorAll("header menu-flower i[class]")].map((i) => i.className))];
      return classes.map((name) => {
        const color = bytes(getComputedStyle(document.querySelector(`header menu-flower i.${name}`)!).color);
        const [hi, lo] = [luminance(color), luminance(background)].sort((a, b) => b - a);
        return { name, ratio: (hi + 0.05) / (lo + 0.05) };
      });
    });

    expect(ratios.length).toBeGreaterThan(3);
    for (const { name, ratio } of ratios) expect(ratio, name).toBeGreaterThanOrEqual(3);
  });
}
