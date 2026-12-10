import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { animatorMock } = vi.hoisted(() => ({
  animatorMock: {
    cancel: vi.fn(),
    animate: vi.fn(() => Promise.resolve()),
  },
}));

vi.mock("../../../src/_helpers/styleLoader.ts", () => ({
  adoptTailwind: () => Promise.resolve(),
}));

vi.mock("../../../src/_helpers/animationManager.ts", () => ({
  animator: animatorMock,
}));

import { SUMMON_EVENT } from "../../../src/_helpers/terminal/summon.ts";
import { MenuMobile } from "../../../src/components/menu-mobile.ts";

/**
 * Puts a menu in the document with the close flower slotted into its drawer, as partials/header.njk does.
 *
 * @returns The menu, its trigger, its dialog and the close button.
 */
async function mount() {
  const element = new MenuMobile();
  element.innerHTML = `<div slot="top"><button type="button" data-menu-close>Close</button></div>`;
  document.body.appendChild(element);
  await element.updateComplete;
  return {
    element,
    trigger: element.shadowRoot!.querySelector("button") as HTMLButtonElement,
    dialog: element.shadowRoot!.querySelector("dialog") as HTMLDialogElement,
    close: element.querySelector("[data-menu-close]") as HTMLButtonElement,
  };
}

/** Lets the awaited slide and Lit's update settle. */
const settle = async (element: MenuMobile) => {
  await Promise.resolve();
  await Promise.resolve();
  await element.updateComplete;
};

describe("menu-mobile", () => {
  beforeEach(() => {
    animatorMock.cancel.mockReset();
    animatorMock.animate.mockReset();
    animatorMock.animate.mockResolvedValue(undefined);

    // jsdom has no modal dialogs: open/close by attribute, and fire "close" like the platform.
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: vi.fn(function (this: HTMLDialogElement) {
        this.setAttribute("open", "");
      }),
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value: vi.fn(function (this: HTMLDialogElement) {
        if (!this.hasAttribute("open")) return;
        this.removeAttribute("open");
        this.dispatchEvent(new Event("close"));
      }),
    });
  });

  afterEach(() => {
    document.body.innerHTML = "";
    document.body.style.overflow = "";
  });

  it("opens the drawer as a modal from the flower button and focuses the close flower", async () => {
    const { element, trigger, dialog, close } = await mount();

    trigger.click();
    await settle(element);

    expect(element.isOpen).toBe(true);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.activeElement).toBe(close);
    expect(animatorMock.animate).toHaveBeenCalledTimes(1);
  });

  it("slides up, then closes the modal, from the close flower", async () => {
    const { element, trigger, dialog, close } = await mount();
    trigger.click();
    await settle(element);

    close.click();
    await settle(element);

    expect(element.isOpen).toBe(false);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(document.body.style.overflow).toBe("initial");
    expect(animatorMock.animate).toHaveBeenCalledTimes(2);
  });

  it("remains consistent across repeated open and close cycles", async () => {
    const { element, trigger, close } = await mount();

    for (let i = 0; i < 3; i++) {
      trigger.click();
      await settle(element);
      close.click();
      await settle(element);
    }

    expect(element.isOpen).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(animatorMock.animate).toHaveBeenCalledTimes(6);
  });

  it("slides up on Esc instead of letting the dialog vanish", async () => {
    const { element, trigger, dialog } = await mount();
    trigger.click();
    await settle(element);

    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    await settle(element);

    expect(cancel.defaultPrevented).toBe(true);
    expect(animatorMock.animate).toHaveBeenCalledTimes(2);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(element.isOpen).toBe(false);
  });

  it("closes on an Esc pressed while the drawer is still sliding in, once it is in", async () => {
    let slideIn!: () => void;
    animatorMock.animate.mockImplementationOnce(() => new Promise<void>((resolve) => (slideIn = resolve)));
    const { element, trigger, dialog } = await mount();
    trigger.click();
    await settle(element);

    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    await settle(element);
    expect(dialog.hasAttribute("open")).toBe(true);

    slideIn();
    await settle(element);
    await settle(element);

    expect(animatorMock.animate).toHaveBeenCalledTimes(2);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(element.isOpen).toBe(false);
  });

  it("closes at once, without sliding, on a Summon of the Terminal", async () => {
    const { element, trigger, dialog } = await mount();
    trigger.click();
    await settle(element);

    document.dispatchEvent(new Event(SUMMON_EVENT));
    await settle(element);

    expect(dialog.hasAttribute("open")).toBe(false);
    expect(element.isOpen).toBe(false);
    expect(document.body.style.overflow).toBe("initial");
    expect(animatorMock.animate).toHaveBeenCalledTimes(1);
  });

  it("stops listening for the Summon once removed", async () => {
    const { element, trigger, dialog } = await mount();
    trigger.click();
    await settle(element);

    element.remove();
    document.dispatchEvent(new Event(SUMMON_EVENT));

    expect(dialog.hasAttribute("open")).toBe(true);
    expect(document.body.style.overflow).toBe("initial");
  });
});
