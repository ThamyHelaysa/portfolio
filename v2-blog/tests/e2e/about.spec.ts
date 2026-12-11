import { expect, test } from "@playwright/test";
import filters from "../../src/_config/filters.js";
import personal from "../../src/_data/personal.json" with { type: "json" };

/** /about/ as the book's "About the author" (#260). */
test("About the author lists every job and degree, then how to write", async ({ page }) => {
  await page.goto("/about/");
  await expect(page).toHaveTitle(/About the author/);
  await expect(page.locator("h1")).toHaveText("About the author");
  await expect(page.locator("h1")).toHaveCSS("text-align", "center");
  await expect(page.locator("main h2")).toHaveText(["Where I’ve been", "Where I’ve learned", "Write to the author"]);

  const been = page.getByRole("region", { name: "Where I’ve been" });
  await expect(been.locator("h3")).toHaveText(personal.experience.map((job) => job.company));
  // No pills, no bullets: the highlights are paragraphs.
  await expect(been.locator("li, ul")).toHaveCount(0);
  for (const job of personal.experience) for (const item of job.highlights) await expect(been.getByText(item, { exact: true })).toHaveCount(1);

  const learned = page.getByRole("region", { name: "Where I’ve learned" }).locator("li");
  await expect(learned).toHaveCount(personal.education.length);
  for (const [i, edu] of personal.education.entries()) {
    await expect(learned.nth(i)).toContainText(edu.degree);
    await expect(learned.nth(i)).toContainText(filters.shortMonths(edu.period));
    await expect(learned.nth(i)).toContainText(edu.institution);
  }

  const write = page.getByRole("region", { name: "Write to the author" });
  await expect(write).toHaveCSS("text-align", "center");
  await expect(write.getByRole("link", { name: personal.info.email })).toHaveAttribute("href", `mailto:${personal.info.email}`);
  await expect(write.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("href", personal.info.linkedin);
  await expect(write.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", personal.info.github);
  await expect(write).toContainText(personal.info.location);
  // The last part: the colophon owns the dinkus after it.
  await expect(page.locator("main > :last-child")).toHaveAttribute("aria-labelledby", "write-heading");
});
