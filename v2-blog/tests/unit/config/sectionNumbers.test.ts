/// <reference types="node" />

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import matter from "@11ty/gray-matter";
import { describe, expect, it } from "vitest";

import { bookPagesFor } from "../../../src/_config/bookPages.js";
import { createMarkdown } from "../../../src/_config/markdown.js";

const md = createMarkdown();
const SECTION_NUMBER = /<span class="section-number" aria-hidden="true">([^<]*) <\/span>/g;

/**
 * Lists the section numbers a render put in its headings, in document order.
 *
 * @param html - Rendered HTML.
 * @returns The numbers, e.g. ["1", "1.1"].
 */
const numbers = (html: string): string[] => [...html.matchAll(SECTION_NUMBER)].map(([, number]) => number);

/**
 * Lists the heading ids a render emitted, in document order.
 *
 * @param html - Rendered HTML.
 * @returns The ids of every h1–h6.
 */
const headingIds = (html: string): string[] => [...html.matchAll(/<h[1-6] id="([^"]*)"/g)].map(([, id]) => id);

/**
 * Reads the markdown bodies of every post and case, without front matter.
 *
 * @returns Each file's repo path and body.
 */
function contentBodies(): Array<{ file: string; body: string }> {
  const posts = readdirSync(resolve(process.cwd(), "src/posts"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `src/posts/${entry.name}/index.md`);
  const cases = readdirSync(resolve(process.cwd(), "src/work"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `src/work/${name}`);
  return [...posts, ...cases].map((file) => ({
    file,
    body: matter(readFileSync(resolve(process.cwd(), file), "utf8")).content,
  }));
}

describe("section numbers in a post", () => {
  it("numbers h2 from 1 and h3 under it, and leaves h4 alone", () => {
    const html = md.render("## A\n\n### A one\n\n#### Aside\n\n### A two\n\n## B\n\n### B one", { sectionNumbers: true });
    expect(numbers(html)).toEqual(["1", "1.1", "1.2", "2", "2.1"]);
    expect(html).toMatch(/<h4 id="aside" tabindex="-1">Aside/);
  });

  it("starts every post at 1", () => {
    md.render("## A\n\n## B", { sectionNumbers: true });
    expect(numbers(md.render("## C", { sectionNumbers: true }))).toEqual(["1"]);
  });

  it("numbers nothing a render doesn't opt into (notes, pages)", () => {
    expect(md.render("## A\n\n### B", {})).not.toContain("section-number");
  });
});

describe("section numbers in a case", () => {
  /**
   * Renders case items into book pages with the site's markdown.
   *
   * @param items - Case items, as bookPagesFor takes them.
   * @returns The book pages.
   */
  const pagesOf = (items: Parameters<typeof bookPagesFor>[0]) =>
    bookPagesFor(items, (markdown, env) => md.render(markdown, env)).filter((page) => !page.opening);

  it("puts the chapter first and runs on across pages, as over the whole case", () => {
    const pages = pagesOf([{
      url: "/work/x/",
      rawInput: "## One\n\n### One a\n\n<!-- page -->\n\nText.\n\n### One b\n\n## Two\n\n<!-- page -->\n\n## Three",
      data: { case: { index: "02" } },
    }]);
    expect(pages.map((page) => numbers(page.html))).toEqual([["2.1", "2.1.1"], ["2.1.2", "2.2"], ["2.3"]]);
  });

  it("gives each case its own count", () => {
    const pages = pagesOf([
      { url: "/work/a/", rawInput: "## A\n\n<!-- page -->\n\n## B", data: { case: { index: "01" } } },
      { url: "/work/b/", rawInput: "## C", data: { case: { index: "03" } } },
    ]);
    expect(pages.map((page) => numbers(page.html))).toEqual([["1.1"], ["1.2"], ["3.1"]]);
  });
});

describe("section numbers on book pages", () => {
  it("hang from the width book.css makes a page full size, the only width whose margin holds them", () => {
    const bookCss = readFileSync(resolve(process.cwd(), "src/_includes/css/book.css"), "utf8");
    const spread = readFileSync(resolve(process.cwd(), "src/_includes/partials/book-spread.njk"), "utf8");
    const fullPage = /\/\* One whole page fits[^\n]*\n\s*@container \(width >= ([\d.]+ch)\)/.exec(bookCss)?.[1];

    expect(fullPage).toBeTruthy();
    expect(spread).toContain(`class="page-text @min-[${fullPage}]:hang-section-numbers"`);
  });
});

describe("section numbers keep heading ids and text as they were", () => {
  it("adds only the number to a heading: id, text and permalink stay byte-identical", () => {
    const plain = md.render("## What's still open", {});
    expect(plain).toContain('<h2 id="whats-still-open" tabindex="-1">What\'s still open <a class="header-anchor"');

    const numbered = md.render("## What's still open", { sectionNumbers: true });
    expect(numbered.replace(SECTION_NUMBER, "")).toBe(plain);
  });

  it.each(contentBodies())("$file renders the same headings with numbers as without", ({ body }) => {
    const plain = md.render(body, {});
    const numbered = md.render(body, { sectionNumbers: true });

    expect(headingIds(numbered)).toEqual(headingIds(plain));
    expect(numbered.replace(SECTION_NUMBER, "")).toBe(plain);
    expect(numbers(numbered)).toHaveLength((plain.match(/<h[23] /g) ?? []).length);
  });
});
