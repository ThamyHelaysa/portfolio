/**
 * <proto-tilt>: pinned vs loose. The Button's CSS as a tray of type: one loose
 * chip per raw length, one pinned chip per token reference. Tilt the tray, on
 * either axis, and the loose chips slide in any direction, bump into each
 * other and pile at the low corner; the pinned ones stay put and the loose
 * ones pile against them too.
 *
 * Trigger: pointer position over the tray (desktop), dragging sideways
 * (touch), the phone's own tilt (deviceorientation; iOS asks from a tap on the
 * `prompt` button), arrow keys on the focused tray.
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
const LEVEL_DEG = 2; // below this on both axes the tray reads as level
const LEVEL_HOLD_MS = 400; // level this long before chips head home, so sweeping through the centre doesn't call them back
const GRAVITY = 308; // cells/s² along the tray at 90°; tuned by eye
const HOME_PULL = 40; // spring back to the home slot while level, 1/s²
const SOLVER_PASSES = 8; // collision passes per frame; more makes deep piles firmer
const OVERLAP_EPSILON = 1e-6; // chips that only touch don't collide
const SLEEP_SPEED = 0.5; // cells/s: slower than this ...
const SLEEP_FRAMES = 10; // ... for this many frames and a chip rests until the tilt changes
const SETTLE_FRAMES = 600; // reduced motion: the most frames simulated in one go
const MAX_DT_S = 0.05; // a dropped frame doesn't fling the chips
const WOBBLE_DEG: Tilt[] = [{ x: 9, y: 5 }, { x: -9, y: -5 }, { x: 5, y: 0 }, { x: 0, y: 0 }];
const WOBBLE_STEP_MS = 450;

/** A tilt on both axes, in degrees: positive x lowers the right edge, positive y the bottom one. */
export interface Tilt {
  x: number;
  y: number;
}

/** One chip's home slot, in tray cells. */
export interface ChipSlot {
  pinned: boolean;
  col: number;
  row: number;
}

/** A chip in the simulation, in tray cells. Pinned bodies never move; the others collide with everything. */
export interface Body {
  pinned: boolean;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  grip: number; // per-chip friction, so they don't move as one block and each stops at its own time
  quiet: number; // frames in a row below SLEEP_SPEED
}

interface Chip extends Body {
  node: HTMLElement;
  painted: string; // the last offset written, so resting chips cost no style work
}

/** Clamps a tilt angle to what the tray allows. */
const clampTilt = (deg: number) => Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, deg));

/** Whether the tray reads as level. */
const isLevel = (tilt: Tilt) => Math.abs(tilt.x) < LEVEL_DEG && Math.abs(tilt.y) < LEVEL_DEG;

/** Which way a tilt points, per axis (-1, 0, 1): reduced motion only re-settles when this changes. */
const direction = (tilt: Tilt) =>
  isLevel(tilt) ? "0,0" : [tilt.x, tilt.y].map((deg) => (Math.abs(deg) < LEVEL_DEG ? 0 : Math.sign(deg))).join();

/** Lays out `raw` loose and `tokens` pinned chips, PER_ROW to a row, centred in TRAY_COLS slots. */
export function layoutTray(raw: number, tokens: number): ChipSlot[] {
  const total = raw + tokens;
  // Spread the pinned chips through the tray instead of lining them up.
  const pinned = new Set(Array.from({ length: tokens }, (_, i) => Math.round(((i + 0.5) * total) / tokens)));
  const start = Math.floor((TRAY_COLS - PER_ROW) / 2);
  return Array.from({ length: total }, (_, i) => ({
    pinned: pinned.has(i),
    col: start + (i % PER_ROW),
    row: Math.floor(i / PER_ROW),
  }));
}

/** Rows the tray needs for `count` chips. */
export const trayRows = (count: number) => Math.ceil(count / PER_ROW);

/** A body resting in its home slot. */
export function bodyAt(slot: ChipSlot, grip: number): Body {
  return { pinned: slot.pinned, homeX: slot.col, homeY: slot.row, x: slot.col, y: slot.row, vx: 0, vy: 0, grip, quiet: 0 };
}

/** Whether a body is out of the simulation: pinned, or resting until the tilt changes. */
const isStill = (body: Body) => body.pinned || body.quiet >= SLEEP_FRAMES;

/** Pushes two overlapping unit squares apart along their shallower overlap; still bodies don't give way. */
function separate(a: Body, b: Body): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const overlapX = 1 - Math.abs(dx);
  const overlapY = 1 - Math.abs(dy);
  if (overlapX <= OVERLAP_EPSILON || overlapY <= OVERLAP_EPSILON) return;
  const shareA = isStill(a) ? 0 : isStill(b) ? 1 : 0.5;
  if (overlapX < overlapY) {
    const push = overlapX * (Math.sign(dx) || 1);
    a.x -= push * shareA;
    b.x += push * (1 - shareA);
  } else {
    const push = overlapY * (Math.sign(dy) || 1);
    a.y -= push * shareA;
    b.y += push * (1 - shareA);
  }
}

