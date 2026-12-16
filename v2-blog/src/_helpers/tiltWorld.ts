/**
 * The physics behind <proto-tilt> (src/components/proto-tilt.ts): a box seen
 * from the side, open at the top, with unit-square chips that fall in, pile on
 * the floor, slide, tip over and spin. Pinned chips are fixed and hold the pile.
 *
 * Units are tray cells, y points down, angles are radians. The simulation runs
 * in the tray's own frame: tilting the tray turns gravity the other way, so the
 * walls never move. The rigid-body engine is src/_helpers/rigidBoxes.ts.
 */
import { type Arbiter, makeBox, stepBodies } from "./rigidBoxes.ts";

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

const SUBSTEP_S = 1 / 120; // fixed physics step: the same pile at any frame rate, and a falling chip moves about half a cell per step at most
const HALF = 0.5; // a chip's half-size: chips are unit squares
const WALL = 20; // wall thickness, cells: far more than a chip moves in a step, so nothing tunnels out
const WALL_TOP = -40; // side walls reach this high: chips start up to about 21 cells above the box
const SLEEP_SPEED = 0.1; // cells/s: every chip slower than this ...
const SLEEP_SPIN = 0.1; // ... and turning slower than this, rad/s ...
const SLEEP_S = 0.5; // ... for this long, and the world rests until the next tilt

/** Builds the world with the loose chips at `start` (above the box, so they fall in). */
export function createTiltWorld(layout: TrayLayout, start: readonly ChipPose[]): TiltWorld {
  const { cols, rows } = layout;
  const chips = start.map((pose) => makeBox(pose.x, pose.y, pose.angle, HALF, HALF, true));
  const wallHalf = (rows + WALL - WALL_TOP) / 2;
  const wallMid = (rows + WALL + WALL_TOP) / 2;
  const bodies = [
    ...chips,
    ...layout.pins.map((pin) => makeBox(pin.x, pin.y, 0, HALF, HALF, false)),
    makeBox(cols / 2, rows + WALL / 2, 0, cols / 2 + WALL, WALL / 2, false),
    makeBox(-WALL / 2, wallMid, 0, WALL / 2, wallHalf, false),
    makeBox(cols + WALL / 2, wallMid, 0, WALL / 2, wallHalf, false),
  ];
  const arbiters = new Map<number, Arbiter>();
  let gravity = gravityAt(0);
  let carry = 0; // seconds owed to the fixed step; can dip below zero, as steps are rounded to the nearest
  let quiet = 0; // seconds every chip has been still
  let asleep = false;

  /** Whether every chip is slow enough to rest. */
  const still = () => chips.every((chip) => Math.hypot(chip.vx, chip.vy) < SLEEP_SPEED && Math.abs(chip.w) < SLEEP_SPIN);

  return {
    tilt(deg) {
      gravity = gravityAt(deg);
      asleep = false;
      quiet = 0;
    },
    step(dt) {
      if (asleep) return false;
      for (carry += dt; carry > SUBSTEP_S / 2; carry -= SUBSTEP_S) {
        stepBodies(bodies, arbiters, gravity.x, gravity.y, SUBSTEP_S);
        quiet = still() ? quiet + SUBSTEP_S : 0;
        if (quiet < SLEEP_S) continue;
        for (const chip of chips) chip.vx = chip.vy = chip.w = 0;
        asleep = true;
        carry = 0;
        return false;
      }
      return true;
    },
    poses: () => chips, // the bodies themselves: x, y and angle are a ChipPose, so nothing is copied
    destroy() {
      arbiters.clear();
    },
  };
}
