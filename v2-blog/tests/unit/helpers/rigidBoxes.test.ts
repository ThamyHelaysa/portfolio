import { describe, expect, it } from "vitest";

import { type Arbiter, type Body, collide, makeBox, stepBodies } from "../../../src/_helpers/rigidBoxes.ts";
import { GRAVITY } from "../../../src/_helpers/tiltWorld.ts";

/** A unit square centred at (x, y). */
const unit = (x: number, y: number, angle = 0, dynamic = true) => makeBox(x, y, angle, 0.5, 0.5, dynamic);

/** A wide static floor whose top face is at y = 0. */
const floor = () => makeBox(0, 5, 0, 20, 5, false);

/** Runs `bodies` for `seconds` at 120 steps a second under gravity tilted `deg`. */
function run(bodies: Body[], seconds: number, deg = 0): void {
  const arbiters = new Map<number, Arbiter>();
  const rad = (deg * Math.PI) / 180;
  for (let i = 0; i < seconds * 120; i++) stepBodies(bodies, arbiters, Math.sin(rad) * GRAVITY, Math.cos(rad) * GRAVITY, 1 / 120);
}

describe("collide", () => {
  it("finds nothing between boxes that don't touch", () => {
    expect(collide(unit(0, 0), unit(1.05, 0))).toEqual([]);
    expect(collide(unit(0, 0), unit(1, 1, Math.PI / 4))).toEqual([]);
  });

  it("puts two contacts on the span two overlapping faces share", () => {
    const contacts = collide(unit(0, 0), unit(0.5, 0.9));

    expect(contacts).toHaveLength(2);
    expect(contacts.map((c) => c.x).sort()).toEqual([0, 0.5].map((x) => expect.closeTo(x)));
    for (const c of contacts) {
      expect(c.y).toBeCloseTo(0.5);
      expect([c.nx, c.ny]).toEqual([expect.closeTo(0), expect.closeTo(1)]);
      expect(c.separation).toBeCloseTo(-0.1);
    }
  });

  it("points the normal from the first box to the second", () => {
    const [c] = collide(unit(0.5, 0.9), unit(0, 0));

    expect([c.nx, c.ny]).toEqual([expect.closeTo(0), expect.closeTo(-1)]);
  });

  it("finds one contact under a box standing on its corner", () => {
    const depth = 0.05;
    const contacts = collide(floor(), unit(0.3, depth - Math.SQRT1_2, Math.PI / 4));

    expect(contacts).toHaveLength(1);
    expect(contacts[0].x).toBeCloseTo(0.3);
    expect(contacts[0].y).toBeCloseTo(0);
    expect(contacts[0].separation).toBeCloseTo(-depth);
    expect([contacts[0].nx, contacts[0].ny]).toEqual([expect.closeTo(0), expect.closeTo(-1)]);
  });

  it("keeps each contact's id across a small move, so impulses warm-start", () => {
    const ids = (dx: number) => collide(unit(0, 0), unit(0.5 + dx, 0.9, 0.01)).map((c) => c.id).sort();

    expect(ids(0.001)).toEqual(ids(0));
    expect(new Set(ids(0)).size).toBe(2);
  });
});

describe("stepBodies", () => {
  it("stacks a column of boxes without drifting, sinking or turning", () => {
    const column = Array.from({ length: 8 }, (_, i) => unit(0, -0.5 - i));
    run([...column, floor()], 5);

    column.forEach((box, i) => {
      expect(Math.abs(box.x)).toBeLessThan(0.01);
      expect(Math.abs(box.angle)).toBeLessThan(0.01);
      expect(box.y).toBeGreaterThan(-0.5 - i - 0.01);
      expect(box.y).toBeLessThan(-0.5 - i + 0.08); // the column only gives a little under its weight
    });
  });

  it("holds a box on a gentle slope and slides it on a steep one (friction)", () => {
    const held = unit(0, -0.5);
    const slid = unit(0, -0.5);
    run([held, floor()], 1, 8);
    run([slid, floor()], 1, 14);

    expect(Math.abs(held.x)).toBeLessThan(0.01);
    expect(slid.x).toBeGreaterThan(1);
  });

  it("tips a box over from its corner onto a face", () => {
    const box = unit(0, -0.6, 0.35);
    run([box, floor()], 2);

    expect(Math.abs(Math.sin(2 * box.angle))).toBeLessThan(0.01); // a multiple of 90°
    expect(box.y).toBeCloseTo(-0.5, 1);
  });
});
