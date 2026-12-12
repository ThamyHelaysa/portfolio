import { advanceLight, pointerTarget, type PortraitLight } from "../_helpers/portraitMotion.ts";
import { createPortraitRenderer, type PortraitArt, type PortraitTextLayout } from "../_helpers/portraitRenderer.ts";

const FINE_GRID = "/assets/portrait/sub.png";

/** Builds the hover layer on demand and returns the handler for pointer changes. */
export async function mountPortraitLight(
  portrait: Element,
  pre: HTMLPreElement,
  art: PortraitArt,
  measure: () => PortraitTextLayout,
  fontReady: Promise<FontFace[]>,
): Promise<(pointer: PointerEvent | null) => void> {
  const photo = new Image();
  photo.src = FINE_GRID;
  const [faces] = await Promise.all([fontReady, photo.decode()]);
  const colour = portrait.querySelector("canvas");
  const layout = measure();
  const { width, height } = layout;
  if (!faces.length || !colour || !pre.isConnected || !width || !height) throw new Error("Portrait art is unavailable");

  const canvas = document.createElement("canvas");
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.className = "portrait-light";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!gl) throw new Error("Portrait GPU is unavailable");
  let render: (light: PortraitLight) => void;
  try {
    render = createPortraitRenderer(gl, art, photo, layout, portrait.getBoundingClientRect().height);
  } catch (error) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  const layers = document.createElement("div");
  layers.className = "portrait-layers";
  colour.replaceWith(layers);
  layers.append(colour, canvas);

  let target: PortraitLight = { x: 0.5, y: 0.5, tiltX: 0, tiltY: 0, strength: 0 };
  const current = { ...target };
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
    render(current);
    if (!portrait.classList.contains("is-lit")) portrait.classList.add("is-lit");
    if (moving) frame = requestAnimationFrame(tick);
  }

  /** Updates the target and wakes the loop after a pause or a change of direction. */
  return function aim(pointer): void {
    if (!canvas.isConnected || (!pointer && target.strength === 0)) return;
    target = pointer
      ? pointerTarget(pointer, portrait.getBoundingClientRect())
      : { ...target, tiltX: 0, tiltY: 0, strength: 0 };
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
}
