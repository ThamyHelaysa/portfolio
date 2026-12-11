import { expect, test } from "@playwright/test";

const post = "/blog/2025/fixing-waapi-csp-ios-safari/";

/** The catalogue describes the published work and follows its title page. */
test("the post catalogue records the publication, update, mood and subjects", async ({ page }) => {
  await page.goto(post);
  const record = page.getByRole("region", { name: "Catalogue record" });
  await expect(record.locator("p")).toHaveText([
    "Helaysa, Thamires",
    "The iOS WAAPI trap: Why commitStyles breaks CSP and how to fix it / Thamires Helaysa. – Marília: t-helaysa.com, 2025.",
    /^\d+ min read\.$/,
    "Updated December 27, 2025.",
    "Mood: annoyed at Safari >.<.",
    "1. Dev. 2. Waapi. 3. Csp. 4. Ios. I. Title.",
  ]);
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  /** Both the imprint and the start of the catalogue track the available first screen. */
  test(`the post opens on its title page at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(post);
    await page.evaluate(
      /** Measure the imprint in the book face. */
      () => document.fonts.ready,
    );
    await expect(page.locator("main time")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("region", { name: "Catalogue record" })).not.toBeInViewport();
    const foot = await page.locator("main time").boundingBox();
    const author = await page.getByText("Thamires Helaysa", { exact: true }).and(page.locator("main span")).boundingBox();
    expect(Math.abs(author!.y + author!.height / 2 - (foot!.y + foot!.height / 2))).toBeLessThan(3);
    expect(foot!.y).toBeGreaterThan(viewport.height * 0.85);
  });
}

/** The unprinted opening is counted in the extent and in the following text folios. */
test("Cadence opens with a catalogue card and starts printing folios at 3", async ({ page }) => {
  await page.goto("/work/cadence/");
  const record = page.getByRole("region", { name: "Catalogue record" });
  const cataloguePage = page.getByRole("region", { name: /^Page 2 of / });
  const label = await cataloguePage.getAttribute("aria-label");
  await expect(cataloguePage).toContainText("Helaysa, Thamires");
  await expect(record.locator("p")).toHaveText([
    "Helaysa, Thamires",
    "A language, not a library / Thamires Helaysa. – Marília: t-helaysa.com, 2026.",
    label!.replace("Page 2 of ", "") + " p.",
    "Case study. Senior UX Engineer as design system owner for Stretto (via CI&T).",
    "1. Tokens. 2. Components. 3. Figma <> code. 4. AI agents. I. Title.",
  ]);
  await expect(page.locator(".book-page").first().locator(".folio")).toHaveCount(0);
  await expect(cataloguePage.locator(".folio")).toHaveCount(0);
  await page.goto("/work/cadence/3/");
  await expect(page.locator(".folio").first()).toHaveText("3");
});
