import { describe, expect, it } from "vitest";

import { bookPagesFor, bookSpread, splitPages } from "../../../src/_config/bookPages.js";

/**
 * Stands in for markdown-it: wraps the chunk so tests can see what was rendered.
 *
 * @param markdown - One page of markdown.
 * @returns The chunk wrapped in a marker element.
 */
const render = (markdown: string): string => `<r>${markdown}</r>`;

describe("splitPages", () => {
  it("keeps a case without markers as a single page", () => {
    expect(splitPages("One.\n\nTwo.")).toEqual(["One.\n\nTwo."]);
  });

  it("breaks at each page marker the author wrote", () => {
    const markdown = "One.\n\n<!-- page -->\n\nTwo.\n\n<!-- page -->\n\nThree.";
    expect(splitPages(markdown)).toEqual(["One.", "Two.", "Three."]);
  });

  it("accepts the marker with any case and spacing on its own line", () => {
    expect(splitPages("One.\n<!--PAGE-->\nTwo.\n   <!--   page   -->  \nThree.")).toEqual([
      "One.",
      "Two.",
      "Three.",
    ]);
  });

  it("ignores a marker that is not on its own line", () => {
    const markdown = "Code: `<!-- page -->` stays.";
    expect(splitPages(markdown)).toEqual([markdown]);
  });

  it("drops empty pages left by a marker at the start, the end or twice in a row", () => {
    expect(splitPages("<!-- page -->\nOne.\n<!-- page -->\n<!-- page -->\nTwo.\n<!-- page -->\n")).toEqual([
      "One.",
      "Two.",
    ]);
  });

  it("returns no pages for empty input", () => {
    expect(splitPages("")).toEqual([]);
    expect(splitPages("  \n<!-- page -->\n ")).toEqual([]);
  });

  it("handles Windows line endings", () => {
    expect(splitPages("One.\r\n<!-- page -->\r\nTwo.")).toEqual(["One.", "Two."]);
  });
});

describe("bookPagesFor", () => {
  const cadence = { url: "/work/cadence/", rawInput: "A.\n<!-- page -->\nB.\n<!-- page -->\nC.", data: { title: "Cadence" } };
  const books = { url: "/work/book-os/", rawInput: "Only page.", data: { title: "book_os" } };

  it("opens every case with two pages for its front matter, at the case URL", () => {
    const [left, right] = bookPagesFor([cadence], render);
    expect(left).toMatchObject({ url: "/work/cadence/", number: 1, opening: true, html: "" });
    expect(right).toMatchObject({ url: "/work/cadence/", number: 2, opening: true, html: "" });
  });

  it("numbers the text pages after the opening, each at its own URL", () => {
    const pages = bookPagesFor([cadence], render).filter((page) => !page.opening);
    expect(pages.map((page) => page.url)).toEqual(["/work/cadence/3/", "/work/cadence/4/", "/work/cadence/5/"]);
    expect(pages.map((page) => page.number)).toEqual([3, 4, 5]);
  });

  it("renders each text page on its own and keeps the case data with it", () => {
    const pages = bookPagesFor([cadence], render);
    expect(pages.map((page) => page.html)).toEqual(["", "", "<r>A.</r>", "<r>B.</r>", "<r>C.</r>"]);
    expect(pages.every((page) => page.total === 5 && page.caseUrl === "/work/cadence/" && page.data === cadence.data)).toBe(true);
  });

  it("keeps the cases in the order it got them", () => {
    const pages = bookPagesFor([books, cadence], render);
    expect(pages.map((page) => `${page.caseUrl}#${page.number}`)).toEqual([
      "/work/book-os/#1",
      "/work/book-os/#2",
      "/work/book-os/#3",
      "/work/cadence/#1",
      "/work/cadence/#2",
      "/work/cadence/#3",
      "/work/cadence/#4",
      "/work/cadence/#5",
    ]);
  });

  it("gives a case with no text only its opening", () => {
    const pages = bookPagesFor([{ url: "/work/empty/", rawInput: "", data: {} }], render);
    expect(pages.map((page) => [page.number, page.total, page.opening])).toEqual([
      [1, 2, true],
      [2, 2, true],
    ]);
  });

  it("marks every page of a case that hangs a figure on the right, and only those", () => {
    const aside = (cls: string) => ({ url: "/work/x/", rawInput: `A.\n<!-- page -->\n<aside class="${cls}">\nfig\n</aside>`, data: {} });
    const marks = (item: ReturnType<typeof aside>) => bookPagesFor([item], render).map((page) => page.asideEnd);

    expect(marks(aside("aside-figure"))).toEqual([true, true, true, true]);
    expect(marks(aside("aside-figure start"))).toEqual([false, false, false, false]);
    expect(bookPagesFor([cadence], render).some((page) => page.asideEnd)).toBe(false);
  });

  it("skips items that write no page", () => {
    expect(bookPagesFor([{ url: false, rawInput: "Draft.", data: {} }], render)).toEqual([]);
  });
});

describe("bookSpread", () => {
  // Opening (1, 2) + text pages 3 to 7.
  const seven = bookPagesFor(
    [
      { url: "/work/a/", rawInput: "3\n<!-- page -->\n4\n<!-- page -->\n5\n<!-- page -->\n6\n<!-- page -->\n7", data: {} },
      { url: "/work/b/", rawInput: "only", data: {} },
    ],
    render,
  );
  const numbers = (spread: { pages: Array<{ number: number }> }) => spread.pages.map((page) => page.number);

  it("shows the opening as one full spread", () => {
    expect(numbers(bookSpread(seven, "/work/a/", 1))).toEqual([1, 2]);
    expect(numbers(bookSpread(seven, "/work/a/", 2))).toEqual([1, 2]);
    expect(bookSpread(seven, "/work/a/", 1)).toMatchObject({ previous: null, next: "/work/a/3/" });
  });

  it("pairs an odd page on the left with the even page after it", () => {
    expect(numbers(bookSpread(seven, "/work/a/", 3))).toEqual([3, 4]);
    expect(numbers(bookSpread(seven, "/work/a/", 4))).toEqual([3, 4]);
  });

  it("links the spread before and the spread after", () => {
    expect(bookSpread(seven, "/work/a/", 4)).toMatchObject({ previous: "/work/a/", next: "/work/a/5/" });
    expect(bookSpread(seven, "/work/a/", 5)).toMatchObject({ previous: "/work/a/3/", next: "/work/a/7/" });
  });

  it("leaves the last odd page alone when the case ends on it", () => {
    const spread = bookSpread(seven, "/work/a/", 7);
    expect(numbers(spread)).toEqual([7]);
    expect(spread).toMatchObject({ previous: "/work/a/5/", next: null });
  });

  it("never mixes pages from another case", () => {
    const spread = bookSpread(seven, "/work/b/", 3);
    expect(spread.pages.map((page) => page.caseUrl)).toEqual(["/work/b/"]);
    expect(spread).toMatchObject({ previous: "/work/b/", next: null, total: 3 });
  });

  it("returns an empty spread for a case it does not know", () => {
    expect(bookSpread(seven, "/work/nope/", 1)).toEqual({ pages: [], previous: null, next: null, total: 0 });
  });
});
