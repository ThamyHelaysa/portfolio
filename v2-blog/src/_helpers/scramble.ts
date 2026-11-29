/**
 * Scramble-in for `[data-scramble]`: titles on load (#207), links on hover/focus (#208).
 * The real text stays in flow as the accessible text; an `aria-hidden` layer on top
 * scrambles into it and is removed when done.
 */
import { prefersReducedMotion } from "./motion.ts";

const GLYPHS = "abcdefghijklmnopqrstuvwxyz0123456789";
const DURATION_MS = 700;

/** Frame at progress `t` (0..1). Linear: easing left the last char flickering alone. Shared with `identityReveal.ts`. */
export function scrambleFrame(chars: string[], t: number): string {
  const revealed = Math.floor(chars.length * t);
  return chars
    .map((char, i) =>
      i < revealed || /\s/.test(char) ? char : GLYPHS[(Math.random() * GLYPHS.length) | 0],
    )
    .join("");
}

/** Plain-text elements only (no element children). */
export function isScrambleable(el: Element): boolean {
  return el.childElementCount === 0 && (el.textContent ?? "").trim() !== "";
}

const running = new WeakMap<HTMLElement, () => void>();

/** Re-triggering mid-run restarts it. */
export function scrambleIn(el: HTMLElement): void {
  running.get(el)?.();
  if (prefersReducedMotion() || !isScrambleable(el)) return;

  const finalText = el.textContent ?? "";
  const finalChars = Array.from(finalText);
  const layer = document.createElement("span");
  layer.className = "scramble-layer";
  layer.setAttribute("aria-hidden", "true");
  // Filled before append so the title never blanks for a frame.
  layer.textContent = finalText;

  const previous = el.dataset.scramble ?? "";
  el.dataset.scramble = "running";
  el.append(layer);

  let frame = 0;
  const finish = () => {
    cancelAnimationFrame(frame);
    layer.remove();
    el.dataset.scramble = previous;
    running.delete(el);
  };
  running.set(el, finish);

  let start: number | undefined;
  const tick = (now: number) => {
    if (!el.isConnected) return finish();
    start ??= now;
    const t = Math.min(1, (now - start) / DURATION_MS);
    layer.textContent = scrambleFrame(finalChars, t);

    if (t < 1) frame = requestAnimationFrame(tick);
    else finish();
  };

  frame = requestAnimationFrame(tick);
}

const FINE_POINTER = "(hover: hover) and (pointer: fine)";

/** Fine pointers only; touch gets nothing. */
export function bindHoverScramble(el: HTMLElement): void {
  const run = () => {
    if (window.matchMedia?.(FINE_POINTER)?.matches) scrambleIn(el);
  };
  el.addEventListener("pointerenter", run);
  el.addEventListener("focus", () => {
    if (el.matches(":focus-visible")) run();
  });
}
