// <book-pages>: a case read as a book. The server renders one spread per URL;
// this element loads the next spreads below as the reader nears the end, by
// fetching the page the "Next pages" link points to and appending its pages.
// Without JS, or when a fetch fails, that link works as a normal link.
// No animation: the only movement is the reader's own scroll.

const PAGES = "[data-book-pages]";
const PAGE = "[data-url]";
const MORE = "a[data-book-more]";

export class BookPages extends HTMLElement {
  #grid: HTMLElement | null = null;
  #more: HTMLAnchorElement | null = null;
  #nearEnd: IntersectionObserver | null = null;
  #reading: IntersectionObserver | null = null;
  #abort: AbortController | null = null;
  #loading: Promise<void> | null = null;

  /** Starts watching the link and the pages. Safe to call more than once. */
  connectedCallback(): void {
    if (this.#reading) return;
    this.#grid = this.querySelector<HTMLElement>(PAGES);
    if (!this.#grid) return;

    this.#abort = new AbortController();
    this.#reading = new IntersectionObserver(this.#onReading, { rootMargin: "-50% 0px -50% 0px" });
    this.#grid.querySelectorAll<HTMLElement>(PAGE).forEach((page) => this.#reading?.observe(page));

    this.#more = this.querySelector<HTMLAnchorElement>(MORE);
    if (this.#more) {
      // Start loading a viewport before the link shows, so the next spread is there when the reader gets to it.
      this.#nearEnd = new IntersectionObserver(this.#onNearEnd, { rootMargin: "0px 0px 100% 0px" });
      this.#nearEnd.observe(this.#more);
    }
  }

  /** Stops every observer and drops any fetch still running. */
  disconnectedCallback(): void {
    this.#abort?.abort();
    this.#nearEnd?.disconnect();
    this.#reading?.disconnect();
    this.#abort = null;
    this.#nearEnd = null;
    this.#reading = null;
    this.#loading = null;
  }

  /**
   * Appends the spread the "Next pages" link points to. Calls made while one is
   * running share it, so a spread is never fetched or added twice.
   *
   * @returns Resolves once the spread is added, or left as it was if it could not be loaded.
   */
  loadNext(): Promise<void> {
    if (this.#loading) return this.#loading;
    const href = this.#more?.getAttribute("href");
    if (!href || !this.#grid || !this.#abort || !isSameOrigin(href)) return Promise.resolve();

    this.#loading = this.#fetchSpread(href, this.#grid, this.#abort.signal).finally(() => {
      this.#loading = null;
      this.#rewatchMore();
    });
    return this.#loading;
  }

  /**
   * Fetches one spread and appends the pages that are not on the page yet.
   *
   * @param href - The spread's URL.
   * @param grid - Where the pages go.
   * @param signal - Aborts when the element leaves the page.
   */
  async #fetchSpread(href: string, grid: HTMLElement, signal: AbortSignal): Promise<void> {
    grid.setAttribute("aria-busy", "true");
    try {
      const response = await fetch(href, { signal });
      if (!response.ok) return;
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      if (signal.aborted) return;

      const known = new Set([...grid.querySelectorAll<HTMLElement>(PAGE)].map((page) => page.dataset.url));
      for (const page of doc.querySelectorAll<HTMLElement>(`${PAGES} > ${PAGE}`)) {
        if (known.has(page.dataset.url)) continue;
        const added = document.importNode(page, true);
        grid.append(added);
        this.#reading?.observe(added);
      }
      this.#pointMoreAt(doc.querySelector(MORE)?.getAttribute("href") ?? null);
    } catch {
      // Offline or aborted: leave the link as it is, it still works.
    } finally {
      grid.removeAttribute("aria-busy");
    }
  }

  /**
   * Moves the link to the following spread, or removes it after the last one.
   *
   * @param next - The following spread's URL, or null when there is none.
   */
  #pointMoreAt(next: string | null): void {
    if (!this.#more) return;
    if (next) {
      this.#more.setAttribute("href", next);
      return;
    }
    (this.#more.closest(".book-more") ?? this.#more).remove();
    this.#more = null;
    this.#nearEnd?.disconnect();
  }

  /** Observes the link again, so one still near the viewport after a load triggers the next. */
  #rewatchMore(): void {
    if (!this.#more || !this.#nearEnd) return;
    this.#nearEnd.unobserve(this.#more);
    this.#nearEnd.observe(this.#more);
  }

  /**
   * Loads the next spread when the link comes near the viewport.
   *
   * @param entries - What the observer saw.
   */
  #onNearEnd = (entries: IntersectionObserverEntry[]): void => {
    if (entries.some((entry) => entry.isIntersecting)) void this.loadNext();
  };

  /**
   * Keeps the address on the page crossing the middle of the viewport, without adding history.
   *
   * @param entries - What the observer saw.
   */
  #onReading = (entries: IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const url = (entry.target as HTMLElement).dataset.url;
      if (entry.isIntersecting && url && url !== location.pathname) history.replaceState(history.state, "", url);
    }
  };
}

/**
 * Tells whether a link stays on this site.
 *
 * @param href - The link's href, relative or absolute.
 * @returns True when it resolves to this page's origin.
 */
function isSameOrigin(href: string): boolean {
  try {
    return new URL(href, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

if (!customElements.get("book-pages")) customElements.define("book-pages", BookPages);
