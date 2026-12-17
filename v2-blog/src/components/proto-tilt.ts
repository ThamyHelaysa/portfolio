/**
 * <proto-tilt>: pinned vs loose. The Button's CSS as a box of type seen from
 * the side: one loose chip per raw length, one pinned chip per token
 * reference. When the figure scrolls into view the loose chips fall in and
 * pile on the floor; stir them and they scatter, tip over and spin, while the
 * pinned ones stay put and hold the pile. The physics is src/_helpers/tiltWorld.ts.
 *
 * Trigger: the pointer moving over the chips (hover, or a finger dragging), a
 * tap or click, shaking the phone (devicemotion; iOS asks from a tap on the
 * `prompt` button), Enter / Space / ← / → on the focused box, a button named
 * by the caption.
 * Reduced motion: the chips appear where they settle, and only a tap or a key
 * moves them, straight to where they settle again.
 *
 * Styles live in src/_includes/css/proto-tilt.css, inlined by the page. The
 * words are the author's, so they come from attributes. Markdown, each tag
 * alone on its line (else markdown-it wraps it in a <p>):
 *   inlineStyles: ["css/proto-tilt.css"]
 *   pageModules: ["/components/proto-tilt.js"]
 *   ---
 *   <proto-tilt raw="77" tokens="3" loose="px" pinned="var" prompt="shake your phone">
 *   caption (the no-JS fallback)
 *   </proto-tilt>
 */
import { onceInViewport, prefersReducedMotion } from "../_helpers/motion.ts";
import { type ChipPose, createTiltWorld, type TiltWorld, type TrayLayout } from "../_helpers/tiltWorld.ts";

export const TRAY_COLS = 13;
export const TRAY_ROWS = 12;
const STIR_GAIN = 8; // a stir throws the chips this many cells/s per cell the pointer moved since its last move
const POKE = 14; // cells/s a tap or click tosses the chips under it up
const JOLT = 18; // cells/s a key throws the whole pile
const SHAKE_MS2 = 12; // m/s²: the phone moving harder than this is a shake, softer is a hand holding it
const SHAKE_GAIN = 0.3; // cells/s each devicemotion event throws the chips, per m/s² of the phone's acceleration
const PIN_HEIGHT = 3; // pinned chips' centres sit this many cells above the floor
const DROP_COLS = 6; // falling chips come in this many columns, two cells apart ...
const DROP_GAP = 2; // ... and this many cells apart vertically, so the next row, shifted into the gaps, clears this one
const DROP_SKEW = 0.4; // odd columns start this much higher, so the chips don't land as a grid
const DROP_SHIFT = 1; // odd rows fall this many cells to the right, into the gaps the row below left
const DROP_JITTER = 0.25; // each chip starts up to this far off its column: towers of exactly aligned chips don't fall
const EDGE_ROOM = 0.6; // starting centres stay this far from the walls: a turned chip reaches past 0.5
const DROP_TURN = 0.03; // rad per step of each chip's starting turn
const SETTLE_FRAMES = 1200; // reduced motion: the most frames simulated in one go
const MAX_DT_S = 1 / 30; // a dropped frame doesn't fling the chips

/** The box for `raw` loose and `tokens` pinned chips; the pins spread evenly at PIN_HEIGHT. */
export function trayLayout(raw: number, tokens: number): TrayLayout {
  return {
    cols: TRAY_COLS,
    rows: TRAY_ROWS,
    loose: raw,
    pins: Array.from({ length: tokens }, (_, i) => ({ x: ((i + 0.5) * TRAY_COLS) / tokens, y: TRAY_ROWS - PIN_HEIGHT })),
  };
}

/**
 * Where the loose chips start: above the box, in staggered rows that fall into each other's gaps,
 * a little off their columns and slightly turned, none overlapping.
 */
export function startPoses(layout: TrayLayout): ChipPose[] {
  const left = (layout.cols - 2 * (DROP_COLS - 1) - DROP_SHIFT) / 2;
  return Array.from({ length: layout.loose }, (_, i) => {
    const col = i % DROP_COLS;
    const row = Math.floor(i / DROP_COLS);
    const jitter = (((i * 37) % 11) / 10 - 0.5) * 2 * DROP_JITTER; // deterministic, spread over ±DROP_JITTER
    const x = left + 2 * col + DROP_SHIFT * (row % 2) + jitter;
    return {
      x: Math.max(EDGE_ROOM, Math.min(layout.cols - EDGE_ROOM, x)),
      y: -1 - DROP_GAP * row - DROP_SKEW * (col % 2),
      angle: (((i * 7) % 11) - 5) * DROP_TURN,
    };
  });
}

