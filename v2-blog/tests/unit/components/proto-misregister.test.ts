import { afterEach, describe, expect, it } from "vitest";

import { ProtoMisregister } from "../../../src/components/proto-misregister.ts";

/** Mounts a figure the way markdown ships it: attributes plus the caption as children. */
function mount(): ProtoMisregister {
  const element = new ProtoMisregister();
  element.setAttribute("word", "primary");
  element.setAttribute("plates", "legacy CSS|Figma variables|MUI theme");
  element.innerHTML = "One name, <em>three</em> colors.";
  document.body.append(element);
  return element;
}

/** Each plate as `label: word`. */
const plates = (element: Element) =>
  [...element.querySelectorAll<HTMLElement>(".pm-plate")].map((plate) => `${plate.dataset.label}: ${plate.textContent}`);

afterEach(() => {
  document.body.replaceChildren();
});

describe("<proto-misregister>", () => {
  it("prints the word once per plate, named from the attribute, above the authored caption", () => {
    const element = mount();

    expect(plates(element)).toEqual(["legacy CSS: primary", "Figma variables: primary", "MUI theme: primary"]);
    expect(element.querySelector("figure > figcaption")?.innerHTML).toBe("One name, <em>three</em> colors.");
    expect(element.querySelector(".pm-stage")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("puts the caption back when removed and builds one figure when moved", () => {
    const element = mount();
    element.remove();

    expect(element.innerHTML).toBe("One name, <em>three</em> colors.");

    document.body.append(element);
    expect(element.querySelectorAll("figure")).toHaveLength(1);
    expect(plates(element)).toHaveLength(3);
    expect(element.querySelector("figcaption")?.innerHTML).toBe("One name, <em>three</em> colors.");
  });
});
