/**
 * <proto-tilt>: pinned vs loose. The Button's CSS as a tray of type: one loose
 * chip per raw length, one pinned chip per token reference. Tilt the tray and
 * the loose chips slide and pile at the low edge; the pinned ones stay put.
 *
 * Trigger: pointer x over the tray (desktop), dragging (touch), the phone's
 * own tilt (deviceorientation; iOS asks from a tap on the `prompt` button),
 * ← / → on the focused tray, which is a slider named by the caption.
 * The tray wobbles once when it first scrolls into view, as a hint.
 * Reduced motion: chips jump to where they would settle, no wobble.
 *
 * Styles live in src/_includes/css/proto-tilt.css, inlined by the page. The
 * words are the author's, so they come from attributes. Markdown, each tag
 * alone on its line (else markdown-it wraps it in a <p>):
 *   inlineStyles: ["css/proto-tilt.css"]
 *   pageModules: ["/components/proto-tilt.js"]
 *   ---
 *   <proto-tilt raw="77" tokens="3" loose="px" pinned="var" prompt="tilt your phone">
 *   caption (the no-JS fallback)
 *   </proto-tilt>
 */
import { onceInViewport, prefersReducedMotion } from "../_helpers/motion.ts";

export const TRAY_COLS = 13; // tray slots per row
const PER_ROW = 7; // chips per row: the empty slots are where loose chips slide to
export const MAX_TILT_DEG = 14;
const KEY_STEP_DEG = 4;
const LEVEL_DEG = 2; // below this the tray reads as level: friction wins and chips drift home
const GRAVITY = 308; // cells/s² along the tray at 90°; tuned by eye
const HOME_PULL = 40; // spring back to the home slot while level, 1/s²
const BOUNCE = -0.2; // velocity kept, reversed, when a chip hits the pile
const REST_SPEED = 0.08; // cells/s
const REST_OFFSET = 0.02; // cells
const MAX_DT_S = 0.05; // a dropped frame doesn't fling the chips
const WOBBLE_DEG = [9, -9, 5, 0];
const WOBBLE_STEP_MS = 450;

/** One chip's home slot and how far it may slide from it, in tray cells. */
export interface ChipSlot {
  pinned: boolean;
  col: number;
  row: number;
  min: number;
  max: number;
}

/** A loose chip's motion along its row, in tray cells. */
export interface Slide {
  x: number;
  v: number;
  min: number;
  max: number;
  grip: number; // per-chip friction, so they don't move as one block
}

interface Chip extends Slide {
  node: HTMLElement;
}

/** Clamps a tilt to what the tray allows. */
const clampTilt = (deg: number) => Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, deg));

/** Lays out `raw` loose and `tokens` pinned chips, PER_ROW to a row, centred in TRAY_COLS slots. */
export function layoutTray(raw: number, tokens: number): ChipSlot[] {
  const total = raw + tokens;
  // Spread the pinned chips through the tray instead of lining them up.
  const pinned = new Set(Array.from({ length: tokens }, (_, i) => Math.round(((i + 0.5) * total) / tokens)));
  const start = Math.floor((TRAY_COLS - PER_ROW) / 2);
  const slots = Array.from({ length: total }, (_, i) => ({
    pinned: pinned.has(i),
    col: start + (i % PER_ROW),
    row: Math.floor(i / PER_ROW),
    min: 0,
    max: 0,
  }));
  // Loose chips pile against either edge in order, row by row. They slide over the pins, so pins take no room.
  for (let first = 0; first < total; first += PER_ROW) {
    const loose = slots.slice(first, first + PER_ROW).filter((slot) => !slot.pinned);
    loose.forEach((slot, n) => {
      slot.min = n - slot.col;
      slot.max = TRAY_COLS - loose.length + n - slot.col;
    });
  }
  return slots;
}

/** Advances every slide `dt` seconds at `deg` of tilt; returns whether any is still moving. */
export function stepSlides(slides: Slide[], deg: number, dt: number): boolean {
  const pull = Math.sin((deg * Math.PI) / 180) * GRAVITY;
  const level = Math.abs(deg) < LEVEL_DEG;
  let moving = false;
  for (const slide of slides) {
    slide.v = (slide.v + (level ? -slide.x * HOME_PULL : pull) * dt) * slide.grip;
    slide.x += slide.v * dt;
    if (slide.x < slide.min) { slide.x = slide.min; slide.v *= BOUNCE; }
    if (slide.x > slide.max) { slide.x = slide.max; slide.v *= BOUNCE; }
    // Gravity gives a chip on the pile speed every frame; once its bounce is smaller than that, it's resting.
    const piled = !level && slide.x === (pull > 0 ? slide.max : slide.min) && Math.abs(slide.v) < Math.abs(pull) * dt;
    if (piled) slide.v = 0;
    else if (Math.abs(slide.v) > REST_SPEED || (level && Math.abs(slide.x) > REST_OFFSET)) moving = true;
  }
  return moving;
}

/** Where a slide comes to rest at `deg` of tilt, for reduced motion. */
export function restingX(slide: Slide, deg: number): number {
  if (Math.abs(deg) < LEVEL_DEG) return 0;
  return deg > 0 ? slide.max : slide.min;
}

let captionCount = 0;

export class ProtoTilt extends HTMLElement {
  #stage?: HTMLElement;
  #tray?: HTMLElement;
  #chips: Chip[] = [];
  #fallback: Node[] = [];
  #tilt = 0;
  #frame = 0;
  #last = 0;
  #timers: number[] = [];
  #abort?: AbortController;
  #unobserve?: () => void;

