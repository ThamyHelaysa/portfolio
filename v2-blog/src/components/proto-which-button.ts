/**
 * <proto-which-button>: a shell game. Three cups, one per source, each hide a
 * Button. They lift to show three Buttons that look alike, drop, and shuffle.
 * The reader picks a cup, and it names its source. Then the other two lift
 * too: every cup had a Button, each a little different, so no guess was right.
 *
 * Trigger: scrolling into view starts the show; a click, tap or Enter on a cup
 * is the guess. With reduced motion the cups never shuffle, and they open
 * without a transition.
 *
 * Styles live in src/_includes/css/proto-which-button.css, inlined by the page.
 * There are always three cups. The author writes the words, so they come from
 * attributes. `sources` and `notes` name each cup's source and what it did to
 * the Button. `button` is the text on the Buttons, `cup` names a cup to screen
 * readers, and `again` labels the replay. `say` holds the lines under the cups:
 * the opening, the question, the lead before the picked source, and the reveal.
 * In markdown, put each tag alone on its line, or markdown-it wraps it in a <p>:
 *   inlineStyles: ["css/proto-which-button.css"]
 *   pageModules: ["/components/proto-which-button.js"]
 *   ---
 *   <proto-which-button sources="Figma|Code|Magic Patterns" notes="designed|shipped|regenerated" button="Button" cup="Cup" again="shuffle again" say="Three Buttons.|Which one is the Button?|You picked|Every cup had a Button.">
 *   caption (the no-JS fallback)
 *   </proto-which-button>
 */
import { onceInViewport, prefersReducedMotion } from "../_helpers/motion.ts";

/** How long each beat of the show holds. Each outlasts its CSS transition (--cup-raise, --cup-slide), so no move is cut short. */
export const BEATS = { look: 1300, drop: 500, swap: 380, reveal: 900 };

/** The positions that trade places, in order. Fixed, because every cup hides a Button and no order can favor a guess. */
const SWAPS = [[0, 2], [1, 2], [0, 1], [0, 2]];

let captionCount = 0;

