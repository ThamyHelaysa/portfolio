import { afterEach, describe, expect, it } from "vitest";

import { ProtoLoupe } from "../../../src/components/proto-loupe.ts";

/** Mounts the element as markdown ships it, with attributes and the caption as children. */
function mount(): ProtoLoupe {
  const element = new ProtoLoupe();
  element.setAttribute("labels", "Remember me|Save");
  element.setAttribute("sources", "stack A|stack B|#fff|primary?");
  element.setAttribute("note", "white in dark mode");
  element.innerHTML = "The same screen, <em>under</em> the lens.";
  document.body.append(element);
  return element;
}

/** Reads a layer's texts in form order, so one array compares a whole copy of the form. */
const texts =(element: Element, layer: string) =>
  [...element.querySelectorAll(`${layer} .pl-row > *, ${layer} .pl-button`)].map((node) => node.textContent);

/** jsdom has no PointerEvent. A MouseEvent carries the clientX / clientY the component reads. */
const pointer = (type: string, x = 0, y = 0) => new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });

afterEach(() => {
  document.body.replaceChildren();
});

describe("<proto-loupe>", () => {
  it("prints the user's words on the screen and the sources under the lens, above the authored caption", () => {
    const element = mount();

    expect(texts(element, ".pl-ui")).toEqual(["", "", "", "Remember me", "Save"]);
    expect(texts(element, ".pl-xray")).toEqual(["stack A", "stack B", "#fff", "white in dark mode", "primary?"]);
    const stage = element.querySelector(".pl-stage");
    const caption = element.querySelector("figure > figcaption");
    expect(caption?.innerHTML).toBe("The same screen, <em>under</em> the lens.");
    expect(stage?.getAttribute("aria-labelledby")).toBe(caption?.id);
  });

  it("puts the lens where the pointer is and takes it away when the pointer leaves", () => {
    const stage = mount().querySelector<HTMLElement>(".pl-stage")!;

    stage.dispatchEvent(pointer("pointermove", 30, 40));
    expect(stage.dataset.lens).toBe("");
    expect([stage.style.getPropertyValue("--x"), stage.style.getPropertyValue("--y")]).toEqual(["30px", "40px"]);

    stage.dispatchEvent(pointer("pointerleave"));
    expect(stage.dataset.lens).toBeUndefined();
  });

  it("puts the caption back when removed, stops following, and builds one figure when moved", () => {
    const element = mount();
    const stage = element.querySelector<HTMLElement>(".pl-stage")!;
    element.remove();

    expect(element.innerHTML).toBe("The same screen, <em>under</em> the lens.");
    stage.dispatchEvent(pointer("pointermove", 30, 40));
    expect(stage.dataset.lens).toBeUndefined();

    document.body.append(element);
    expect(element.querySelectorAll("figure")).toHaveLength(1);
    expect(texts(element, ".pl-xray")).toHaveLength(5);
  });
});
