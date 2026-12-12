import type { PortraitArt, PortraitTextLayout } from "../_helpers/portraitRenderer.ts";
import { paintPortraitRows } from "../_helpers/portraitRows.ts";
import { hasHardwareWebgl2 } from "../_helpers/webgl.ts";
import type { PortraitScene } from "./portrait-light.ts";

const WARMUP_TIMEOUT_MS = 2000;

/** Loads the effect on idle or hover, whichever comes first. */
function enablePortraitLight(
  portrait: Element,
  colour: HTMLCanvasElement,
  art: PortraitArt,
) {
  const media = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  const listeners = new AbortController();
  let latest: PointerEvent | null = null;
  let layout: PortraitTextLayout | undefined;
  let build: ((layout: PortraitTextLayout) => PortraitScene) | undefined;
  let scene: PortraitScene | undefined;
  let requested = false;
  let cancelWarmup: (() => void) | undefined;

  /** Clears the scheduled callback when playback or page state takes over. */
  function clearWarmup(): void {
    cancelWarmup?.();
    cancelWarmup = undefined;
  }

  /** Keeps the static fallback and releases the effect for the rest of the page. */
  function dispose(): void {
    clearWarmup();
    listeners.abort();
    scene?.dispose();
    scene = undefined;
    build = undefined;
    latest = null;
  }

  /** Requests the effect and image together once the hardware probe passes. */
  async function load(): Promise<void> {
    clearWarmup();
    if (requested || listeners.signal.aborted || document.hidden || !media.matches || !colour.isConnected) return;
    requested = true;
    if (!hasHardwareWebgl2()) return dispose();
    try {
      const url = "/components/portrait-light.js";
      const photo = new Image();
      photo.src = "/assets/portrait/sub.png";
      const [{ mountPortraitLight }] = await Promise.all([
        import(url) as Promise<typeof import("./portrait-light.ts")>,
        photo.decode(),
      ]);
      if (listeners.signal.aborted || !colour.isConnected) return dispose();
      /** Mounts against the latest painted layout once the page can show the effect. */
      build = (size) => mountPortraitLight(portrait, colour, art, photo, size, dispose);
      sync();
    } catch {
      dispose();
    }
  }

  /** Schedules warm-up after load without delaying an early hover. */
  function scheduleWarmup(): void {
    if (requested || cancelWarmup) return;
    const canWaitForIdle = typeof requestIdleCallback === "function";
    const handle = canWaitForIdle
      ? requestIdleCallback(load, { timeout: WARMUP_TIMEOUT_MS })
      : window.setTimeout(load, WARMUP_TIMEOUT_MS);
    /** Cancels whichever scheduler the browser used. */
    cancelWarmup = () => canWaitForIdle ? cancelIdleCallback(handle) : clearTimeout(handle);
  }

  /** Pauses in the background and applies work deferred while the effect was unavailable. */
  function sync(): void {
    if (listeners.signal.aborted) return;
    if (document.hidden || !media.matches) {
      clearWarmup();
      scene?.pause();
      return;
    }
    try {
      if (build && layout) {
        scene = build(layout);
        build = undefined;
      }
      if (scene && layout) {
        scene.resize(layout);
        scene.aim(latest);
      } else if (latest) {
        void load();
      } else if (document.readyState === "complete") {
        scheduleWarmup();
      }
    } catch {
      dispose();
    }
  }

  /** Ignores touch and keeps the target current even during the first import. */
  function track(event: Event): void {
    const pointer = event as PointerEvent;
    if (pointer.pointerType === "touch") return;
    latest = media.matches && event.type !== "pointerleave" ? pointer : null;
    if (scene && media.matches && !document.hidden) scene.aim(latest);
    else if (latest && !requested) void load();
  }

  for (const type of ["pointerenter", "pointermove", "pointerleave"]) {
    portrait.addEventListener(type, track, { passive: true, signal: listeners.signal });
  }
  document.addEventListener("visibilitychange", sync, { signal: listeners.signal });
  media.addEventListener("change", sync, { signal: listeners.signal });
  if (document.readyState === "complete") sync();
  else window.addEventListener("load", sync, { once: true, signal: listeners.signal });

  /** Updates the GPU layer only after the matching static grid has been painted. */
  function resize(size: PortraitTextLayout): void {
    layout = size;
    sync();
  }

  return { resize, dispose };
}

