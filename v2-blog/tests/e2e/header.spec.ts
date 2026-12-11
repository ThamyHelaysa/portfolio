import { expect, test } from "@playwright/test";

// The header: the name (the h1 on the home, a link home elsewhere), and the flower that opens the
// menu, <menu-mobile>, whose drawer is a modal dialog sliding down over the page.

/** The flower in the header (the menu button's), not the copy inside the drawer. */
const HEADER_FLOWER = "header menu-mobile > menu-flower";

for (const width of [390, 1280]) {
  test(`${width}px: --flower-cols glyphs of the flower's font span --flower-width, and it starts closed`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const flower = page.locator(HEADER_FLOWER);
    await expect(flower.locator("pre:visible")).toHaveCount(1);
    await expect(flower.locator("pre:visible")).toHaveAttribute("data-frame-name", "closed");

    const { token, probe } = await flower.evaluate(async (el) => {
      await document.fonts.ready;
      const style = getComputedStyle(el);
      const pre = [...el.querySelectorAll("pre")].find((p) => p.checkVisibility())!;
      const span = document.createElement("span");
      span.textContent = "x".repeat(Number(style.getPropertyValue("--flower-cols")));
      pre.append(span);
      const spanWidth = span.getBoundingClientRect().width;
      span.remove();
      return { token: Number.parseFloat(style.getPropertyValue("--flower-width")), probe: spanWidth };
    });

    expect(token).toBeGreaterThan(0);
    expect(Math.abs(probe - token)).toBeLessThanOrEqual(1);
  });
}

for (const width of [390, 1280]) {
  test(`${width}px: the name lines up with the page text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/about/");

    const name = await page.locator("header").getByRole("link", { name: "Thamires Helaysa" }).boundingBox();
    const text = await page.locator("main").evaluate((main) => {
      const box = main.getBoundingClientRect();
      return box.left + Number.parseFloat(getComputedStyle(main).paddingLeft);
    });

    expect(Math.abs(name!.x - text)).toBeLessThanOrEqual(1);
  });
}

// Both headers: the title page's and the running one.
for (const url of ["/", "/about/"]) {
  test(`${url}: the flower opens the menu as a modal, and Esc brings focus back`, async ({ page }) => {
    await page.goto(url);
    const open = page.getByRole("button", { name: "Menu", exact: true });

    await open.click();
    const menu = page.getByRole("dialog", { name: "Navigation Menu" });
    await expect(menu).toBeVisible();
    expect(await menu.evaluate((el) => el.matches(":modal"))).toBe(true);
    await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();
    // Slotted links are the element's children, not the shadow dialog's: scope by the element.
    for (const label of ["Home", "Work", "About", "Blog"]) {
      await expect(page.locator('menu-mobile [slot="content"]').getByRole("link", { name: label })).toBeVisible();
    }
    await expect(page.locator('menu-mobile [slot="top"] menu-flower pre:visible')).toHaveAttribute("data-frame-name", "open");

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(open).toBeFocused();
    await expect(page.locator(`${HEADER_FLOWER} pre:visible`)).toHaveAttribute("data-frame-name", "closed");
  });

  test(`${url}: the close flower closes the menu`, async ({ page }) => {
    await page.goto(url);
    await page.getByRole("button", { name: "Menu", exact: true }).click();

    await page.getByRole("button", { name: "Close menu" }).click();

    await expect(page.getByRole("dialog", { name: "Navigation Menu" })).toBeHidden();
    await expect(page.locator("menu-mobile")).not.toHaveAttribute("isopen", "");
  });

  test(`${url}: the keyboard opens and closes the menu`, async ({ page }) => {
    await page.goto(url);
    const open = page.getByRole("button", { name: "Menu", exact: true });
    // Wait for the element to upgrade, then reach its button by Tab, as a visitor does.
    await expect(open).toBeVisible();
    for (let i = 0; i < 5 && !(await open.evaluate((el) => el.matches(":focus"))); i++) await page.keyboard.press("Tab");
    await expect(open).toBeFocused();

    await page.keyboard.press("Enter");
    const menu = page.getByRole("dialog", { name: "Navigation Menu" });
    await expect(menu).toBeVisible();
    await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(menu).toBeHidden();
    await expect(open).toBeFocused();
  });
}

test("a link closes the menu, then goes to its page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();

  await page.locator('menu-mobile [slot="content"]').getByRole("link", { name: "About" }).click();

  await expect(page).toHaveURL(/\/about\/$/);
});

test("with reduced motion, the flower goes straight to the last frame", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  await page.getByRole("button", { name: "Menu", exact: true }).click();

  expect(await page.locator('menu-mobile [slot="top"] menu-flower pre:not([hidden])').getAttribute("data-frame-name")).toBe("open");
});

test("a Summon from the keyboard closes the menu and opens the Terminal", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "Navigation Menu" });
  await expect(menu).toBeVisible();

  await page.keyboard.press("Control+Shift+C");

  await expect(menu).toBeHidden();
  await expect(page.locator("terminal-overlay")).toHaveAttribute("open", "");
  await expect(page.getByRole("dialog", { name: "Terminal" })).toBeVisible();
});

test("without JS, the header lists the site links", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");

  for (const label of ["Home", "Work", "About", "Blog"]) {
    await expect(page.locator("header").getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await context.close();
});

test("the page behind doesn't scroll while the menu is open", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();

  const overflow = await page.evaluate(() => getComputedStyle(document.body).overflow);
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
