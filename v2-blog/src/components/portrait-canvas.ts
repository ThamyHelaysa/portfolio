import type { PortraitArt, PortraitTextLayout } from "../_helpers/portraitRenderer.ts";
import { paintPortraitRows } from "../_helpers/portraitRows.ts";
import { hasHardwareWebgl2 } from "../_helpers/webgl.ts";

/** Loads the effect once on eligible hover and keeps the latest pointer while it loads. */
function enablePortraitLight(
  portrait: Element,
  pre: HTMLPreElement,
  art: PortraitArt,
  measure: () => PortraitTextLayout,
  fontReady: Promise<FontFace[]>,
): void {
  const media = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  const listeners = new AbortController();
  let latest: PointerEvent | null = null;
  let aim: ((pointer: PointerEvent | null) => void) | undefined;
  let loading = false;

  /** Hands pointer tracking to the renderer once its module and assets are ready. */
  async function load(): Promise<void> {
    loading = true;
    if (!hasHardwareWebgl2()) return listeners.abort();
    try {
      const url = "/components/portrait-light.js";
      const { mountPortraitLight } = await import(url) as typeof import("./portrait-light.ts");
      aim = await mountPortraitLight(portrait, pre, art, measure, fontReady);
      aim(media.matches ? latest : null);
    } catch {
      listeners.abort();
    }
  }

  /** Ignores touch and keeps the target current even during the first import. */
  function track(event: Event): void {
    const pointer = event as PointerEvent;
    if (pointer.pointerType === "touch") return;
    latest = media.matches && event.type !== "pointerleave" ? pointer : null;
    if (aim) aim(latest);
    else if (latest && !loading) void load();
  }

  for (const type of ["pointerenter", "pointermove", "pointerleave"]) {
    portrait.addEventListener(type, track, { passive: true, signal: listeners.signal });
  }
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
  enablePortraitLight(portrait, pre, { cols: lines[0].length, rows: lines.length, palette, levels }, measure, fontReady);
  const faces = await fontReady;
  if (!faces.length || !pre.isConnected) return;

  /** Paints one fillText per colour run, using the pre's size and line metrics. */
  const observer = new ResizeObserver(() => {
    if (!pre.isConnected) return observer.disconnect();
    const { width, height, font, advance, lineTop } = measure();
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const lineHeight = height / lines.length;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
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
  });
  observer.observe(pre, {
    box: "devicePixelContentBoxSize" in ResizeObserverEntry.prototype ? "device-pixel-content-box" : "content-box",
  });
}

/** Keeps the text visible when the colour data or font fails to load. */
void colourPortrait().catch(() => {});
