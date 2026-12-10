import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../../src/components/site-contents.ts";
import { SUMMON_EVENT } from "../../../src/_helpers/terminal/summon.ts";

/**
 * Puts the header button, and the contents dialog wrapped in <site-contents>, in the document.
 *
 * @returns The dialog and the buttons that open and close it.
 */
function mount() {
  document.body.innerHTML = `
    <button type="button" id="open" commandfor="contents" command="show-modal">Contents</button>
    <button type="button" id="other" commandfor="elsewhere" command="show-modal">Other</button>
    <site-contents>
      <dialog id="contents">
        <button type="button" id="close" commandfor="contents" command="close">Close</button>
        <a href="/work/">Work</a>
      </dialog>
    </site-contents>`;
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  return {
    dialog,
    click: (id: string) => (document.getElementById(id) as HTMLElement).click(),
  };
}

describe("site-contents", () => {
  beforeEach(() => {
    // jsdom has no modal dialogs: stand in for them with the open attribute.
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  afterEach(() => {
    document.body.innerHTML = "";
    delete (HTMLButtonElement.prototype as { command?: string }).command;
  });

  it("opens and closes the dialog from its buttons where the browser lacks invoker commands", () => {
    const { dialog, click } = mount();

    click("open");
    expect(dialog.open).toBe(true);
    click("close");
    expect(dialog.open).toBe(false);
  });

  it("leaves the buttons to the browser where it has invoker commands", () => {
    Object.defineProperty(HTMLButtonElement.prototype, "command", { value: "", configurable: true, writable: true });
    const { dialog, click } = mount();

    click("open");

    expect(dialog.open).toBe(false);
    expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled();
  });

  it("ignores buttons for another target", () => {
    const { dialog, click } = mount();

    click("other");

    expect(dialog.open).toBe(false);
  });

  it("closes on a Summon of the Terminal", () => {
    const { dialog, click } = mount();
    click("open");

    document.dispatchEvent(new Event(SUMMON_EVENT));

    expect(dialog.open).toBe(false);
  });

  it("stops listening once removed", () => {
    const { dialog, click } = mount();
    document.querySelector("site-contents")?.remove();
    document.body.append(dialog);

    click("open");

    expect(dialog.open).toBe(false);
  });

});
