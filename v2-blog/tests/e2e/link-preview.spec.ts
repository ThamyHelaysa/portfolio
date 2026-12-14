import { globSync, readFileSync } from "node:fs";

import matter from "@11ty/gray-matter";
import { expect, test } from "@playwright/test";
import { parse } from "node-html-parser";

const origin = "https://t-helaysa.com";
const siteName = "Thamires Helaysa";
const homeDescription = "Thamires Helaysa, senior UX and front-end engineer in Marília, Brazil. Case studies in design systems, web performance and shaders, set like a book.";

interface PreviewPage {
  url: string;
  title: string;
  description?: string;
  section: string;
}

/** Checks the head the site serves to crawlers, including both page layouts. */
test("serves complete link previews with page-specific titles and descriptions", async ({ request }) => {
  const index = await request.get("/assets/site-index.json");
  await expect(index).toBeOK();
  const pages: PreviewPage[] = await index.json();
  expect(pages.map(({ url }) => url)).toContain("/");
  expect(pages.map(({ url }) => url)).toContain("/books/");
  expect(pages.some(({ section }) => section === "blog")).toBe(true);

  for (const file of globSync("src/work/**/*.md")) {
    const { data } = matter(readFileSync(file, "utf8"));
    pages.push({ url: data.permalink, title: data.title, description: data.description, section: "work" });
  }
  expect(pages.some(({ section }) => section === "work")).toBe(true);

  for (const { url, title, description, section } of pages) {
    const response = await request.get(url);
    await expect(response).toBeOK();
    const head = parse(await response.text()).querySelector("head");
    const expectedTitle = url === "/" ? siteName : `${title} · ${siteName}`;
    const expectedDescription = url === "/" ? homeDescription : description || homeDescription;
    const canonical = `${origin}${url}`;
    const type = section === "blog" || section === "work" ? "article" : "website";

    expect(head?.querySelector("title")?.textContent, url).toBe(expectedTitle);
    expect(head?.querySelector('link[rel="canonical"]')?.getAttribute("href"), url).toBe(canonical);

    for (const [selector, content] of Object.entries({
      'name="description"': expectedDescription,
      'property="og:title"': expectedTitle,
      'property="og:description"': expectedDescription,
      'property="og:url"': canonical,
      'property="og:type"': type,
      'property="og:image"': `${origin}/assets/og/default.png`,
      'name="twitter:card"': "summary_large_image",
    })) {
      const tags = head?.querySelectorAll(`meta[${selector}]`);
      expect(tags?.map((tag) => tag.getAttribute("content")), `${url} ${selector}`).toEqual([content]);
    }

    if (url === "/") expect(head?.querySelector('meta[name="description"]')?.getAttribute("content")?.length).toBeLessThan(160);
  }
});
