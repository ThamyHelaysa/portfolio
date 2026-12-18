import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { driftAt, ProtoDrift } from "../../../src/components/proto-drift.ts";

const LIST =
  "<ul><li><strong>Stack.</strong> A monorepo.</li>" +
  "<li><p>Tokens had two sources.</p><proto-figure>A figure.</proto-figure><ul><li>Figma had roles.</li></ul></li></ul>";

/** Lets the test say when the list is on screen, since jsdom has no IntersectionObserver. */
let showList: (visible: boolean) => void;

/** Mounts the element as markdown ships it, around the authored list. */
function mount(): ProtoDrift {
  const element = new ProtoDrift();
  element.setAttribute("button", "run the check");
  element.setAttribute("clock", "oldest unchecked line:");
  element.innerHTML = LIST;
  document.body.append(element);
  return element;
}

/** Reads a line's drift as the CSS gets it. */
const drift = (line: Element) => Number((line as HTMLElement).style.getPropertyValue("--pd-d"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        showList = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("driftAt", () => {
  it("barely moves at first, then reaches full drift and stays there", () => {
    expect(driftAt(0)).toBe(0);
    expect(driftAt(4_000)).toBeLessThan(0.02);
    expect(driftAt(40_000)).toBe(1);
    expect(driftAt(400_000)).toBe(1);
  });
});

describe("<proto-drift>", () => {
  it("makes a line of each inline run and paragraph, and leaves figures and sub-lists out of them", () => {
    const lines = [...mount().querySelectorAll(".pd-line")].map((line) => line.textContent);

    expect(lines).toEqual(["Stack. A monorepo.", "Tokens had two sources.", "Figma had roles."]);
  });

  it("drifts lines while the list is on screen and snaps back the one the pointer touches", () => {
    const element = mount();
    const [first, second] = element.querySelectorAll(".pd-line");
    showList(true);
    vi.advanceTimersByTime(30_000);
    expect(drift(first)).toBeGreaterThan(0.5);
    expect(element.querySelector(".pd-bar span")?.textContent).toMatch(/^oldest unchecked line: 30\s?s$/); // ICU versions differ on the space in "30s"

    first.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    vi.advanceTimersByTime(20);
    expect(drift(first)).toBe(0);
    expect(drift(second)).toBeGreaterThan(0.5);
  });

  it("stops drifting while the list is off screen", () => {
    const line = mount().querySelector(".pd-line")!;
    showList(true);
    vi.advanceTimersByTime(10_000);
    showList(false);
    const before = drift(line);
    vi.advanceTimersByTime(20_000);

    expect(drift(line)).toBe(before);
  });

  it("checks every line, one after the other, from the button", () => {
    const element = mount();
    showList(true);
    vi.advanceTimersByTime(30_000);
    element.querySelector("button")!.click();
    vi.advanceTimersByTime(20);
    const lines = [...element.querySelectorAll(".pd-line")];
    expect(lines.map(drift)).toEqual([0, expect.any(Number), expect.any(Number)]);
    expect(drift(lines[2])).toBeGreaterThan(0.5);

    vi.advanceTimersByTime(100);
    expect(lines.map(drift)).toEqual([0, 0, 0]);
  });

  it("gives the author's list back when removed, and wraps it once when moved", () => {
    const element = mount();
    element.remove();
    expect(element.innerHTML).toBe(LIST);

    document.body.append(element);
    expect(element.querySelectorAll(".pd-bar")).toHaveLength(1);
    expect(element.querySelectorAll(".pd-line")).toHaveLength(3);
  });
});