/** Sets text through textContent, so author text from attributes cannot inject markup. */
function part(tag: string, className: string, text = ""): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export class ProtoWhichButton extends HTMLElement {
  #fallback: Node[] = [];
  /** The cups' slots by position, left to right. */
  #slots: HTMLElement[] = [];
  /** True while a pick would spoil the show or come after the guess. */
  #locked = true;
  #table!: HTMLElement;
  #say!: HTMLElement;
  #again!: HTMLButtonElement;
  #abort?: AbortController;
  #unobserve?: () => void;

  /** Moves the authored children into a figcaption, so the no-JS fallback becomes the figure's caption. */
  connectedCallback(): void {
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    const caption = document.createElement("figcaption");
    caption.id = `pw-caption-${++captionCount}`;
    this.#fallback = [...this.childNodes];
    caption.append(...this.#fallback);

    this.#table = part("div", "pw-table");
    this.#table.tabIndex = -1; // takes the focus on a replay, when the button that had it hides
    this.#table.setAttribute("role", "group");
    this.#table.setAttribute("aria-labelledby", caption.id);

    const notes = this.#words("notes");
    this.#slots = this.#words("sources").map((source, i) => {
      const slot = part("div", "pw-slot");
      slot.dataset.source = source;
      slot.dataset.hand = String(i); // the Button's look belongs to its source, so it travels with the slot
      const name = part("span", "pw-name");
      name.append(part("span", "", source), part("span", "", notes[i]));
      const drawing = part("span", "pw-button", this.getAttribute("button") ?? "");
      drawing.setAttribute("aria-hidden", "true"); // a picture of a button; only the cup can be pressed
      const cup = part("button", "pw-cup") as HTMLButtonElement;
      cup.type = "button";
      cup.addEventListener("click", () => void this.#pick(slot, signal), { signal });
      slot.append(name, drawing, cup);
      return slot;
    });
    this.#settle();
    this.#lock(true);

    this.#say = part("p", "pw-say");
    this.#say.setAttribute("role", "status");
    this.#again = part("button", "pw-again", this.getAttribute("again") ?? "") as HTMLButtonElement;
    this.#again.type = "button";
    this.#again.hidden = true;
    this.#again.addEventListener("click", () => void this.#replay(signal), { signal });
    const bar = part("div", "pw-bar");
    bar.append(this.#say, this.#again);

    const figure = document.createElement("figure");
    figure.append(this.#table, bar, caption);
    this.append(figure);
    this.#unobserve = onceInViewport(this, () => void this.#show(signal), 0.7);
  }

  /** Stops the show and restores the authored children, so a reconnect builds the figure again from them. */
  disconnectedCallback(): void {
    this.#unobserve?.();
    this.#abort?.abort();
    this.replaceChildren(...this.#fallback);
    this.#fallback = [];
  }

  /** Splits an attribute that holds one text per cup or per line. */
  #words(attribute: string): string[] {
    return (this.getAttribute(attribute) ?? "").split("|");
  }

  /** Lets the reader see three like Buttons before the cups hide and mix them, so the guess feels fair. */
  async #show(signal: AbortSignal): Promise<void> {
    const [opening, question] = this.#words("say");
    if (!prefersReducedMotion()) {
      this.#say.textContent = opening;
      this.#lift(true);
      await wait(BEATS.look, signal);
      this.#lift(false);
      await wait(BEATS.drop, signal);
      for (const [a, b] of SWAPS) {
        [this.#slots[a], this.#slots[b]] = [this.#slots[b], this.#slots[a]];
        this.#place();
        await wait(BEATS.swap, signal);
      }
      this.#settle();
    }
    this.#lock(false);
    this.#say.textContent = question;
  }

  /** Holds on the reader's cup before the others lift, so the guess seems right for a moment. */
  async #pick(slot: HTMLElement, signal: AbortSignal): Promise<void> {
    if (this.#locked) return;
    this.#lock(true);
    const [, , lead, reveal] = this.#words("say");
    slot.dataset.up = slot.dataset.named = "";
    this.#say.textContent = `${lead} ${slot.dataset.source}.`;
    await wait(BEATS.reveal, signal);
    this.#lift(true);
    for (const other of this.#slots) other.dataset.named = "";
    this.#say.textContent = reveal;
    this.#again.hidden = false;
  }

  /** Covers the Buttons again before the show, which opens by lifting the cups. */
  async #replay(signal: AbortSignal): Promise<void> {
    this.#table.focus({ preventScroll: true });
    this.#again.hidden = true;
    this.#lift(false);
    for (const slot of this.#slots) delete slot.dataset.named;
    await wait(BEATS.drop, signal);
    await this.#show(signal);
  }

  /** Raises or drops every cup at once. */
  #lift(up: boolean): void {
    for (const slot of this.#slots) slot.toggleAttribute("data-up", up);
  }

  /** Gives each slot its position; the CSS transition slides it there. */
  #place(): void {
    this.#slots.forEach((slot, i) => slot.style.setProperty("--pw-at", String(i)));
  }

  /** Puts the DOM in the order on screen once the cups rest, so Tab and the cups' numbers run left to right. */
  #settle(): void {
    this.#place();
    this.#table.append(...this.#slots);
    this.#slots.forEach((slot, i) => slot.querySelector(".pw-cup")!.setAttribute("aria-label", `${this.getAttribute("cup") ?? ""} ${i + 1}`));
  }

  /** Uses aria-disabled, because `disabled` would drop the focus from the cup the reader just picked. */
  #lock(locked: boolean): void {
    this.#locked = locked;
    for (const slot of this.#slots) slot.querySelector(".pw-cup")!.setAttribute("aria-disabled", String(locked));
  }
}

/** Never resolves once aborted, so a show cut off by a disconnect stops at its current beat. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  });
}

customElements.define("proto-which-button", ProtoWhichButton);
