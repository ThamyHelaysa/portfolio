import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasHardwareWebgl2 } from "../../../src/_helpers/webgl.ts";
import { Book3d } from "../../../src/components/book-3d.ts";

const ART = {
  id: "105",
  title: "Ring",
  palette: [{ hex: "#e396a5", share: 0.6 }],
  detailPalette: ["#e396a5", "#4060a0"],
  detailPaletteRaw: ["#e396a5", "#203070"],
  cover: { cols: 3, rows: 2, lines: ["@@.", "./@"], colors: ["001", "110"], levels: { lo: 0.1, hi: 0.9, paper: true } },
  texture: { src: "/assets/books/105/cover.webp", width: 200, height: 300 },
};

/** What books.njk server-renders inside <book-3d>. */
const SSR = `
  <div class="book-3d-frame" role="img" aria-label="ASCII art of the cover of Ring">
    <pre class="book-3d-flat" aria-hidden="true"><code><i class="c0" data-g="@@"></i></code></pre>
    <canvas class="book-3d-canvas" aria-hidden="true"></canvas>
  </div>`;

function setReducedMotion(enabled: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? enabled : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

/** jsdom has no WebGL: pretend a context with a given renderer string (null = no WebGL2). */
function fakeGl(renderer: string | null) {
  const loseContext = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() =>
    renderer === null
      ? null
      : {
          getExtension: (name: string) =>
            name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 1 } : { loseContext },
          getParameter: () => renderer,
        }) as never);
  return loseContext;
}

const GPU = "ANGLE (Apple, Apple M2, OpenGL 4.1)";

function fakeScene() {
  return { play: vi.fn(), pause: vi.fn(), resize: vi.fn(), turnTo: vi.fn(), dispose: vi.fn() };
}

async function mount(options: { scene?: ReturnType<typeof fakeScene>; fail?: boolean } = {}) {
  const element = new Book3d();
  element.setAttribute("art", "/assets/books/105/art.json");
  element.innerHTML = SSR;
  let hooks: { onLost?: () => void } = {};
  const createBookScene = vi.fn(async (_canvas: HTMLCanvasElement, _art: unknown, opts: typeof hooks) => {
    hooks = opts;
    if (options.fail) throw new Error("no gl");
    return options.scene ?? fakeScene();
  });
  const importScene = vi
    .spyOn(element as unknown as { importScene: () => unknown }, "importScene")
    .mockResolvedValue({ createBookScene } as never);
  document.body.appendChild(element);
  return { element, importScene, createBookScene, hooks: () => hooks };
}

/** Lets the idle timer, the fetch and the dynamic import settle. */
async function settle(element: Book3d) {
  for (let i = 0; i < 4; i++) {
    await vi.advanceTimersByTimeAsync(250);
    await element.updateComplete;
  }
}

const isLive = (element: Book3d) => element.querySelector(".book-3d-frame")!.classList.contains("is-live");

beforeEach(() => {
  vi.useFakeTimers();
  setReducedMotion(false);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(ART))));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("hasHardwareWebgl2", () => {
  it("is true for a real GPU, and releases the probe context", () => {
    const loseContext = fakeGl(GPU);
    expect(hasHardwareWebgl2()).toBe(true);
    expect(loseContext).toHaveBeenCalled();
  });

  it.each([
    ["SwiftShader", "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)"],
    ["llvmpipe", "llvmpipe (LLVM 15.0.7, 256 bits)"],
    ["no WebGL2", null],
  ])("is false for %s", (_name, renderer) => {
    fakeGl(renderer);
    expect(hasHardwareWebgl2()).toBe(false);
  });
});

describe("book-3d", () => {
  it("keeps the server-rendered flat cover and loads nothing without a GPU", async () => {
    fakeGl("llvmpipe (LLVM 15.0.7, 256 bits)");
    const { element, importScene } = await mount();
    await settle(element);
    expect(importScene).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled(); // art.json is only for the 3D scene
    expect(element.querySelector(".book-3d-flat i")?.getAttribute("data-g")).toBe("@@");
    expect(element.querySelector(".book-3d-toggle")).toBeNull();
  });

  it("never downloads the 3D scene with reduced motion", async () => {
    fakeGl(GPU);
    setReducedMotion(true);
    const { element, importScene } = await mount();
    await settle(element);
    expect(importScene).not.toHaveBeenCalled();
  });

  it("loads art + scene, goes live and starts turning", async () => {
    fakeGl(GPU);
    const scene = fakeScene();
    const { element, importScene, createBookScene } = await mount({ scene });
    await settle(element);

    expect(fetch).toHaveBeenCalledWith("/assets/books/105/art.json", expect.any(Object));
    expect(importScene).toHaveBeenCalledWith("/components/book-3d-scene.js");
    expect(createBookScene).toHaveBeenCalledWith(element.querySelector("canvas"), ART, expect.any(Object));
    expect(isLive(element)).toBe(true);
    expect(scene.play).toHaveBeenCalled();
    expect(element.querySelector(".book-3d-toggle")?.textContent).toBe("pause");
  });

  it("pauses on hover, focus and the button; a tap toggles it on touch screens", async () => {
    fakeGl(GPU);
    const scene = fakeScene();
    const { element } = await mount({ scene });
    await settle(element);
    const pointer = (type: string, pointerType: string, target: Element = element) =>
      target.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType }));

    scene.pause.mockClear();
    pointer("pointerenter", "mouse");
    expect(scene.pause).toHaveBeenCalledTimes(1);
    scene.play.mockClear();
    pointer("pointerleave", "mouse");
    expect(scene.play).toHaveBeenCalledTimes(1);

    const button = element.querySelector<HTMLButtonElement>(".book-3d-toggle")!;
    button.click();
    await element.updateComplete;
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toBe("play");

    scene.play.mockClear();
    pointer("pointerleave", "mouse"); // leaving doesn't undo a visitor's pause
    expect(scene.play).not.toHaveBeenCalled();

    element.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    pointer("pointerenter", "mouse");
    button.click(); // "play" while hovered and focused: the explicit choice wins
    expect(scene.play).toHaveBeenCalled();

    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    scene.pause.mockClear();
    element.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(scene.pause).toHaveBeenCalled();
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));

    scene.pause.mockClear();
    pointer("pointerdown", "touch", element.querySelector("canvas")!);
    expect(scene.pause).toHaveBeenCalled();
  });

  it("falls back to the flat cover if the GL context is lost", async () => {
    fakeGl(GPU);
    const scene = fakeScene();
    const { element, hooks } = await mount({ scene });
    await settle(element);

    hooks().onLost?.();
    await element.updateComplete;
    expect(scene.dispose).toHaveBeenCalled();
    expect(isLive(element)).toBe(false);
    expect(element.querySelector(".book-3d-toggle")).toBeNull();
  });

  it("stays on the flat cover if the scene can't start", async () => {
    fakeGl(GPU);
    const { element } = await mount({ fail: true });
    await settle(element);
    expect(isLive(element)).toBe(false);
  });

  it("releases the scene when removed", async () => {
    fakeGl(GPU);
    const scene = fakeScene();
    const { element } = await mount({ scene });
    await settle(element);
    element.remove();
    expect(scene.dispose).toHaveBeenCalled();
  });
});
