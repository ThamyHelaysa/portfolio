export interface PortraitLight {
  /** Light position in the oval, in the shader's y-up coordinates. */
  x: number;
  y: number;
  strength: number;
  /** Tilt as a share of the maximum angle, and direction of the side light. */
  tiltX: number;
  tiltY: number;
}

const PORTRAIT_FRAME_MS = 16.7;
const RETAINED_PER_FRAME = 0.88;
const SETTLED_DISTANCE = 0.002;
const CHANNELS = ["x", "y", "strength", "tiltX", "tiltY"] as const;

/** Maps the pointer into the oval and caps the combined horizontal and vertical tilt. */
export function pointerTarget(
  { clientX, clientY }: Pick<PointerEvent, "clientX" | "clientY">,
  { left, top, width, height }: Pick<DOMRect, "left" | "top" | "width" | "height">,
): PortraitLight {
  const x = Math.max(0, Math.min(1, (clientX - left) / width));
  const y = Math.max(0, Math.min(1, 1 - (clientY - top) / height));
  const dx = 2 * x - 1;
  const dy = 2 * y - 1;
  const limit = Math.max(1, Math.hypot(dx, dy));
  return { x, y, strength: 1, tiltX: dx / limit, tiltY: dy / limit };
}

/** Advances each channel by elapsed time and returns whether another frame is needed. */
export function advanceLight(current: PortraitLight, target: PortraitLight, elapsed: number): boolean {
  const k = 1 - RETAINED_PER_FRAME ** (elapsed / PORTRAIT_FRAME_MS);
  let moving = false;
  for (const channel of CHANNELS) {
    current[channel] += (target[channel] - current[channel]) * k;
    if (Math.abs(target[channel] - current[channel]) > SETTLED_DISTANCE) moving = true;
  }
  if (!moving) Object.assign(current, target);
  return moving;
}
