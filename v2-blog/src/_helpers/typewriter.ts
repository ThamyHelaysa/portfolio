/**
 * Typewriter for `[data-typewriter]` elements (#224). CSS hides the real text
 * from first paint with a transparent fill — it still paints, so LCP lands at
 * first paint, not at the end of the typing — and a fail-safe animation restores
 * it if JS never takes over (global.css). JS swaps that fill for a
 * `::highlight(typewriter)` over the untyped text and shrinks it keystroke by
 * keystroke. The DOM text never changes, so wrapping, layout and screen readers
 * see the final text throughout. Several elements type one after another, in
 * document order; a `<user-fakeid>` inside pauses typing for its own reveal.
 */
import type { UserFakeID } from "../components/user-fake-id.ts";

/** Same gate as the hiding CSS. */
const GATE = "(scripting: enabled) and (prefers-reduced-motion: no-preference)";
/** The CSS fail-safe delay: past it the real text already shows. */
const FAILSAFE_MS = 4000;
/** Base interval between keys; total time follows from the text length, uncapped. */
export const KEY_MS = 50;
/** Each key picks a random interval within ±30% of the base. */
const VARIANCE = 0.3;

/** Per-key intervals: varied around the base, a beat before each word, `.` and `;` slightly quicker. */
export function keystrokeDelays(keys: string[]): number[] {
  return keys.map((key, i) => {
    let delay = KEY_MS * (1 + (Math.random() * 2 - 1) * VARIANCE);
    if (/\s/.test(keys[i - 1] ?? "")) delay *= 2;
    if (/[.;]/.test(key)) delay *= 0.8;
    return delay;
  });
}

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));

export async function typewriter(titles: HTMLElement[]): Promise<void> {
  if (!window.matchMedia?.(GATE)?.matches || !globalThis.CSS?.highlights || performance.now() > FAILSAFE_MS) {
    for (const title of titles) title.dataset.typewriter = "done";
    return;
  }

  // One highlight, one range per element: all swap fill for highlight in this frame.
  const untyped = new Highlight();
  // One caret, handed from element to element; steady while typing.
  const caret = document.createElement("span");
  caret.className = "typewriter-caret";
  caret.setAttribute("aria-hidden", "true");
  const runs = titles.map((title) => prepare(title, untyped, caret));
  CSS.highlights.set("typewriter", untyped);
  for (const run of runs) await run();
  CSS.highlights.delete("typewriter");

  // Rests after the last char at its static position (follows reflow) and blinks (CSS).
  caret.style.translate = "";
  caret.dataset.idle = "";
}

/** Hides `title` behind its own range now (cancelling the fail-safe); returns its typing run. */
function prepare(title: HTMLElement, untyped: Highlight, caret: HTMLElement): () => Promise<void> {
  const fakeid = title.querySelector<UserFakeID>("user-fakeid");
  fakeid?.setAttribute("defer-reveal", "");

  // One keystroke per visible char or whitespace run (source indentation collapses).
  const stops: Array<[Text, number]> = [];
  const keys: string[] = [];
  let pauseAt = -1;
  const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node === fakeid) pauseAt = stops.length;
    if (node instanceof Text) {
      for (const match of node.data.matchAll(/\s+|\S/gu)) {
        stops.push([node, match.index! + match[0].length]);
        keys.push(match[0]);
      }
    }
  }

  // Live Range, not StaticRange: WebKit accepts a StaticRange in a Highlight but never paints it.
  const range = document.createRange();
  range.selectNodeContents(title);
  untyped.add(range);
  title.dataset.typewriter = "typing";

  return async () => {
    title.append(caret);

    const last = document.createRange();
    const show = (typed: number) => {
      if (!typed) return;
      const [node, offset] = stops[typed - 1];
      range.setStart(node, offset);

      last.setStart(node, offset - 1);
      last.setEnd(node, offset);
      const rect = Array.from(last.getClientRects()).at(-1);
      if (!rect?.height) return; // collapsed whitespace: the caret stays put
      const box = title.getBoundingClientRect();
      // Centred on the char like its line box (the caret is 1lh): no jump when it comes to rest.
      const top = rect.top - box.top + (rect.height - caret.offsetHeight) / 2;
      caret.style.translate = `${rect.right - box.left}px ${top}px`;
    };

    const delays = keystrokeDelays(keys);
    let typed = 0;
    let carry = 0;
    let clock = await nextFrame();
    while (typed < stops.length || typed === pauseAt) {
      if (typed === pauseAt) {
        pauseAt = -1;
        caret.hidden = true;
        if (typeof fakeid?.reveal === "function") await fakeid.reveal();
        else fakeid?.removeAttribute("defer-reveal"); // not upgraded yet: it reveals on its own
        caret.hidden = false;
        clock = await nextFrame();
        continue;
      }
      const now = await nextFrame();
      carry += now - clock;
      clock = now;
      const limit = pauseAt > typed ? pauseAt : stops.length;
      while (typed < limit && carry >= delays[typed]) carry -= delays[typed++];
      show(typed);
    }

    untyped.delete(range);
    title.dataset.typewriter = "done";
  };
}
