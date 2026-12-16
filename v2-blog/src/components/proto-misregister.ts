/**
 * PROTOTYPE A, unrefined: kept to be reused and refined.
 *
 * Misregistration. One word printed from three plates. It arrives in register
 * and looks like one word; as the reader scrolls past, the plates slip apart
 * and each shows the name of the source it came from. Scrolling back puts
 * them in register again. The motion is pure CSS (`animation-timeline:
 * view()`); this module only clones the word into its plates.
 *
 * Trigger: scroll position, scrubbed both ways (no JS observer, no rAF).
 * Fallback: no scroll timelines, or reduced motion, shows the plates apart.
 * Markdown, each tag alone on its line (else markdown-it wraps it in a <p>):
 *   <proto-misregister word="primary" plates="A|B|C">
 *   caption (the no-JS fallback)
 *   </proto-misregister>
 */

const CSS = `
proto-misregister figure { margin: 0; display: block; }
proto-misregister { display: block; margin-block: 2.5rem; }
.pm-stage { display: grid; place-items: center; height: 7.5rem; isolation: isolate;
  font-family: var(--font-serif); font-style: italic; font-size: 5rem; line-height: 1; }
.pm-plate { grid-area: 1 / 1; position: relative; color: var(--c); mix-blend-mode: multiply;
  animation: pm-slip linear both; animation-timeline: view(); animation-range: entry 60% exit 10%; }
[data-theme="dark"] .pm-plate { mix-blend-mode: screen; }
.pm-plate:nth-child(1) { --c: oklch(from var(--color-accent) l c h); --dx: -1; --dy: .5; --r: -2.5deg; }
.pm-plate:nth-child(2) { --c: oklch(from var(--color-accent) l c calc(h + 60)); --dx: 1.1; --dy: -.4; --r: 1.5deg; }
.pm-plate:nth-child(3) { --c: oklch(from var(--color-accent) calc(l - .1) c calc(h - 60)); --dx: .1; --dy: 1; --r: .8deg; }
.pm-plate::after { content: attr(data-label); position: absolute; left: 50%; top: 100%; translate: -50% .15em;
  font: .75rem/1 var(--font-mono); font-style: normal; white-space: nowrap; color: var(--c);
  opacity: var(--label, 0); }
.pm-plate:nth-child(1)::after { translate: -140% -.4em; }
.pm-plate:nth-child(2)::after { top: -.2em; translate: 30% -100%; }
@keyframes pm-slip {
  0%, 30% { translate: 0 0; rotate: 0deg; --label: 0; }
  70%, 100% { translate: calc(var(--dx) * .2em) calc(var(--dy) * .2em); rotate: var(--r); --label: 1; }
}
@property --label { syntax: "<number>"; inherits: true; initial-value: 0; }
proto-misregister figcaption { margin-top: 1.25rem; text-align: center; font-style: italic; color: var(--color-secondary); }
@supports not (animation-timeline: view()) {
  .pm-plate { animation: none; translate: calc(var(--dx) * .2em) calc(var(--dy) * .2em); rotate: var(--r); --label: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .pm-plate { animation: none; translate: calc(var(--dx) * .2em) calc(var(--dy) * .2em); rotate: var(--r); --label: 1; }
}
`;

const sheet = new CSSStyleSheet();
sheet.replaceSync(CSS);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

class ProtoMisregister extends HTMLElement {
  /** Wraps the author's caption in a figure and adds the three plates. */
  connectedCallback(): void {
    if (this.querySelector(".pm-stage")) return;
    const word = this.getAttribute("word") ?? "primary";
    const plates = (this.getAttribute("plates") ?? "one|two|three").split("|");

    const figure = document.createElement("figure");
    const stage = document.createElement("div");
    stage.className = "pm-stage";
    stage.setAttribute("aria-hidden", "true");
    for (const label of plates) {
      const plate = document.createElement("span");
      plate.className = "pm-plate";
      plate.dataset.label = label;
      plate.textContent = word;
      stage.append(plate);
    }
    const caption = document.createElement("figcaption");
    caption.append(...this.childNodes);
    figure.append(stage, caption);
    this.append(figure);
  }
}

customElements.define("proto-misregister", ProtoMisregister);
