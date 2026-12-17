// Book pages for case studies. The author breaks a case into pages by writing
// `<!-- page -->` on its own line in the markdown; each piece becomes its own
// URL. Breaks are fixed in the source: nothing is measured at build time.

import { sectionCount } from "./sectionNumbers.js";

const PAGE_MARKER = /^[ \t]*<!--\s*page\s*-->[ \t]*$/im;

/**
 * Splits markdown at every page marker that stands on its own line.
 *
 * @param {string} markdown - The case body, without front matter.
 * @returns {string[]} The pages, trimmed, with empty ones dropped.
 */
export function splitPages(markdown) {
  return String(markdown ?? "")
    .replace(/\r\n?/g, "\n")
    .split(new RegExp(PAGE_MARKER.source, "gim"))
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

/** An `<aside class="aside-figure">` without `start`: a figure the author hung on the page's right (book.css). */
const ASIDE_END = /<aside\s+class="aside-figure(?![^"]*\bstart\b)[^"]*"/i;

/** Pages every case opens with: its front matter, laid out over one spread. */
export const OPENING_PAGES = 2;

/**
 * Turns case items into a flat list of book pages, in the order given.
 * Pages 1 and 2 are the opening (the case's front matter) and live at the case URL;
 * the text starts on page 3, and page N lives at `<case URL>N/`.
 *
 * Every page of a case is rendered with the same markdown-it env, in order, carrying
 * the case's section count (chapter = `case.index`), so its section numbers run on
 * across pages as over the whole case (src/_config/sectionNumbers.js).
 *
 * @param {Array<{url: string | false, rawInput?: string, data: object}>} items - Collection items, already sorted.
 * @param {(markdown: string, env: Record<string, unknown>) => string} render - Renders one page of markdown to HTML with a markdown-it env.
 * Every page also says whether its case hangs a figure on the right (`asideEnd`), so each of
 * them makes the same room for it, whichever page holds the figure.
 *
 * @returns {Array<{url: string, caseUrl: string, number: number, total: number, opening: boolean, asideEnd: boolean, html: string, data: object}>}
 */
export function bookPagesFor(items, render) {
  return items.flatMap((item) => {
    if (!item.url) return [];
    const caseUrl = item.url;
    const chapter = Number.parseInt(item.data?.case?.index, 10);
    const env = { sectionNumbers: sectionCount(Number.isNaN(chapter) ? undefined : chapter) };
    // shortcut: rawInput skips the Nunjucks pass, so `{% %}`/`{{ }}` in a case print as text and relative links break; render through Eleventy if a case needs them.
    const chunks = splitPages(item.rawInput);
    const total = OPENING_PAGES + chunks.length;
    const asideEnd = ASIDE_END.test(item.rawInput ?? "");
    const opening = Array.from({ length: OPENING_PAGES }, (_, index) => ({
      url: caseUrl,
      caseUrl,
      number: index + 1,
      total,
      opening: true,
      asideEnd,
      html: "",
      data: item.data,
    }));
    const text = chunks.map((chunk, index) => ({
      url: `${caseUrl}${OPENING_PAGES + index + 1}/`,
      caseUrl,
      number: OPENING_PAGES + index + 1,
      total,
      opening: false,
      asideEnd,
      html: render(chunk, env),
      data: item.data,
    }));
    return [...opening, ...text];
  });
}

/**
 * Finds the spread a page belongs to: each odd page (left) pairs with the even
 * page after it (right), so the opening (1, 2) is the first spread.
 *
 * @param {ReturnType<typeof bookPagesFor>} allPages - Every book page, from `bookPagesFor`.
 * @param {string} caseUrl - The case whose spread to find.
 * @param {number} number - Any page number inside the spread.
 * @returns {{pages: ReturnType<typeof bookPagesFor>, previous: string | null, next: string | null, total: number}}
 *   The spread's pages in order, and the URL of the spreads around it.
 */
export function bookSpread(allPages, caseUrl, number) {
  const own = allPages.filter((page) => page.caseUrl === caseUrl);
  const total = own.length;
  if (!total) return { pages: [], previous: null, next: null, total: 0 };

  const first = Math.max(1, number - ((number - 1) % 2));
  const last = Math.min(first + 1, total);
  const urlOf = (n) => own.find((page) => page.number === n)?.url ?? null;

  return {
    pages: own.filter((page) => page.number >= first && page.number <= last),
    previous: first > 1 ? urlOf(first - 2) : null,
    next: last < total ? urlOf(last + 1) : null,
    total,
  };
}
