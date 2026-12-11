import { afterEach, expect, it, vi } from "vitest";
import buildDate from "../../../src/_data/buildDate.js";

/** Restore the clock even when a date assertion fails. */
afterEach(() => {
  vi.useRealTimers();
});

/** The imprint follows midnight in Marília rather than midnight on a UTC host. */
it("prints the build date in the publisher's calendar", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T01:30:00Z"));
  expect(buildDate()).toBe("December 10, 2026");

  vi.setSystemTime(new Date("2026-12-11T03:30:00Z"));
  expect(buildDate()).toBe("December 11, 2026");
});
