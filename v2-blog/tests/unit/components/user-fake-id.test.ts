import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/_helpers/identityReveal.ts", () => ({
  animateIdentityReveal: vi.fn(),
  IDENTITY_REVEAL_MS: 800,
}));
vi.mock("../../../src/_helpers/identity.ts", () => ({
  getStoredIdentity: () => "stored_id",
  getIdentity: () => "stored_id",
  nextRandomIdentity: () => "next_id",
  setIdentity: vi.fn(),
}));

import { animateIdentityReveal } from "../../../src/_helpers/identityReveal.ts";
import { UserFakeID } from "../../../src/components/user-fake-id.ts";

beforeEach(() => {
  // Desktop, motion allowed.
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: !query.includes("reduce"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterEach(() => {
  vi.mocked(animateIdentityReveal).mockClear();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

async function mount(deferred: boolean): Promise<UserFakeID> {
  const el = new UserFakeID();
  if (deferred) el.setAttribute("defer-reveal", "");
  document.body.append(el);
  await el.updateComplete;
  return el;
}

describe("user-fakeid reveal", () => {
  it("reveals on first render by default", async () => {
    await mount(false);
    await Promise.resolve();

    expect(animateIdentityReveal).toHaveBeenCalledWith(expect.any(HTMLElement), "stored_id");
  });

  it("holds the reveal under defer-reveal until reveal() is called, and plays it once", async () => {
    vi.useFakeTimers();
    const el = await mount(true);
    expect(animateIdentityReveal).not.toHaveBeenCalled();

    let settled = false;
    const run = el.reveal().then(() => (settled = true));
    expect(el.hasAttribute("defer-reveal")).toBe(false);

    await vi.advanceTimersByTimeAsync(799);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await run;

    expect(el.reveal()).toBe(el.reveal());
    expect(animateIdentityReveal).toHaveBeenCalledOnce();
  });
});
