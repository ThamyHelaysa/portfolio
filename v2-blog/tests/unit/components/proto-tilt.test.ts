import { afterEach, describe, expect, it, vi } from "vitest";

import { ProtoTilt, startPoses, TRAY_COLS, TRAY_ROWS, trayLayout } from "../../../src/components/proto-tilt.ts";

/** Mounts a box the way markdown ships it: attributes plus the caption as children. */
function mount(attributes: Record<string, string> = {}): ProtoTilt {
  const element = new ProtoTilt();
  const all = { raw: "12", tokens: "2", loose: "px", pinned: "var", ...attributes };
  for (const [name, value] of Object.entries(all)) element.setAttribute(name, value);
  element.innerHTML = "Loose <em>lengths</em> slide.";
  document.body.append(element);
  return element;
}

/** Turns reduced motion on, so the chips settle at once. */
function reduceMotion(): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes("reduce"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

const press = (target: Element, key: string) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

/** The loose chips' centre heights, as written for the CSS. */
const heights = (element: Element) =>
  [...element.querySelectorAll<HTMLElement>(".pt-chip:not(.pin)")].map((chip) => Number(chip.style.getPropertyValue("--y")));

/** The loose chips' poses as written for the CSS, one string per chip. */
const poses = (element: Element) =>
  [...element.querySelectorAll<HTMLElement>(".pt-chip:not(.pin)")].map((chip) => chip.style.cssText);

const CELL_PX = 20;

/** Gives the tray the geometry jsdom can't lay out: its top-left cell at the viewport's corner, CELL_PX per cell. */
function layOut(element: Element): HTMLElement {
  const tray = element.querySelector<HTMLElement>(".pt-tray")!;
  tray.style.padding = "0px";
  tray.style.width = `${TRAY_COLS * CELL_PX}px`;
  tray.getBoundingClientRect = () => new DOMRect(0, 0, TRAY_COLS * CELL_PX, TRAY_ROWS * CELL_PX);
  return tray;
}

/** A pointer event at cell (x, y). */
const pointer = (type: string, x: number, y: number) =>
  new MouseEvent(type, { clientX: x * CELL_PX, clientY: y * CELL_PX, bubbles: true });

afterEach(() => {
  vi.useRealTimers();
});

describe("trayLayout / startPoses", () => {
  it("spreads the pins across the box and starts every loose chip above it, apart", () => {
    const layout = trayLayout(77, 3);
    const start = startPoses(layout);

    expect(layout.pins).toHaveLength(3);
    expect(layout.pins.every((pin) => pin.y < layout.rows && pin.y > 0)).toBe(true);
    expect(start).toHaveLength(77);
    expect(start.every((pose) => pose.y < 0 && pose.x > 0 && pose.x < layout.cols)).toBe(true);
    const closest = Math.min(...start.flatMap((a, i) => start.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
    expect(closest).toBeGreaterThan(Math.SQRT2);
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

  it("is a button named by its caption, with the chips hidden from assistive tech", () => {
    const element = mount();
    const stage = element.querySelector("[role=button]");

    expect(stage?.getAttribute("aria-labelledby")).toBe(element.querySelector("figcaption")?.id);
    expect(stage?.getAttribute("tabindex")).toBe("0");
    expect(element.querySelector(".pt-tray")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("scatters the chips under a moving pointer", () => {
    vi.useFakeTimers();
    const element = mount();
    const stage = element.querySelector(".pt-stage")!;
    layOut(element);
    vi.advanceTimersByTime(5000);
    const before = poses(element);

    stage.dispatchEvent(pointer("pointermove", 1, TRAY_ROWS - 1));
    stage.dispatchEvent(pointer("pointermove", 3, TRAY_ROWS - 1));
    vi.advanceTimersByTime(100);

    expect(poses(element)).not.toEqual(before);
  });

  it("jolts the pile with a key, straight to where it settles under reduced motion", () => {
    reduceMotion();
    const element = mount();
    const before = poses(element);

    expect(press(element.querySelector("[role=button]")!, "Enter")).toBe(false); // handled, so the page doesn't act on it
    expect(poses(element)).not.toEqual(before);
    expect(heights(element).every((y) => y > 0 && y < TRAY_ROWS)).toBe(true);
  });

  it("shows the chips already fallen in under reduced motion", () => {
    reduceMotion();
    const element = mount();

    expect(heights(element).every((y) => y > 0 && y < TRAY_ROWS)).toBe(true);
  });

  it("lets the chips fall in over time when it comes into view", () => {
    vi.useFakeTimers();
    const element = mount();
    expect(heights(element).every((y) => y < 0)).toBe(true);

    vi.advanceTimersByTime(5000);

    expect(heights(element).every((y) => y > 0 && y < TRAY_ROWS)).toBe(true);
  });

  it("rebuilds from the authored caption when moved, without duplicating it", () => {
    const element = mount();
    const other = document.createElement("div");
    document.body.append(other);

    other.append(element);

    expect(element.querySelectorAll("figure")).toHaveLength(1);
    expect(element.querySelectorAll(".pt-chip")).toHaveLength(14);
    expect(element.querySelector("figcaption")?.innerHTML).toBe("Loose <em>lengths</em> slide.");
  });

  it("gives the caption back and stops its frame loop when removed", () => {
    vi.useFakeTimers();
    const element = mount();
    const chip = element.querySelector<HTMLElement>(".pt-chip:not(.pin)")!;
    vi.advanceTimersByTime(100);

    element.remove();
    const height = chip.style.getPropertyValue("--y");
    vi.advanceTimersByTime(2000);

    expect(chip.style.getPropertyValue("--y")).toBe(height);
    expect(element.innerHTML).toBe("Loose <em>lengths</em> slide.");
  });
});
