/**
 * PROTOTYPE E, unrefined: kept to be reused and refined.
 *
 * Which Button? A shell game. Three cups, one per source, each hiding a
 * Button. They lift once to show three Buttons that look the same, drop,
 * and shuffle. The reader picks a cup; it lifts and names its source, then
 * the other two lift too: every cup had a Button, each a little different.
 *
 * Trigger: scroll into view starts the show; a click or tap (or Enter on a
 * focused cup) is the reader's guess. Reduced motion: no shuffle, no lift
 * animation; cups open in place.
 * Markdown, each tag alone on its line (else markdown-it wraps it in a <p>):
 *   <proto-which-button sources="A|B|C">
 *   caption (the no-JS fallback)
 *   </proto-which-button>
 */
import { onceInViewport, prefersReducedMotion } from "../_helpers/motion.ts";

const CSS = `
proto-which-button figure { margin: 0; display: block; }
proto-which-button { display: block; margin-block: 2.5rem; }
.pw-table { position: relative; height: 12rem; border-bottom: 1px solid var(--color-border); }
.pw-slot { position: absolute; top: 0; bottom: 0; width: 33.333%; display: grid; justify-items: center; align-content: end;
  left: calc(var(--slot) * 33.333%); transition: left .32s cubic-bezier(.5, 0, .3, 1); }
.pw-btn { padding: .5em 1em; color: #fff; font: 600 14px/1.2 var(--font-serif); white-space: nowrap; margin-bottom: .6rem; }
.pw-btn.s0 { background: var(--color-accent); border-radius: .375em; }
.pw-btn.s1 { background: oklch(from var(--color-accent) calc(l - .06) c calc(h + 25)); border-radius: 2px; padding: .45em 1.1em; font-weight: 700; }
.pw-btn.s2 { background: oklch(from var(--color-accent) l calc(c * .8) calc(h - 30)); border-radius: 999px; font-family: system-ui, sans-serif;
  box-shadow: 0 3px 10px oklch(from var(--color-accent) l c h / .45); }
.pw-cup { position: absolute; bottom: 0; inset-inline: 0; margin-inline: auto; width: 6.5rem; height: 6.5rem; cursor: pointer; border: 0; padding: 0;
  background: var(--color-foreground); clip-path: polygon(14% 0, 86% 0, 100% 100%, 0 100%);
  border-radius: 6px 6px 0 0; transition: translate .35s cubic-bezier(.3, 1.4, .5, 1); }
.pw-cup:focus-visible { outline: 3px solid var(--color-accent); outline-offset: 4px; }
.pw-slot.up .pw-cup { translate: 0 -5.25rem; }
.pw-name { position: absolute; bottom: 3.4rem; white-space: nowrap; font: 12px/1.2 var(--font-mono); color: var(--color-muted); opacity: 0; transition: opacity .3s; }
.pw-slot.named .pw-name { opacity: 1; }
.pw-say { min-height: 1.5em; margin-top: .75rem; font: 13px/1.4 var(--font-mono); color: var(--color-secondary); }
.pw-say button { font: inherit; color: var(--color-accent); background: none; border: 0; padding: 0; text-decoration: underline; cursor: pointer; }
proto-which-button figcaption { margin-top: .25rem; font-style: italic; color: var(--color-secondary); }
@media (prefers-reduced-motion: reduce) { .pw-slot, .pw-cup { transition: none; } }
`;

const sheet = new CSSStyleSheet();
sheet.replaceSync(CSS);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

const NOTES = ["designed", "shipped", "regenerated"];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class ProtoWhichButton extends HTMLElement {
  #slots: HTMLElement[] = [];
  #say?: HTMLElement;
  #busy = true;
  #unobserve?: () => void;

  /** Sets the table and waits for the reader. */
  connectedCallback(): void {
    if (this.#slots.length) return;
    const sources = (this.getAttribute("sources") ?? "Figma|Code|Magic Patterns").split("|");
    const figure = document.createElement("figure");
    const table = document.createElement("div");
    table.className = "pw-table";
    sources.forEach((source, i) => {
      const slot = document.createElement("div");
      slot.className = "pw-slot";
      slot.style.setProperty("--slot", String(i));
      slot.innerHTML = `<span class="pw-name">${source} · ${NOTES[i] ?? ""}</span><span class="pw-btn s${i}" aria-hidden="true">Button</span><button class="pw-cup" type="button" aria-label="Cup"></button>`;
      slot.querySelector("button")!.addEventListener("click", () => this.#pick(slot));
      table.append(slot);
      this.#slots.push(slot);
    });
    this.#say = document.createElement("p");
    this.#say.className = "pw-say";
    this.#say.setAttribute("aria-live", "polite");
    const caption = document.createElement("figcaption");
    caption.append(...this.childNodes);
    figure.append(table, this.#say, caption);
    this.append(figure);
    this.#unobserve = onceInViewport(this, () => this.#show(), 0.7);
  }

  /** Mirrors connectedCallback. */
  disconnectedCallback(): void {
    this.#unobserve?.();
  }

  async #show(): Promise<void> {
    this.#busy = true;
    this.#slots.forEach((slot) => slot.classList.remove("named"));
    this.#tell("Three Buttons.");
    if (!prefersReducedMotion()) {
      this.#slots.forEach((slot) => slot.classList.add("up"));
      await wait(1300);
      this.#slots.forEach((slot) => slot.classList.remove("up"));
      await wait(500);
      for (const [a, b] of [[0, 2], [1, 2], [0, 1], [0, 2]]) {
        this.#swap(a, b);
        await wait(380);
      }
    }
    this.#busy = false;
    this.#tell("Which one is the Button?");
  }

  /** Swaps the cups standing at positions a and b. */
  #swap(a: number, b: number): void {
    const at = (pos: number) => this.#slots.find((slot) => slot.style.getPropertyValue("--slot") === String(pos))!;
    const [sa, sb] = [at(a), at(b)];
    sa.style.setProperty("--slot", String(b));
    sb.style.setProperty("--slot", String(a));
  }

  async #pick(slot: HTMLElement): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    slot.classList.add("up", "named");
    this.#tell(`You picked ${slot.querySelector(".pw-name")!.textContent!.split(" · ")[0]}.`);
    await wait(prefersReducedMotion() ? 0 : 900);
    this.#slots.forEach((other) => other.classList.add("up", "named"));
    this.#tell("Every cup had a Button. Products picked whichever they found first.", true);
  }

  #tell(text: string, again = false): void {
    if (!this.#say) return;
    this.#say.textContent = text;
    if (!again) return;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "shuffle again";
    button.addEventListener("click", () => {
      this.#slots.forEach((slot) => slot.classList.remove("up"));
      setTimeout(() => this.#show(), 400);
    });
    this.#say.append(" ", button);
  }
}

customElements.define("proto-which-button", ProtoWhichButton);
