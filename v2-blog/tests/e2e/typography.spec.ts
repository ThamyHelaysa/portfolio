import { expect, test, type Page } from "@playwright/test";

const POST = "/blog/2025/using-ngrok-to-test-some-web-things/";
/** The header's name: the home's h1, a link home everywhere else (#256). */
const WORDMARK = 'header:not(main *) :is(h1, a[href="/"]):not(menu-mobile *)';

// Each accent face has a dedicated use. Shadow roots and pseudo-elements aren't walked.
test("uses the reading face and reserves the accent fonts for their dedicated roles", async ({ page }) => {
  await page.goto("/work/");
  const caseUrl = await page.locator("main a[href^='/work/']:not([href='/work/'])").first().getAttribute("href");

  const offenders: string[] = [];
  for (const url of ["/", "/about/", "/blog/", "/notes/", "/work/", "/games-that-i-may-or-may-not-play/", POST, caseUrl!]) {
    await page.goto(url);
    offenders.push(...(await page.evaluate(([path, selector]) => {
      const wordmark = document.querySelector(selector);
      const wrong: string[] = [];
      for (const el of document.querySelectorAll("body *")) {
        const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
        if (!ownText || el.closest("noscript, script, style, template")) continue;
        const family = getComputedStyle(el).fontFamily.split(",")[0].replace(/["']/g, "").trim();
        let expected = "EB Garamond";
        if (el === wordmark) expected = "Dreamer Culture";
        else if (el.closest(".frontispiece")) expected = "Portrait DejaVu Sans Mono";
        else if (el.closest("menu-flower, code, pre, kbd, samp")) expected = "Ingram Mono";
        if (family !== expected) wrong.push(`${path} <${el.tagName.toLowerCase()} class="${el.getAttribute("class") ?? ""}">: ${family}, expected ${expected}`);
      }
      return wrong;
    }, [url, WORDMARK])));
  }
  expect(offenders).toEqual([]);

  await page.keyboard.press("Control+Shift+C");
  await expect(page.locator("#overlay-dialog")).toHaveCSS("font-family", /^"?Ingram Mono/);
});

for (const theme of ["pinky", "dark"]) {
  test(`${theme}: emphasis uses the book face's real SemiBold and Italic, never synthetic glyphs`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await page.goto(POST);
    await page.evaluate(async () => {
      const sample = document.createElement("p");
      sample.id = "typography-sample";
      sample.innerHTML = 'Regular text, <strong>strong emphasis</strong>, <b>bold emphasis</b>, <em>gentle emphasis</em> and <i>alternate voice</i>.';
      document.querySelector("article")!.prepend(sample);
      await document.fonts.ready;
    });

    const sample = page.locator("#typography-sample");
    for (const tag of ["strong", "b", "em", "i"]) {
      const emphasis = sample.locator(tag);
      const bold = tag === "strong" || tag === "b";
      await expect(emphasis).toHaveCSS("font-synthesis", "none");
      await expect(emphasis).toHaveCSS("font-family", /^"EB Garamond"/);
      await expect(emphasis).toHaveCSS("font-weight", bold ? "600" : "400");
      await expect(emphasis).toHaveCSS("font-style", bold ? "normal" : "italic");
      await expect(emphasis).toHaveCSS("text-decoration-line", "none");
      await expect(emphasis).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const ratio = await emphasis.evaluate(
        (el) => parseFloat(getComputedStyle(el).fontSize) / parseFloat(getComputedStyle(el.parentElement!).fontSize),
      );
      expect(ratio).toBe(1);
    }
    // Those styles load real faces (fonts.css), not the Regular standing in for them.
    const faces = await page.evaluate(() =>
      Promise.all(['600 1em "EB Garamond"', 'italic 1em "EB Garamond"'].map(async (font) =>
        (await document.fonts.load(font)).map((face) => `${face.style} ${face.weight}`))),
    );
    expect(faces).toEqual([["normal 600"], ["italic 400"]]);

    // Headings are regular weight; h3 is italic, h2 and h4 use true small caps (#255).
    for (const heading of await page.locator("h1, h2, h3, h4").all()) {
      const { tag, tracking, spacing } = await heading.evaluate((el) => ({
        tag: el.tagName.toLowerCase(),
        tracking: parseFloat(getComputedStyle(el).getPropertyValue("--tracking-wider")) * parseFloat(getComputedStyle(el).fontSize),
        spacing: getComputedStyle(el).letterSpacing,
      }));
      await expect(heading).toHaveCSS("font-weight", "400");
      await expect(heading).toHaveCSS("font-style", tag === "h3" ? "italic" : "normal");
      await expect(heading).toHaveCSS("font-variant-caps", tag === "h2" || tag === "h4" ? "all-small-caps" : "normal");
      if (tag === "h2" || tag === "h4") expect(parseFloat(spacing)).toBeCloseTo(tracking);
      else expect(spacing).toBe("normal");
    }

    await page.keyboard.press("Control+Shift+C");
    await expect(page.locator("#overlay-input")).toBeFocused();
    await expect(page.locator("#overlay-dialog")).toHaveCSS("font-synthesis", "weight style small-caps");
    await page.goto("/books/");
    await expect(page.locator("body")).toHaveCSS("font-synthesis", "weight style small-caps");
  });
}

/**
 * The largest font size among the visible elements (under `scope`) that hold text of their own,
 * and --text-title (the ceiling, config-theme.css) in px.
 *
 * @param page - The Playwright page.
 * @param scope - Selector of the elements to look inside.
 * @returns Both sizes in px, and the element that set the largest.
 */
async function largestText(page: Page, scope: string) {
  return page.evaluate((selector) => {
    const root = getComputedStyle(document.documentElement);
    let largest = { size: 0, el: "" };
    for (const el of document.querySelectorAll(`${selector} *`)) {
      const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      if (!ownText || !el.checkVisibility() || el.closest("noscript, script, style, template")) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size > largest.size) largest = { size, el: `<${el.tagName.toLowerCase()}> ${el.textContent!.trim().slice(0, 40)}` };
    }
    return { ...largest, ceiling: parseFloat(root.getPropertyValue("--text-title")) * parseFloat(root.fontSize) };
  }, scope);
}

// #250: hierarchy comes from form, not size and colour.
for (const { theme, width } of [{ theme: "pinky", width: 1280 }, { theme: "dark", width: 1280 }, { theme: "pinky", width: 390 }]) {
  test(`${theme} at ${width}px: nothing outgrows the title, the h1 is the largest text, and headings are ink, not accent`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await page.setViewportSize({ width, height: 900 });

    for (const url of ["/", "/work/", "/blog/", POST, "/about/"]) {
      await page.goto(url);
      const largest = await largestText(page, "body");
      expect(largest.ceiling, url).toBeGreaterThan(0);
      expect(largest.size, `${url} ${largest.el}`).toBeLessThanOrEqual(largest.ceiling);
      const h1 = await page.locator("h1").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(h1, url).toBe(largest.size);

      const colours = await page.evaluate((selector) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--color-accent)";
        document.body.append(probe);
        const accent = getComputedStyle(probe).color;
        // The body's colour transitions on load; compare headings with the ink token.
        probe.style.color = "var(--color-foreground)";
        const ink = getComputedStyle(probe).color;
        probe.remove();
        return {
          ink,
          accent,
          wordmark: getComputedStyle(document.querySelector(selector)!).color,
          headings: [...document.querySelectorAll("main :is(h1, h2, h3, h4)")].map((h) => `${getComputedStyle(h).color} ${h.textContent!.trim().slice(0, 30)}`),
        };
      }, WORDMARK);
      expect(colours.wordmark, url).toBe(colours.accent);
      expect(colours.ink, url).not.toBe(colours.accent);
      for (const heading of colours.headings) expect(heading, url).toMatch(new RegExp(`^${colours.ink.replace(/[()]/g, "\\$&")} `));
    }
  });
}

