/**
 * <proto-loupe>: the x-ray loupe. A small dark-mode form, the way a user saw
 * it. A lens follows the pointer (or a finger dragging sideways) and shows,
 * inside its circle, where each part's values came from. Outside the lens the
 * screen looks fine, which is the point.
 *
 * Trigger: the pointer over the screen (mouse hover, touch drag). Focus (Tab,
 * or a tap or click) opens the lens over the whole form.
 * Reduced motion: the same, the lens just opens and closes without growing.
 *
 * Styles live in src/_includes/css/proto-loupe.css, inlined by the page. The
 * form is fixed: two input stacks, a checkbox, a button. The words are the
 * author's, so they come from attributes: `labels` is what the user saw on
 * the checkbox and the button; `sources` is what the lens shows on the two
 * fields, the checkbox and the button; `note` points at the checkbox.
 * Markdown, each tag alone on its line (else markdown-it wraps it in a <p>):
 *   inlineStyles: ["css/proto-loupe.css"]
 *   pageModules: ["/components/proto-loupe.js"]
 *   ---
 *   <proto-loupe labels="Remember me|Save" sources="input stack A|input stack B|#fff, typed by hand|primary → which one?" note="← white in dark mode">
 *   caption (the no-JS fallback)
 *   </proto-loupe>
 */
let captionCount = 0;

/** One element of the form, with its class and text. */
function part(tag: string, className: string, text = ""): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** The form's four rows: two fields, the checkbox with its label, the button. `aside` follows the checkbox. */
function form(className: string, [fieldA, fieldB, box, button]: string[], boxLabel: string, aside?: HTMLElement): HTMLElement {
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

  /** Builds the screen and its x-ray around the authored caption and moves the lens with the pointer. */
  connectedCallback(): void {
    const [boxLabel = "", buttonLabel = ""] = (this.getAttribute("labels") ?? "").split("|");
    const sources = (this.getAttribute("sources") ?? "").split("|");
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    const caption = document.createElement("figcaption");
    caption.id = `pl-caption-${++captionCount}`;
    this.#fallback = [...this.childNodes];
    caption.append(...this.#fallback);

    // Focusable so the keyboard can open the lens; screen readers get the caption and the x-ray's words.
    const stage = part("div", "pl-stage");
    stage.tabIndex = 0;
    stage.setAttribute("role", "group");
    stage.setAttribute("aria-labelledby", caption.id);
    const ui = form("pl-ui", ["", "", "", buttonLabel], boxLabel);
    ui.setAttribute("aria-hidden", "true");
    const ring = part("span", "pl-ring");
    ring.setAttribute("aria-hidden", "true");
    stage.append(ui, form("pl-xray", sources, "", part("span", "pl-note", this.getAttribute("note") ?? "")), ring);

    const follow = (event: PointerEvent) => {
      const box = stage.getBoundingClientRect();
      stage.style.setProperty("--x", `${event.clientX - box.left}px`);
      stage.style.setProperty("--y", `${event.clientY - box.top}px`);
      stage.dataset.lens = "";
    };
    const leave = () => delete stage.dataset.lens;
    stage.addEventListener("pointermove", follow, { signal });
    stage.addEventListener("pointerdown", follow, { signal });
    stage.addEventListener("pointerleave", leave, { signal });
    stage.addEventListener("pointercancel", leave, { signal });

    const figure = document.createElement("figure");
    figure.append(stage, caption);
    this.append(figure);
  }

  /** Mirrors connectedCallback: drops the listeners and gives the caption back. */
  disconnectedCallback(): void {
    this.#abort?.abort();
    this.replaceChildren(...this.#fallback);
    this.#fallback = [];
  }
}

customElements.define("proto-loupe", ProtoLoupe);
