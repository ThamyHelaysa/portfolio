import { expect, test, type Page } from "@playwright/test";

// Cases read as books: one spread per URL, the next spreads loading below.
// The page breaks are written by hand (`<!-- page -->` in the case markdown),
// so the 2:3 test is the one that says where a page ran past 2:3. The licensed fonts
// don't change its result: their fallbacks in fonts.css are metric-matched.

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
  // Scroll to the bottom and retry: the link can vanish between a check and a scroll to it.
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator("[data-book-more]")).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 20_000 });
}

test("a case opens on pages 1 and 2, stacked in one column", async ({ page }) => {
  const [first] = await caseUrls(page);
  await page.goto(first);

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const [top, bottom] = await page.locator(".book-page").evaluateAll((pages) =>
    pages.slice(0, 2).map((p) => {
      const box = p.getBoundingClientRect();
      return { label: p.getAttribute("aria-label") ?? "", x: box.x, bottom: box.bottom, y: box.y };
    }),
  );
  expect(top.label).toMatch(/^Page 1 of/);
  expect(bottom.label).toMatch(/^Page 2 of/);
  expect(bottom.x).toBe(top.x);
  expect(bottom.y).toBeGreaterThanOrEqual(top.bottom);
});

for (const width of [1440, 390]) {
  test(`the Book OS case shows the flat figure in its column at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/work/book-os/");

    const caption = page.getByText("Figure 3.1. A Outra Volta do Parafuso, as the shader draws it. It pauses on hover.");
    const cover = page.getByRole("img", { name: "ASCII art of the cover of A Outra Volta do Parafuso" });
    const record = page.getByRole("region", { name: "Catalogue record" });
    await expect(caption).toBeVisible();
    await expect(cover.locator("pre")).toHaveCSS("opacity", "1");
    await expect(cover.locator("canvas")).toHaveCSS("opacity", "0");

    await loadWholeCase(page);
    const editions = page.getByRole("heading", { name: /The editions/, level: 2 });
    const recordBox = (await record.boundingBox())!;
    const coverBox = (await cover.boundingBox())!;
    const captionBox = (await caption.boundingBox())!;
    const editionsBox = (await editions.boundingBox())!;
    expect(coverBox.x).toBeGreaterThanOrEqual(recordBox.x - 1);
    expect(coverBox.x + coverBox.width).toBeLessThanOrEqual(recordBox.x + recordBox.width + 1);
    expect(coverBox.y).toBeGreaterThanOrEqual(recordBox.y + recordBox.height);
    expect(captionBox.y + captionBox.height).toBeLessThanOrEqual(editionsBox.y);
  });
}

test("the next spreads load below, in order, without leaving the page", async ({ page }) => {
  // Every case has a text page after its opening, so every case has a "Next pages" link.
  const [first] = await caseUrls(page);
  await page.goto(first);

  await loadWholeCase(page);

  const labels = await page.locator(".book-page").evaluateAll((pages) => pages.map((p) => p.getAttribute("aria-label")));
  const total = Number(/of (\d+)/.exec(labels[0] ?? "")?.[1]);
  expect(total).toBeGreaterThan(2);
  expect(labels).toEqual(Array.from({ length: total }, (_, i) => `Page ${i + 1} of ${total}`));
  expect(new URL(page.url()).pathname.startsWith(first)).toBe(true);
});

test("without JS, Next pages is a plain link", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const [first] = await caseUrls(page);
  await page.goto(first);

  const more = page.locator("[data-book-more]");
  const href = await more.getAttribute("href");
  await more.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.locator(".book-page").first()).toBeVisible();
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

test("section numbers run on across a case's pages, sit beside their centred h2, and no text outgrows the title", async ({ page }) => {
  let spanned = 0;
  await page.goto("/work/");
  // The Work listing still prints the chapter index for each case.
  const chapters = new Map<string, number>();
  for (const entry of await page.getByRole("main").getByRole("listitem").all()) {
    const link = entry.getByRole("link");
    const ordinal = await entry.locator(":scope > [aria-hidden]").innerText();
    chapters.set((await link.getAttribute("href"))!, Number(ordinal));
  }
  for (const [url, chapter] of chapters) {
    await page.goto(url);
    await loadWholeCase(page);

    const { sections, largest, ceiling, h1 } = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const sizes = [...document.querySelectorAll(".book-page *")]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()) && el.checkVisibility())
        .map((el) => parseFloat(getComputedStyle(el).fontSize));
      return {
        sections: [...document.querySelectorAll(".book-page h2 .section-number")].map((span) => {
          const number = span.getBoundingClientRect();
          return {
            text: span.textContent!.trim(),
            page: span.closest(".book-page")!.getAttribute("aria-label")!,
            inside: number.left >= span.parentElement!.getBoundingClientRect().left,
          };
        }),
        largest: Math.max(...sizes),
        ceiling: parseFloat(root.getPropertyValue("--text-title")) * parseFloat(root.fontSize),
        h1: parseFloat(getComputedStyle(document.querySelector(".book-page h1")!).fontSize),
      };
    });

    expect(chapter, url).toBeGreaterThan(0);
    expect(sections.map((s) => s.text), url).toEqual(sections.map((_, i) => `${chapter}.${i + 1}`));
    expect(sections.filter((s) => !s.inside), url).toEqual([]);
    expect(largest, url).toBeLessThanOrEqual(ceiling);
    expect(h1, url).toBe(largest);
    if (new Set(sections.map((s) => s.page)).size > 1) spanned += 1;
  }
  // At least one case has its sections over several pages, so the run-on is really checked.
  expect(spanned).toBeGreaterThan(0);
});

test("on a phone, pages are plain blocks with no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const [first] = await caseUrls(page);
  await page.goto(first);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  await expect(page.locator(".book-page").first()).toBeVisible();
});
