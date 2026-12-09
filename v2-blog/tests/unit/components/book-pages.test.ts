import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BookPages } from "../../../src/components/book-pages.ts";

/** Records every IntersectionObserver the element creates, so tests can fire them. */
class FakeObserver {
  static all: FakeObserver[] = [];
  readonly targets = new Set<Element>();
  disconnected = false;

  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit = {},
  ) {
    FakeObserver.all.push(this);
  }

  observe(target: Element) {
    this.targets.add(target);
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
    this.disconnected = true;
  }

  /**
   * Reports `target` as entering or leaving the observer's area.
   *
   * @param target - An observed element.
   * @param isIntersecting - Whether it is inside the area.
   */
  fire(target: Element, isIntersecting = true) {
    this.callback([{ target, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

/** The observer that watches the "Next pages" link. */
const nearEnd = () => FakeObserver.all.find((observer) => observer.options.rootMargin?.startsWith("0px"))!;
/** The observer that follows the page being read. */
const reading = () => FakeObserver.all.find((observer) => observer.options.rootMargin?.startsWith("-50%"))!;

/**
 * Builds the markup the server renders for one spread.
 *
 * @param numbers - Page numbers in the spread.
 * @param next - Where "Next pages" points, or null on the last spread.
 * @returns The spread's HTML.
 */
function spreadHtml(numbers: number[], next: string | null): string {
  const pages = numbers
    .map((n) => `<section class="book-page" data-url="/work/a/${n === 1 ? "" : `${n}/`}"><p>Page ${n}</p></section>`)
    .join("");
  const more = next ? `<p class="book-more"><a href="${next}" rel="next" data-book-more>Next pages</a></p>` : "";
  return `<book-pages class="book"><div class="book-grid" data-book-pages>${pages}</div>${more}</book-pages>`;
}

/**
 * Wraps a spread in a whole document, as fetch would return it.
 *
 * @param numbers - Page numbers in the spread.
 * @param next - Where "Next pages" points, or null.
 * @returns A Response carrying the page.
 */
function pageResponse(numbers: number[], next: string | null): Response {
  return new Response(`<!doctype html><html><body><main>${spreadHtml(numbers, next)}</main></body></html>`, {
    status: 200,
    headers: { "Content-Type": "text/html" },
  });
}

/**
 * Puts a spread in the document and connects its element.
 *
 * @param numbers - Page numbers already on the page.
 * @param next - Where "Next pages" points, or null.
 * @returns The connected element.
 */
function mount(numbers: number[] = [1], next: string | null = "/work/a/2/"): BookPages {
  document.body.innerHTML = spreadHtml(numbers, next);
  return document.querySelector("book-pages") as BookPages;
}

/** Page numbers currently in the grid, in order. */
const shown = () => [...document.querySelectorAll("[data-url]")].map((page) => page.textContent);

describe("book-pages", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    FakeObserver.all = [];
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("appends the next spread below and points the link at the one after", async () => {
    const element = mount();
    fetchMock.mockResolvedValueOnce(pageResponse([2, 3], "/work/a/4/"));

    await element.loadNext();

    expect(fetchMock).toHaveBeenCalledWith("/work/a/2/", expect.anything());
    expect(shown()).toEqual(["Page 1", "Page 2", "Page 3"]);
    expect(document.querySelector("[data-book-more]")?.getAttribute("href")).toBe("/work/a/4/");
  });

  it("loads when the link comes near the viewport", async () => {
    mount();
    fetchMock.mockResolvedValueOnce(pageResponse([2, 3], null));

    nearEnd().fire(document.querySelector("[data-book-more]")!);
    await vi.waitFor(() => expect(shown()).toHaveLength(3));
  });

  it("removes the link and stops watching after the last spread", async () => {
    const element = mount();
    fetchMock.mockResolvedValueOnce(pageResponse([2, 3], null));

    await element.loadNext();

    expect(document.querySelector("[data-book-more]")).toBeNull();
    expect(document.querySelector(".book-more")).toBeNull();
    expect(nearEnd().disconnected).toBe(true);
  });

  it("fetches once when asked twice at the same time", async () => {
    const element = mount();
    fetchMock.mockResolvedValueOnce(pageResponse([2, 3], "/work/a/4/"));

    await Promise.all([element.loadNext(), element.loadNext()]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(["Page 1", "Page 2", "Page 3"]);
  });

  it("never adds a page that is already there", async () => {
    const element = mount([2, 3], "/work/a/2/");
    fetchMock.mockResolvedValueOnce(pageResponse([2, 3], "/work/a/4/"));

    await element.loadNext();

    expect(shown()).toEqual(["Page 2", "Page 3"]);
  });

  it("keeps the link as a normal link when the fetch fails", async () => {
    const element = mount();
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));

    await element.loadNext();

    expect(shown()).toEqual(["Page 1"]);
    expect(document.querySelector("[data-book-more]")?.getAttribute("href")).toBe("/work/a/2/");
    expect(document.querySelector("[data-book-pages]")?.hasAttribute("aria-busy")).toBe(false);
  });

  it("keeps the link when the server answers with an error", async () => {
    const element = mount();
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }));

    await element.loadNext();

    expect(shown()).toEqual(["Page 1"]);
    expect(document.querySelector("[data-book-more]")).not.toBeNull();
  });

  it("only follows links on this site", async () => {
    const element = mount([1], "https://example.com/work/a/2/");

    await element.loadNext();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does nothing on the last spread", async () => {
    const element = mount([4, 5], null);

    await element.loadNext();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(nearEnd()).toBeUndefined();
  });

  it("keeps the address on the page being read without adding history", async () => {
    const element = mount();
    fetchMock.mockResolvedValueOnce(pageResponse([2, 3], null));
    await element.loadNext();
    const replace = vi.spyOn(history, "replaceState");
    const push = vi.spyOn(history, "pushState");

    const pageThree = document.querySelector('[data-url="/work/a/3/"]')!;
    expect(reading().targets.has(pageThree)).toBe(true);
    reading().fire(pageThree);

    expect(replace).toHaveBeenCalledWith(history.state, "", "/work/a/3/");
    expect(push).not.toHaveBeenCalled();
  });

  it("ignores a page leaving the reading line", () => {
    mount();
    const replace = vi.spyOn(history, "replaceState");

    reading().fire(document.querySelector("[data-url]")!, false);

    expect(replace).not.toHaveBeenCalled();
  });

  it("stops observing and drops a late answer once removed from the page", async () => {
    const element = mount();
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));

    const loading = element.loadNext();
    const grid = element.querySelector("[data-book-pages]")!;
    element.remove();
    answer(pageResponse([2, 3], null));
    await loading;

    expect(nearEnd().disconnected).toBe(true);
    expect(reading().disconnected).toBe(true);
    expect(grid.children).toHaveLength(1);
  });

  it("sets up once even if connected twice", () => {
    const element = mount();
    const count = FakeObserver.all.length;

    element.connectedCallback();

    expect(FakeObserver.all).toHaveLength(count);
  });

  it("is registered as <book-pages>", () => {
    expect(customElements.get("book-pages")).toBe(BookPages);
  });
});
