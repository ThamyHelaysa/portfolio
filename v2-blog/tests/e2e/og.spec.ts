import { expect, test } from "@playwright/test";
import sharp from "sharp";

/** The published image is available without publishing the capture page. */
test("serves the default link preview and leaves its template unpublished", async ({ request }) => {
  const image = await request.get("/assets/og/default.png");
  expect(image.status()).toBe(200);
  expect(await sharp(await image.body()).metadata()).toMatchObject({
    format: "png",
    width: 1200,
    height: 630,
  });

  expect((await request.get("/og-preview/")).status()).toBe(404);
  const index = await request.get("/assets/site-index.json");
  expect(await index.json()).not.toContainEqual(expect.objectContaining({ title: "Link preview" }));
});
