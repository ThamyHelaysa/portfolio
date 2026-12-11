import { expect, test } from "@playwright/test";
import personal from "../../src/_data/personal.json" with { type: "json" };

test("home page loads the core shell", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The site links live in the menu, behind the header's flower.
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("link", { name: /blog/i })).toBeVisible();
});

/** Every page that isn't the home gets the running header. */
const OTHER_PAGES = ["/about/", "/blog/", "/notes/", "/work/", "/work/cadence/", "/games-that-i-may-or-may-not-play/", "/copyrighty/", "/blog/2025/fixing-waapi-csp-ios-safari/"];

test("the home's one h1 is the name; on every other page the name links home instead", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText([personal.info.displayName]);
  await expect(page.getByRole("banner").getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("banner")).toContainText(personal.info.tagline);

  for (const url of OTHER_PAGES) {
    await page.goto(url);
    const banner = page.getByRole("banner");
    await expect(banner.getByRole("link", { name: personal.info.displayName }), url).toHaveAttribute("href", "/");
    await expect(banner.getByRole("heading"), url).toHaveCount(0);
    await expect(page.locator("body"), url).not.toContainText(personal.info.tagline);
  }
});

test("no header shows the location or the birth year", async ({ page }) => {
  for (const url of ["/", ...OTHER_PAGES]) {
    await page.goto(url);
    const banner = page.getByRole("banner");
    await expect(banner, url).toContainText(personal.info.displayName);
    await expect(banner, url).not.toContainText(personal.info.city);
    await expect(banner, url).not.toContainText(String(personal.info.birthYear));
  }
});

for (const { width, size } of [{ width: 1280, size: "--text-title" }, { width: 390, size: "--text-title-narrow" }]) {
  test(`${width}px: the title page opens the home, then the dedication, then a dinkus`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);

    const parts = page.locator("main > *");
    const imprint = parts.nth(0).locator("> *");
    const dedication = parts.nth(1);
    // The imprint alone: an absent portrait leaves no markup.
    await expect(imprint).toHaveText([`${personal.info.city}, ${personal.info.birthYear}`]);
    await expect(dedication).toContainText("Hello, ");
    await expect(parts.nth(2)).toHaveClass("dinkus");
    await expect(page.locator("main hr.dinkus")).toHaveCount(1);

    const px = await page.evaluate((names) => {
      const root = getComputedStyle(document.documentElement);
      return names.map((name) => parseFloat(root.getPropertyValue(name)) * parseFloat(root.fontSize));
    }, ["--part-spacing", size, "--container-md"]);
    const [space, wordmark, measure] = px;
    for (const value of px) expect(value).toBeGreaterThan(0);

    const header = (await page.getByRole("banner").boundingBox())!;
    const top = (await imprint.boundingBox())!.y;
    expect(top - (header.y + header.height)).toBeCloseTo(space * 2, 0);
    await expect(page.locator("h1")).toHaveCSS("font-size", `${wordmark}px`);

    const box = (await dedication.boundingBox())!;
    expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
    const column = await page.locator("main").evaluate((main) => main.clientWidth - parseFloat(getComputedStyle(main).paddingLeft) * 2);
    expect(box.width).toBeCloseTo(Math.min(measure, column), 0);
    await expect(dedication).toHaveCSS("font-style", "italic");
    await expect(dedication).toHaveCSS("font-size", await page.locator("body").evaluate((body) => getComputedStyle(body).fontSize));
  });
}

test("the dedication keeps its links and reveals the visitor's ID on its own", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const dedication = page.locator("main > p");

  expect(await dedication.locator("a").evaluateAll((links) => links.map((a) => `${a.textContent} ${a.getAttribute("href")}`))).toEqual([
    "games /games-that-i-may-or-may-not-play",
    "books /books-that-a-may-or-may-not-like",
    "writing /blog",
    `message mailto:${personal.info.email}`,
  ]);
  await expect(page.locator("user-fakeid #userId")).toHaveText(/^\w+_\w+::\w+$/);
});

test("no page asks for the typewriter or the scramble", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  for (const url of ["/", ...OTHER_PAGES]) {
    await page.goto(url, { waitUntil: "load" });
    const html = await (await page.request.get(url)).text();
    expect(html, url).not.toMatch(/data-(typewriter|scramble)|\/(typewriter|scramble)\.js/);
  }
  expect(requests).toContain("/components/menu-mobile.js");
  expect(requests.filter((path) => /(typewriter|scramble)\.js$/.test(path))).toEqual([]);
});
