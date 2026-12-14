import { globSync, readFileSync } from "node:fs";

import matter from "@11ty/gray-matter";
import { expect, test } from "@playwright/test";
import filters from "../../src/_config/filters.js";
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
    const titlePage = parts.nth(0);
    const portrait = titlePage.getByRole("img", { name: personal.info.portrait });
    const imprint = titlePage.locator("> p");
    const dedication = parts.nth(1);
    await expect(portrait).toBeVisible();
    await expect(imprint).toHaveText(`${personal.info.city}, ${personal.info.birthYear}`);
    await expect(dedication).toContainText("Hello, ");
    await expect(parts.nth(2)).toHaveClass("dinkus");
    await expect(page.locator("main hr.dinkus")).toHaveCount(3);

    const px = await page.evaluate((names) => {
      const root = getComputedStyle(document.documentElement);
      return names.map((name) => parseFloat(root.getPropertyValue(name)) * parseFloat(root.fontSize));
    }, ["--part-spacing", size, "--container-md"]);
    const [space, wordmark, measure] = px;
    for (const value of px) expect(value).toBeGreaterThan(0);

    const header = (await page.getByRole("banner").boundingBox())!;
    const oval = (await portrait.boundingBox())!;
    const imprintTop = (await imprint.boundingBox())!.y;
    expect(oval.y - (header.y + header.height)).toBeCloseTo(space, 0);
    expect(imprintTop - (oval.y + oval.height)).toBeCloseTo(space, 0);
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

/** The frontmatter of every file matching a glob, relative to v2-blog. */
const frontmatter = (glob: string) => globSync(glob).map(
  /** Parse one file. */
  (file) => matter(readFileSync(file, "utf8")).data,
);

