import { describe, expect, it } from "vitest";

import { startPoses, trayLayout } from "../../../src/components/proto-tilt.ts";
import { type ChipPose, createTiltWorld, STIR_REACH, type TiltWorld } from "../../../src/_helpers/tiltWorld.ts";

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

  it("scatters only the chips near a stir, and rests again without overlaps", () => {
    const world = createTiltWorld(layout, startPoses(layout));
    settle(world);
    const before = world.poses().map((pose) => ({ ...pose }));
    const top = before.reduce((a, b) => (b.y < a.y ? b : a)); // a chip on top of the pile, free to fly

    expect(world.stir(top.x - 1, top.y, 14, 0)).toBe(true); // a hand sweeping right, just left of the chip
    expect(world.step(1 / 60)).toBe(true);
    expect(settle(world)).toBeGreaterThan(0);
    const moves = world.poses().map((pose, i) => Math.hypot(pose.x - before[i].x, pose.y - before[i].y));

    expect(Math.max(...moves)).toBeGreaterThan(0.5);
    expect(inside(world.poses())).toBe(true);
    expect(closest(world.poses())).toBeGreaterThan(0.95);
  });

  it("ignores a stir out of reach of every chip and stays asleep", () => {
    const world = createTiltWorld(layout, startPoses(layout));
    settle(world);

    expect(world.stir(layout.cols / 2, -STIR_REACH - 5, 14, 0)).toBe(false);
    expect(world.step(1 / 60)).toBe(false);
  });

  it("throws the pile on a shake and lands it back in the box", () => {
    const world = createTiltWorld(layout, startPoses(layout));
    settle(world);
    const before = world.poses().map((pose) => pose.y);

    world.shake(0, -30);
    world.step(1 / 10);
    const risen = world.poses().filter((pose, i) => pose.y < before[i] - 0.5).length;
    expect(settle(world)).toBeGreaterThan(0);

    expect(risen).toBeGreaterThan(layout.loose / 2);
    expect(inside(world.poses())).toBe(true);
    expect(closest(world.poses())).toBeGreaterThan(0.95);
  });
});
