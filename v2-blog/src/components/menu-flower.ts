import { prefersReducedMotion } from "../_helpers/motion.ts";

// <menu-flower>: the orchid of the menu. Its frames are server-rendered <pre>s,
// in the order they play when the menu opens; all but the current one are
// [hidden]. This element only steps through them as its <menu-mobile> opens
// (forwards) and closes (backwards). Without JS the flower keeps the frame the
// server gave it (macros/menu-flower.njk).

/** Time between frames, in ms. */
export const FLOWER_STEP_MS = 110;

export class MenuFlower extends HTMLElement {
  #menu: Element | null = null;
  #observer: MutationObserver | null = null;
  #timers: number[] = [];
  #wasOpen = false;

  /** Starts watching the [isopen] of the <menu-mobile> it sits in. */
  connectedCallback(): void {
    const menu = this.closest("menu-mobile");
    if (!menu) return;
    this.#menu = menu;
    this.#wasOpen = menu.hasAttribute("isopen");
    this.#observer = new MutationObserver(this.#onChange);
    this.#observer.observe(menu, { attributes: true, attributeFilter: ["isopen"] });
  }

  /** Stops watching and cancels any frame still to come. */
  disconnectedCallback(): void {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#menu = null;
    this.#clearTimers();
  }

  /** Plays the frames forwards when the menu opens and backwards when it closes. */
  #onChange = (): void => {
    const open = this.#menu?.hasAttribute("isopen") ?? false;
    if (open === this.#wasOpen) return;
    this.#wasOpen = open;
    const frames = [...this.querySelectorAll(":scope > pre")];
    this.#play(open ? frames : frames.reverse());
  };

  /**
   * Shows each frame in turn; with reduced motion, only the last.
   *
   * @param frames - The frames' <pre>s, first to last.
   */
  #play(frames: Element[]): void {
    this.#clearTimers();
    if (prefersReducedMotion()) {
      this.#show(frames, frames.length - 1);
      return;
    }
    this.#show(frames, 0);
    for (let index = 1; index < frames.length; index++) {
      this.#timers.push(window.setTimeout(() => this.#show(frames, index), FLOWER_STEP_MS * index));
    }
  }

  /**
   * Unhides one frame and hides the rest.
   *
   * @param frames - The frames' <pre>s.
   * @param index - The one to show.
   */
  #show(frames: Element[], index: number): void {
    frames.forEach((frame, i) => frame.toggleAttribute("hidden", i !== index));
  }

  /** Cancels pending frames. */
  #clearTimers(): void {
    this.#timers.forEach((id) => window.clearTimeout(id));
    this.#timers = [];
  }
}

if (!customElements.get("menu-flower")) customElements.define("menu-flower", MenuFlower);
