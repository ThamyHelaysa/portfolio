import { describe, expect, it } from "vitest";

import { MAX_TILT_DEG, startPoses, trayLayout } from "../../../src/components/proto-tilt.ts";
import { type ChipPose, createTiltWorld, GRAVITY, gravityAt, type TiltWorld } from "../../../src/_helpers/tiltWorld.ts";

// The contract every engine behind createTiltWorld must keep (see the module's doc comment).

const layout = trayLayout(77, 3);

/** Steps at `dt` until the world rests or `seconds` pass; returns the frames it took, or -1. */
function settle(world: TiltWorld, seconds = 20, dt = 1 / 60): number {
  for (let frame = 0; frame < seconds / dt; frame++) if (!world.step(dt)) return frame;
  return -1;
}

/** The smallest distance between two chip centres, pins included: unit squares that don't overlap keep it at 1 or more. */
function closest(poses: readonly ChipPose[]): number {
  const all = [...poses, ...layout.pins];
  let best = Infinity;
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => { best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y)); }));
  return best;
}

/** Whether every loose chip has landed inside the box. */
const inside = (poses: readonly ChipPose[]) =>
  poses.every((pose) => pose.x > 0 && pose.x < layout.cols && pose.y > 0 && pose.y < layout.rows);

describe("gravityAt", () => {
  it("points down on a level tray and towards the lowered side on a tilted one", () => {
    expect(gravityAt(0)).toEqual({ x: 0, y: GRAVITY });
    expect(gravityAt(MAX_TILT_DEG).x).toBeGreaterThan(0);
    expect(gravityAt(-MAX_TILT_DEG).x).toBeLessThan(0);
  });
});

describe("createTiltWorld", () => {
  it("drops every chip into the box and comes to rest", () => {
    const world = createTiltWorld(layout, startPoses(layout));

    expect(settle(world)).toBeGreaterThan(0);
    expect(world.poses()).toHaveLength(77);
    expect(inside(world.poses())).toBe(true);
  });

  it("rests at the longest frame the component sends, too", () => {
    const world = createTiltWorld(layout, startPoses(layout));

    expect(settle(world, 20, 1 / 30)).toBeGreaterThan(0);
    expect(inside(world.poses())).toBe(true);
  });

  it("piles the chips without overlapping each other or the pins", () => {
    const world = createTiltWorld(layout, startPoses(layout));
    settle(world);

    expect(closest(world.poses())).toBeGreaterThan(0.95);
  });

  // A rigid pile jams: at 14° most chips hold and the loose top tips over, so the test asks for that, not for the whole pile to slide.
  it("wakes on a tilt and tips chips towards the lowered side", () => {
    const world = createTiltWorld(layout, startPoses(layout));
    settle(world);
    const before = world.poses().map((pose) => pose.x);

    world.tilt(MAX_TILT_DEG);
    expect(world.step(1 / 60)).toBe(true);
    expect(settle(world)).toBeGreaterThan(0);
    const moves = world.poses().map((pose, i) => pose.x - before[i]);

    expect(Math.max(...moves)).toBeGreaterThan(1);
    expect(moves.filter((dx) => dx > 0.1).length).toBeGreaterThan(moves.filter((dx) => dx < -0.1).length);
    expect(inside(world.poses())).toBe(true);
  });
});