/** Wakes every body, so a new tilt moves the whole pile again. */
export function wake(bodies: Body[]): void {
  for (const body of bodies) body.quiet = 0;
}

/**
 * Advances the bodies `dt` seconds on a `cols` × `rows` tray tilted by `tilt`;
 * returns whether any is still moving. Gravity pulls and the chips collide;
 * `homing` (a tray left level for a while), each drifts straight home through
 * the others instead, so the tray always comes back to its layout.
 */
export function stepBodies(bodies: Body[], tilt: Tilt, dt: number, cols: number, rows: number, homing = false): boolean {
  const gx = Math.sin((tilt.x * Math.PI) / 180) * GRAVITY;
  const gy = Math.sin((tilt.y * Math.PI) / 180) * GRAVITY;
  const awake = bodies.filter((body) => !isStill(body));
  const before = awake.map((body) => [body.x, body.y]);
  for (const body of awake) {
    body.vx = (body.vx + (homing ? (body.homeX - body.x) * HOME_PULL : gx) * dt) * body.grip;
    body.vy = (body.vy + (homing ? (body.homeY - body.y) * HOME_PULL : gy) * dt) * body.grip;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
  }
  const speeds = awake.map((body) => Math.hypot(body.vx, body.vy));
  if (!homing) {
    for (let pass = 0; pass < SOLVER_PASSES; pass++) {
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          if (!isStill(bodies[i]) || !isStill(bodies[j])) separate(bodies[i], bodies[j]);
        }
      }
      for (const body of awake) {
        body.x = Math.max(0, Math.min(cols - 1, body.x));
        body.y = Math.max(0, Math.min(rows - 1, body.y));
      }
    }
  }
  // Velocity is what the chip actually moved, so a chip held by the pile or a wall loses its speed.
  // Capped at its speed before the collisions: pushing overlapping chips apart must not fling them.
  awake.forEach((body, n) => {
    body.vx = (body.x - before[n][0]) / dt;
    body.vy = (body.y - before[n][1]) / dt;
    const speed = Math.hypot(body.vx, body.vy);
    if (speed > speeds[n]) {
      body.vx *= speeds[n] / speed;
      body.vy *= speeds[n] / speed;
    }
    body.quiet = speed < SLEEP_SPEED ? body.quiet + 1 : 0;
    if (homing && isStill(body)) { body.x = body.homeX; body.y = body.homeY; }
  });
  return awake.some((body) => !isStill(body));
}

/** Runs the simulation to rest in one go (reduced motion); a level tray sends the chips home. */
export function settle(bodies: Body[], tilt: Tilt, cols: number, rows: number): void {
  wake(bodies);
  const homing = isLevel(tilt);
  for (let frame = 0; frame < SETTLE_FRAMES && stepBodies(bodies, tilt, 1 / 60, cols, rows, homing); frame++);
}

let captionCount = 0;

export class ProtoTilt extends HTMLElement {
  #tray?: HTMLElement;
  #chips: Chip[] = [];
  #fallback: Node[] = [];
  #rows = 0;
  #tilt: Tilt = { x: 0, y: 0 };
  #settled = direction(this.#tilt);
  #homing = false;
  #homingTimer = 0;
  #frame = 0;
  #last = 0;
  #timers: number[] = [];
  #abort?: AbortController;
  #unobserve?: () => void;

