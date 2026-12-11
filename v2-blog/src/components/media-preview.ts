import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { MediaKind, MediaType, PreviewPlacement, PreviewTrigger, SharedMediaPreview } from "../_helpers/sharedPreview.ts";

/**
 * A Custom Element that triggers a floating media preview when the user
 * approaches the slotted content.
 *
 * Interaction model (ADR 0004): the shared bubble is decorative — the trigger
 * card *is* the control. Approaching (hover on desktop, focus or tap on
 * touch) reveals a paused glimpse; an explicit commit (click / Enter / Space /
 * tap) plays the media, growing and anchoring the bubble. Images have no
 * playback — they are reveal-only.
 *
 * @element media-preview
 * @attr {string} preview-src - The source URL for the media to be previewed.
 * @attr {string} preview-type - The playback mechanism ('image' | 'video' | 'audio'). Defaults to 'image'.
 * @attr {string} media-kind - The semantic kind ('album' | 'book' | 'game' | 'project'). Drives presentation — 'album' renders as a spinning vinyl disc.
 * @slot The content that triggers the preview.
 * @example
 * <media-preview preview-src="/img/demo.jpg" preview-type="image">
 *    <a href="#">Hover me</a>
 * </media-preview>
 */
@customElement('media-preview')
export class MediaPreview extends LitElement {

  /**
   * Cursor feedback on the trigger card: playable types show a play glyph
   * (paused) or a stop glyph (playing); images hide the cursor for now. The
   * glyphs are inline-SVG data-URI cursors (a soft dark disc + white icon so
   * they read on either theme), with hotspot at the disc centre.
   */
  static styles = css`
    /* The host is inline (the author's flap sets titles in running text), so the
       wrapper is too: a block here would break the line around the title. The
       template has no whitespace around the wrapper or the slot, or it would print before a comma. */
    .wrapper {
      display: inline;
    }

    :host([preview-type="video"]),
    :host([preview-type="audio"]) {
      cursor: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'><circle cx='14' cy='14' r='13' fill='rgba(0,0,0,0.55)'/><path d='M11 8.5l8 5.5-8 5.5z' fill='white'/></svg>") 14 14, pointer;
    }

    :host([preview-type="video"][playing]),
    :host([preview-type="audio"][playing]) {
      cursor: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'><circle cx='14' cy='14' r='13' fill='rgba(0,0,0,0.55)'/><rect x='10' y='10' width='8' height='8' rx='1.5' fill='white'/></svg>") 14 14, pointer;
    }

    :host([preview-type="image"]) {
      cursor: none;
    }
  `;

  /**
   * The source URL for the media to be previewed.
   */
  @property({ attribute: 'preview-src' })
  previewSrc: string | null = null;

  /**
   * The playback mechanism ('image' | 'video' | 'audio'). Defaults to 'image'.
   */
  @property({ attribute: 'preview-type' })
  previewType: MediaType = 'image';

  /**
   * The semantic kind of the previewed thing ('album', 'book', …).
   * Drives presentation treatment; 'album' renders as a spinning vinyl disc.
   */
  @property({ attribute: 'media-kind' })
  mediaKind: MediaKind | null = null;

  /**
   * Cover image URL for kinds with a Presentation (album). The resting face the
   * vinyl slides out from behind (ADR 0005); ignored by kinds without one.
   */
  @property({ attribute: 'preview-cover' })
  previewCover: string | null = null;

  /**
   * The positioning strategy. Defaults to 'cursor'.
   */
  @property({ attribute: 'preview-position' })
  previewPosition: PreviewPlacement = 'cursor';

  /** Mirrors the shared bubble's playing state for THIS trigger (aria-pressed). */
  @state()
  private _playing = false;

  /** True on touch/coarse-pointer devices — hover is unavailable there. */
  private _isTouch = false;

  /** Resets aria-pressed when the shared bubble stops OUR media out from under us. */
  private _onExternalStop = (e: Event) => {
    const src = (e as CustomEvent<{ src?: string }>).detail?.src;
    if (src === this.previewSrc && this._playing) {
      this._playing = false;
    }
  };

