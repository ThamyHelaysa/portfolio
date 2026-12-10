import { SUMMON_EVENT } from "../_helpers/terminal/summon.ts";

// <site-contents>: wraps the full-screen contents <dialog>. The header button
// opens it with an invoker command (commandfor / command="show-modal"), so the
// browser alone opens it as a modal: focus moves in, the page behind is inert,
// Esc closes it and focus returns to the button. This element only fills two gaps:
//   - browsers without invoker commands: it runs those buttons itself;
//   - the Terminal: every Summon (shortcut or button) closes the contents first.

export class SiteContents extends HTMLElement {
  #dialog: HTMLDialogElement | null = null;
  #abort: AbortController | null = null;

  /** Starts listening. */
  connectedCallback(): void {
    const dialog = this.querySelector("dialog");
    if (!dialog) return;
    this.#dialog = dialog;
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    document.addEventListener(SUMMON_EVENT, this.#onSummon, { signal });
    if (!("command" in HTMLButtonElement.prototype)) document.addEventListener("click", this.#onInvoker, { signal });
  }

  /** Stops listening. */
  disconnectedCallback(): void {
    this.#abort?.abort();
    this.#abort = null;
    this.#dialog = null;
  }

  /** Closes the contents when the Terminal is summoned (the summoner opens it right after). */
  #onSummon = (): void => {
    this.#dialog?.close();
  };

  /**
   * Runs `show-modal` and `close` for buttons that name this dialog, where the browser can't.
   *
   * @param event - A click anywhere in the document.
   */
  #onInvoker = (event: Event): void => {
    const dialog = this.#dialog;
    const button = (event.target as Element | null)?.closest?.("button[commandfor]");
    if (!dialog || !button || button.getAttribute("commandfor") !== dialog.id) return;
    const command = button.getAttribute("command");
    if (command === "show-modal" && !dialog.open) dialog.showModal();
    else if (command === "close" && dialog.open) dialog.close();
  };
}

if (!customElements.get("site-contents")) customElements.define("site-contents", SiteContents);
