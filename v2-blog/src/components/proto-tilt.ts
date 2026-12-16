/**
 * PROTOTYPE C, unrefined: kept to be reused and refined.
 *
 * Pinned vs loose. The Button's CSS as a tray of type: one chip per raw
 * length, one pinned chip per token reference. Tilt the tray and the loose
 * chips slide and pile at the low edge; the pinned ones stay put.
 *
 * Trigger: pointer x over the tray (desktop), dragging (touch), the phone's
 * own tilt (deviceorientation, behind a tap on iOS), ← / → when focused.
 * The tray wobbles once when it first scrolls into view, as a hint.
 * Reduced motion: chips jump to where they would settle, no wobble.
 * Markdown, each tag alone on its line (else markdown-it wraps it in a <p>):
 *   <proto-tilt raw="77" tokens="3">
 *   caption (the no-JS fallback)
 *   </proto-tilt>
 */
import { onceInViewport, prefersReducedMotion } from "../_helpers/motion.ts";

const CSS = `
proto-tilt figure { margin: 0; display: block; }
proto-tilt { display: block; margin-block: 2.5rem; }
.pt-stage { padding: 2rem 1rem 1rem; touch-action: pan-y; outline-offset: 4px; }
.pt-stage:focus-visible { outline: 2px solid var(--color-accent); }
.pt-tray { position: relative; box-sizing: content-box; margin-inline: auto; padding: .5rem;
  width: calc(var(--cols) * var(--cell)); height: calc(var(--rows) * var(--cell)); border: 1px solid var(--color-border); border-bottom-width: 4px;
  border-radius: 4px; background: var(--color-surface); rotate: var(--tilt, 0deg); }
.pt-chip { position: absolute; width: var(--cell); height: var(--cell); display: grid; place-items: center; box-sizing: border-box;
  font: 10px/1 var(--font-mono); border: 1px solid var(--color-border); border-radius: 3px; background: var(--color-background);
  color: var(--color-muted); }
.pt-chip.pin { z-index: 1; border-color: var(--color-accent); color: var(--color-accent); font-weight: 700; }
.pt-chip.pin::before { content: ""; position: absolute; top: -3px; width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); }
.pt-legend { display: flex; justify-content: space-between; gap: 1rem; margin-top: .75rem; font: 12px/1.3 var(--font-mono); color: var(--color-muted); }
.pt-legend button { font: inherit; color: var(--color-accent); background: none; border: 0; padding: 0; text-decoration: underline; cursor: pointer; }
proto-tilt figcaption { margin-top: .5rem; font-style: italic; color: var(--color-secondary); }
`;

const sheet = new CSSStyleSheet();
sheet.replaceSync(CSS);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

const COLS = 13; // tray slots per row
const PER_ROW = 7; // chips per row: the empty slots are where loose chips slide to
const CELL_PX = 26;
const MAX_TILT_DEG = 14;
const GRAVITY = 8000; // px/s² along the tray at 90°; tuned by eye

interface Chip {
  node: HTMLElement;
  x: number;
  v: number;
  min: number;
  max: number;
  grip: number; // per-chip friction, so they don't move as one block
}

class ProtoTilt extends HTMLElement {
  #tray?: HTMLElement;
  #chips: Chip[] = [];
  #tilt = 0;
  #frame = 0;
  #last = 0;
  #cleanups: Array<() => void> = [];

