import { afterEach, describe, expect, it, vi } from "vitest";

import {
  layoutTray,
  MAX_TILT_DEG,
  ProtoTilt,
  restingX,
  type Slide,
  stepSlides,
  TRAY_COLS,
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
  });

  it("lets each row's loose chips pile against either edge, in order", () => {
    const slots = layoutTray(20, 3);
    const rows = Map.groupBy(slots.filter((slot) => !slot.pinned), (slot) => slot.row);

    for (const loose of rows.values()) {
      const left = loose.map((slot) => slot.col + slot.min);
      const right = loose.map((slot) => slot.col + slot.max);
      expect(left).toEqual(loose.map((_, n) => n));
      expect(right).toEqual(loose.map((_, n) => TRAY_COLS - loose.length + n));
    }
  });
});

describe("stepSlides", () => {
  const slide = (): Slide => ({ x: 0, v: 0, min: -3, max: 4, grip: 0.9 });

  /** Runs `seconds` of 60 fps frames; returns whether the slides still move. */
  function run(slides: Slide[], deg: number, seconds: number): boolean {
    let moving = true;
    for (let frame = 0; frame < seconds * 60; frame++) moving = stepSlides(slides, deg, 1 / 60);
    return moving;
  }

  it("slides loose chips to the low edge and stops", () => {
    const slides = [slide(), slide()];

    expect(run(slides, MAX_TILT_DEG, 3)).toBe(false);
    expect(slides.map((s) => s.x)).toEqual([4, 4]);
    run(slides, -MAX_TILT_DEG, 3);
    expect(slides.map((s) => s.x)).toEqual([-3, -3]);
  });

  it("drifts chips home when the tray is level", () => {
    const slides = [{ ...slide(), x: 4 }];

    expect(run(slides, 0, 3)).toBe(false);
    expect(Math.abs(slides[0].x)).toBeLessThan(0.05);
  });

  it("agrees with restingX on where a chip ends up", () => {
    const slides = [slide()];
    run(slides, 9, 3);

    expect(slides[0].x).toBe(restingX(slides[0], 9));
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

  it("is a slider named by its caption, with the chips hidden from assistive tech", () => {
    const element = mount();
    const stage = element.querySelector("[role=slider]");
    const caption = element.querySelector("figcaption");

    expect(stage?.getAttribute("aria-labelledby")).toBe(caption?.id);
    expect(stage?.getAttribute("tabindex")).toBe("0");
    expect(element.querySelector(".pt-tray")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("tilts with the arrow keys and keeps the slider value in step, up to the limit", () => {
    reduceMotion();
    const element = mount();
    const stage = element.querySelector("[role=slider]")!;

    press(stage, "ArrowRight");
    expect(stage.getAttribute("aria-valuenow")).toBe("4");
    for (let i = 0; i < 10; i++) press(stage, "ArrowRight");
    expect(stage.getAttribute("aria-valuenow")).toBe(String(MAX_TILT_DEG));
    expect(element.querySelector<HTMLElement>(".pt-tray")?.style.getPropertyValue("--tilt")).toBe(`${MAX_TILT_DEG}deg`);
  });

  it("settles the loose chips at once under reduced motion", () => {
    reduceMotion();
    const element = mount();
    const stage = element.querySelector("[role=slider]")!;
    const offsets = () =>
      [...element.querySelectorAll<HTMLElement>(".pt-chip:not(.pin)")].map((chip) => Number(chip.style.getPropertyValue("--x")));

    press(stage, "ArrowRight");
    const tilted = offsets();
    expect(tilted.some((x) => x > 0)).toBe(true);
    expect(tilted.every((x) => x >= 0)).toBe(true);

    press(stage, "ArrowLeft");
    expect(offsets().every((x) => x === 0)).toBe(true);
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

    expect(tray.style.getPropertyValue("--tilt")).toBe("");
    expect(element.innerHTML).toBe("Loose <em>lengths</em> slide.");
  });

  it("wobbles once as a hint when it comes into view", () => {
    vi.useFakeTimers();
    const element = mount();

    vi.runAllTimers();

    expect(element.querySelector<HTMLElement>(".pt-tray")?.style.getPropertyValue("--tilt")).toBe("0deg");
    expect(element.querySelector("[role=slider]")?.getAttribute("aria-valuenow")).toBe("0");
  });
});
