/**
 * <proto-misregister>: misregistration. One word printed from three plates.
 * It arrives in register and looks like one word; as the reader scrolls past,
 * the plates slip apart and each shows the name of the source it came from.
 * Scrolling back puts them in register again. The motion is pure CSS
 * (`animation-timeline: view()`); this module only clones the word into its
 * plates.
 *
 * Trigger: scroll position, scrubbed both ways (no JS observer, no rAF).
 * Reduced motion, or no scroll timelines: the plates sit apart, labels shown.
 *
 * Styles live in src/_includes/css/proto-misregister.css, inlined by the page;
 * it inks three plates. The words are the author's, so they come from
 * attributes. Markdown, each tag alone on its line (else markdown-it wraps it
 * in a <p>):
 *   inlineStyles: ["css/proto-misregister.css"]
 *   pageModules: ["/components/proto-misregister.js"]
 *   ---
 *   <proto-misregister word="primary" plates="legacy CSS|Figma variables|MUI theme">
 *   caption (the no-JS fallback)
 *   </proto-misregister>
 */
export class ProtoMisregister extends HTMLElement {
  #fallback: Node[] = [];

  /** Wraps the authored caption in a figure and prints the word once per plate above it. */
  connectedCallback(): void {
    const word = this.getAttribute("word") ?? "";
    const plates = (this.getAttribute("plates") ?? "").split("|");

    const stage = document.createElement("div");
    stage.className = "pm-stage";
    stage.setAttribute("aria-hidden", "true"); // the caption says it; three copies of the word would be read three times
    for (const label of plates) {
      const plate = document.createElement("span");
      plate.className = "pm-plate";
      plate.dataset.label = label;
      plate.textContent = word;
      stage.append(plate);
    }

    const caption = document.createElement("figcaption");
    this.#fallback = [...this.childNodes];
    caption.append(...this.#fallback);
    const figure = document.createElement("figure");
    figure.append(stage, caption);
    this.append(figure);
  }

  /** Puts the authored caption back in place of the figure. */
  disconnectedCallback(): void {
    this.replaceChildren(...this.#fallback);
    this.#fallback = [];
  }
}

customElements.define("proto-misregister", ProtoMisregister);
