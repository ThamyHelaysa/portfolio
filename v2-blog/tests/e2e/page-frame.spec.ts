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
          /** Compare the usable column with the site's reading measure. */
          (main) => {
            const style = getComputedStyle(main);
            const probe = document.createElement("div");
            probe.style.width = "var(--container-measure)";
            main.append(probe);
            const measure = probe.getBoundingClientRect().width;
            probe.remove();
            const box = main.getBoundingClientRect();
            const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
            return {
              width: box.width - padding,
              expected: Math.min(measure, innerWidth - padding),
              centre: box.x + box.width / 2,
              overflow: document.documentElement.scrollWidth > innerWidth,
            };
          },
        );
        expect(column.overflow, url).toBe(false);
        expect(column.width, url).toBeCloseTo(column.expected, 0);
        expect(column.centre, url).toBeCloseTo(width / 2, 0);
        const footer = page.getByRole("contentinfo");
        await expect(page.locator("hr.dinkus")).toHaveCount(1);
        await expect(footer.locator(":scope > :first-child")).toHaveClass("dinkus");
        await expect(footer.getByRole("heading")).toHaveCount(0);
        await expect(footer).toContainText("Set in EB Garamond");
        const today = new Intl.DateTimeFormat("en-US", {
          dateStyle: "long", timeZone: "America/Sao_Paulo",
        }).format(new Date());
        await expect(footer).toContainText(`Last printed ${today}.`);
        await expect(footer.getByRole("link", { name: personal.info.email })).toHaveAttribute("href", `mailto:${personal.info.email}`);
        await expect(footer.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("href", personal.info.linkedin);
        await expect(footer.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", personal.info.github);
        await expect(footer.getByRole("link", { name: "thoughts are not property" })).toHaveAttribute("href", "/copyrighty");
        await expect(footer).toContainText("This site doesn’t track personal info");
        await expect(footer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      }
    });
  }
}

/** Headings share the book's small caps even inside posts and case pages. */
test("h2 is centred small caps throughout base-layout pages; books keep no footer", async ({ page }) => {
  for (const url of ["/", "/about/", "/blog/", "/notes/", "/work/", "/games-that-i-may-or-may-not-play/", "/copyrighty/", post, "/work/cadence/3/"]) {
    await page.goto(url);
    for (const heading of await page.locator("main h2").all()) {
      await expect(heading).toHaveCSS("text-align", "center");
      await expect(heading).toHaveCSS("font-variant-caps", "all-small-caps");
    }
    await expect(page.getByRole("contentinfo").locator("hr.dinkus")).toHaveCount(1);
  }
  await page.goto("/books/");
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
});