/** Every case and the 3 latest posts, from their files: drafts and future posts stay out. */
test("the Contents lists every case and the 3 latest posts", async ({ page }) => {
  const cases = frontmatter("src/work/*.md").sort(
    /** In chapter order. */
    (a, b) => a.case.index.localeCompare(b.case.index),
  );
  const posts = frontmatter("src/posts/*/index.md")
    .filter(
      /** What the `published` collection keeps. */
      (post) => !post.draft && new Date(post.date) <= new Date(),
    )
    .sort(
      /** Newest first. */
      (a, b) => +new Date(b.date) - +new Date(a.date),
    )
    .slice(0, 3);
  expect(cases.length).toBeGreaterThan(0);
  expect(posts).toHaveLength(3);

  await page.goto("/");
  const contents = page.getByRole("region", { name: "Contents" });
  const work = contents.getByRole("list", { name: "I. Work" });
  const writing = contents.getByRole("list", { name: "II. Writing" });
  /** Each text on one line, as it reads. */
  const collapse = (texts: string[]) => texts.map((text) => text.replace(/\s+/g, " ").trim());

  expect(collapse(await work.getByRole("listitem").allTextContents())).toEqual(
    cases.map((data) => `${Number(data.case.index)} ${data.title} ${data.case.client}, ${data.case.year} ${data.description}`),
  );
  expect(await work.getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href")))).toEqual(cases.map((data) => data.permalink));
  // The calendar date of the file, whatever the build machine's time zone.
  expect(collapse(await writing.getByRole("listitem").allTextContents())).toEqual(posts.map((data) => {
    const date = new Date(data.date).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit", timeZone: "UTC" });
    return `${data.title} ${date}`;
  }));

  await expect(contents.getByRole("link", { name: "All work" })).toHaveAttribute("href", "/work/");
  await expect(contents.getByRole("link", { name: "All writing" })).toHaveAttribute("href", "/blog/");
  await expect(page.getByText(/^(Selected work|Last published)$/)).toHaveCount(0);
  const html = await page.content();
  for (const number of cases.flatMap((data) => data.case.numbers ?? [])) expect(html).not.toContain(number);

  for (const link of await writing.getByRole("link").all()) {
    expect((await page.request.get((await link.getAttribute("href"))!)).ok()).toBe(true);
  }
});

for (const width of [1280, 390]) {
  /** One column of titles, numbered or not, at both widths. */
  test(`${width}px: the Contents aligns its titles, clamps descriptions to a line and ${width < 640 ? "stacks the meta" : "dots the way to the meta"}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const contents = page.getByRole("region", { name: "Contents" });

    const heading = contents.getByRole("heading", { name: "Contents" });
    await expect(heading).toHaveCSS("font-style", "italic");
    await expect(heading).toHaveCSS("font-variant-caps", "normal");
    await expect(heading).toHaveCSS("text-align", "center");
    await expect(heading).toHaveCSS("font-size", await page.locator("body").evaluate((body) => getComputedStyle(body).fontSize));
    // The Contents' dinkus comes next, then the author's flap.
    const next = contents.locator("xpath=following-sibling::*");
    await expect(next.nth(0)).toHaveClass("dinkus");
    await expect(next.nth(1).locator("media-preview")).not.toHaveCount(0);

    const entries = await contents.getByRole("listitem").evaluateAll(
      /** Measure each entry's parts. */
      (items) => items.map((item) => {
        const title = item.querySelector(".item-title")!.getBoundingClientRect();
        const dots = item.querySelector(".item-title + [aria-hidden]")!;
        const meta = dots.nextElementSibling!.getBoundingClientRect();
        const description = item.querySelector("p");
        return {
          left: title.left,
          dots: dots.clientWidth,
          stacked: meta.top >= title.bottom,
          indent: meta.left - title.left,
          description: description && {
            lines: description.clientHeight / parseFloat(getComputedStyle(description).lineHeight),
            cut: description.scrollHeight > description.clientHeight,
          },
        };
      }),
    );
    expect(new Set(entries.map((entry) => entry.left)).size).toBe(1);
    const descriptions = entries.flatMap((entry) => entry.description ?? []);
    expect(descriptions.some((description) => description.cut)).toBe(true);
    for (const { lines } of descriptions) expect(lines).toBe(1);
    for (const entry of entries) {
      if (width < 640) {
        expect(entry.dots).toBe(0);
        expect(entry.stacked).toBe(true);
        expect(entry.indent).toBeCloseTo(0, 0);
      } else {
        expect(entry.dots).toBeGreaterThan(20);
        expect(entry.stacked).toBe(false);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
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
    await expect(notes).toHaveText("I don’t care about copyright: thoughts are not property. Words are CC0 and code is 0BSD. The fonts, the book covers and my face stay out of it. This site doesn’t track personal info, just like the web was supposed to be.");
    await expect(notes.getByRole("link", { name: "thoughts are not property" })).toHaveAttribute("href", "/copyrighty");
    await expect(notes.getByRole("link", { name: "CC0" })).toHaveAttribute("href", `${personal.info.repository}/blob/master/LICENSE-CONTENT.md`);
    await expect(notes.getByRole("link", { name: "0BSD" })).toHaveAttribute("href", `${personal.info.repository}/blob/master/LICENSE`);
  }
});

test("the dedication reveals the visitor's ID on its own", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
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

/** The author's flap: the Favorites as one sentence, built from today's data. */
test("the author's flap reads the Favorites as one sentence and closes the home", async ({ page }) => {
  await page.goto("/");
  const flap = page.getByRole("region", { name: "About the author" });
  const clauses = filters.flapClauses(personal.favorites).map(
    /** One clause as it reads. */
    ({ before, favorite, after }) => `${before}${favorite.title}${after}`,
  ).join("");
  const sentence = `${personal.info.displayName.split(" ")[0]} lives in ${personal.info.city}. She ${clauses}.`;
  await expect(flap.locator("p")).toHaveText(sentence);
  expect(sentence).toContain("Matthew Skelton and Manuel Pais");

  await expect(flap.locator("media-preview cite")).toHaveText(personal.favorites.map((favorite) => favorite.title));
  await expect(flap.locator("cite").first()).toHaveCSS("font-style", "italic");
  await expect(flap.locator("[aria-hidden]")).toHaveCount(0);
  for (const { category } of personal.favorites) await expect(page.locator("main").getByText(category, { exact: true })).toHaveCount(0);

  const more = flap.getByRole("link", { name: "More about the author" });
  await expect(more).toHaveAttribute("href", "/about/");
  await expect(more).toHaveCSS("font-size", await page.evaluate(
    /** 1rem in px. */
    () => getComputedStyle(document.documentElement).fontSize,
  ));
  const [link, paragraph] = [(await more.boundingBox())!, (await flap.locator("p").boundingBox())!];
  expect(link.x + link.width).toBeCloseTo(paragraph.x + paragraph.width, 0);

  // The last part, with the colophon's dinkus, and no other, after it.
  await expect(page.locator("main > :last-child")).toHaveAttribute("aria-labelledby", "flap-heading");
  await expect(page.locator("main > :nth-last-child(2)")).toHaveClass("dinkus");
  await expect(page.getByRole("contentinfo").locator(":scope > :first-child")).toHaveClass("dinkus");
});

test("390px: a title that wraps keeps the paragraph's line flow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const flap = page.getByRole("region", { name: "About the author" });
  const titles = await flap.locator("media-preview").evaluateAll(
    /** Each title's line boxes: widths and how many lines they sit on. */
    (elements) => elements.map((title) => {
      const rects = [...title.getClientRects()];
      return { widths: rects.map((rect) => rect.width), lines: new Set(rects.map((rect) => Math.round(rect.top))).size, column: title.closest("p")!.clientWidth };
    }),
  );
  expect(titles.some((title) => title.lines === 2)).toBe(true);
  // Running text: no empty line box and no full-column box, as a block title would leave.
  for (const { widths, column } of titles) {
    for (const width of widths) {
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThan(column);
    }
  }
});

test("each title in the flap reveals its Media preview on hover and focus, and the album plays on click", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const flap = page.getByRole("region", { name: "About the author" });
  const bubble = page.locator("#mediaPreview");

  await flap.locator("media-preview").first().hover();
  await expect(bubble).toHaveClass(/is-visible/);
  await page.mouse.move(0, 0);
  await expect(bubble).not.toHaveClass(/is-visible/);

  await flap.locator("media-preview").nth(2).locator(".wrapper").focus();
  await expect(bubble).toHaveClass(/is-visible/);

  const album = flap.locator("media-preview[preview-type=audio]").locator(".wrapper");
  await expect(album).toHaveAttribute("aria-pressed", "false");
  await album.click();
  await expect(album).toHaveAttribute("aria-pressed", "true");
});
