import { describe, expect, it } from "vitest";

import { advanceLight, pointerTarget } from "../../../src/_helpers/portraitMotion.ts";

describe("pointerTarget", () => {
  const oval = { left: 20, top: 40, width: 260, height: 418 };

  /** Keeps the light centred and the plane flat under a centred pointer. */
  it("lights the centre without tilting", () => {
    expect(pointerTarget({ clientX: 150, clientY: 249 }, oval)).toEqual({
      x: 0.5, y: 0.5, tiltX: 0, tiltY: 0, strength: 1,
    });
  });

  /** Uses y-up light coordinates and leans the plane toward the pointer. */
  it("aims toward the upper-right cheek", () => {
    expect(pointerTarget({ clientX: 215, clientY: 144.5 }, oval)).toEqual({
      x: 0.75, y: 0.75, tiltX: 0.5, tiltY: 0.5, strength: 1,
    });
  });

  /** Preserves the angle limit even for a pointer in a corner of the oval's box. */
  it("caps diagonal tilt at the same limit as the sides", () => {
    const target = pointerTarget({ clientX: 300, clientY: 20 }, oval);
    expect([target.x, target.y]).toEqual([1, 1]);
    expect(Math.hypot(target.tiltX, target.tiltY)).toBeCloseTo(1, 12);
  });
});

describe("advanceLight", () => {
  const rest = { x: 0.5, y: 0.5, strength: 0, tiltX: 0, tiltY: 0 };
  const lit = { x: 0.75, y: 0.25, strength: 1, tiltX: 0.5, tiltY: -0.5 };

  /** Compares the same elapsed time at the two refresh rates. */
  it("covers 12% of each channel in the first 16.7ms at 60 or 120 Hz", () => {
    const at60 = { ...rest };
    const at120 = { ...rest };
    expect(advanceLight(at60, lit, 16.7)).toBe(true);
    advanceLight(at120, lit, 8.35);
    advanceLight(at120, lit, 8.35);
    expect(at60).toEqual({ x: 0.53, y: 0.47, strength: 0.12, tiltX: 0.06, tiltY: -0.06 });
    for (const key of ["x", "y", "strength", "tiltX", "tiltY"] as const) {
      expect(at120[key]).toBeCloseTo(at60[key], 12);
    }
  });

  /** Waits for even the last moving channel and settles exactly on its target. */
  it("settles within 0.002 both over the portrait and at rest", () => {
    for (const [start, target] of [[rest, lit], [lit, rest]]) {
      const current = { ...start };
      expect(advanceLight(current, target, 48 * 16.7)).toBe(true);
      expect(advanceLight(current, target, 16.7)).toBe(false);
      expect(current).toEqual(target);
    }
    expect(advanceLight({ ...lit, x: lit.x - 0.0025 }, lit, 16.7)).toBe(true);
  });
});
