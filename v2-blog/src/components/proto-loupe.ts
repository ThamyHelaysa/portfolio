/**
 * <proto-loupe>: the x-ray loupe. It draws a small dark-mode form as a user
 * saw it. A lens follows the pointer, or a finger dragging sideways, and shows
 * inside its circle where each part's values came from. The screen outside
 * the lens looks fine, and the figure depends on that contrast.
 *
 * Trigger: the pointer over the screen (mouse hover, touch drag). Focus from
 * Tab, a tap or a click opens the lens over the whole form. With reduced
 * motion the lens opens and closes without a transition.
 *
 * Styles live in src/_includes/css/proto-loupe.css, inlined by the page. The
 * form has two input stacks, a checkbox and a button. The author writes the
 * words, so they come from attributes. `labels` holds the checkbox and button
 * text the user saw. `sources` holds what the lens shows on the two fields,
 * the checkbox and the button. `note` sits beside the checkbox under the lens.
 * In markdown, put each tag alone on its line, or markdown-it wraps it in a <p>:
 *   inlineStyles: ["css/proto-loupe.css"]
 *   pageModules: ["/components/proto-loupe.js"]
 *   ---
 *   <proto-loupe labels="Remember me|Save" sources="input stack A|input stack B|#fff, typed by hand|primary → which one?" note="← white in dark mode">
 *   caption (the no-JS fallback)
 *   </proto-loupe>
 */
let captionCount = 0;

/** Sets text through textContent, so author text from attributes cannot inject markup. */
function part(tag: string, className: string, text = ""): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Builds one copy of the form. The screen and the x-ray each get a copy. When given, `aside` replaces the checkbox label. */
function form(className: string, [fieldA, fieldB, box, button]: string[], boxLabel: string, aside?: HTMLElement): HTMLElement {
  /** Gives every row the field height, so the screen and x-ray rows line up under the lens. */
  const row = (...children: HTMLElement[]) => {
    const node = part("div", "pl-row");
    node.append(...children);
    return node;
  };
  const layer = part("div", className);
  layer.append(
    row(part("span", "pl-field", fieldA)),
    row(part("span", "pl-field line", fieldB)),
    row(part("span", "pl-box", box), aside ?? part("span", "", boxLabel)),
    part("span", "pl-button", button),
  );
  return layer;
}

export class ProtoLoupe extends HTMLElement {
  #fallback: Node[] = [];
  #abort?: AbortController;

  /** Moves the authored children into a figcaption, so the no-JS fallback becomes the figure's caption. */
  connectedCallback(): void {
    const [boxLabel = "", buttonLabel = ""] = (this.getAttribute("labels") ?? "").split("|");
    const sources = (this.getAttribute("sources") ?? "").split("|");
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    const caption = document.createElement("figcaption");
    caption.id = `pl-caption-${++captionCount}`;
    this.#fallback = [...this.childNodes];
    caption.append(...this.#fallback);

    // Focus opens the lens over the whole form (`:focus` in proto-loupe.css).
    // Screen readers read the caption and the x-ray, so the screen copy and the ring are hidden from them.
    const stage = part("div", "pl-stage");
    stage.tabIndex = 0;
    stage.setAttribute("role", "group");
    stage.setAttribute("aria-labelledby", caption.id);
    const ui = form("pl-ui", ["", "", "", buttonLabel], boxLabel);
    ui.setAttribute("aria-hidden", "true");
    const ring = part("span", "pl-ring");
    ring.setAttribute("aria-hidden", "true");
    stage.append(ui, form("pl-xray", sources, "", part("span", "pl-note", this.getAttribute("note") ?? "")), ring);

    /** Stores the pointer relative to the stage, because the clip circle and the ring are placed in the stage's box. */
    const follow = (event: PointerEvent) => {
      const box = stage.getBoundingClientRect();
      stage.style.setProperty("--x", `${event.clientX - box.left}px`);
      stage.style.setProperty("--y", `${event.clientY - box.top}px`);
      stage.dataset.lens = "";
    };
    /** Also runs on pointercancel, so a touch drag the browser takes over for scrolling closes the lens. */
    const leave = () => delete stage.dataset.lens;
    stage.addEventListener("pointermove", follow, { signal });
    stage.addEventListener("pointerdown", follow, { signal });
    stage.addEventListener("pointerleave", leave, { signal });
    stage.addEventListener("pointercancel", leave, { signal });

    const figure = document.createElement("figure");
    figure.append(stage, caption);
    this.append(figure);
  }

  /** Restores the authored children, so a reconnect builds the figure again from them. */
  disconnectedCallback(): void {
    this.#abort?.abort();
    this.replaceChildren(...this.#fallback);
    this.#fallback = [];
  }
}

customElements.define("proto-loupe", ProtoLoupe);
