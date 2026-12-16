/**
 * The physics behind <proto-tilt> (src/components/proto-tilt.ts): a box seen
 * from the side, open at the top, with unit-square chips that fall in, pile on
 * the floor, slide, tip over and spin. Pinned chips are fixed and hold the pile.
 *
 * Units are tray cells, y points down, angles are radians. The simulation runs
 * in the tray's own frame: tilting the tray turns gravity the other way, so the
 * walls never move.
 *
 * PLACEHOLDER: gravity and walls only, chips pass through each other and never
 * turn. The engine spikes replace createTiltWorld; the interface stays.
 */

/** A chip's centre and turn, in tray cells and radians. */
export interface ChipPose {
  x: number;
  y: number;
  angle: number;
}

/** The box: `cols` × `rows` cells, `loose` falling chips, and the pinned chips' centres. */
export interface TrayLayout {
  cols: number;
  rows: number;
  loose: number;
  pins: ReadonlyArray<{ x: number; y: number }>;
}

export interface TiltWorld {
  /** Tilts the tray `deg` degrees clockwise: gravity, in the tray's frame, turns the other way. Wakes every chip. */
  tilt(deg: number): void;
  /** Advances `dt` seconds (up to 1/30); returns whether any chip is still moving. */
  step(dt: number): boolean;
  /** The loose chips' poses, in the order of `start`. */
  poses(): readonly ChipPose[];
  /** Frees whatever the engine holds. */
  destroy(): void;
}

/** Gravity, cells/s²: a tray cell is 26px, so about 1560px/s². Tuned by eye. */
export const GRAVITY = 60;

/** Gravity in the tray's frame for a tray tilted `deg` degrees clockwise. */
export function gravityAt(deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: Math.sin(rad) * GRAVITY, y: Math.cos(rad) * GRAVITY };
}

const REST_SPEED = 0.05; // cells/s

/** Builds the world with the loose chips at `start` (above the box, so they fall in). */
export function createTiltWorld(layout: TrayLayout, start: readonly ChipPose[]): TiltWorld {
  const chips = start.map((pose) => ({ ...pose, vx: 0, vy: 0 }));
  let gravity = gravityAt(0);
  return {
    tilt(deg) {
      gravity = gravityAt(deg);
    },
    step(dt) {
      let moving = false;
      for (const chip of chips) {
        chip.vx += gravity.x * dt;
        chip.vy += gravity.y * dt;
        chip.x = Math.max(0.5, Math.min(layout.cols - 0.5, chip.x + chip.vx * dt));
        chip.y = Math.min(layout.rows - 0.5, chip.y + chip.vy * dt);
        if (chip.x === 0.5 || chip.x === layout.cols - 0.5) chip.vx = 0;
        if (chip.y === layout.rows - 0.5) chip.vy = 0;
        if (Math.hypot(chip.vx, chip.vy) > REST_SPEED) moving = true;
      }
      return moving;
    },
    poses: () => chips,
    destroy() {},
  };
}