/** A key's throw of the whole pile, cells/s: up, or up and to a side. */
const KEY_JOLTS: Record<string, [number, number]> = {
  Enter: [0, -JOLT],
  " ": [0, -JOLT],
  ArrowLeft: [-JOLT, -JOLT / 2],
  ArrowRight: [JOLT, -JOLT / 2],
};

/** The pose as written to the chip's custom properties; equal keys mean nothing to write. */
const poseKey = (pose: ChipPose) => `${pose.x.toFixed(3)} ${pose.y.toFixed(3)} ${pose.angle.toFixed(3)}`;

/** Writes a pose as the chip's custom properties, for the CSS to place. */
function place(node: HTMLElement, pose: ChipPose): void {
  node.style.setProperty("--x", pose.x.toFixed(3));
  node.style.setProperty("--y", pose.y.toFixed(3));
  node.style.setProperty("--a", pose.angle.toFixed(3));
}

let captionCount = 0;

export class ProtoTilt extends HTMLElement {
  #tray?: HTMLElement;
  #world?: TiltWorld;
  #chips: HTMLElement[] = [];
  #painted: string[] = []; // the last pose written per chip, so resting chips cost no style work
  #fallback: Node[] = [];
  #grid?: { left: number; top: number; cell: number };
  #dropped = false;
  #frame = 0;
  #last = 0;
  #abort?: AbortController;
  #unobserve?: () => void;

