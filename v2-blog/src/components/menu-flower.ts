import { prefersReducedMotion } from "../_helpers/motion.ts";

// <menu-flower>: the orchid on the contents button. Its frames are
// server-rendered <pre>s, in the order they play when the contents open; all
// but the current one are [hidden]. This element only steps through them when
// its dialog opens or closes. Without JS each flower keeps the frame the
// server gave it (macros/header-card.njk).
//
//   <menu-flower for="contents" play="open">   inside the dialog, shows the last frame
//   <menu-flower for="contents" play="close">  in the header, shows the first

/** Time between frames, in ms. */
export const FLOWER_STEP_MS = 110;

export class MenuFlower extends HTMLElement {
  #dialog: HTMLDialogElement | null = null;
  #observer: MutationObserver | null = null;
  #timers: number[] = [];
  #wasOpen = false;

  /** Starts watching the dialog named by `for`. */
  connectedCallback(): void {
    const target = document.getElementById(this.getAttribute("for") ?? "");
    if (!(target instanceof HTMLDialogElement)) return;
    this.#dialog = target;
    this.#wasOpen = target.open;
    this.#observer = new MutationObserver(this.#onChange);
    this.#observer.observe(target, { attributes: true, attributeFilter: ["open"] });
  }

  /** Stops watching and cancels any frame still to come. */
  disconnectedCallback(): void {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#dialog = null;
    this.#clearTimers();
  }

  /** Cancels any frames still to come, then plays them when the dialog makes the change this flower plays. */
  #onChange = (): void => {
    const open = this.#dialog?.open ?? false;
    if (open === this.#wasOpen) return;
    this.#wasOpen = open;
    this.#clearTimers();

    const play = this.getAttribute("play") === "close" ? "close" : "open";
    if ((play === "open") !== open) return;
    const frames = [...this.querySelectorAll(":scope > pre")];
    this.#play(play === "open" ? frames : frames.reverse());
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
