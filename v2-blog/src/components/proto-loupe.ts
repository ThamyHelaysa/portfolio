/**
 * PROTOTYPE B, unrefined: kept to be reused and refined.
 *
 * X-ray loupe. A small dark-mode form, the way a user saw it. A lens follows
 * the pointer (or a finger dragging sideways) and shows, inside its circle,
 * where each part's values came from: palette steps, a hand-typed #fff, two
 * input stacks. Outside the lens the screen looks fine, which is the point.
 *
 * Trigger: pointer position (mouse hover, touch drag). Keyboard focus or a
 * tap opens the lens over the whole form. Reduced motion: same, the lens
 * just has no grow/shrink transition.
 * Markdown, each tag alone on its line (else markdown-it wraps it in a <p>):
 *   <proto-loupe>
 *   caption (the no-JS fallback)
 *   </proto-loupe>
 */

const CSS = `
proto-loupe figure { margin: 0; display: block; }
proto-loupe { display: block; margin-block: 2rem; }
.pl-stage { position: relative; border-radius: .5rem; overflow: hidden; cursor: none; touch-action: pan-y;
  --x: 50%; --y: 50%; --r: 0px; outline-offset: 3px; }
.pl-stage:focus-visible { outline: 2px solid var(--color-accent); }
.pl-ui, .pl-xray { display: grid; gap: .9rem; padding: 1.5rem; font: 15px/1.2 system-ui, sans-serif; }
.pl-ui { background: oklch(22% .01 270); color: oklch(92% 0 0); }
.pl-row { display: flex; align-items: center; gap: .6rem; height: 2.25rem; white-space: nowrap; }
.pl-input { flex: 1; height: 2.25rem; border-radius: 4px; border: 1px solid oklch(40% .01 270); background: oklch(27% .01 270); }
.pl-input.b { border-radius: 0; border-width: 0 0 2px; background: transparent; }
.pl-box { width: 1.1rem; height: 1.1rem; border-radius: 3px; background: #fff; }
.pl-btn { justify-self: start; height: 2.25rem; box-sizing: border-box; white-space: nowrap; padding: .55rem 1.1rem; border-radius: 6px; background: var(--color-accent); color: #fff; font-weight: 600; }
.pl-xray { position: absolute; inset: 0; background: oklch(28% .05 250);
  background-image: linear-gradient(oklch(40% .05 250 / .5) 1px, transparent 1px), linear-gradient(90deg, oklch(40% .05 250 / .5) 1px, transparent 1px);
  background-size: 12px 12px; color: oklch(90% .05 230); font: 12px/1.2 var(--font-mono);
  clip-path: circle(var(--r) at var(--x) var(--y)); transition: clip-path .25s ease-out; }
.pl-xray .pl-row > *, .pl-xray .pl-btn { box-sizing: border-box; background: none; border: 1px dashed currentColor; color: inherit; font: inherit; font-weight: 400; }
.pl-xray .pl-input { display: grid; align-items: center; padding-inline: .5rem; overflow: hidden; text-overflow: ellipsis; }
.pl-xray .pl-box { width: auto; height: 1.1rem; line-height: 1.1rem; padding: 0 .35rem; border-color: oklch(75% .2 25); color: oklch(80% .17 25); }
.pl-note { color: oklch(80% .17 25); }
.pl-ring { position: absolute; left: var(--x); top: var(--y); width: calc(var(--r) * 2); height: calc(var(--r) * 2);
  translate: -50% -50%; border-radius: 50%; border: 2px solid oklch(90% .05 230); pointer-events: none;
  box-shadow: 0 0 0 1px rgb(0 0 0 / .4), 0 8px 30px rgb(0 0 0 / .4); transition: width .25s ease-out, height .25s ease-out; }
.pl-stage.open .pl-ring { display: none; }
proto-loupe figcaption { margin-top: .75rem; font-style: italic; color: var(--color-secondary); }
@media (prefers-reduced-motion: reduce) { .pl-xray, .pl-ring { transition: none; } }
`;

const sheet = new CSSStyleSheet();
sheet.replaceSync(CSS);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

// Same layout twice: what a user saw, and what the lens sees. Text is illustrative, from the audit's prose.
const UI = `
<div class="pl-row"><span class="pl-input"></span></div>
<div class="pl-row"><span class="pl-input b"></span></div>
<div class="pl-row"><span class="pl-box"></span><span>Remember me</span></div>
<span class="pl-btn">Save</span>`;
const XRAY = `
<div class="pl-row"><span class="pl-input">input stack A · --theme-* → raw palette step</span></div>
<div class="pl-row"><span class="pl-input b">input stack B · consumers can't import it</span></div>
<div class="pl-row"><span class="pl-box">#fff, typed by hand</span><span class="pl-note">← white in dark mode</span></div>
<span class="pl-btn">primary → which one? · contract slot: unused</span>`;

const LENS_PX = 70;

class ProtoLoupe extends HTMLElement {
  #stage?: HTMLElement;

  /** Builds the two layers and starts following the pointer. */
  connectedCallback(): void {
    if (this.#stage) return;
    const figure = document.createElement("figure");
    const stage = document.createElement("div");
    stage.className = "pl-stage";
    stage.tabIndex = 0;
    stage.setAttribute("aria-hidden", "true");
    stage.innerHTML = `<div class="pl-ui">${UI}</div><div class="pl-xray">${XRAY}</div><span class="pl-ring"></span>`;
    const caption = document.createElement("figcaption");
    caption.append(...this.childNodes);
    figure.append(stage, caption);
    this.append(figure);
    this.#stage = stage;

    stage.addEventListener("pointermove", this.#move);
    stage.addEventListener("pointerdown", this.#move);
    stage.addEventListener("pointerleave", () => this.#lens(0));
    stage.addEventListener("pointercancel", () => this.#lens(0));
    stage.addEventListener("focus", () => this.#open(true));
    stage.addEventListener("blur", () => this.#open(false));
  }

  #move = (event: PointerEvent) => {
    const stage = this.#stage!;
    const box = stage.getBoundingClientRect();
    stage.style.setProperty("--x", `${event.clientX - box.left}px`);
    stage.style.setProperty("--y", `${event.clientY - box.top}px`);
    if (!stage.classList.contains("open")) this.#lens(LENS_PX);
  };

  #lens(px: number): void {
    this.#stage?.style.setProperty("--r", `${px}px`);
  }

  /** Keyboard has no pointer: focus opens the lens over the whole form. */
  #open(on: boolean): void {
    this.#stage?.classList.toggle("open", on);
    this.#lens(on ? 2000 : 0);
  }
}

customElements.define("proto-loupe", ProtoLoupe);
