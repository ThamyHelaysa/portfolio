import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type Body,
  bodyAt,
  layoutTray,
  MAX_TILT_DEG,
  ProtoTilt,
  settle,
  stepBodies,
  type Tilt,
  TRAY_COLS,
  trayRows,
  wake,
} from "../../../src/components/proto-tilt.ts";

/** Mounts a tray the way markdown ships it: attributes plus the caption as children. */
function mount(attributes: Record<string, string> = {}): ProtoTilt {
  const element = new ProtoTilt();
  const all = { raw: "12", tokens: "2", loose: "px", pinned: "var", ...attributes };
  for (const [name, value] of Object.entries(all)) element.setAttribute(name, value);
  element.innerHTML = "Loose <em>lengths</em> slide.";
  document.body.append(element);
  return element;
}

/** Turns reduced motion on, so tilts settle at once. */
function reduceMotion(): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes("reduce"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

const press = (target: Element, key: string) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

afterEach(() => {
  vi.useRealTimers();
});

describe("layoutTray", () => {
  it("places every chip once, pinning exactly `tokens` of them", () => {
    const slots = layoutTray(77, 3);

    expect(slots).toHaveLength(80);
    expect(slots.filter((slot) => slot.pinned)).toHaveLength(3);
    expect(new Set(slots.map((slot) => `${slot.col},${slot.row}`)).size).toBe(80);
  });
});

describe("stepBodies", () => {
  const RAW = 30;
  const TOKENS = 2;
  const rows = trayRows(RAW + TOKENS);
  const tray = () => layoutTray(RAW, TOKENS).map((slot, i) => bodyAt(slot, 0.86 + (i % 10) / 100));

  /** Runs up to `seconds` of 60 fps frames; returns how many frames it took to stop, or -1. */
  function run(bodies: Body[], tilt: Tilt, seconds: number, homing = false): number {
    for (let frame = 0; frame < seconds * 60; frame++) if (!stepBodies(bodies, tilt, 1 / 60, TRAY_COLS, rows, homing)) return frame;
    return -1;
  }

  /** Whether any two chips overlap by more than `slack` cells on both axes. */
  const overlapping = (bodies: Body[], slack = 0.05) =>
    bodies.some((a, i) => bodies.slice(i + 1).some((b) => Math.abs(a.x - b.x) < 1 - slack && Math.abs(a.y - b.y) < 1 - slack));

  it("piles the loose chips in the low corner, inside the tray, without overlapping, and stops", () => {
    const bodies = tray();

    expect(run(bodies, { x: MAX_TILT_DEG, y: MAX_TILT_DEG }, 10)).toBeGreaterThan(0);
    expect(overlapping(bodies)).toBe(false);
    for (const body of bodies) {
      expect(body.x).toBeGreaterThanOrEqual(0);
      expect(body.x).toBeLessThanOrEqual(TRAY_COLS - 1);
      expect(body.y).toBeGreaterThanOrEqual(0);
      expect(body.y).toBeLessThanOrEqual(rows - 1);
    }
    const loose = bodies.filter((body) => !body.pinned);
    expect(loose.filter((body) => body.x === TRAY_COLS - 1).length).toBeGreaterThan(0);
    expect(loose.filter((body) => body.y === rows - 1).length).toBeGreaterThan(0);
  });

  it("never moves a pinned chip", () => {
    const bodies = tray();
    const pins = () => bodies.filter((body) => body.pinned).map((body) => [body.x, body.y]);
    const before = pins();

    run(bodies, { x: -MAX_TILT_DEG, y: MAX_TILT_DEG }, 5);

    expect(pins()).toEqual(before);
  });

  it("brings every chip exactly home when homing", () => {
    const bodies = tray();
    run(bodies, { x: MAX_TILT_DEG, y: -MAX_TILT_DEG }, 5);
    for (const body of bodies) body.quiet = 0;

    expect(run(bodies, { x: 0, y: 0 }, 10, true)).toBeGreaterThan(0);
    expect(bodies.every((body) => body.x === body.homeX && body.y === body.homeY)).toBe(true);
  });

  it("lets each chip stop at its own time", () => {
    const bodies = tray();
    const stoppedAt = new Map<Body, number>();
    for (let frame = 0; frame < 600; frame++) {
      stepBodies(bodies, { x: MAX_TILT_DEG, y: 0 }, 1 / 60, TRAY_COLS, rows);
      for (const body of bodies) if (!body.pinned && body.quiet === 1 && !stoppedAt.has(body)) stoppedAt.set(body, frame);
    }

    expect(new Set(stoppedAt.values()).size).toBeGreaterThan(3);
  });

  it("never flings chips apart when a tilt catches them half way home", () => {
    const bodies = tray();
    run(bodies, { x: MAX_TILT_DEG, y: 0 }, 3);
    wake(bodies);
    for (let frame = 0; frame < 20; frame++) stepBodies(bodies, { x: 0, y: 0 }, 1 / 60, TRAY_COLS, rows, true);
    expect(overlapping(bodies, 0.1)).toBe(true);

    wake(bodies);
    const fastest = Math.max(...bodies.map((body) => Math.hypot(body.vx, body.vy)));
    stepBodies(bodies, { x: -MAX_TILT_DEG, y: 0 }, 1 / 60, TRAY_COLS, rows);

    expect(Math.max(...bodies.map((body) => Math.hypot(body.vx, body.vy)))).toBeLessThanOrEqual(fastest + 2);
  });

  it("settles in one go to the same kind of rest", () => {
    const bodies = tray();
    settle(bodies, { x: MAX_TILT_DEG, y: MAX_TILT_DEG }, TRAY_COLS, rows);

    expect(stepBodies(bodies, { x: MAX_TILT_DEG, y: MAX_TILT_DEG }, 1 / 60, TRAY_COLS, rows)).toBe(false);
    expect(overlapping(bodies)).toBe(false);
  });
});

describe("proto-tilt", () => {
  it("builds one chip per length, labelled by the author, around the authored caption", () => {
    const element = mount();

    expect(element.querySelectorAll(".pt-chip")).toHaveLength(14);
    expect(element.querySelectorAll(".pt-chip.pin")).toHaveLength(2);
    expect(element.querySelector(".pt-chip:not(.pin)")?.textContent).toBe("px");
    expect(element.querySelector(".pt-chip.pin")?.textContent).toBe("var");
    expect(element.querySelector("figcaption")?.innerHTML).toBe("Loose <em>lengths</em> slide.");
  });

  it("is a focusable group named by its caption, with the chips hidden from assistive tech", () => {
    const element = mount();
    const stage = element.querySelector("[role=group]");
    const caption = element.querySelector("figcaption");

    expect(stage?.getAttribute("aria-labelledby")).toBe(caption?.id);
    expect(stage?.getAttribute("tabindex")).toBe("0");
    expect(element.querySelector(".pt-tray")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("tilts on both axes with the arrow keys, up to the limit", () => {
    reduceMotion();
    const element = mount();
    const stage = element.querySelector("[role=group]")!;
    const tray = element.querySelector<HTMLElement>(".pt-tray")!;

    press(stage, "ArrowRight");
    press(stage, "ArrowUp");
    expect(tray.style.getPropertyValue("--tilt-x")).toBe("4deg");
    expect(tray.style.getPropertyValue("--tilt-y")).toBe("-4deg");
    for (let i = 0; i < 10; i++) press(stage, "ArrowDown");
    expect(tray.style.getPropertyValue("--tilt-y")).toBe(`${MAX_TILT_DEG}deg`);
  });

  it("settles the loose chips at once under reduced motion, and brings them home when level", () => {
    reduceMotion();
    const element = mount();
    const stage = element.querySelector("[role=group]")!;
    const offsets = () =>
      [...element.querySelectorAll<HTMLElement>(".pt-chip:not(.pin)")].map((chip) => [
        Number(chip.style.getPropertyValue("--x")),
        Number(chip.style.getPropertyValue("--y")),
      ]);

    press(stage, "ArrowRight");
    const tilted = offsets();
    expect(tilted.some(([x]) => x > 0)).toBe(true);
    expect(tilted.every(([x]) => x >= 0)).toBe(true);

    press(stage, "ArrowLeft");
    expect(offsets().every(([x, y]) => x === 0 && y === 0)).toBe(true);
  });

  it("calls the chips home only once the tray stays level, not when a sweep passes the centre", () => {
    vi.useFakeTimers();
    const element = mount();
    vi.runAllTimers(); // the wobble ends level, at home
    const stage = element.querySelector("[role=group]")!;
    const away = () =>
      [...element.querySelectorAll<HTMLElement>(".pt-chip:not(.pin)")].filter((chip) => Math.abs(Number(chip.style.getPropertyValue("--x"))) > 0.5).length;

    for (let i = 0; i < 3; i++) press(stage, "ArrowRight");
    vi.advanceTimersByTime(3000);
    const piled = away();
    expect(piled).toBeGreaterThan(0);

    for (let i = 0; i < 3; i++) press(stage, "ArrowLeft");
    vi.advanceTimersByTime(300);
    expect(away()).toBe(piled);

    vi.advanceTimersByTime(5000);
    expect(away()).toBe(0);
  });

  it("rebuilds from the authored caption when moved, without duplicating it", () => {
    const element = mount();
    const other = document.createElement("div");
    document.body.append(other);

    other.append(element);

    expect(element.querySelectorAll("figure")).toHaveLength(1);
    expect(element.querySelectorAll("figcaption")).toHaveLength(1);
    expect(element.querySelector("figcaption")?.innerHTML).toBe("Loose <em>lengths</em> slide.");
  });

  it("gives the caption back and stops its wobble when removed", () => {
    vi.useFakeTimers();
    const element = mount();
    const tray = element.querySelector<HTMLElement>(".pt-tray")!;

    element.remove();
    vi.runAllTimers();

    expect(tray.style.getPropertyValue("--tilt-x")).toBe("");
    expect(element.innerHTML).toBe("Loose <em>lengths</em> slide.");
  });

  it("wobbles once as a hint when it comes into view", () => {
    vi.useFakeTimers();
    const element = mount();

    vi.runAllTimers();

    const tray = element.querySelector<HTMLElement>(".pt-tray")!;
    expect(tray.style.getPropertyValue("--tilt-x")).toBe("0deg");
    expect(tray.style.getPropertyValue("--tilt-y")).toBe("0deg");
  });
});
