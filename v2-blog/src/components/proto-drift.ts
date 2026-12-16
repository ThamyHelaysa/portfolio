/**
 * PROTOTYPE D, unrefined: kept to be reused and refined.
 *
 * Drift while unchecked. Wraps the audit list itself. While the list is on
 * screen, each line slowly slips off its grid: a little offset, a little
 * rotation, so slow you notice it late. Hovering, focusing or tapping a line
 * "checks" it and it snaps back; the button checks them all. Nothing else
 * stops it, the way nothing in CI stopped the real drift.
 *
 * Trigger: time while visible (IntersectionObserver gates a rAF loop);
 * hover / focus / tap reset per line. Reduced motion: no drift at all.
 * Markdown: <proto-drift> + blank line + the list + blank line + </proto-drift>
 * Nested <proto-*> figures and sub-lists are skipped, so they don't drift twice.
 */
import { prefersReducedMotion } from "../_helpers/motion.ts";

const CSS = `
proto-drift { display: block; }
.pd-bar { display: flex; gap: 1rem; align-items: baseline; font: 12px/1.4 var(--font-mono); color: var(--color-muted); }
.pd-bar button { font: inherit; color: var(--color-accent); background: none; border: 0; padding: 0; text-decoration: underline; cursor: pointer; }
.pd-line { display: block; transform-origin: 0 50%;
  translate: calc(var(--d, 0) * var(--dx) * 1em) calc(var(--d, 0) * var(--dy) * .35em);
  rotate: calc(var(--d, 0) * var(--r) * 1deg); }
p.pd-line { display: block; }
.pd-line.snap { transition: translate .5s cubic-bezier(.2, 1.6, .4, 1), rotate .5s cubic-bezier(.2, 1.6, .4, 1); }
`;

const sheet = new CSSStyleSheet();
sheet.replaceSync(CSS);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

const FULL_DRIFT_MS = 40_000; // time for an unchecked line to reach its full drift
const SKIP = new Set(["UL", "OL", "P"]);

interface Line {
  node: HTMLElement;
  checkedAt: number;
}

class ProtoDrift extends HTMLElement {
  #lines: Line[] = [];
  #frame = 0;
  #visible = false;
  #status?: HTMLElement;
  #observer?: IntersectionObserver;

  /** Splits the list into lines and starts the clock when it shows. */
  connectedCallback(): void {
    if (this.#lines.length || prefersReducedMotion()) return;
    for (const li of this.querySelectorAll("li")) this.#collect(li);
    const now = performance.now();
    for (const line of this.#lines) {
      line.checkedAt = now;
      const s = line.node.style;
      s.setProperty("--dx", (Math.random() * 2 - 1).toFixed(2));
      s.setProperty("--dy", (Math.random() * 2 - 1).toFixed(2));
      s.setProperty("--r", (Math.random() * 3 - 1.5).toFixed(2));
    }

    const bar = document.createElement("div");
    bar.className = "pd-bar";
    bar.innerHTML = `<span>last check: never</span><button type="button">run the check</button>`;
    this.#status = bar.querySelector("span")!;
    bar.querySelector("button")!.addEventListener("click", () => this.#lines.forEach((line, i) => setTimeout(() => this.#check(line), i * 40)));
    this.prepend(bar);

    this.addEventListener("pointerover", this.#onTouch);
    this.addEventListener("focusin", this.#onTouch);
    this.addEventListener("pointerdown", this.#onTouch);

    this.#observer = new IntersectionObserver(([entry]) => {
      this.#visible = entry.isIntersecting;
      if (this.#visible && !this.#frame) {
        this.#frame = requestAnimationFrame(this.#tick);
      }
    });
    this.#observer.observe(this);
  }

  /** Mirrors connectedCallback. */
  disconnectedCallback(): void {
    this.#observer?.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  /** A line is a paragraph, or the inline run of a tight list item, outside nested lists and figures. */
  #collect(li: Element): void {
    let run: Node[] = [];
    const flush = () => {
      if (!run.some((node) => node.textContent?.trim())) return void (run = []);
      const span = document.createElement("span");
      span.className = "pd-line";
      li.insertBefore(span, run[0]);
      span.append(...run);
      this.#lines.push({ node: span, checkedAt: 0 });
      run = [];
    };
    for (const child of [...li.childNodes]) {
      const tag = child instanceof Element ? child.tagName : "";
      if (SKIP.has(tag) || tag.startsWith("PROTO-")) {
        flush();
        if (tag === "P") {
          (child as HTMLElement).classList.add("pd-line");
          this.#lines.push({ node: child as HTMLElement, checkedAt: 0 });
        }
      } else run.push(child);
    }
    flush();
  }

  #onTouch = (event: Event) => {
    const node = (event.target as Element).closest?.(".pd-line");
    const line = this.#lines.find((l) => l.node === node);
    if (line) this.#check(line);
  };

  #check(line: Line): void {
    line.checkedAt = performance.now();
    line.node.classList.add("snap");
    line.node.style.setProperty("--d", "0");
    setTimeout(() => line.node.classList.remove("snap"), 500);
  }

  #tick = (now: number) => {
    if (!this.#visible) return void (this.#frame = 0);
    let oldest = 0;
    for (const line of this.#lines) {
      if (line.node.classList.contains("snap")) continue;
      const age = now - line.checkedAt;
      oldest = Math.max(oldest, age);
      const t = Math.min(1, age / FULL_DRIFT_MS);
      line.node.style.setProperty("--d", (t * t).toFixed(3)); // ease-in: invisible at first
    }
    if (this.#status) this.#status.textContent = `oldest unchecked line: ${Math.round(oldest / 1000)}s`;
    this.#frame = requestAnimationFrame(this.#tick);
  };
}

customElements.define("proto-drift", ProtoDrift);