/** Text links (#261): everything but list titles, the header and menu (no-underline), the post's TOC and heading anchors. */
const TEXT_LINKS = "main a:not(.no-underline, .post-toc a, .header-anchor), footer a";

// #261: text links are accent and underlined at rest; hover changes nothing; keyboard focus shows an outline.
for (const theme of ["pinky", "dark"]) {
  test(`${theme}: text links are accent and underlined, hover changes nothing, and every tabbed link shows an outline`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    for (const url of ["/", POST]) {
      await page.goto(url);
      const accent = await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color = "var(--color-accent)";
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
      const links = page.locator(TEXT_LINKS);
      expect(await links.count(), url).toBeGreaterThan(0);
      for (const link of await links.all()) {
        await expect(link, url).toHaveCSS("color", accent);
        await expect(link, url).toHaveCSS("text-decoration-line", "underline");
      }

      const look = (el: Element) => ["color", "text-decoration-line", "opacity"].map((p) => getComputedStyle(el).getPropertyValue(p)).join(" | ");
      const first = links.first();
      const atRest = await first.evaluate(look);
      await first.hover();
      expect(await first.evaluate(look), url).toBe(atRest);

      // Tab through the page; light-DOM links only (a shadow root's focus lands on its host).
      const outlines: string[] = [];
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press("Tab");
        const focused = await page.evaluate(() => {
          const el = document.activeElement;
          return el instanceof HTMLAnchorElement ? `${getComputedStyle(el).outlineStyle} ${el.getAttribute("href")}` : null;
        });
        if (focused) outlines.push(focused);
      }
      expect(outlines.length, url).toBeGreaterThan(0);
      for (const outline of outlines) expect(outline, url).not.toMatch(/^none /);
    }
  });
}

