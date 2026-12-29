import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BEATS, ProtoWhichButton } from "../../../src/components/proto-which-button.ts";

const CAPTION = "Three sources, <em>one</em> Button.";
/** Longer than the whole show, so the cups are at rest and the question is asked. */
const SHOW_MS = 10_000;

/** Mounts the element as markdown ships it. jsdom has no IntersectionObserver, so the show starts at once. */
function mount(): ProtoWhichButton {
  const element = new ProtoWhichButton();
  element.setAttribute("sources", "Figma|Code|<b>Magic</b>");
  element.setAttribute("notes", "designed|shipped|regenerated");
  element.setAttribute("button", "Button");
  element.setAttribute("cup", "Cup");
  element.setAttribute("again", "shuffle again");
  element.setAttribute("say", "Three Buttons.|Which one?|You picked|Every cup had one.");
  element.innerHTML = CAPTION;
  document.body.append(element);
  return element;
}

const slots = (element: Element) => [...element.querySelectorAll<HTMLElement>(".pw-slot")];
const cups = (element: Element) => [...element.querySelectorAll<HTMLButtonElement>(".pw-cup")];
const say = (element: Element) => element.querySelector(".pw-say")?.textContent;
const count = (element: Element, state: string) => element.querySelectorAll(`.pw-slot[${state}]`).length;

/** Turns the reduced-motion preference on or off for the next show. */
const reduceMotion = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches }));

beforeEach(() => {
  vi.useFakeTimers();
  reduceMotion(false);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("<proto-which-button>", () => {
  it("shows the Buttons, then shuffles the cups and leaves them in the order on screen", async () => {
    const element = mount();
    const before = slots(element).map((slot) => slot.dataset.source);
    expect(say(element)).toBe("Three Buttons.");
    expect(count(element, "data-up")).toBe(3);

    await vi.advanceTimersByTimeAsync(SHOW_MS);
    expect(say(element)).toBe("Which one?");
    expect(count(element, "data-up")).toBe(0);
    expect(slots(element).map((slot) => slot.dataset.source)).not.toEqual(before);
    expect(slots(element).map((slot) => slot.style.getPropertyValue("--pw-at"))).toEqual(["0", "1", "2"]);
    expect(cups(element).map((cup) => cup.getAttribute("aria-label"))).toEqual(["Cup 1", "Cup 2", "Cup 3"]);
  });

  it("ignores a pick during the shuffle", async () => {
    const element = mount();
    await vi.advanceTimersByTimeAsync(BEATS.look + BEATS.drop);
    cups(element)[0].click();

    expect(count(element, "data-named")).toBe(0);
    expect(cups(element)[0].getAttribute("aria-disabled")).toBe("true");
  });

  it("names the picked cup first, then opens the others, and takes one guess", async () => {
    const element = mount();
    await vi.advanceTimersByTimeAsync(SHOW_MS);
    const [first, second] = slots(element);
    cups(element)[0].click();
    cups(element)[1].click();

    expect(say(element)).toBe(`You picked ${first.dataset.source}.`);
    expect(second.dataset.named).toBeUndefined();

    await vi.advanceTimersByTimeAsync(BEATS.reveal);
    expect(count(element, "data-named")).toBe(3);
    expect(say(element)).toBe("Every cup had one.");
  });

  it("replays from the button, with the names hidden and the focus kept in the figure", async () => {
    const element = mount();
    await vi.advanceTimersByTimeAsync(SHOW_MS);
    cups(element)[0].click();
    await vi.advanceTimersByTimeAsync(BEATS.reveal);
    const again = element.querySelector<HTMLButtonElement>(".pw-again")!;
    again.focus();
    again.click();

    expect(again.hidden).toBe(true);
    expect(count(element, "data-named")).toBe(0);
    expect(document.activeElement).toBe(element.querySelector(".pw-table"));
    await vi.advanceTimersByTimeAsync(SHOW_MS);
    expect(say(element)).toBe("Which one?");
  });

  it("asks at once, without a shuffle, under reduced motion", () => {
    reduceMotion(true);
    const element = mount();

    expect(say(element)).toBe("Which one?");
    expect(slots(element).map((slot) => slot.dataset.hand)).toEqual(["0", "1", "2"]);
  });

  it("prints the author's words as text", () => {
    expect(mount().querySelector(".pw-name b")).toBeNull();
  });

  it("puts the caption back and stops the show when removed, and builds one figure when moved", () => {
    const element = mount();
    element.remove();
    expect(element.innerHTML).toBe(CAPTION);
    expect(vi.getTimerCount()).toBe(0);

    document.body.append(element);
    expect(element.querySelectorAll("figure")).toHaveLength(1);
    expect(cups(element)).toHaveLength(3);
  });

  it("holds each beat longer than the CSS move it waits for", () => {
    const theme = readFileSync("src/assets/styles/config-theme.css", "utf8");
    const token = (name: string) => Number(theme.match(new RegExp(`${name}: (\\d+)ms`))![1]);

    expect(BEATS.drop).toBeGreaterThan(token("--cup-raise"));
    expect(BEATS.swap).toBeGreaterThan(token("--cup-slide"));
  });
});
