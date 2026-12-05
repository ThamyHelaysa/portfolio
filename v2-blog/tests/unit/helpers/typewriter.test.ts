import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keystrokeDelays, typewriter } from "../../../src/_helpers/typewriter.ts";

const MARKUP = `Hello, <user-fakeid></user-fakeid><br>I like <a href="/blog">writing</a>.`;
const TEXT = "Hello, I like writing.";

let highlights: Map<string, Set<Range>>;

function title(): HTMLElement {
  document.body.innerHTML = `<h1 data-typewriter>${MARKUP}</h1>`;
  return document.querySelector("h1")!;
}

function setGate(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation(() => ({ matches })),
  });
}

/** Text the highlight no longer hides. */
function typedText(el: HTMLElement): string {
  const [untyped] = highlights.get("typewriter")!;
  const range = document.createRange();
  range.setStart(el, 0);
  range.setEnd(untyped.startContainer, untyped.startOffset);
  return range.toString();
}

beforeEach(() => {
  setGate(true);
  vi.spyOn(performance, "now").mockReturnValue(100);
  highlights = new Map();
  vi.stubGlobal("CSS", { highlights });
  vi.stubGlobal(
    "Highlight",
    class extends Set<Range> {
      constructor(...ranges: Range[]) {
        super(ranges);
      }
    },
  );
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  let now = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    queueMicrotask(() => cb((now += 16)));
    return 0;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("typewriter", () => {
  it("leaves the static title under reduced motion or without the gate", async () => {
    setGate(false);
    const el = title();

    await typewriter(el);

    expect(el.dataset.typewriter).toBe("done");
    expect(highlights.size).toBe(0);
    expect(el.querySelector("user-fakeid")!.hasAttribute("defer-reveal")).toBe(false);
  });

  it("leaves the static title without the Highlight API", async () => {
    vi.stubGlobal("CSS", {});
    const el = title();

    await typewriter(el);

    expect(el.dataset.typewriter).toBe("done");
  });

  it("does not re-hide a title the CSS fail-safe already showed", async () => {
    vi.mocked(performance.now).mockReturnValue(4500);
    const el = title();

    await typewriter(el);

    expect(el.dataset.typewriter).toBe("done");
    expect(highlights.size).toBe(0);
  });

  it("types by shrinking a highlight over the real text, pausing for the fakeid reveal", async () => {
    const el = title();
    const fakeid = el.querySelector("user-fakeid")!;
    let finishReveal!: () => void;
    const reveal = vi.fn(() => new Promise<void>((resolve) => (finishReveal = resolve)));
    Object.assign(fakeid, { reveal });

    const done = typewriter(el);

    expect(el.dataset.typewriter).toBe("typing");
    expect(fakeid.hasAttribute("defer-reveal")).toBe(true);
    expect(typedText(el)).toBe("");
    expect(el.querySelector(".typewriter-caret")?.getAttribute("aria-hidden")).toBe("true");

    await vi.waitFor(() => expect(reveal).toHaveBeenCalledOnce());
    expect(typedText(el)).toBe("Hello, ");

    finishReveal();
    await done;

    expect(el.dataset.typewriter).toBe("done");
    expect(highlights.has("typewriter")).toBe(false);
    expect(el.querySelector(".typewriter-caret")).toBeNull();
    expect(el.textContent).toBe(TEXT);
  });

  it("lets a not-yet-upgraded fakeid reveal on its own instead of stalling", async () => {
    const el = title();
    const fakeid = el.querySelector("user-fakeid")!;

    await typewriter(el);

    expect(fakeid.hasAttribute("defer-reveal")).toBe(false);
    expect(el.dataset.typewriter).toBe("done");
  });
});

describe("keystrokeDelays", () => {
  it("pauses after punctuation and before words, slows shifted keys, and fits the budget", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5); // no jitter, no hesitation

    const delays = keystrokeDelays(["a", "b", ",", " ", "c", ".", " ", "D"], 3100);

    expect(delays).toEqual([100, 100, 100, 800, 200, 100, 1400, 300]);
  });

  it("always sums to the budget whatever the jitter", () => {
    const keys = Array.from("Hello, I like games. Dont be shy");
    const total = keystrokeDelays(keys, 3200).reduce((sum, delay) => sum + delay, 0);

    expect(total).toBeCloseTo(3200);
  });
});
