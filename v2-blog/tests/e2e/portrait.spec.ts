import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

for (const width of [1440, 390]) {
  test(`shows the portrait without JavaScript at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const portrait = page.getByRole("img", { name: "Portrait of Thamires Helaysa, drawn in ASCII characters" });
    await expect(portrait).toBeVisible();
    await expect(portrait).toMatchAriaSnapshot('- img "Portrait of Thamires Helaysa, drawn in ASCII characters"');
    await expect(portrait.locator("pre")).toHaveAttribute("aria-hidden", "true");
    await expect(portrait.locator("[style]")).toHaveCount(0);

    const ovalWidth = Math.min(260, width * 0.62);
    const box = (await portrait.boundingBox())!;
    expect(box.width).toBeCloseTo(ovalWidth, 0);
    expect(box.height).toBeCloseTo(ovalWidth * 418 / 260, 0);
    const fontSize = await portrait.locator("pre").evaluate((pre) => parseFloat(getComputedStyle(pre).fontSize));
    expect(fontSize).toBeCloseTo(ovalWidth * 0.9077 / (72 * 0.602), 2);
    expect(await page.locator("html").evaluate((html) => html.scrollWidth)).toBe(width);
  });
}
