/**
 * PROTOTYPE, unrefined: dev-only tool for reviewing the prototype figures.
 *
 * Floating bar that walks the `<proto-*>` figures on the page: ← / → (buttons
 * or keys) scroll to the previous / next one and write `?variant=<tag>` so a
 * link lands on it. The figures are re-queried on every step because
 * <book-pages> appends later spreads after load. Localhost only.
 */

const CSS = `
:host { position: fixed; bottom: 1rem; left: 50%; translate: -50% 0; z-index: 50;
  display: flex; align-items: center; gap: .25rem; padding: .25rem; border-radius: 999px;
  background: #111; color: #fff; font: 13px/1 ui-monospace, Menlo, monospace; box-shadow: 0 6px 24px rgb(0 0 0 / .35); }
button { all: unset; cursor: pointer; padding: .5rem .75rem; border-radius: 999px; }
button:hover, button:focus-visible { background: #333; }
span { padding-inline: .5rem; min-width: 18ch; text-align: center; }
`;

const NAMES: Record<string, string> = {
  "proto-misregister": "A · Misregistration (scroll scrub, CSS only)",
  "proto-loupe": "B · X-ray loupe (pointer / drag)",
  "proto-tilt": "C · Pinned vs loose (hover / tap / shake)",
  "proto-drift": "D · Drift while unchecked (time / hover)",
  "proto-which-button": "E · Which Button? (tap)",
};

/** Every prototype figure on the page right now, in document order. */
function figures(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(Object.keys(NAMES).join(","))];
}

class ProtoSwitcher extends HTMLElement {
  #index = -1;
  #label!: HTMLSpanElement;

  /** Builds the bar and lands on `?variant=` if it is set. */
  connectedCallback(): void {
    const root = this.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    root.innerHTML = `<button data-step="-1" aria-label="Previous prototype">←</button><span>prototypes</span><button data-step="1" aria-label="Next prototype">→</button>`;
    this.#label = root.querySelector("span")!;
    root.addEventListener("click", (event) => {
      const step = (event.target as HTMLElement).closest("button")?.dataset.step;
      if (step) this.go(Number(step));
    });
    document.addEventListener("keydown", this.#onKey);

    const wanted = new URLSearchParams(location.search).get("variant");
    if (wanted) {
      // The figure may sit on a spread <book-pages> has not appended yet; try for a while.
      let tries = 0;
      const find = () => {
        const index = figures().findIndex((figure) => figure.localName === wanted);
        if (index >= 0) this.#show(index);
        else if (++tries < 20) setTimeout(find, 250);
      };
      find();
    }
  }

  /** Drops the key listener. */
  disconnectedCallback(): void {
    document.removeEventListener("keydown", this.#onKey);
  }

  #onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable], proto-tilt")) return;
    if (event.key === "ArrowRight") this.go(1);
    if (event.key === "ArrowLeft") this.go(-1);
  };

  /** Moves `step` figures forward or back, wrapping around. */
  go(step: number): void {
    const count = figures().length;
    if (!count) return;
    this.#show((this.#index + step + count) % count);
  }

  #show(index: number): void {
    const list = figures();
    const figure = list[index];
    if (!figure) return;
    this.#index = index;
    this.#label.textContent = `${index + 1}/${list.length} ${NAMES[figure.localName]}`;
    figure.scrollIntoView({ behavior: "smooth", block: "center" });
    figure.animate([{ outline: "2px dashed currentColor" }, { outline: "2px dashed transparent" }], { duration: 1200 });
    const url = new URL(location.href);
    url.searchParams.set("variant", figure.localName);
    history.replaceState(null, "", url);
  }
}

customElements.define("proto-switcher", ProtoSwitcher);
if (["localhost", "127.0.0.1"].includes(location.hostname)) {
  document.body.append(document.createElement("proto-switcher"));
}
