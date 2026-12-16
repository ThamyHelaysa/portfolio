/**
 * <proto-tilt>: pinned vs loose. The Button's CSS as a box of type seen from
 * the side: one loose chip per raw length, one pinned chip per token
 * reference. When the figure scrolls into view the loose chips fall in and
 * pile on the floor; tilt the box and they slide, tip over and spin, while the
 * pinned ones stay put and hold the pile. The physics is src/_helpers/tiltWorld.ts.
 *
 * Trigger: pointer x over the box (desktop), dragging (touch), the phone's own
 * tilt (deviceorientation; iOS asks from a tap on the `prompt` button), ← / →
 * on the focused box, which is a slider named by the caption.
 * Reduced motion: the chips appear where they would settle.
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
import { type ChipPose, createTiltWorld, type TiltWorld, type TrayLayout } from "../_helpers/tiltWorld.ts";

export const TRAY_COLS = 13;
export const TRAY_ROWS = 12;
export const MAX_TILT_DEG = 14;
const KEY_STEP_DEG = 4;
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
const LEVEL_DEG = 2; // reduced motion: tilts under this count as level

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

/** Clamps a tilt angle to what the box allows. */
const clampTilt = (deg: number) => Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, deg));

/** Which way a tilt leans (-1, 0, 1): reduced motion only re-settles when this changes. */
const leaning = (deg: number) => (Math.abs(deg) < LEVEL_DEG ? 0 : Math.sign(deg));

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
  #stage?: HTMLElement;
  #tray?: HTMLElement;
  #world?: TiltWorld;
  #chips: HTMLElement[] = [];
  #painted: string[] = []; // the last pose written per chip, so resting chips cost no style work
  #fallback: Node[] = [];
  #tilt = 0;
  #settled = 0;
  #dropped = false;
  #frame = 0;
  #last = 0;
  #abort?: AbortController;
  #unobserve?: () => void;

  /** Builds the box around the authored caption and wires every tilt source; the chips fall in when it is seen. */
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
    stage.setAttribute("role", "slider");
    stage.setAttribute("aria-labelledby", caption.id);
    stage.setAttribute("aria-valuemin", String(-MAX_TILT_DEG));
    stage.setAttribute("aria-valuemax", String(MAX_TILT_DEG));
    stage.setAttribute("aria-valuenow", "0");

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
    this.#stage = this.#tray = undefined;
    this.#tilt = this.#settled = 0;
    this.#dropped = false;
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

  /** Lets the chips fall in, or, under reduced motion, shows them already settled. */
  #drop(): void {
    this.#dropped = true;
    if (prefersReducedMotion()) this.#settle();
    else this.#run();
  }

  /** The one write path for the tilt: box angle, slider value, then the physics. */
  #setTilt(deg: number): void {
    this.#tilt = deg;
    this.#tray?.style.setProperty("--tilt", `${deg}deg`);
    this.#stage?.setAttribute("aria-valuenow", String(Math.round(deg)));
    this.#world?.tilt(deg);
    if (!this.#dropped) return;
    if (!prefersReducedMotion()) return this.#run();
    if (leaning(deg) === this.#settled) return;
    this.#settled = leaning(deg);
    this.#settle();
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
