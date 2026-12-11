import { expect, test } from "@playwright/test";

test("home page loads the core shell", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The site links live in the menu, behind the header's flower.
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("link", { name: /blog/i })).toBeVisible();
});
