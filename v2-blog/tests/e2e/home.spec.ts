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
    await expect(page.locator("main hr.dinkus")).toHaveCount(2);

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

for (const width of [1280, 390]) {
  /** The editions, the record and the notes follow the dedication's dinkus, one part space apart. */
  test(`${width}px: the copyright page follows the dedication and ends with a dinkus`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(
      /** Wait for the reading face before measuring. */
      () => document.fonts.ready,
    );

    const parts = page.locator("main > *");
    const editions = parts.nth(3);
    const record = parts.nth(4);
    const notes = parts.nth(5);
    await expect(parts.nth(2)).toHaveClass("dinkus");
    await expect(editions).toHaveAccessibleName("Edition history");
    await expect(record).toHaveAccessibleName("Catalogue record");
    await expect(notes).toContainText("I don’t care about copyright");
    await expect(parts.nth(6)).toHaveClass("dinkus");

    // The heading is read (it has a role and a name) but takes no space: the first edition opens the section.
    const heading = editions.getByRole("heading", { level: 2, name: "Edition history" });
    const hidden = (await heading.boundingBox())!;
    expect(hidden.width).toBeLessThanOrEqual(1);
    expect(hidden.height).toBeLessThanOrEqual(1);
    await expect(page.getByRole("heading", { name: "Experience" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Full history" })).toHaveCount(0);

    const space = await page.evaluate(
      /** --part-spacing in px. */
      () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--part-spacing")) * parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
    expect(space).toBeGreaterThan(0);
    const printed = [parts.nth(2), editions.locator("li").first(), editions.locator("li").last(), record, notes, parts.nth(6)];
    const boxes = await Promise.all(printed.map(
      /** Measure what is printed, not the wrappers. */
      async (part) => (await part.boundingBox())!,
    ));
    for (const [above, below] of [[0, 1], [2, 3], [3, 4], [4, 5]]) {
      expect(boxes[below].y - (boxes[above].y + boxes[above].height)).toBeCloseTo(space, 0);
    }

    const column = await page.locator("main").evaluate(
      /** The page frame's text width. */
      (main) => main.clientWidth - parseFloat(getComputedStyle(main).paddingLeft) * 2,
    );
    expect(boxes[3].width).toBeCloseTo(column, 0);
    await expect(record).toHaveCSS("border", /^1px solid/);
    const title = await record.locator("p").nth(1).evaluate(
      /** The title paragraph wraps inside the border. */
      (p) => ({ lines: p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight), fits: p.parentElement!.scrollWidth <= p.parentElement!.clientWidth }),
    );
    expect(title.lines).toBeGreaterThan(1.5);
    expect(title.fits).toBe(true);
  });
}

/** The footer prints the same build date, in the publisher's calendar. */
test("the site's own catalogue record matches its data and the build year", async ({ page }) => {
  await page.goto("/");
  const footer = await page.getByRole("contentinfo").textContent();
  const year = /Last printed \w+ \d{1,2}, (\d{4})\./.exec(footer!)![1];
  const { catalogName, tagline, displayName, city, website, subjects } = personal.info;
  await expect(page.getByRole("region", { name: "Catalogue record" }).locator("p")).toHaveText([
    catalogName,
    `${tagline.replace(/\.$/, "")} / ${displayName}. – ${city}: ${new URL(website).host}, ${year}.`,
    `${subjects.map((subject, i) => `${i + 1}. ${subject}.`).join(" ")} I. Title.`,
  ]);
});

/** The notes moved from the footer to the copyright page. */
test("the two notes are on the home only, and in no footer", async ({ page }) => {
  for (const url of ["/", ...OTHER_PAGES]) {
    await page.goto(url);
    const footer = page.getByRole("contentinfo");
    await expect(footer, url).toContainText("Last printed");
    await expect(footer, url).not.toContainText(/copyright|thoughts are not property|track personal info/);
    if (url !== "/") continue;
    // One running paragraph, as in Figma.
    const notes = page.locator("main > p").filter({ hasText: "copyright" });
    await expect(notes).toHaveText("I don’t care about copyright: thoughts are not property. This site doesn’t track personal info, just like the web was supposed to be.");
    await expect(notes.getByRole("link", { name: "thoughts are not property" })).toHaveAttribute("href", "/copyrighty");
  }
});

test("the dedication keeps its links and reveals the visitor's ID on its own", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const dedication = page.locator("main > p").first();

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