  connectedCallback(): void {
    super.connectedCallback();

    this._isTouch = !!window.matchMedia?.('(hover: none)').matches;
    window.addEventListener(SharedMediaPreview.STOPPED_EVENT, this._onExternalStop);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(SharedMediaPreview.STOPPED_EVENT, this._onExternalStop);

    // Drop any playback this trigger owns so a removed card can't leave the
    // shared bubble stuck open.
    if (this._playing) {
      SharedMediaPreview.getInstance().stop();
      this._playing = false;
    }
  }

  protected updated(): void {
    // Reflect play state to the host so the cursor CSS (:host([playing])) tracks it.
    this.toggleAttribute('playing', this._playing);
  }

  private get _isPlayable(): boolean {
    return this.previewType === 'video' || this.previewType === 'audio';
  }

  /**
   * The trigger descriptor handed to the shared bubble. Carries the card's
   * identity + a live rect provider; the bubble derives coordinates, placement,
   * and scroll-follow from it (ADR 0004). Callers guard on `previewSrc` first.
   */
  private get _trigger(): PreviewTrigger {
    return {
      src: this.previewSrc as string,
      type: this.previewType,
      kind: this.mediaKind ?? undefined,
      cover: this.previewCover ?? undefined,
      placement: this.previewPosition,
      getRect: () => this.getBoundingClientRect(),
    };
  }

  // --- Desktop hover: reveal glimpse (paused) ---

  private _handleMouseEnter(e: MouseEvent) {
    if (this._isTouch || !this.previewSrc) return;
    SharedMediaPreview.getInstance().reveal(this._trigger, { cursor: { x: e.clientX, y: e.clientY } });
  }

  private _handleMouseMove(e: MouseEvent) {
    if (this._isTouch || !this.previewSrc) return;
    SharedMediaPreview.getInstance().move(this._trigger, { x: e.clientX, y: e.clientY });
  }

  private _handleMouseLeave() {
    if (this._isTouch) return;
    SharedMediaPreview.getInstance().hide();
    this._playing = false;
  }

  private _handleFocusIn() {
    if (!this.previewSrc) return;
    // Tabbing (or tapping, on touch) to the trigger is intent by itself — no hover-intent
    // sampling. Touch has no cursor: anchor the glimpse beside the title, not over it.
    SharedMediaPreview.getInstance().reveal(this._trigger, { immediate: true, anchor: this._isTouch });
  }

  private _handleFocusOut(e: FocusEvent) {
    const nextTarget = e.relatedTarget;

    if (nextTarget instanceof Node && this.contains(nextTarget)) return;

    SharedMediaPreview.getInstance().hide();
    this._playing = false;
  }

  // --- Commit: play / pause ---

  /**
   * Toggles playback for playable types; a no-op reveal for images. A pointer
   * commit (click) carries the cursor so the grown bubble plays *where the user
   * clicked*, not jumped to the card's edge; keyboard commits have no pointer.
   */
  private _commit(cursor?: { x: number; y: number }) {
    if (!this.previewSrc || !this._isPlayable) return;
    this._playing = SharedMediaPreview.getInstance().commit(this._trigger, { cursor });
  }

  private _handleClick(e: MouseEvent) {
    this._commit({ x: e.clientX, y: e.clientY });
  }

  private _handleKeydown(e: KeyboardEvent) {
    if (!this._isPlayable) return;

    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      // Space would otherwise scroll the page.
      e.preventDefault();
      this._commit();
      return;
    }

    if (e.key === 'Escape' && this._playing) {
      SharedMediaPreview.getInstance().stop();
      this._playing = false;
    }
  }

  // --- Render ---

  protected render(): unknown {
    const playable = this._isPlayable;

    return html`<div
        class="wrapper"
        tabindex="0"
        role=${playable ? 'button' : nothing}
        aria-pressed=${playable ? String(this._playing) : nothing}
        aria-description=${playable ? this._ariaDescription() : nothing}
        @mouseenter="${this._handleMouseEnter}"
        @mousemove="${this._handleMouseMove}"
        @mouseleave="${this._handleMouseLeave}"
        @focusin="${this._handleFocusIn}"
        @focusout="${this._handleFocusOut}"
        @click="${this._handleClick}"
        @keydown="${this._handleKeydown}"
      ><slot></slot></div>`;
  }

  /** The title stays the button's name, so it still reads in the sentence; aria-pressed carries play/stop. */
  private _ariaDescription(): string {
    return this.previewType === 'audio' ? 'Plays an audio preview' : 'Plays a video preview';
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'media-preview': MediaPreview;
  }
}
