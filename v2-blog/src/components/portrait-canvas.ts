import type { PortraitArt } from "../_helpers/portraitRenderer.ts";
import { hasHardwareWebgl2 } from "../_helpers/webgl.ts";

/** Loads the effect once on eligible hover and keeps the latest pointer while it loads. */
function enablePortraitLight(portrait: Element, pre: HTMLPreElement, art: PortraitArt, fontReady: Promise<FontFace[]>): void {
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
      aim = await mountPortraitLight(portrait, pre, art, fontReady);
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
  const { fontSize, fontFamily } = window.getComputedStyle(pre);
  const fontReady = document.fonts.load(`${fontSize} ${fontFamily}`, "@");
  enablePortraitLight(portrait, pre, { cols: lines[0].length, rows: lines.length, palette, levels }, fontReady);
  const faces = await fontReady;
  if (!faces.length || !pre.isConnected) return;

  const firstLine = document.createRange();
  firstLine.setStart(text, 0);
  firstLine.setEnd(text, lines[0].length);

  /** Paints one fillText per colour run, using the pre's size and line metrics. */
  const observer = new ResizeObserver(() => {
    if (!pre.isConnected) return observer.disconnect();
    const { top, width, height } = pre.getBoundingClientRect();
    if (!width || !height) return;
    const line = firstLine.getBoundingClientRect();
    const advance = line.width / lines[0].length;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const size = Number.parseFloat(window.getComputedStyle(pre).fontSize);
    const lineHeight = height / lines.length;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.font = `${size}px ${fontFamily}`;
    const metrics = ctx.measureText("@");
    ctx.letterSpacing = `${advance - metrics.width}px`;
    const baseline = line.top - top + metrics.fontBoundingBoxAscent;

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
        ctx.fillStyle = palette[Number(ink)];
        ctx.fillText(line.slice(start, end).trimEnd(), start * advance, row * lineHeight + baseline);
        start = end;
      }
    }

    portrait.classList.add("is-coloured");
  });
  observer.observe(pre, {
    box: "devicePixelContentBoxSize" in ResizeObserverEntry.prototype ? "device-pixel-content-box" : "content-box",
  });
}

/** Keeps the text visible when the colour data or font fails to load. */
void colourPortrait().catch(() => {});
