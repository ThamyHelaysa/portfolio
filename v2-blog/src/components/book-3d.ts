import { html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import type { BookSceneArt } from "../_helpers/bookScene.ts";
import { prefersReducedMotion } from "../_helpers/motion.ts";
import type { BookScene, createBookScene } from "./book-3d-scene.ts";

type SceneModule = { createBookScene: typeof createBookScene };

/** How long the scene may wait for an idle moment before loading anyway. */
const IDLE_TIMEOUT_MS = 1500;

/** Renderers that mean "no GPU": continuous WebGL there would eat the CPU. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/**
 * Can this device run the 3D book well? Needs WebGL2 and a real GPU: on a
 * software rasterizer every frame of the turn is CPU work, so those visitors
 * keep the flat cover (same as reduced motion).
 */
export function hasHardwareWebgl2(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // don't keep a probe context alive
    return !SOFTWARE_RENDERER.test(renderer);
  } catch {
    return false;
  }
}

/**
 * The 3D ASCII book on a book page.
 *
 * Upgrades server-rendered markup (books.njk): a `.book-3d-frame` holding the
 * flat ASCII cover (`.book-3d-flat`, the page's LCP element, colored by an
 * inline <style>) and an empty `.book-3d-canvas`. Without JS, with reduced
 * motion, without WebGL2 or without a GPU, the flat cover is what stays.
 *
 * Otherwise, once the book is on screen and the page is idle, it fetches the
 * art, imports the scene bundle (three.js lives there, never in this file) and
 * crossfades to the turning book. The turn stops on hover, while focus is
 * inside, off screen and in background tabs; a tap toggles it on touch
 * screens, and the pause button toggles it for everyone (WCAG 2.2.2).
 *
 * Light DOM: styled by terminal.css (`.book-3d*`).
 */
@customElement("book-3d")
export class Book3d extends LitElement {
  /** URL of the book's art.json (src/assets/books/<id>/art.json). */
  @property({ attribute: "art" }) art = "";

  /** URL of the scene bundle; overridable for tests. */
  @property({ attribute: "scene" }) scene = "/components/book-3d-scene.js";

  /** The canvas is showing frames (renders the pause button). */
  @state() private _live = false;
  /** Paused by the visitor (button or tap). */
  @state() private _userPaused = false;

  private _hoverPaused = false;
  private _focusPaused = false;
  private _offscreen = true;
  private _scene?: BookScene;
  private _loading = false;
  private _aborter?: AbortController;
  private _intersection?: IntersectionObserver;
  private _resize?: ResizeObserver;
  private _idle?: number;
  private _idleIsTimeout = false;
  private _reducedMotion?: MediaQueryList;

  createRenderRoot() {
    return this;
  }

  private get _frame(): HTMLElement | null {
    return this.querySelector(".book-3d-frame");
  }

