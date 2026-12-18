/**
 * <proto-drift>: drift while unchecked. It wraps the audit list itself. While
 * the list is on screen, each line slowly slips off its grid, a little offset
 * and a little turn, so slow you notice it late. Hovering, focusing or tapping
 * a line checks it and it snaps back; the button checks them all. Nothing else
 * stops it, the way nothing in CI stopped the real drift.
 *
 * Trigger: time while visible (an IntersectionObserver gates a rAF loop);
 * hover, focus or tap checks one line. Reduced motion: no drift and no bar.
 *
 * Styles live in src/_includes/css/proto-drift.css, inlined by the page. The
 * words are the author's, so they come from attributes: `button` labels the
 * button that checks every line, and `clock` leads the age of the oldest
 * unchecked line. Markdown: the opening tag, a blank line, the list, a blank
 * line, the closing tag (inside a list item, indent the block to its content):
 *   inlineStyles: ["css/proto-drift.css"]
 *   pageModules: ["/components/proto-drift.js"]
 *   ---
 *   <proto-drift button="run the check" clock="oldest unchecked line:">
 *
 *   - the list
 *
 *   </proto-drift>
 */
import { prefersReducedMotion } from "../_helpers/motion.ts";

const FULL_DRIFT_MS = 40_000;
const STAGGER_MS = 40;
// Lines hold block content (nested lists, figures and their asides) that is not part of the line and must not drift twice.
const BLOCKS = new Set(["UL", "OL", "P", "ASIDE"]);
const SECONDS = new Intl.NumberFormat(document.documentElement.lang || undefined, {
  style: "unit",
  unit: "second",
  unitDisplay: "narrow",
  maximumFractionDigits: 0,
});

/** Eases in, so a line sits still for the first seconds and the drift is noticed late, as it was in the code. */
export function driftAt(ageMs: number): number {
  return Math.min(1, ageMs / FULL_DRIFT_MS) ** 2;
}

interface Line {
  node: HTMLElement;
  checkedAt: number;
  /** When a pending check lands. The button staggers its checks, and the loop lands them, so no timer outlives the element. */
  checkAt: number;
}

export class ProtoDrift extends HTMLElement {
  #lines: Line[] = [];
  #frame = 0;
  #visible = false;
  #bar?: HTMLElement;
  #clock?: HTMLElement;
  #observer?: IntersectionObserver;
  #abort?: AbortController;

  /** Wraps each line of the list in a span and starts the clock when the list shows. */
  connectedCallback(): void {
    if (prefersReducedMotion()) return;
    for (const li of this.querySelectorAll("li")) this.#collect(li);
    const now = performance.now();
    for (const line of this.#lines) {
      line.checkedAt = now;
      const s = line.node.style;
      s.setProperty("--pd-dx", (Math.random() * 2 - 1).toFixed(2));
      s.setProperty("--pd-dy", (Math.random() * 2 - 1).toFixed(2));
      s.setProperty("--pd-turn", (Math.random() * 2 - 1).toFixed(2));
    }

    this.#abort = new AbortController();
    const { signal } = this.#abort;
    this.#clock = document.createElement("span");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = this.getAttribute("button") ?? "";
    button.addEventListener("click", () => this.#lines.forEach((line, i) => (line.checkAt = performance.now() + i * STAGGER_MS)), { signal });
    this.#bar = document.createElement("div");
    this.#bar.className = "pd-bar";
    this.#bar.append(this.#clock, button);
    this.prepend(this.#bar);

    for (const type of ["pointerover", "pointerdown", "focusin"]) this.addEventListener(type, this.#onTouch, { signal });

    this.#observer = new IntersectionObserver(([entry]) => {
      this.#visible = entry.isIntersecting;
      if (this.#visible && !this.#frame) this.#frame = requestAnimationFrame(this.#tick);
    });
    this.#observer.observe(this);
  }

  /** Unwraps the lines and removes the bar, so the list is the author's again and a reconnect wraps it once. */
  disconnectedCallback(): void {
    this.#observer?.disconnect();
    this.#abort?.abort();
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#visible = false;
    this.#bar?.remove();
    for (const { node } of this.#lines) node.replaceWith(...node.childNodes);
    this.#lines = [];
  }

  /** A line is a paragraph, or the inline run of a tight list item, outside its block children. */
  #collect(li: Element): void {
    let run: Node[] = [];
    for (const child of [...li.childNodes]) {
      const tag = child instanceof Element ? child.tagName : "";
      if (!BLOCKS.has(tag) && !tag.startsWith("PROTO-")) {
        run.push(child);
        continue;
      }
      this.#wrap(run);
      run = [];
      if (tag === "P") this.#wrap([...child.childNodes]);
    }
    this.#wrap(run);
  }

  /** Wraps the nodes in one span, so the line moves as a unit and unwrapping leaves the author's markup as it was. */
  #wrap(nodes: Node[]): void {
    if (!nodes.some((node) => node.textContent?.trim())) return;
    const span = document.createElement("span");
    span.className = "pd-line";
    nodes[0].parentNode!.insertBefore(span, nodes[0]);
    span.append(...nodes);
    this.#lines.push({ node: span, checkedAt: 0, checkAt: Infinity });
  }

  /** Checks the line under the pointer or focus; the CSS transition springs it back. */
  #onTouch = (event: Event) => {
    const node = (event.target as Element).closest?.(".pd-line");
    const line = this.#lines.find((l) => l.node === node);
    if (line) line.checkAt = performance.now();
  };

  /** Moves every line to its drift for its age, and stops once the list leaves the screen. */
  #tick = () => {
    if (!this.#visible) return void (this.#frame = 0);
    const now = performance.now(); // not the rAF timestamp: checks are stamped with performance.now() outside the loop
    let oldest = 0;
    for (const line of this.#lines) {
      if (line.checkAt <= now) [line.checkedAt, line.checkAt] = [line.checkAt, Infinity];
      oldest = Math.max(oldest, now - line.checkedAt);
      line.node.style.setProperty("--pd-d", driftAt(now - line.checkedAt).toFixed(3));
    }
    this.#clock!.textContent = `${this.getAttribute("clock") ?? ""} ${SECONDS.format(oldest / 1000)}`;
    this.#frame = requestAnimationFrame(this.#tick);
  };
}

customElements.define("proto-drift", ProtoDrift);