/** List titles share one size (#258), read from the token. */
for (const width of [1280, 390]) {
  test(`${width}px: list titles are --text-xl on the home, /work/, /blog/ and /about/`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const url of ["/", "/work/", "/blog/", "/about/"]) {
      await page.goto(url);
      const { expected, sizes } = await page.evaluate((lists) => {
        const root = getComputedStyle(document.documentElement);
        return {
          expected: parseFloat(root.getPropertyValue("--text-xl")) * parseFloat(root.fontSize),
          sizes: [...document.querySelectorAll(`main ${lists} .item-title`)].map((title) => parseFloat(getComputedStyle(title).fontSize)),
        };
      }, url === "/" ? "[aria-labelledby=contents-heading]" : url === "/about/" ? "[aria-labelledby=learned-heading]" : "ul");
      expect(sizes.length, url).toBeGreaterThan(0);
      expect(new Set(sizes), url).toEqual(new Set([expected]));
    }
  });
}

test("the open menu stays under the title size", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Navigation Menu" })).toBeVisible();

  const largest = await largestText(page, "menu-mobile");
  expect(largest.size).toBeGreaterThan(0);
  expect(largest.size, largest.el).toBeLessThanOrEqual(largest.ceiling);
});

for (const width of [390, 1280]) {
  test(`${width}px: in a post, h2 > h3 ≥ body, and section numbers run inline before an h2 and ${width < 768 ? "before" : "hang in the margin beside"} an h3`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(POST);
    await page.evaluate(() => document.fonts.ready);

    const size = (selector: string) => page.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const [h2, h3, body] = [await size("article h2"), await size("article h3"), await size("article p")];
    expect(h2).toBeGreaterThan(h3);
    expect(h3).toBeGreaterThanOrEqual(body);

    const numbers = await page.locator("article .section-number").evaluateAll((spans) => spans.map((span) => {
      const number = span.getBoundingClientRect();
      const heading = span.parentElement!.getBoundingClientRect();
      return { text: span.textContent!.trim(), tag: span.parentElement!.tagName, right: number.right, left: number.left, top: number.top, headingLeft: heading.left, headingTop: heading.top };
    }));
    expect(numbers.map((n) => n.text).slice(0, 2)).toEqual(["1", "1.1"]);
    for (const n of numbers) {
      if (width < 768 || n.tag === "H2") {
        expect(n.left, n.text).toBeGreaterThanOrEqual(n.headingLeft - 0.5);
      } else {
        expect(n.right, n.text).toBeLessThanOrEqual(n.headingLeft);
        expect(Math.abs(n.top - n.headingTop), n.text).toBeLessThanOrEqual(1);
      }
    }
  });
}