/** Draws the frontispiece once its font is ready and again when its pixel size changes. */
async function colourPortrait(): Promise<void> {
  const portrait = document.querySelector(".frontispiece");
  const pre = portrait?.querySelector("pre");
  const text = pre?.firstChild;
  const canvas = portrait?.querySelector("canvas");
  const data = document.getElementById("portrait-colours")?.textContent;
  const ctx = canvas?.getContext("2d");
  if (!portrait || !pre || !text?.textContent || !canvas || !data || !ctx) return;

  const [palette, colours, levels] = JSON.parse(data) as [string[], string[], PortraitArt["levels"]];
  const lines = text.textContent.split("\n");
  const firstLine = document.createRange();
  firstLine.setStart(text, 0);
  firstLine.setEnd(text, lines[0].length);

  /** Reads the shared grid and font metrics from the server-rendered text. */
  const measure = (): PortraitTextLayout => {
    const { top, width, height } = pre.getBoundingClientRect();
    const { fontSize, fontFamily } = getComputedStyle(pre);
    const line = firstLine.getBoundingClientRect();
    return { width, height, font: `${fontSize} ${fontFamily}`, advance: line.width / lines[0].length, lineTop: line.top - top };
  };

  const { fontSize, fontFamily } = getComputedStyle(pre);
  const fontReady = document.fonts.load(`${fontSize} ${fontFamily}`, "@");
  const light = enablePortraitLight(portrait, canvas, { cols: lines[0].length, rows: lines.length, palette, levels });
  const faces = await fontReady.catch(() => []);
  if (!faces.length || !pre.isConnected) return light.dispose();

  const densityListener = new AbortController();
  let previous: PortraitTextLayout | undefined;

  /** Paints one fillText per colour run, using the pre's size and line metrics. */
  const draw = (): void => {
    if (!pre.isConnected) {
      observer.disconnect();
      densityListener.abort();
      light.dispose();
      return;
    }
    const size = measure();
    const { width, height, font, advance, lineTop } = size;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (previous?.width === width && previous.height === height
      && canvas.width === pixelWidth && canvas.height === pixelHeight) return;
    const lineHeight = height / lines.length;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    /** Draws the colour runs at the shared glyph pitch and baseline. */
    const painted = paintPortraitRows(ctx, (raster) => {
      raster.scale(canvas.width / width, canvas.height / height);
      raster.font = font;
      const metrics = raster.measureText("@");
      raster.letterSpacing = `${advance - metrics.width}px`;
      const baseline = lineTop + metrics.fontBoundingBoxAscent;

      for (const [row, line] of lines.entries()) {
        const inks = colours[row];
        for (let start = 0; start < line.length;) {
          if (line[start] === " ") {
            start++;
            continue;
          }
          const ink = inks[start];
          let end = start + 1;
          while (end < line.length && (inks[end] === ink || line[end] === " ")) end++;
          raster.fillStyle = palette[Number(ink)];
          raster.fillText(line.slice(start, end).trimEnd(), start * advance, row * lineHeight + baseline);
          start = end;
        }
      }
    });

    portrait.classList.toggle("is-coloured", painted);
    if (painted) {
      previous = size;
      light.resize(size);
    } else {
      light.dispose();
    }
  };

  /** Re-arms the density query when a screen change leaves the CSS size intact. */
  function watchDensity(): void {
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", densityChanged, {
      once: true,
      signal: densityListener.signal,
    });
  }

  /** Redraws at the new density even when the portrait's bounds did not change. */
  function densityChanged(): void {
    draw();
    if (!densityListener.signal.aborted) watchDensity();
  }

  const observer = new ResizeObserver(draw);
  observer.observe(pre);
  watchDensity();
}

/** Keeps the text visible when the colour data or font fails to load. */
void colourPortrait().catch(() => {});
