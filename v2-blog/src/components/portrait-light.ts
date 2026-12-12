import { advanceLight, pointerTarget, type PortraitLight } from "../_helpers/portraitMotion.ts";
import { createPortraitRenderer, type PortraitArt, type PortraitTextLayout } from "../_helpers/portraitRenderer.ts";

const REST: PortraitLight = { x: 0.5, y: 0.5, tiltX: 0, tiltY: 0, strength: 0 };
const WARMUP: PortraitLight = { ...REST, strength: 1 };

export interface PortraitScene {
  aim: (pointer: PointerEvent | null) => void;
  resize: (layout: PortraitTextLayout) => void;
  pause: () => void;
  dispose: () => void;
}

/** Warms the hidden hover layer and returns its playback and lifecycle controls. */
export function mountPortraitLight(
  portrait: Element,
  colour: HTMLCanvasElement,
  art: PortraitArt,
  photo: HTMLImageElement,
  layout: PortraitTextLayout,
  onContextLost: () => void,
): PortraitScene {
  const canvas = document.createElement("canvas");
  canvas.width = colour.width;
  canvas.height = colour.height;
  canvas.className = "portrait-light";
  canvas.setAttribute("aria-hidden", "true");
  const context = canvas.getContext("webgl2", { antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!context) throw new Error("Portrait GPU is unavailable");
  const gl = context;
  let renderer: ReturnType<typeof createPortraitRenderer>;
  try {
    renderer = createPortraitRenderer(gl, art, photo);
    renderer.resize(layout, portrait.getBoundingClientRect().height);
    renderer.render(WARMUP);
  } catch (error) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  const layers = document.createElement("div");
  layers.className = "portrait-layers";
  colour.replaceWith(layers);
  layers.append(colour, canvas);
  canvas.addEventListener("webglcontextlost", onContextLost, { once: true });

  let target = REST;
  const current = { ...REST };
  let size = layout;
  let frame = 0;
  let last = 0;

  /** Draws until the light and tilt settle, handing the resting frame to the static art. */
  function tick(now: number): void {
    frame = 0;
    if (!canvas.isConnected) return;
    const moving = advanceLight(current, target, Math.max(0, now - last));
    last = now;
    if (!moving && target.strength === 0) {
      portrait.classList.remove("is-lit");
      return;
    }
    renderer.render(current);
    if (!portrait.classList.contains("is-lit")) portrait.classList.add("is-lit");
    if (moving) frame = requestAnimationFrame(tick);
  }

  /** Updates the target and wakes the loop after a pause or a change of direction. */
  function aim(pointer: PointerEvent | null): void {
    if (!canvas.isConnected || (!pointer && target.strength === 0)) return;
    target = pointer
      ? pointerTarget(pointer, portrait.getBoundingClientRect())
      : { ...target, tiltX: 0, tiltY: 0, strength: 0 };
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  /** Repaints at the static canvas resolution without changing the light state. */
  function resize(layout: PortraitTextLayout): void {
    if (layout === size) return;
    size = layout;
    const ovalHeight = portrait.getBoundingClientRect().height;
    canvas.width = colour.width;
    canvas.height = colour.height;
    renderer.resize(layout, ovalHeight);
    renderer.render(portrait.classList.contains("is-lit") ? current : WARMUP);
  }

  /** Cancels a pending frame and resets to the static portrait. */
  function pause(): void {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    target = REST;
    Object.assign(current, REST);
    portrait.classList.remove("is-lit");
  }

  /** Restores the static canvas immediately when the GPU layer is unavailable. */
  function dispose(): void {
    pause();
    layers.replaceWith(colour);
    for (const transition of colour.getAnimations()) transition.finish();
    canvas.removeEventListener("webglcontextlost", onContextLost);
    if (!gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  return { aim, resize, pause, dispose };
}