  /** Builds the tray around the authored caption and wires every tilt source. */
  connectedCallback(): void {
    const slots = layoutTray(Number(this.getAttribute("raw")), Number(this.getAttribute("tokens")));
    this.#rows = trayRows(slots.length);
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.id = `pt-caption-${++captionCount}`;
    this.#fallback = [...this.childNodes];
    caption.append(...this.#fallback);

    // A focusable group named by the caption: a slider can't say two axes.
    const stage = document.createElement("div");
    stage.className = "pt-stage";
    stage.tabIndex = 0;
    stage.setAttribute("role", "group");
    stage.setAttribute("aria-labelledby", caption.id);

    const tray = document.createElement("div");
    tray.className = "pt-tray";
    tray.setAttribute("aria-hidden", "true");
    tray.style.setProperty("--cols", String(TRAY_COLS));
    tray.style.setProperty("--rows", String(this.#rows));
    const looseLabel = this.getAttribute("loose") ?? "";
    const pinnedLabel = this.getAttribute("pinned") ?? "";
    for (const slot of slots) {
      const node = document.createElement("span");
      node.className = slot.pinned ? "pt-chip pin" : "pt-chip";
      node.textContent = slot.pinned ? pinnedLabel : looseLabel;
      node.style.setProperty("--col", String(slot.col));
      node.style.setProperty("--row", String(slot.row));
      tray.append(node);
      this.#chips.push({ ...bodyAt(slot, 0.86 + Math.random() * 0.1), node, painted: "0,0" });
    }
    stage.append(tray);
    figure.append(stage, caption);
    this.append(figure);
    this.#tray = tray;

    // Read the box once per visit, not on every move.
    let box = stage.getBoundingClientRect();
    /** Maps a pointer position over the stage to a tilt, centre = level. */
    const tiltAt = (event: PointerEvent): Tilt => ({
      x: clampTilt(((event.clientX - box.left) / box.width - 0.5) * 2 * MAX_TILT_DEG),
      y: clampTilt(((event.clientY - box.top) / box.height - 0.5) * 2 * MAX_TILT_DEG),
    });
    stage.addEventListener("pointerenter", () => { box = stage.getBoundingClientRect(); }, { signal });
    stage.addEventListener("pointermove", (event) => {
      // Touch keeps vertical drags for scrolling (touch-action: pan-y), so it only tilts sideways.
      this.#setTilt(event.pointerType === "touch" ? { x: tiltAt(event).x, y: 0 } : tiltAt(event));
    }, { signal });
    stage.addEventListener("pointerleave", () => this.#setTilt({ x: 0, y: 0 }), { signal });
    stage.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!step) return;
      event.preventDefault();
      this.#setTilt({ x: clampTilt(this.#tilt.x + step[0] * KEY_STEP_DEG), y: clampTilt(this.#tilt.y + step[1] * KEY_STEP_DEG) });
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
    clearTimeout(this.#homingTimer);
    this.#homingTimer = 0;
    this.#homing = false;
    this.#abort?.abort();
    this.#unobserve?.();
    this.replaceChildren(...this.#fallback);
    this.#chips = [];
    this.#fallback = [];
    this.#tray = undefined;
    this.#tilt = { x: 0, y: 0 };
    this.#settled = direction(this.#tilt);
  }

  /** Phones: real tilt, measured from how the phone is held at the first reading. Android just works; iOS asks permission from a tap, so it needs the author's `prompt`. */
  #listenToPhone(figure: HTMLElement, caption: HTMLElement, signal: AbortSignal): void {
    const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (!DOE || !matchMedia("(pointer: coarse)").matches) return;
    let restingBeta: number | undefined;
    const listen = () => window.addEventListener("deviceorientation", (event) => {
      if (event.gamma == null || event.beta == null) return;
      restingBeta ??= event.beta;
      this.#setTilt({ x: clampTilt(event.gamma), y: clampTilt(event.beta - restingBeta) });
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
    this.#timers = WOBBLE_DEG.map((tilt, i) => window.setTimeout(() => this.#setTilt(tilt), WOBBLE_STEP_MS * (i + 1)));
  }

  /** The one write path for the tilt: tray angle, then the chips. */
  #setTilt(tilt: Tilt): void {
    this.#tilt = tilt;
    this.#tray?.style.setProperty("--tilt-x", `${tilt.x}deg`);
    this.#tray?.style.setProperty("--tilt-y", `${tilt.y}deg`);
    if (prefersReducedMotion()) {
      const heading = direction(tilt);
      if (heading === this.#settled) return;
      this.#settled = heading;
      settle(this.#chips, tilt, TRAY_COLS, this.#rows);
      this.#paint();
      return;
    }
    // Leaving level cancels the way home; staying level keeps it (or its countdown) going.
    if (!isLevel(tilt)) {
      clearTimeout(this.#homingTimer);
      this.#homingTimer = 0;
      this.#homing = false;
    } else if (!this.#homing && !this.#homingTimer) {
      this.#homingTimer = window.setTimeout(() => { this.#homingTimer = 0; this.#homing = true; this.#run(); }, LEVEL_HOLD_MS);
    }
    this.#run();
  }

  /** Wakes the chips and starts the frame loop if it isn't running. */
  #run(): void {
    wake(this.#chips);
    if (!this.#frame) {
      this.#last = performance.now();
      this.#frame = requestAnimationFrame(this.#step);
    }
  }

  /** One physics frame; keeps going while any chip moves. */
  #step = (now: number) => {
    const dt = Math.min(MAX_DT_S, (now - this.#last) / 1000);
    this.#last = now;
    const moving = dt > 0 ? stepBodies(this.#chips, this.#tilt, dt, TRAY_COLS, this.#rows, this.#homing) : true;
    this.#paint();
    this.#frame = moving ? requestAnimationFrame(this.#step) : 0;
  };

  /** Writes each loose chip's offset from its home slot, in cells, for the CSS to scale; only chips that moved. */
  #paint(): void {
    for (const chip of this.#chips) {
      const x = (chip.x - chip.homeX).toFixed(3);
      const y = (chip.y - chip.homeY).toFixed(3);
      if (chip.pinned || `${x},${y}` === chip.painted) continue;
      chip.painted = `${x},${y}`;
      chip.node.style.setProperty("--x", x);
      chip.node.style.setProperty("--y", y);
    }
  }
}

customElements.define("proto-tilt", ProtoTilt);
