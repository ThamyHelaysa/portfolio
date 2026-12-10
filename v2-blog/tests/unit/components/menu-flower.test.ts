import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLOWER_STEP_MS, MenuFlower } from "../../../src/components/menu-flower.ts";

/**
 * Sets whether the reader asked for reduced motion.
 *
 * @param reduce - True for prefers-reduced-motion: reduce.
 */
function reducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce"), media: query }));
}

/**
 * Puts a dialog and one flower that plays on it in the document.
 *
 * @param play - Which change the flower animates: "open" or "close".
 * @param frame - The frame the server rendered.
 * @returns The dialog and the connected flower.
 */
function mount(play: "open" | "close", frame = play === "open" ? "open" : "closed") {
  document.body.innerHTML = `
    <dialog id="contents"></dialog>
    <menu-flower for="contents" play="${play}" frame="${frame}">
      <pre data-frame-name="closed"></pre><pre data-frame-name="half"></pre><pre data-frame-name="open"></pre>
    </menu-flower>`;
  return {
    dialog: document.querySelector("dialog") as HTMLDialogElement,
    flower: document.querySelector("menu-flower") as MenuFlower,
  };
}

/** Lets the MutationObserver deliver its records (a microtask, so fake timers don't hold it). */
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("menu-flower", () => {
  beforeEach(() => {
    reducedMotion(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("opens, from closed through half to open, when its dialog opens", async () => {
    vi.useFakeTimers();
    const { dialog, flower } = mount("open");
    dialog.setAttribute("open", "");
    await flush();

    expect(flower.getAttribute("frame")).toBe("closed");
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    expect(flower.getAttribute("frame")).toBe("half");
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    expect(flower.getAttribute("frame")).toBe("open");
  });

  it("closes, from open through half to closed, when its dialog closes", async () => {
    vi.useFakeTimers();
    const { dialog, flower } = mount("close");
    dialog.setAttribute("open", "");
    await flush();
    dialog.removeAttribute("open");
    await flush();

    expect(flower.getAttribute("frame")).toBe("open");
    vi.advanceTimersByTime(FLOWER_STEP_MS * 2);
    expect(flower.getAttribute("frame")).toBe("closed");
  });

  it("skips the in-between frame for readers who asked for reduced motion", async () => {
    reducedMotion(true);
    const { dialog, flower } = mount("open");

    dialog.setAttribute("open", "");
    await flush();

    expect(flower.getAttribute("frame")).toBe("open");
  });

  it("ignores the change it does not play", async () => {
    const { dialog, flower } = mount("close");

    dialog.setAttribute("open", "");
    await flush();

    expect(flower.getAttribute("frame")).toBe("closed");
  });

  it("cancels the rest of an opening when the dialog closes mid-way", async () => {
    vi.useFakeTimers();
    const { dialog, flower } = mount("open");
    dialog.setAttribute("open", "");
    await flush();
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    dialog.removeAttribute("open");
    await flush();

    // The opening was cancelled: nothing moves it to "open" any more.
    vi.advanceTimersByTime(FLOWER_STEP_MS * 2);
    expect(flower.getAttribute("frame")).toBe("half");
  });

  it("stops watching once removed", async () => {
    const { dialog, flower } = mount("open");
    flower.remove();

    dialog.setAttribute("open", "");
    await flush();

    expect(flower.getAttribute("frame")).toBe("open");
  });
});
