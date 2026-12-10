import { LitElement, html, css, PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { adoptTailwind } from "../_helpers/styleLoader.ts";
import { applyTheme, getStoredTheme, setTheme, THEME_CHANGE_EVENT, type Theme } from "../_helpers/theme.ts";

const THEMES = {
  pinky: "pinky",
  dark: "dark",
} as const;

@customElement('theme-toggle')
export class ThemeToggle extends LitElement {

  @property({ attribute: 'data-type' }) 
  dataType: "terminal" | null = null;
  @property({ type: String, reflect: true })
  theme: Theme = THEMES.pinky;

  private _mql: MediaQueryList | null = null;
  private _hasUserOverridden = false; // Track user manually set theme
  
  constructor() {
    super();
    this._onSystemChange = this._onSystemChange.bind(this);
    this._onThemeChange = this._onThemeChange.bind(this);
  }

  static styles = css`
    :host {
      min-width: 100px;
    }
    button {
      background-color: transparent;
      border: none;
      box-shadow: none;
    }
    button .dot-container {
      align-items: center;
      border-color: currentcolor;
      border-radius: calc(infinity * 1px);
      border-style: var(--tw-border-style);
      border-width: 1px;
      display: flex;
      
      height: calc(var(--sw-spacing) * 4);
      justify-content: center;
      width: calc(var(--sw-spacing) * 4);
    }
    .hidden {
      display: none!important;
    }
  `;

  connectedCallback() {
    super.connectedCallback();
    this._initThemeState();
    // Stay in sync when another surface (e.g. the terminal `theme` command)
    // changes the theme via the shared helper.
    window.addEventListener(THEME_CHANGE_EVENT, this._onThemeChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._mql?.removeEventListener("change", this._onSystemChange);
    window.removeEventListener(THEME_CHANGE_EVENT, this._onThemeChange);
  }

  async firstUpdated() {
    try {
      await adoptTailwind(this.renderRoot as ShadowRoot, "toggle-theme-shadow.css");
    } catch (e) {
      console.error('[ThemeToggle] Failed to load styles', e);
    }
  }

  protected updated(changedProperties: PropertyValues) {
    if (changedProperties.has('theme')) {
      // Persist + apply + notify other surfaces through the shared helper.
      setTheme(this.theme);
    }
  }

  /** Adopts a theme set elsewhere (via the shared `theme-change` event). */
  private _onThemeChange(e: Event) {
    const next = (e as CustomEvent<{ theme: Theme }>).detail?.theme;
    if ((next === THEMES.dark || next === THEMES.pinky) && next !== this.theme) {
      this._hasUserOverridden = true;
      this.theme = next;
    }
  }

  protected render(): unknown {
    const isDark = this.theme === THEMES.dark;
    const selTheme = this.theme;
    const isTerminal = this.dataType;

    return !isTerminal 
    ? html`
      <button type="button"
        aria-label=${isDark ? "Switch to light theme" : "Switch to dark theme"}
        aria-pressed=${String(isDark)}
        class="sw:flex sw:items-center sw:gap-2 sw:text-sm sw:min-w-[75px] sw:uppercase sw:[font-variant-caps:inherit] sw:font-sans sw:font-light sw:tracking-wider sw:text-inherit sw:hover:text-accent sw:transition-colors sw:cursor-pointer"
        @click=${this._handleUserToggle}>
        
        <span 
          class="${isTerminal === "terminal" ? "hidden" : ""} dot-container ${isDark ? 'sw:before:scale-100' : 'sw:before:scale-0'} sw:before:content-[''] sw:before:w-2 sw:before:h-2 sw:before:rounded-full sw:before:bg-accent sw:before:transition-transform sw:before:duration-300">
        </span>
        
        <span class="theme-text">
          ${selTheme}
        </span>
      </button>
    `
    : html`
      <button type="button"
        aria-label=${isDark ? "Switch to light theme" : "Switch to dark theme"}
        aria-pressed=${String(isDark)}
        class="sw:p-0 sw:flex sw:items-center sw:gap-2 sw:text-sm sw:min-w-[75px] sw:uppercase sw:font-sans sw:font-light sw:tracking-wider sw:text-inherit sw:hover:text-accent sw:transition-colors sw:cursor-pointer"
        @click=${this._handleUserToggle}>
        
        <span class="theme-text">
          ${selTheme}
        </span>
      </button>
    `;
  }

  private _handleUserToggle() {
    this.theme = this.theme === THEMES.pinky ? THEMES.dark : THEMES.pinky;
    
    if (!this._hasUserOverridden && this._mql) {
      this._mql.removeEventListener("change", this._onSystemChange);
      this._hasUserOverridden = true;
    }
  }

  private _onSystemChange(e: MediaQueryListEvent) {
    // Only react if user hasn't overridden yet
    if (!this._hasUserOverridden) {
      this.theme = e.matches ? THEMES.dark : THEMES.pinky;
    }
  }

  private _initThemeState() {
    this._mql = window.matchMedia("(prefers-color-scheme: dark)");
    const saved = getStoredTheme();

    if (saved) {
      this.theme = saved;
      this._hasUserOverridden = true; // Saved implies previous user choice
    } else {
      this.theme = this._mql.matches ? THEMES.dark : THEMES.pinky;
      this._mql.addEventListener("change", this._onSystemChange);
    }

    applyTheme(this.theme);
  }
}