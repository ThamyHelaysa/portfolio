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
 * Puts a menu and one flower inside it in the document, showing the frame the
 * server does (the first).
 *
 * @returns The menu (a stand-in for <menu-mobile>, which reflects [isopen]) and the connected flower.
 */
function mount() {
  const pres = ["closed", "half", "open"].map((name, i) => `<pre${i === 0 ? "" : " hidden"}>${name}</pre>`);
  document.body.innerHTML = `<menu-mobile><menu-flower>${pres.join("")}</menu-flower></menu-mobile>`;
  return {
    menu: document.querySelector("menu-mobile") as HTMLElement,
    flower: document.querySelector("menu-flower") as MenuFlower,
  };
}

/**
 * Names the frames the flower shows.
 *
 * @param flower - The flower.
 * @returns The text of every <pre> not hidden: exactly one name when it works.
 */
const shown = (flower: MenuFlower) => [...flower.querySelectorAll("pre:not([hidden])")].map((pre) => pre.textContent).join();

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

  it("opens, from closed through half to open, when its menu opens", async () => {
    vi.useFakeTimers();
    const { menu, flower } = mount();
    menu.setAttribute("isopen", "");
    await flush();

    expect(shown(flower)).toBe("closed");
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    expect(shown(flower)).toBe("half");
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    expect(shown(flower)).toBe("open");
  });

  it("closes, from open through half to closed, when its menu closes", async () => {
    vi.useFakeTimers();
    const { menu, flower } = mount();
    menu.setAttribute("isopen", "");
    await flush();
    vi.advanceTimersByTime(FLOWER_STEP_MS * 2);
    menu.removeAttribute("isopen");
    await flush();

    expect(shown(flower)).toBe("open");
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    expect(shown(flower)).toBe("half");
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    expect(shown(flower)).toBe("closed");
  });

  it("skips the in-between frame for readers who asked for reduced motion", async () => {
    reducedMotion(true);
    const { menu, flower } = mount();

    menu.setAttribute("isopen", "");
    await flush();

    expect(shown(flower)).toBe("open");
  });

  it("doesn't replay when [isopen] is set again without a change", async () => {
    vi.useFakeTimers();
    const { menu, flower } = mount();
    menu.setAttribute("isopen", "");
    await flush();
    vi.advanceTimersByTime(FLOWER_STEP_MS * 2);

    menu.setAttribute("isopen", "");
    await flush();

    expect(shown(flower)).toBe("open");
  });

  it("cancels the rest of an opening when the menu closes mid-way", async () => {
    vi.useFakeTimers();
    const { menu, flower } = mount();
    menu.setAttribute("isopen", "");
    await flush();
    vi.advanceTimersByTime(FLOWER_STEP_MS);
    menu.removeAttribute("isopen");
    await flush();

    // The closing replaced the opening: it ends on "closed", never on "open".
    vi.advanceTimersByTime(FLOWER_STEP_MS * 2);
    expect(shown(flower)).toBe("closed");
  });

  it("stops watching once removed", async () => {
    const { menu, flower } = mount();
    flower.remove();

    menu.setAttribute("isopen", "");
    await flush();

    expect(shown(flower)).toBe("closed");
  });
});
