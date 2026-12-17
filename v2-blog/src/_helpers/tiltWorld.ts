/**
 * The physics behind <proto-tilt> (src/components/proto-tilt.ts): a box seen
 * from the side, open at the top, with unit-square chips that fall in, pile on
 * the floor, and scatter, tip over and spin when stirred or shaken. Pinned
 * chips are fixed and hold the pile.
 *
 * Units are tray cells, y points down, angles are radians. The simulation runs
 * in the box's own frame: shaking the box throws the chips the other way, so
 * the walls never move. The rigid-body engine is src/_helpers/rigidBoxes.ts.
 */
import { type Arbiter, type Body, makeBox, stepBodies } from "./rigidBoxes.ts";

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
  /**
   * Scatters the chips within STIR_REACH cells of (x, y), as a hand moving at (vx, vy) cells/s would: each is
   * thrown along the hand, out to its side and up, less the further it is. Returns whether any chip was in
   * reach; only then does the world wake.
   */
  stir(x: number, y: number, vx: number, vy: number): boolean;
  /** Throws every chip by about (vx, vy) cells/s, each a little differently, as when the box is jerked the other way. Wakes the world. */
  shake(vx: number, vy: number): void;
  /** Advances `dt` seconds (up to 1/30); returns whether any chip is still moving. */
  step(dt: number): boolean;
  /** The loose chips' poses, in the order of `start`. */
  poses(): readonly ChipPose[];
  /** Frees whatever the engine holds. */
  destroy(): void;
}

/** Gravity, cells/s²: a tray cell is 26px, so about 1560px/s². Tuned by eye. */
export const GRAVITY = 60;
/** How far a stir reaches, cells. */
export const STIR_REACH = 2.5;
/** The fastest a chip is thrown, cells/s: about 7 cells high, so nothing leaves over the walls. */
export const MAX_THROW = 30;

const SUBSTEP_S = 1 / 120; // fixed physics step: the same pile at any frame rate, and a falling chip moves about half a cell per step at most
const HALF = 0.5; // a chip's half-size: chips are unit squares
const WALL = 20; // wall thickness, cells: far more than a chip moves in a step, so nothing tunnels out
const WALL_TOP = -40; // side walls reach this high: chips start up to about 25 cells above the box
const SLEEP_SPEED = 0.1; // cells/s: every chip slower than this ...
const SLEEP_SPIN = 0.1; // ... and turning slower than this, rad/s ...
const SLEEP_S = 0.5; // ... for this long, and the world rests until the next stir or shake
const STIR_SPREAD = 0.5; // a stirred chip is thrown out from the hand by this share of the hand's speed ...
const STIR_LIFT = 0.5; // ... and up by this share, so a pile splashes instead of being pressed down
const STIR_SPIN = 0.3; // rad/s of spin per cells/s of sideways throw
const SHAKE_SPREAD = 0.5; // a shake throws each chip between 1 - this/2 and 1 + this/2 of its speed, so the pile breaks up

/** Adds (vx, vy) to a chip's velocity, capped at MAX_THROW. */
function kick(chip: Body, vx: number, vy: number): void {
  chip.vx += vx;
  chip.vy += vy;
  const speed = Math.hypot(chip.vx, chip.vy);
  if (speed <= MAX_THROW) return;
  chip.vx *= MAX_THROW / speed;
  chip.vy *= MAX_THROW / speed;
}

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
  let carry = 0; // seconds owed to the fixed step; can dip below zero, as steps are rounded to the nearest
  let quiet = 0; // seconds every chip has been still
  let asleep = false;

  /** Whether every chip is slow enough to rest. */
  const still = () => chips.every((chip) => Math.hypot(chip.vx, chip.vy) < SLEEP_SPEED && Math.abs(chip.w) < SLEEP_SPIN);

  /** Lets the chips move again. */
  const wake = () => {
    asleep = false;
    quiet = 0;
  };

  return {
    stir(x, y, vx, vy) {
      const speed = Math.hypot(vx, vy);
      let touched = false;
      for (const chip of chips) {
        const dx = chip.x - x, dy = chip.y - y;
        const distance = Math.hypot(dx, dy);
        if (distance >= STIR_REACH) continue;
        const near = 1 - distance / STIR_REACH;
        const side = distance > 0 ? dx / distance : 0;
        const throwX = (vx + side * speed * STIR_SPREAD) * near;
        kick(chip, throwX, (vy - speed * STIR_LIFT) * near);
        chip.w += throwX * STIR_SPIN;
        touched = true;
      }
      if (touched) wake();
      return touched;
    },
    shake(vx, vy) {
      chips.forEach((chip, i) => {
        const share = 1 + SHAKE_SPREAD * (((i * 37) % 11) / 10 - 0.5); // deterministic, so tests repeat
        kick(chip, vx * share, vy * share);
      });
      wake();
    },
    step(dt) {
      if (asleep) return false;
      for (carry += dt; carry > SUBSTEP_S / 2; carry -= SUBSTEP_S) {
        stepBodies(bodies, arbiters, 0, GRAVITY, SUBSTEP_S);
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
