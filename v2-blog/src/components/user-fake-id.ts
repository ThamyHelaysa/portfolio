import { css, html, LitElement, nothing, PropertyValues } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";

import { getIdentity, getStoredIdentity, nextRandomIdentity, setIdentity } from "../_helpers/identity.ts";
import { animateIdentityReveal, IDENTITY_REVEAL_MS } from "../_helpers/identityReveal.ts";

@customElement('user-fakeid')
export class UserFakeID extends LitElement {
  @query('#userId') private _userElID!: HTMLSpanElement;

  @property({ type: String, reflect: true })
  userID: string = "";

  @state() private isRandom = false;
  @state() private isDesktop = true;

  private _mql?: MediaQueryList;
  private _onMqlChange = (e: MediaQueryListEvent) => {
    this.isDesktop = e.matches;
  };

  private hasUserName = getStoredIdentity();
  private _revealed?: Promise<void>;

  static styles = css`
    :host {
      display: inline-block;
      line-height: 1.1;
      text-transform: lowercase;
      white-space: nowrap;
    }

    /* Held by the home typewriter (#224) until reveal(). */
    :host([defer-reveal]) {
      visibility: hidden;
    }

    .hidden {
      opacity: 0;
      transform: scale(0);
    }

    .container {
      position: relative;
    }

    #userId {
      cursor: pointer;
    }

    .tooltip {
      position: absolute;
      top: -8%;
      right: 0;
      cursor: pointer;
      transition: all 300ms ease;
      will-change: tranform, opacity;
    }

    .tooltip.random {
      opacity: 1;
      transform: scale(1);
    }
  `;

  connectedCallback() {
    super.connectedCallback();

    this._mql = window.matchMedia("(min-width: 768px)");
    this.isDesktop = this._mql.matches;

    if ("addEventListener" in this._mql) {
      this._mql.addEventListener("change", this._onMqlChange);
    } else {
      // @ts-ignore (Safari)
      this._mql.addListener(this._onMqlChange);
    }
  }

  disconnectedCallback() {
    if (this._mql) {
      if ("removeEventListener" in this._mql) {
        this._mql.removeEventListener("change", this._onMqlChange);
      } else {
        // @ts-ignore (Safari)
        this._mql.removeListener(this._onMqlChange);
      }
    }
    super.disconnectedCallback();
  }

  private get allowReveal() {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    return this.isDesktop && !reduce;
  }

  protected firstUpdated(): void {
    if (!this.hasAttribute("defer-reveal")) void this.reveal();
  }

  /**
   * Plays the identity reveal once; resolves when the scramble settles. The home
   * typewriter (#224) sets `defer-reveal` and calls this after typing "Hello, ".
   */
  reveal(): Promise<void> {
    return (this._revealed ??= this._reveal());
  }

  private async _reveal(): Promise<void> {
    this.removeAttribute("defer-reveal");
    await this.updateComplete;
    if (!this.allowReveal || !this._userElID) return;

    if (this.hasUserName) animateIdentityReveal(this._userElID, this.hasUserName);
    else this.userID = getIdentity(); // `updated` animates it
    await new Promise((resolve) => setTimeout(resolve, IDENTITY_REVEAL_MS));
  }

  protected updated(_changedProperties: PropertyValues): void {
    if (!this.allowReveal) return;

    if (_changedProperties.has('userID') && this.userID) {
      this.updateComplete.then(() => {
        if (!this.allowReveal) return;
        if (!this._userElID) return;
        animateIdentityReveal(this._userElID, this.userID!);
      })
    }
  }

  private async _handleRandomID(): Promise<void> {
    this.isRandom = true;
    this.userID = nextRandomIdentity();
    animateIdentityReveal(this._userElID, this.userID);
  }

  private setRandomID(): void {
    if (!this.userID) return;
    // Persist + broadcast so other surfaces (e.g. the terminal `whoami`) agree.
    setIdentity(this.userID);
  }

  protected render(): unknown {

    if (!this.isDesktop) return nothing;

    return html`
    <div class="container">
      <span 
        @click=${this._handleRandomID} 
        title="Click to change your ID"
        aria-label="Click to change your ID"
        id="userId"></span>,
      <span
        @click=${this.setRandomID}
        class="tooltip ${this.isRandom ? "" : "hidden"}"
        aria-label="Set new ID"
        title="Set new ID"
        >*</span>
    </div>
  `;
  }

}