  /** Builds the tray around the authored caption and wires every tilt source. */
  connectedCallback(): void {
    const raw = Number(this.getAttribute("raw"));
    const tokens = Number(this.getAttribute("tokens"));
    const slots = layoutTray(raw, tokens);
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.id = `pt-caption-${++captionCount}`;
    this.#fallback = [...this.childNodes];
    caption.append(...this.#fallback);

    const stage = document.createElement("div");
    stage.className = "pt-stage";
    stage.tabIndex = 0;
    stage.setAttribute("role", "slider");
    stage.setAttribute("aria-labelledby", caption.id);
    stage.setAttribute("aria-valuemin", String(-MAX_TILT_DEG));
    stage.setAttribute("aria-valuemax", String(MAX_TILT_DEG));
    stage.setAttribute("aria-valuenow", "0");

    const tray = document.createElement("div");
    tray.className = "pt-tray";
    tray.setAttribute("aria-hidden", "true");
    tray.style.setProperty("--cols", String(TRAY_COLS));
    tray.style.setProperty("--rows", String(Math.ceil(slots.length / PER_ROW)));
    const looseLabel = this.getAttribute("loose") ?? "";
    const pinnedLabel = this.getAttribute("pinned") ?? "";
    for (const slot of slots) {
      const node = document.createElement("span");
      node.className = slot.pinned ? "pt-chip pin" : "pt-chip";
      node.textContent = slot.pinned ? pinnedLabel : looseLabel;
      node.style.setProperty("--col", String(slot.col));
      node.style.setProperty("--row", String(slot.row));
      tray.append(node);
      if (!slot.pinned) this.#chips.push({ node, x: 0, v: 0, min: slot.min, max: slot.max, grip: 0.86 + Math.random() * 0.1 });
    }
    stage.append(tray);
    figure.append(stage, caption);
    this.append(figure);
    this.#stage = stage;
    this.#tray = tray;

    // Read the box once per visit, not on every move.
    let box = stage.getBoundingClientRect();
    stage.addEventListener("pointerenter", () => { box = stage.getBoundingClientRect(); }, { signal });
    stage.addEventListener("pointermove", (event) => {
      this.#setTilt(clampTilt(((event.clientX - box.left) / box.width - 0.5) * 2 * MAX_TILT_DEG));
    }, { signal });
    stage.addEventListener("pointerleave", () => this.#setTilt(0), { signal });
    stage.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") this.#setTilt(clampTilt(this.#tilt - KEY_STEP_DEG));
      else if (event.key === "ArrowRight") this.#setTilt(clampTilt(this.#tilt + KEY_STEP_DEG));
      else return;
      event.preventDefault();
    }, { signal });

    this.#listenToPhone(figure, caption, signal);
    this.#unobserve = onceInViewport(this, () => this.#wobble(), 0.6);
  }

  /** Mirrors connectedCallback: stops everything and gives the caption back, so connecting again rebuilds from the authored markup. */
  disconnectedCallback(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#timers.forEach((timer) => clearTimeout(timer));
    this.#timers = [];
    this.#abort?.abort();
    this.#unobserve?.();
    this.replaceChildren(...this.#fallback);
    this.#chips = [];
    this.#fallback = [];
    this.#stage = this.#tray = undefined;
    this.#tilt = 0;
  }

  /** Phones: real tilt. Android just works; iOS asks permission from a tap, so it needs the author's `prompt`. */
  #listenToPhone(figure: HTMLElement, caption: HTMLElement, signal: AbortSignal): void {
    const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (!DOE || !matchMedia("(pointer: coarse)").matches) return;
    const listen = () => window.addEventListener("deviceorientation", (event) => {
      if (event.gamma != null) this.#setTilt(clampTilt(event.gamma));
    }, { signal });
    const requestPermission = DOE.requestPermission;
    if (typeof requestPermission !== "function") return listen();

    const prompt = this.getAttribute("prompt");
    if (!prompt) return;
    const ask = document.createElement("button");
    ask.type = "button";
    ask.className = "btn";
    ask.textContent = prompt;
    ask.addEventListener("click", async () => {
      const answer = await requestPermission.call(DOE).catch(() => "denied");
      if (answer !== "granted" || signal.aborted) return;
      listen();
      ask.remove();
    }, { signal });
    figure.insertBefore(ask, caption);
  }

  /** Rocks the tray once as a hint that it moves. */
  #wobble(): void {
    if (prefersReducedMotion()) return;
    this.#timers = WOBBLE_DEG.map((deg, i) => window.setTimeout(() => this.#setTilt(deg), WOBBLE_STEP_MS * (i + 1)));
  }

  /** The one write path for the tilt: tray angle, slider value, then the chips. */
  #setTilt(deg: number): void {
    this.#tilt = deg;
    this.#tray?.style.setProperty("--tilt", `${deg}deg`);
    this.#stage?.setAttribute("aria-valuenow", String(Math.round(deg)));
    if (prefersReducedMotion()) {
      for (const chip of this.#chips) chip.x = restingX(chip, deg);
      this.#paint();
      return;
    }
    if (!this.#frame) {
      this.#last = performance.now();
      this.#frame = requestAnimationFrame(this.#step);
    }
  }

  /** One physics frame; keeps going while any chip moves. */
  #step = (now: number) => {
    const dt = Math.min(MAX_DT_S, (now - this.#last) / 1000);
    this.#last = now;
    const moving = stepSlides(this.#chips, this.#tilt, dt);
    this.#paint();
    this.#frame = moving ? requestAnimationFrame(this.#step) : 0;
  };

  /** Writes each loose chip's offset, in cells, for the CSS to scale. */
  #paint(): void {
    for (const chip of this.#chips) chip.node.style.setProperty("--x", chip.x.toFixed(3));
  }
}

customElements.define("proto-tilt", ProtoTilt);
