import { expect, test } from "@playwright/test";
import personal from "../../src/_data/personal.json" with { type: "json" };

const post = "/blog/2025/using-ngrok-to-test-some-web-things/";

for (const theme of ["pinky", "dark"]) {
  for (const width of [1280, 390]) {
    /** The reading column and colophon fit both themes and screen sizes. */
    test(`${theme} at ${width}px: the page frame fits and closes with the colophon`, async ({ page }) => {
      await page.addInitScript(
        /** Select the theme before first paint. */
        (value) => localStorage.setItem("theme", value), theme,
      );
      await page.setViewportSize({ width, height: 900 });
      for (const url of ["/", "/about/"]) {
        await page.goto(url);
        await page.evaluate(
          /** Wait for the reading face before measuring. */
          () => document.fonts.ready,
        );
        const column = await page.locator("main").evaluate(
          /** Compare the usable column with the page measure. */
          (main) => {
            const style = getComputedStyle(main);
            const probe = document.createElement("div");
            probe.style.width = "var(--page-measure)";
            main.append(probe);
            const measure = probe.getBoundingClientRect().width;
            probe.remove();
            const box = main.getBoundingClientRect();
            const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
            // The gutter token for this width: -narrow below md (768px).
            probe.style.width = innerWidth < 768 ? "var(--page-gutter-narrow)" : "var(--page-gutter)";
            main.append(probe);
            const gutter = probe.getBoundingClientRect().width;
            probe.remove();
            return {
              width: box.width - padding,
              expected: Math.min(measure, innerWidth - gutter * 2),
              centre: box.x + box.width / 2,
              overflow: document.documentElement.scrollWidth > innerWidth,
            };
          },
        );
        expect(column.overflow, url).toBe(false);
        expect(column.width, url).toBeCloseTo(column.expected, 0);
        expect(column.centre, url).toBeCloseTo(width / 2, 0);
        const footer = page.getByRole("contentinfo");
        // Three between the parts, and the colophon's.
        await expect(page.locator("hr.dinkus")).toHaveCount(4);
        await expect(footer.locator(":scope > :first-child")).toHaveClass("dinkus");
        await expect(footer.getByRole("heading")).toHaveCount(0);
        await expect(footer).toContainText("Set in EB Garamond");
        await expect(footer).toContainText(/Last printed [A-Z][a-z]+ \d{1,2}, \d{4}\./);
        await expect(footer.getByRole("link", { name: personal.info.email })).toHaveAttribute("href", `mailto:${personal.info.email}`);
        await expect(footer.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("href", personal.info.linkedin);
        await expect(footer.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", personal.info.github);
        await expect(footer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      }
    });
  }
}

for (const width of [1280, 390]) {
  /** Headings share the book's small caps even inside posts and case pages. */
  test(`${width}px: h2 is centred small caps on every base-layout page; books keep no footer`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const url of ["/", "/about/", "/blog/", "/notes/", "/work/", "/games-that-i-may-or-may-not-play/", "/copyrighty/", post, "/work/cadence/3/"]) {
      await page.goto(url);
      // The home's Contents is the one exception (#258, home.spec.ts).
      for (const heading of await page.locator("main h2:not(#contents-heading)").all()) {
        await expect(heading).toHaveCSS("text-align", "center");
        await expect(heading).toHaveCSS("font-variant-caps", "all-small-caps");
      }
      await expect(page.getByRole("contentinfo").locator("hr.dinkus")).toHaveCount(1);
    }
    for (const url of ["/books/", "/books/a-seca/"]) {
      await page.goto(url);
      await expect(page.getByRole("contentinfo")).toHaveCount(0);
    }
  });
}

/** The column is wide enough for every Edition history entry, dots included. */
test("on desktop, each edition sits on one line with its leader dots", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(
    /** Wait for the reading face before measuring. */
    () => document.fonts.ready,
  );
  const entries = await page.locator('section[aria-labelledby="edition-history-heading"] li').evaluateAll(
    /** Count each role's lines and measure the dots before it. */
    (items) => items.map((item) => {
      const role = item.lastElementChild!;
      return {
        lines: role.getBoundingClientRect().height / parseFloat(getComputedStyle(role).lineHeight),
        dots: item.children[1].getBoundingClientRect().width - parseFloat(getComputedStyle(item.children[1]).paddingLeft),
      };
    }),
  );
  expect(entries.length).toBeGreaterThan(0);
  for (const { lines, dots } of entries) {
    expect(lines).toBeLessThan(1.5);
    expect(dots).toBeGreaterThan(0);
  }
});

for (const width of [1280, 390]) {
  /** Navigating never moves the flower, nor the name outside the home's title page. */
  test(`${width}px: the header's name and flower stay put between pages`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const flowers = new Set<string>();
    const names = new Set<string>();
    for (const url of ["/", "/about/", "/blog/", "/work/", post]) {
      await page.goto(url);
      await page.evaluate(
        /** The wordmark's face sets its box. */
        () => document.fonts.ready,
      );
      const flower = await page.locator("header menu-mobile > menu-flower").boundingBox();
      flowers.add([flower!.x, flower!.y].map(Math.round).join());
      if (url === "/") continue;
      const name = await page.getByRole("banner").getByRole("link", { name: personal.info.displayName }).boundingBox();
      names.add([name!.x, name!.y].map(Math.round).join());
    }
    expect([...flowers]).toHaveLength(1);
    expect([...names]).toHaveLength(1);
  });
}