  private get _canvas(): HTMLCanvasElement | null {
    return this.querySelector(".book-3d-canvas");
  }

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("pointerenter", this._onPointerEnter);
    this.addEventListener("pointerleave", this._onPointerLeave);
    this.addEventListener("focusin", this._onFocusIn);
    this.addEventListener("focusout", this._onFocusOut);
    document.addEventListener("visibilitychange", this._syncPlayback);
    this._reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    this._reducedMotion?.addEventListener?.("change", this._onMotionPreference);
    this._canvas?.addEventListener("pointerdown", this._onPointerDown);
    this._maybeStartWatching();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("pointerenter", this._onPointerEnter);
    this.removeEventListener("pointerleave", this._onPointerLeave);
    this.removeEventListener("focusin", this._onFocusIn);
    this.removeEventListener("focusout", this._onFocusOut);
    document.removeEventListener("visibilitychange", this._syncPlayback);
    this._reducedMotion?.removeEventListener?.("change", this._onMotionPreference);
    this._canvas?.removeEventListener("pointerdown", this._onPointerDown);
    this._aborter?.abort();
    this._stopWatching();
    this._teardownScene();
  }

  /** Only the pause button is templated: the frame is server-rendered (Lit appends after it). */
  render(): TemplateResult | typeof nothing {
    if (!this._live) return nothing;
    return html`<button
      type="button"
      class="btn book-3d-toggle"
      aria-pressed=${this._userPaused ? "true" : "false"}
      @click=${this._toggle}
    >${this._userPaused ? "play" : "pause"}</button>`;
  }

  private _setLive(live: boolean) {
    this._live = live;
    this._frame?.classList.toggle("is-live", live);
  }

  /** Can this visitor get the animated book at all? */
  protected canAnimate(): boolean {
    return !prefersReducedMotion() && hasHardwareWebgl2();
  }

  private _maybeStartWatching() {
    if (this._intersection || this._scene || !this.art || !this._canvas || !this.canAnimate()) return;
    if (typeof IntersectionObserver === "undefined") {
      this._offscreen = false;
      this._scheduleLoad();
      return;
    }
    this._intersection = new IntersectionObserver(
      (entries) => {
        this._offscreen = !entries.some((entry) => entry.isIntersecting);
        if (!this._offscreen) this._scheduleLoad();
        this._syncPlayback();
      },
      { threshold: 0.2 },
    );
    this._intersection.observe(this);
  }

  private _scheduleLoad() {
    if (this._scene || this._loading || this._idle !== undefined) return;
    const run = () => {
      this._idle = undefined;
      void this._loadScene();
    };
    if (typeof window.requestIdleCallback === "function") {
      this._idleIsTimeout = false;
      this._idle = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
    } else {
      // Safari has no requestIdleCallback
      this._idleIsTimeout = true;
      this._idle = setTimeout(run, 200) as unknown as number;
    }
  }

  /** Seam for tests: jsdom can't import the real bundle. */
  protected importScene(url: string): Promise<SceneModule> {
    return import(/* @vite-ignore */ url) as Promise<SceneModule>;
  }

  private async _loadScene() {
    const canvas = this._canvas;
    if (!canvas || this._loading || this._scene) return;
    this._loading = true;
    this._aborter = new AbortController();
    try {
      const [artResponse, { createBookScene }] = await Promise.all([
        fetch(this.art, { signal: this._aborter.signal }),
        this.importScene(this.scene),
      ]);
      if (!artResponse.ok || !this.isConnected) return;
      const art = (await artResponse.json()) as BookSceneArt;
      const scene = await createBookScene(canvas, art, {
        onLost: () => this._teardownScene(),
      });
      if (!this.isConnected) {
        scene.dispose();
        return;
      }
      this._scene = scene;
      this._setLive(true);
      if (typeof ResizeObserver !== "undefined") {
        this._resize = new ResizeObserver(() => this._scene?.resize());
        this._resize.observe(canvas);
      }
      this._syncPlayback();
    } catch {
      this._teardownScene(); // stay on the flat cover
    } finally {
      this._loading = false;
    }
  }

  private _shouldPlay(): boolean {
    return (
      this._live &&
      !this._userPaused &&
      !this._hoverPaused &&
      !this._focusPaused &&
      !this._offscreen &&
      document.visibilityState !== "hidden"
    );
  }

  private _syncPlayback = () => {
    if (!this._scene) return;
    if (this._shouldPlay()) this._scene.play();
    else this._scene.pause();
  };

  private _toggle = () => {
    this._userPaused = !this._userPaused;
    // An explicit "play" wins over the automatic pauses: right after the click
    // the pointer is still over the book and focus is on the button, which
    // would otherwise keep it frozen. They apply again on the next enter/focus.
    if (!this._userPaused) {
      this._hoverPaused = false;
      this._focusPaused = false;
    }
    this._syncPlayback();
  };

  private _onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    this._hoverPaused = true;
    this._syncPlayback();
  };

  private _onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    this._hoverPaused = false;
    this._syncPlayback();
  };

  /** A tap on the book pauses/resumes it (touch screens have no hover). */
  private _onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" || !this._live) return;
    this._toggle();
  };

  private _onFocusIn = () => {
    this._focusPaused = true;
    this._syncPlayback();
  };

  private _onFocusOut = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && this.contains(event.relatedTarget)) return;
    this._focusPaused = false;
    this._syncPlayback();
  };

  private _onMotionPreference = () => {
    if (prefersReducedMotion()) {
      this._stopWatching();
      this._teardownScene();
    } else {
      this._maybeStartWatching();
    }
  };

  private _stopWatching() {
    this._intersection?.disconnect();
    this._intersection = undefined;
    if (this._idle !== undefined) {
      if (this._idleIsTimeout) clearTimeout(this._idle);
      else window.cancelIdleCallback?.(this._idle);
      this._idle = undefined;
    }
  }

  private _teardownScene() {
    this._resize?.disconnect();
    this._resize = undefined;
    this._scene?.dispose();
    this._scene = undefined;
    this._setLive(false);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "book-3d": Book3d;
  }
}