  /** Builds the box around the authored caption and wires every way to stir it; the chips fall in when it is seen. */
  connectedCallback(): void {
    const layout = trayLayout(Number(this.getAttribute("raw")), Number(this.getAttribute("tokens")));
    const start = startPoses(layout);
    this.#world = createTiltWorld(layout, start);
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
    stage.setAttribute("role", "button");
    stage.setAttribute("aria-labelledby", caption.id);

    const tray = document.createElement("div");
    tray.className = "pt-tray";
    tray.setAttribute("aria-hidden", "true");
    tray.style.setProperty("--cols", String(layout.cols));
    tray.style.setProperty("--rows", String(layout.rows));
    const looseLabel = this.getAttribute("loose") ?? "";
    const pinnedLabel = this.getAttribute("pinned") ?? "";
    /** One chip node, labelled and placed. */
    const chip = (label: string, pose: ChipPose, pinned: boolean) => {
      const node = document.createElement("span");
      node.className = pinned ? "pt-chip pin" : "pt-chip";
      node.textContent = label;
      place(node, pose);
      tray.append(node);
      return node;
    };
    for (const pin of layout.pins) chip(pinnedLabel, { ...pin, angle: 0 }, true);
    this.#chips = start.map((pose) => chip(looseLabel, pose, false));
    this.#painted = start.map(poseKey);
    stage.append(tray);
    figure.append(stage, caption);
    this.append(figure);
    this.#tray = tray;

    // The grid is read once and forgotten when the page moves under it, not read on every pointer move.
    const forget = () => { this.#grid = undefined; };
    window.addEventListener("scroll", forget, { passive: true, signal });
    window.addEventListener("resize", forget, { signal });
    let last: { x: number; y: number } | undefined;
    stage.addEventListener("pointerenter", forget, { signal });
    stage.addEventListener("pointerleave", () => { last = undefined; }, { signal });
    stage.addEventListener("pointermove", (event) => {
      const at = this.#cellAt(event);
      const [dx, dy] = last ? [at.x - last.x, at.y - last.y] : [0, 0];
      last = at;
      if (!dx && !dy) return;
      if (!prefersReducedMotion() && this.#dropped && this.#world?.stir(at.x, at.y, dx * STIR_GAIN, dy * STIR_GAIN)) this.#run();
    }, { signal });
    stage.addEventListener("pointerdown", (event) => {
      const at = this.#cellAt(event);
      if (this.#dropped && this.#world?.stir(at.x, at.y, 0, -POKE)) this.#move();
    }, { signal });
    stage.addEventListener("keydown", (event) => {
      const jolt = KEY_JOLTS[event.key];
      if (!jolt) return;
      event.preventDefault();
      if (!this.#dropped) return;
      this.#world?.shake(...jolt);
      this.#move();
    }, { signal });

    this.#listenToPhone(figure, caption, signal);
    this.#unobserve = onceInViewport(this, () => this.#drop(), 0.3);
  }

  /** Mirrors connectedCallback: stops everything and gives the caption back, so connecting again rebuilds from the authored markup. */
  disconnectedCallback(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#abort?.abort();
    this.#unobserve?.();
    this.#world?.destroy();
    this.#world = undefined;
    this.replaceChildren(...this.#fallback);
    this.#chips = [];
    this.#painted = [];
    this.#fallback = [];
    this.#tray = this.#grid = undefined;
    this.#dropped = false;
  }

  /** Phones: shaking throws the chips. Android just works; iOS asks permission from a tap, so it needs the author's `prompt`. */
  #listenToPhone(figure: HTMLElement, caption: HTMLElement, signal: AbortSignal): void {
    const DME = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (!DME || !matchMedia("(pointer: coarse)").matches) return;
    // shortcut: device axes are taken as the screen's, right for a phone held upright; a landscape shake throws along the other axis.
    const listen = () => window.addEventListener("devicemotion", (event) => {
      const a = event.acceleration;
      if (a?.x == null || a.y == null || Math.hypot(a.x, a.y) < SHAKE_MS2) return;
      if (!this.#dropped || prefersReducedMotion()) return;
      // The chips lag behind the box: it speeds up one way, they are thrown the other. Device y points up, the box's down.
      this.#world?.shake(-a.x * SHAKE_GAIN, a.y * SHAKE_GAIN);
      this.#run();
    }, { signal });
    const requestPermission = DME.requestPermission;
    if (typeof requestPermission !== "function") return listen();

    const prompt = this.getAttribute("prompt");
    if (!prompt) return;
    const ask = document.createElement("button");
    ask.type = "button";
    ask.className = "btn";
    ask.textContent = prompt;
    ask.addEventListener("click", async () => {
      const answer = await requestPermission.call(DME).catch(() => "denied");
      if (answer !== "granted" || signal.aborted) return;
      listen();
      ask.remove();
    }, { signal });
    figure.insertBefore(ask, caption);
  }

  /** Lets the chips fall in, or, under reduced motion, shows them already settled. */
  #drop(): void {
    this.#dropped = true;
    this.#move();
  }

  /** The pointer's place in tray cells, where the chips' poses live. */
  #cellAt(event: PointerEvent): { x: number; y: number } {
    if (!this.#grid && this.#tray) {
      const tray = this.#tray;
      const style = getComputedStyle(tray);
      const box = tray.getBoundingClientRect();
      this.#grid = {
        left: box.left + tray.clientLeft + parseFloat(style.paddingLeft),
        top: box.top + tray.clientTop + parseFloat(style.paddingTop),
        cell: parseFloat(style.width) / TRAY_COLS,
      };
    }
    const grid = this.#grid ?? { left: 0, top: 0, cell: 1 };
    return { x: (event.clientX - grid.left) / grid.cell, y: (event.clientY - grid.top) / grid.cell };
  }

  /** After a tap or key: the chips fly, or under reduced motion they appear where they settle. */
  #move(): void {
    if (prefersReducedMotion()) this.#settle();
    else this.#run();
  }

  /** Runs the physics to rest in one go and paints once (reduced motion). */
  #settle(): void {
    for (let frame = 0; frame < SETTLE_FRAMES && this.#world?.step(1 / 60); frame++);
    this.#paint();
  }

  /** Starts the frame loop if it isn't running. */
  #run(): void {
    if (this.#frame) return;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame(this.#step);
  }

  /** One physics frame; keeps going while any chip moves. */
  #step = (now: number) => {
    const dt = Math.min(MAX_DT_S, (now - this.#last) / 1000);
    this.#last = now;
    const moving = dt > 0 ? (this.#world?.step(dt) ?? false) : true;
    this.#paint();
    this.#frame = moving ? requestAnimationFrame(this.#step) : 0;
  };

  /** Writes each loose chip's pose; only chips that moved. */
  #paint(): void {
    const poses = this.#world?.poses() ?? [];
    this.#chips.forEach((node, i) => {
      const key = poseKey(poses[i]);
      if (key === this.#painted[i]) return;
      this.#painted[i] = key;
      place(node, poses[i]);
    });
  }
}

customElements.define("proto-tilt", ProtoTilt);
