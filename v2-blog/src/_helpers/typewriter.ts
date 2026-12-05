/**
 * Typewriter on the home title (#224). CSS hides the real text from first paint
 * with a transparent fill — it still paints, so LCP lands at first paint, not at
 * the end of the typing — and a fail-safe animation restores it if JS never takes
 * over (global.css). JS swaps that fill for a `::highlight(typewriter)` over the
 * untyped text and shrinks it keystroke by keystroke. The DOM text never changes,
 * so wrapping, layout and screen readers see the final title throughout.
 * Typing pauses at `<user-fakeid>` while it plays its own reveal.
 */
import type { UserFakeID } from "../components/user-fake-id.ts";

/** Same gate as the hiding CSS. */
const GATE = "(scripting: enabled) and (prefers-reduced-motion: no-preference)";
/** The CSS fail-safe delay: past it the real text already shows. */
const FAILSAFE_MS = 4000;
const TYPING_MS = 2000;

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));

export async function typewriter(title: HTMLElement): Promise<void> {
  if (!window.matchMedia?.(GATE)?.matches || !globalThis.CSS?.highlights || performance.now() > FAILSAFE_MS) {
    title.dataset.typewriter = "done";
    return;
  }

  const fakeid = title.querySelector<UserFakeID>("user-fakeid");
  fakeid?.setAttribute("defer-reveal", "");

  // One keystroke per visible char or whitespace run (source indentation collapses).
  const stops: Array<[Text, number]> = [];
  let pauseAt = -1;
  const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node === fakeid) pauseAt = stops.length;
    if (node instanceof Text) {
      for (const match of node.data.matchAll(/\s+|\S/gu)) stops.push([node, match.index! + match[0].length]);
    }
  }

  const caret = document.createElement("span");
  caret.className = "typewriter-caret";
  caret.setAttribute("aria-hidden", "true");
  title.append(caret);

  // Live Range, not StaticRange: WebKit accepts a StaticRange in a Highlight but never paints it.
  const untyped = document.createRange();
  untyped.selectNodeContents(title);
  const last = document.createRange();
  const show = (typed: number) => {
    if (!typed) return;
    const [node, offset] = stops[typed - 1];
    untyped.setStart(node, offset);

    last.setStart(node, offset - 1);
    last.setEnd(node, offset);
    const rect = Array.from(last.getClientRects()).at(-1);
    if (!rect?.height) return; // collapsed whitespace: the caret stays put
    const box = title.getBoundingClientRect();
    caret.style.translate = `${rect.right - box.left}px ${rect.top - box.top}px`;
    caret.style.height = `${rect.height}px`;
  };

  CSS.highlights.set("typewriter", new Highlight(untyped));
  // Same frame as the highlight: drops the hiding fill and cancels the fail-safe.
  title.dataset.typewriter = "typing";

  const perStop = TYPING_MS / Math.max(1, stops.length);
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
    const add = Math.floor(carry / perStop);
    carry -= add * perStop;
    typed = Math.min(pauseAt > typed ? pauseAt : stops.length, typed + add);
    show(typed);
  }

  caret.remove();
  CSS.highlights.delete("typewriter");
  title.dataset.typewriter = "done";
}
