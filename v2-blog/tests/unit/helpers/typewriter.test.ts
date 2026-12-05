import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KEY_MS, keystrokeDelays, typewriter } from "../../../src/_helpers/typewriter.ts";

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

/** Text of `el` the highlight no longer hides. */
function typedText(el: HTMLElement): string {
  const untyped = [...(highlights.get("typewriter") ?? [])].find((r) => el.contains(r.endContainer));
  if (!untyped) return el.textContent ?? "";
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

    await typewriter([el]);

    expect(el.dataset.typewriter).toBe("done");
    expect(highlights.size).toBe(0);
    expect(el.querySelector("user-fakeid")!.hasAttribute("defer-reveal")).toBe(false);
  });

  it("leaves the static title without the Highlight API", async () => {
    vi.stubGlobal("CSS", {});
    const el = title();

    await typewriter([el]);

    expect(el.dataset.typewriter).toBe("done");
  });

  it("does not re-hide a title the CSS fail-safe already showed", async () => {
    vi.mocked(performance.now).mockReturnValue(4500);
    const el = title();

    await typewriter([el]);

    expect(el.dataset.typewriter).toBe("done");
    expect(highlights.size).toBe(0);
  });

  it("types by shrinking a highlight over the real text, pausing for the fakeid reveal", async () => {
    const el = title();
    const fakeid = el.querySelector("user-fakeid")!;
    let finishReveal!: () => void;
    const reveal = vi.fn(() => new Promise<void>((resolve) => (finishReveal = resolve)));
    Object.assign(fakeid, { reveal });

    const done = typewriter([el]);

    expect(el.dataset.typewriter).toBe("typing");
    expect(fakeid.hasAttribute("defer-reveal")).toBe(true);
    expect(typedText(el)).toBe("");
    const caret = el.querySelector<HTMLElement>(".typewriter-caret")!;
    expect(caret.getAttribute("aria-hidden")).toBe("true");
    expect(caret.hasAttribute("data-idle")).toBe(false);

    await vi.waitFor(() => expect(reveal).toHaveBeenCalledOnce());
    expect(typedText(el)).toBe("Hello, ");

    finishReveal();
    await done;

    expect(el.dataset.typewriter).toBe("done");
    expect(highlights.has("typewriter")).toBe(false);
    expect(caret.isConnected).toBe(true);
    expect(caret.hasAttribute("data-idle")).toBe(true); // rests and blinks
    expect(caret.style.translate).toBe("");
    expect(el.textContent).toBe(TEXT);
  });

  it("lets a not-yet-upgraded fakeid reveal on its own instead of stalling", async () => {
    const el = title();
    const fakeid = el.querySelector("user-fakeid")!;

    await typewriter([el]);

    expect(fakeid.hasAttribute("defer-reveal")).toBe(false);
    expect(el.dataset.typewriter).toBe("done");
  });

  it("hides every element at once, then types them one after another", async () => {
    document.body.innerHTML = `<h1 data-typewriter>Hi <user-fakeid></user-fakeid>there.</h1><p data-typewriter>Second line.</p>`;
    const [first, second] = [...document.querySelectorAll<HTMLElement>("[data-typewriter]")];
    let finishReveal!: () => void;
    Object.assign(first.querySelector("user-fakeid")!, {
      reveal: () => new Promise<void>((resolve) => (finishReveal = resolve)),
    });

    const done = typewriter([first, second]);

    expect([first.dataset.typewriter, second.dataset.typewriter]).toEqual(["typing", "typing"]);
    await vi.waitFor(() => expect(finishReveal).toBeDefined());
    expect(typedText(first)).toBe("Hi ");
    expect(typedText(second)).toBe("");

    finishReveal();
    await done;

    expect([first.dataset.typewriter, second.dataset.typewriter]).toEqual(["done", "done"]);
    expect(document.querySelectorAll(".typewriter-caret")).toHaveLength(1);
    expect(second.querySelector(".typewriter-caret")).not.toBeNull();
    expect(highlights.has("typewriter")).toBe(false);
  });
});

describe("keystrokeDelays", () => {
  it("beats before each word and quickens only . and ;", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5); // no variance

    const delays = keystrokeDelays(["a", ",", " ", "c", ".", " ", "D", ";"]);

    expect(delays).toEqual([1, 1, 1, 2, 0.8, 1, 2, 0.8].map((factor) => factor * KEY_MS));
  });

  it("varies each key within ±30% of the base", () => {
    const random = vi.spyOn(Math, "random");

    random.mockReturnValue(0);
    expect(keystrokeDelays(["a"])[0]).toBeCloseTo(KEY_MS * 0.7);
    random.mockReturnValue(0.999999);
    expect(keystrokeDelays(["a"])[0]).toBeCloseTo(KEY_MS * 1.3);
  });
});
