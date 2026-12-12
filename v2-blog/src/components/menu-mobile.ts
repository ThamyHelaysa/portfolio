import { css, html, LitElement } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { adoptTailwind } from "../_helpers/styleLoader.ts";
import { animator } from "../_helpers/animationManager.ts";
import { SUMMON_EVENT } from "../_helpers/terminal/summon.ts";

// <menu-mobile>: the site menu. Its button wraps the header flower (default
// slot); the drawer is a modal <dialog> that slides down over the page, so Esc,
// the focus trap, the inert page behind and focus return come from the platform.
// The server renders the drawer's content (partials/header.njk):
//   slot="top"      the "Menu" bar, whose flower closes the drawer ([data-menu-close])
//   slot="content"  the site links and the Terminal button
//   slot="footer"   LinkedIn and the theme toggle
// Without JS only the flower shows; the <noscript> nav in the header stands in.

/** Slide duration, in ms. */
const SLIDE_MS = 650;
/** Delay between closing and following a link, so the slide is seen to start. */
const NAVIGATE_DELAY_MS = 200;

@customElement("menu-mobile")
export class MenuMobile extends LitElement {

  /** Whether the drawer is (or is sliding) open. Reflected as [isopen] for the slotted styles and <menu-flower>. */
  @property({ type: Boolean, reflect: true })
  isOpen: boolean = false;

  /** The latest slide; a close waits for an opening still sliding in. */
  private _slideDone: Promise<void> = Promise.resolve();

  @query("#mobile-menu") private _dialog!: HTMLDialogElement;

  #abort: AbortController | null = null;

  static styles = css`
    :host {
      display: block;
    }

    .trigger {
      display: block;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      line-height: 0;
      cursor: pointer;
    }

    .trigger:focus-visible {
      outline: 1px solid currentcolor;
      outline-offset: calc(var(--spacing) * 2);
    }

    /* Undo the UA modal-dialog box; it starts above the viewport. */
    #mobile-menu {
      width: 100%;
      max-width: none;
      height: 100%;
      max-height: none;
      margin: 0;
      padding: 0 0 env(safe-area-inset-bottom);
      border: 0;
      color: inherit;
      opacity: 0;
      transform: translateY(-100%) translateZ(0px);
      pointer-events: none;
      contain: layout;
      will-change: transform, opacity;
      /* Dot grid over the bg-background colour; the colour token is per theme (global.css). */
      background-image: radial-gradient(circle at 1px 1px, var(--color-dot-grid) 1px, transparent 0);
      background-size: 20px 20px;
    }

    /* Only while open: a display utility would beat the UA dialog:not([open]) rule. */
    #mobile-menu[open] {
      display: flex;
      flex-direction: column;
    }

    #mobile-menu::backdrop {
      background: transparent;
    }
  `;

  /** Listens for the Terminal's Summon, which closes the drawer at once. */
  connectedCallback(): void {
    super.connectedCallback();
    this.#abort = new AbortController();
    document.addEventListener(SUMMON_EVENT, this._onSummon, { signal: this.#abort.signal });
  }

  /** Stops listening, cancels a running slide and unlocks the page. */
  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#abort?.abort();
    this.#abort = null;
    if (this._dialog) animator.cancel(this._dialog);
    if (this.isOpen) this._lockBody(false);
  }

  /** Loads the shadow Tailwind sheet. */
  async firstUpdated() {
    try {
      await adoptTailwind(this.renderRoot as ShadowRoot, "menu-mobile-shadow.css");
    } catch (e) {
      console.error("[MenuMobile] Failed to load styles", e);
    }
  }

  /** Opens the drawer: modal first, then the slide down. */
  private async _open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this._lockBody(true);
    this._dialog.showModal();
    // Slotted content: focus the closing flower ourselves rather than trust the dialog's pick.
    this.querySelector<HTMLElement>("[data-menu-close]")?.focus();
    await (this._slideDone = this._slide(true));
  }

  /** Closes the drawer: once any opening has slid in, the slide up, then the modal. */
  private async _close() {
    if (!this.isOpen) return;
    await this._slideDone;
    if (!this.isOpen) return; // closed meanwhile: another close, or a Summon
    this.isOpen = false;
    await (this._slideDone = this._slide(false));
    this._dialog.close();
  }

  /** Esc: slide up like the close button instead of vanishing. */
  private _onCancel(event: Event) {
    event.preventDefault();
    void this._close();
  }

  /**
   * Syncs state whenever the dialog closes, by any path (slide end, Summon, a forced Esc).
   */
  private _onClose() {
    animator.cancel(this._dialog);
    this.isOpen = false;
    this._lockBody(false);
  }

  /** Closes at once on a Summon: an animated close would hand focus back after the Terminal took it. */
  private _onSummon = (): void => {
    if (this._dialog?.open) this._dialog.close();
  };

  /**
   * Handles clicks inside the drawer: the close flower, and links (closed before following).
   *
   * @param e - A click anywhere in the drawer, slotted content included.
   */
  private async _onDrawerClick(e: MouseEvent) {
    const target = e.target as HTMLElement;

    if (target.closest("[data-menu-close]")) {
      void this._close();
      return;
    }

    const link = target.closest("a");
    if (!link) return;

    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0 || link.target === "_blank") {
      void this._close();
      return;
    }

    e.preventDefault();
    const href = link.href;
    void this._close();
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    await new Promise((resolve) => setTimeout(resolve, prefersReducedMotion ? 0 : NAVIGATE_DELAY_MS));
    window.location.href = href;
  }

  /**
   * Slides the drawer in or out.
   *
   * @param open - True to slide down into view, false to slide back up.
   */
  private async _slide(open: boolean) {
    const shown = { transform: "translateY(0) translateZ(0px)", opacity: 1, pointerEvents: "initial" };
    const hidden = { transform: "translateY(-100%) translateZ(0px)", opacity: 0, pointerEvents: "none" };

    await animator.animate(
      this._dialog,
      open ? [hidden, shown] : [shown, hidden],
      { duration: SLIDE_MS, easing: "cubic-bezier(.37,.79,.14,.93)", fill: "both" }
    );
  }

  /**
   * Stops the page behind from scrolling while the drawer is open.
   *
   * @param lock - True to lock, false to release.
   */
  private _lockBody(lock = true) {
    if (!document.body) return;
    document.body.style.overflow = lock ? "hidden" : "initial";
  }

  protected render(): unknown {
    const open = this.isOpen;
    return html`
      <button
        type="button"
        class="trigger"
        aria-label="Menu"
        aria-haspopup="dialog"
        aria-expanded="${String(open)}"
        aria-controls="mobile-menu"
        @click=${this._open}>
          <slot></slot>
      </button>
      <dialog
        id="mobile-menu"
        class="sw:bg-background sw:transition-colors sw:duration-500 sw:ease-in-out"
        aria-label="Navigation Menu"
        @cancel=${this._onCancel}
        @close=${this._onClose}
        @click=${this._onDrawerClick}
      >
        <slot name="top"></slot>

        <nav class="sw:pb-6 sw:grow sw:flex sw:flex-col sw:justify-center">
          <slot name="content"></slot>
          <div class="sw:pt-12 sw:transition-transform sw:transition-opacity sw:duration-500 sw:delay-600 ${open ? "sw:opacity-100 sw:translate-x-0" : "sw:opacity-0 sw:-translate-x-4"}">
            <slot name="footer"></slot>
          </div>
        </nav>
      </dialog>
    `;
  }

}