  /** Lays the chips out and wires every tilt source. */
  connectedCallback(): void {
    if (this.#tray) return;
    const raw = Number(this.getAttribute("raw") ?? 77);
    const tokens = Number(this.getAttribute("tokens") ?? 3);
    const total = raw + tokens;

    const figure = document.createElement("figure");
    const stage = document.createElement("div");
    stage.className = "pt-stage";
    stage.tabIndex = 0;
    stage.setAttribute("aria-hidden", "true");
    const tray = document.createElement("div");
    tray.className = "pt-tray";
    tray.style.setProperty("--cols", String(COLS));
    tray.style.setProperty("--cell", `${CELL_PX}px`);
    tray.style.setProperty("--rows", String(Math.ceil((raw + tokens) / PER_ROW)));

    // Spread the pinned chips through the tray instead of lining them up.
    const pinned = new Set(Array.from({ length: tokens }, (_, i) => Math.round(((i + 0.5) * total) / tokens)));
    const rows: boolean[][] = [];
    const start = Math.floor((COLS - PER_ROW) / 2);
    for (let i = 0; i < total; i++) {
      const pin = pinned.has(i);
      const node = document.createElement("span");
      node.className = pin ? "pt-chip pin" : "pt-chip";
      node.textContent = pin ? "var" : "px";
      node.style.left = `${(start + (i % PER_ROW)) * CELL_PX}px`;
      node.style.top = `${Math.floor(i / PER_ROW) * CELL_PX}px`;
      tray.append(node);
      (rows[Math.floor(i / PER_ROW)] ??= []).push(pin);
      if (!pin) this.#chips.push({ node, x: 0, v: 0, min: 0, max: 0, grip: 0.86 + Math.random() * 0.1 });
    }
    // Bounds that make loose chips pile against the edge, in order, row by row (pins are skipped: chips slide over them).
    let k = 0;
    rows.forEach((row) => {
      const loose = row.flatMap((pin, col) => (pin ? [] : [start + col]));
      loose.forEach((col, n) => {
        const chip = this.#chips[k++];
        chip.min = (n - col) * CELL_PX;
        chip.max = (COLS - loose.length + n - col) * CELL_PX;
      });
    });

    const legend = document.createElement("div");
    legend.className = "pt-legend";
    legend.innerHTML = `<span>${raw} × px (loose) · ${tokens} × var (pinned)</span>`;
    const caption = document.createElement("figcaption");
    caption.append(...this.childNodes);
    stage.append(tray);
    figure.append(stage, legend, caption);
    this.append(figure);
    this.#tray = tray;

    const onPointer = (event: PointerEvent) => {
      const box = stage.getBoundingClientRect();
      this.#setTilt(((event.clientX - box.left) / box.width - 0.5) * 2 * MAX_TILT_DEG);
    };
    const onLeave = () => this.#setTilt(0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") this.#setTilt(Math.max(-MAX_TILT_DEG, this.#tilt - 4));
      else if (event.key === "ArrowRight") this.#setTilt(Math.min(MAX_TILT_DEG, this.#tilt + 4));
      else return;
      event.preventDefault();
    };
    stage.addEventListener("pointermove", onPointer);
    stage.addEventListener("pointerleave", onLeave);
    stage.addEventListener("keydown", onKey);

    // Phones: real tilt. iOS asks permission from a tap; Android just works.
    const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (DOE && matchMedia("(pointer: coarse)").matches) {
      const onOrient = (event: DeviceOrientationEvent) => {
        if (event.gamma != null) this.#setTilt(Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, event.gamma)));
      };
      const listen = () => window.addEventListener("deviceorientation", onOrient);
      this.#cleanups.push(() => window.removeEventListener("deviceorientation", onOrient));
      if (typeof DOE.requestPermission === "function") {
        const ask = document.createElement("button");
        ask.textContent = "tilt your phone";
        ask.addEventListener("click", async () => {
          if ((await DOE.requestPermission!()) === "granted") { listen(); ask.remove(); }
        });
        legend.append(ask);
      } else listen();
    }

    this.#cleanups.push(onceInViewport(this, () => this.#wobble(), 0.6));
  }

  /** Mirrors connectedCallback. */
  disconnectedCallback(): void {
    cancelAnimationFrame(this.#frame);
    this.#cleanups.forEach((cleanup) => cleanup());
    this.#cleanups = [];
  }

  #wobble(): void {
    if (prefersReducedMotion()) return;
    [9, -9, 5, 0].forEach((deg, i) => setTimeout(() => this.#setTilt(deg), 450 * (i + 1)));
  }

  #setTilt(deg: number): void {
    this.#tilt = deg;
    this.#tray?.style.setProperty("--tilt", `${deg}deg`);
    if (prefersReducedMotion()) {
      for (const chip of this.#chips) chip.x = Math.abs(deg) < 2 ? 0 : deg > 0 ? chip.max : chip.min;
      this.#paint();
      return;
    }
    if (!this.#frame) {
      this.#last = performance.now();
      this.#frame = requestAnimationFrame(this.#step);
    }
  }

  #step = (now: number) => {
    const dt = Math.min(0.05, (now - this.#last) / 1000);
    this.#last = now;
    const pull = Math.sin((this.#tilt * Math.PI) / 180) * GRAVITY;
    // Below a small angle friction wins and chips drift home, so a level tray reads as level.
    const level = Math.abs(this.#tilt) < 2;
    let moving = false;
    for (const chip of this.#chips) {
      chip.v = (chip.v + (level ? -chip.x * 40 : pull) * dt) * chip.grip;
      chip.x += chip.v * dt;
      if (chip.x < chip.min) { chip.x = chip.min; chip.v *= -0.2; }
      if (chip.x > chip.max) { chip.x = chip.max; chip.v *= -0.2; }
      if (Math.abs(chip.v) > 2 || (level && Math.abs(chip.x) > 0.5)) moving = true;
    }
    this.#paint();
    this.#frame = moving ? requestAnimationFrame(this.#step) : 0;
  };

  #paint(): void {
    for (const chip of this.#chips) chip.node.style.translate = `${chip.x.toFixed(1)}px 0`;
  }
}

customElements.define("proto-tilt", ProtoTilt);
