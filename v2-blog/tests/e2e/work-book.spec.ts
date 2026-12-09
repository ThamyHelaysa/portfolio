import { expect, test, type Page } from "@playwright/test";

// Cases read as books: one spread per URL, the next spreads loading below.
// The page breaks are written by hand (`<!-- page -->` in the case markdown),
// so the last test here is the one that says where a page ran past 2:3.

test.use({ viewport: { width: 1440, height: 900 } });

/**
 * Lists the case URLs linked from /work/.
 *
 * @param page - The Playwright page.
 * @returns Each case's path.
 */
async function caseUrls(page: Page): Promise<string[]> {
  await page.goto("/work/");
  const hrefs = await page.locator("main a[href^='/work/']").evaluateAll((links) =>
    links.map((link) => link.getAttribute("href") ?? ""),
  );
  return [...new Set(hrefs)].filter((href) => href !== "/work/");
}

/**
 * Scrolls until no "Next pages" link is left, so every page of the case is on screen.
 *
 * @param page - The Playwright page, on a case.
 */
async function loadWholeCase(page: Page): Promise<void> {
  for (let i = 0; i < 50 && (await page.locator("[data-book-more]").count()); i++) {
    await page.locator("[data-book-more]").scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
  }
  await expect(page.locator("[data-book-more]")).toHaveCount(0);
}

test("a case opens on a full spread: two 2:3 pages, left and right", async ({ page }) => {
  const [first] = await caseUrls(page);
  await page.goto(first);

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const [left, right] = await page.locator(".book-page").evaluateAll((pages) =>
    pages.slice(0, 2).map((p) => {
      const box = p.getBoundingClientRect();
      return { label: p.getAttribute("aria-label") ?? "", x: box.x, y: box.y, ratio: box.height / box.width };
    }),
  );
  expect(left.label).toMatch(/^Page 1 of/);
  expect(right.label).toMatch(/^Page 2 of/);
  expect(right.x).toBeGreaterThan(left.x);
  expect(right.y).toBe(left.y);
  expect(left.ratio).toBeGreaterThanOrEqual(1.49);
  expect(right.ratio).toBeGreaterThanOrEqual(1.49);
});

test("the next spreads load below, in order, without leaving the page", async ({ page }) => {
  const urls = await caseUrls(page);
  let paginated: string | undefined;
  for (const url of urls) {
    await page.goto(url);
    if (await page.locator("[data-book-more]").count()) {
      paginated = url;
      break;
    }
  }
  test.skip(!paginated, "No case has page markers yet.");

  await loadWholeCase(page);

  const labels = await page.locator(".book-page").evaluateAll((pages) => pages.map((p) => p.getAttribute("aria-label")));
  const total = Number(/of (\d+)/.exec(labels[0] ?? "")?.[1]);
  expect(labels).toEqual(Array.from({ length: total }, (_, i) => `Page ${i + 1} of ${total}`));
  expect(new URL(page.url()).pathname.startsWith(paginated!)).toBe(true);
});

test("without JS, Next pages is a plain link", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const url of await caseUrls(page)) {
    await page.goto(url);
    const more = page.locator("[data-book-more]");
    if (!(await more.count())) continue;
    const href = await more.getAttribute("href");
    await more.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(".book-page").first()).toBeVisible();
    break;
  }
  await context.close();
});

test("no page of a paginated case runs past 2:3", async ({ page }) => {
  const tooLong: string[] = [];
  for (const url of await caseUrls(page)) {
    await page.goto(url);
    await loadWholeCase(page);
    const pages = await page.locator(".book-page").evaluateAll((list) =>
      list.map((p) => ({
        url: (p as HTMLElement).dataset.url,
        label: p.getAttribute("aria-label") ?? "",
        ratio: p.getBoundingClientRect().height / p.getBoundingClientRect().width,
      })),
    );
    // Two opening pages plus one long text page: no markers yet, nothing to check.
    if (pages.length < 4) continue;
    for (const p of pages) if (p.ratio > 1.505) tooLong.push(`${p.url} (${p.label}): ${p.ratio.toFixed(2)}`);
  }
  expect(tooLong, "Move the <!-- page --> marker earlier on these pages").toEqual([]);
});

test("on a phone, pages are plain blocks with no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const [first] = await caseUrls(page);
  await page.goto(first);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  await expect(page.locator(".book-page").first()).toBeVisible();
});
