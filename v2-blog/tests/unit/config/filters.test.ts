import { describe, expect, it, onTestFinished, vi } from "vitest";

import filters from "../../../src/_config/filters.js";

/** Exercise the catalogue's public filter with both mapped and ordinary tags. */
it("formats post subjects while preserving the source tags", () => {
  const tags = Object.freeze(["posts", "dev", "waapi", "csp", "ios", "glsl", "ai", "custom-elements", "constructor"]);

  expect(filters.postSubjects(tags)).toEqual([
    "Dev", "WAAPI", "CSP", "iOS", "GLSL", "AI", "Custom elements", "Constructor",
  ]);
});

describe("gameLogByMood", () => {
  it("returns only Game log entries carrying the requested Mood", () => {
    const loved = { data: { title: "Chocolatier", mood: "loved" } };
    const rage = { data: { title: "Getting Over It", mood: "rage" } };

    expect(filters.gameLogByMood([loved, rage], "loved")).toEqual([loved]);
  });
});

describe("formatDateFull", () => {
  it("keeps the calendar day of a date Eleventy read as UTC midnight", () => {
    vi.stubEnv("TZ", "America/Sao_Paulo");
    onTestFinished(/** Give the other tests the machine's zone back. */ () => void vi.unstubAllEnvs());
    expect(filters.formatDateFull(new Date("2025-12-29T00:00:00Z"))).toBe("Dec 29, 2025");
  });
});

describe("shortMonths", () => {
  it("shortens every month before a year and leaves the rest", () => {
    expect(filters.shortMonths("July 2026 – July 2027")).toBe("Jul 2026 – Jul 2027");
    expect(filters.shortMonths("September 2021 – Present")).toBe("Sep 2021 – Present");
    expect(filters.shortMonths("May 2020 – March 2024")).toBe("May 2020 – Mar 2024");
  });
});

describe("formatDateShort", () => {
  it("formats as DD/MM/YYYY", () => {
    expect(filters.formatDateShort("2025-12-25")).toBe("25/12/2025");
  });

  it("zero-pads day and month", () => {
    expect(filters.formatDateShort("2026-01-02")).toBe("02/01/2026");
  });
});

describe("readingTime", () => {
  it("returns whole minutes at ~200 wpm", () => {
    const words = Array.from({ length: 400 }, () => "word").join(" ");
    expect(filters.readingTime(words)).toBe(2);
  });

  it("rounds up partial minutes", () => {
    const words = Array.from({ length: 201 }, () => "word").join(" ");
    expect(filters.readingTime(words)).toBe(2);
  });

  it("strips HTML tags before counting", () => {
    expect(filters.readingTime("<p>one</p> <em>two</em>")).toBe(1);
  });

  it("never returns less than one minute", () => {
    expect(filters.readingTime("")).toBe(1);
    expect(filters.readingTime(undefined)).toBe(1);
  });
});

describe("meterBar", () => {
  it("fills value cells out of max", () => {
    expect(filters.meterBar(4, 5)).toBe("▌▌▌▌░");
  });

  it("empty at zero", () => {
    expect(filters.meterBar(0, 5)).toBe("░░░░░");
  });

  it("clamps values above max", () => {
    expect(filters.meterBar(9, 5)).toBe("▌▌▌▌▌");
  });

  it("clamps negatives to empty", () => {
    expect(filters.meterBar(-3, 5)).toBe("░░░░░");
  });
});

describe("readingTimeMeter", () => {
  it("fills relative to a 15-minute full bar", () => {
    expect(filters.readingTimeMeter(15, 5)).toBe("▌▌▌▌▌");
    expect(filters.readingTimeMeter(0, 5)).toBe("░░░░░");
  });

  it("caps long reads at full", () => {
    expect(filters.readingTimeMeter(60, 5)).toBe("▌▌▌▌▌");
  });

  it("rounds to nearest cell (7 min -> 2)", () => {
    expect(filters.readingTimeMeter(7, 5)).toBe("▌▌░░░");
  });
});

describe("readingTimeCells", () => {
  it("matches readingTimeMeter's fill count", () => {
    expect(filters.readingTimeCells(15, 5)).toBe(5);
    expect(filters.readingTimeCells(7, 5)).toBe(2);
    expect(filters.readingTimeCells(0, 5)).toBe(0);
  });

  it("caps long reads at max", () => {
    expect(filters.readingTimeCells(60, 5)).toBe(5);
  });
});

describe("editions", () => {
  const experience = [
    { company: "CI&T", role: "Senior UX Engineer", period: "February 2026 – Present" },
    { company: "Interfocus Tecnologia", role: "Senior Front-End Engineer", period: "March 2023 – July 2026" },
    { company: "BizCommerce", role: "Senior Front-End Developer", period: "October 2017 – September 2021" },
  ];

  it("numbers the newest job as the latest edition", () => {
    expect(filters.editions(experience).map((e: { label: string }) => e.label)).toEqual([
      "Third edition, 2026",
      "Second edition, 2023",
      "First edition, 2017",
    ]);
  });

  it("keeps role and company for each edition", () => {
    expect(filters.editions(experience)[0]).toMatchObject({ role: "Senior UX Engineer", company: "CI&T" });
  });

  it("falls back to a numeric ordinal past the word list and to no year when the period has none", () => {
    const many = Array.from({ length: 11 }, () => ({ company: "X", role: "Y", period: "" }));
    expect(filters.editions(many)[0].label).toBe("11th edition");
  });

  it("returns an empty list for missing input", () => {
    expect(filters.editions(undefined)).toEqual([]);
  });
});

describe("flapClauses", () => {
  /** The clauses as they read, each title in asterisks. */
  const sentence = (favorites: Array<{ kind: string; title: string; details?: string }>) =>
    filters.flapClauses(favorites).map(
      /** One clause around its title. */
      ({ before, favorite, after }) => `${before}*${favorite.title}*${after}`,
    ).join("");

  it("reads one clause per Media kind, with commas, a final and, and & as and", () => {
    expect(sentence([
      { kind: "book", title: "The Canterville Ghost and Other Stories", details: "Oscar Wilde" },
      { kind: "album", title: "Cochise", details: "Audioslave" },
      { kind: "game", title: "Chocolatier", details: "All time favorite that I love <3" },
      { kind: "project", title: "Team Topologies", details: "Matthew Skelton & Manuel Pais" },
    ])).toBe("is reading *The Canterville Ghost and Other Stories*, by Oscar Wilde, has *Cochise*, by Audioslave, on repeat, keeps coming back to *Chocolatier*, and is studying *Team Topologies*, by Matthew Skelton and Manuel Pais");
  });

  it("follows the occupants: other titles, another order, & without spaces", () => {
    expect(sentence([
      { kind: "album", title: "Rumours", details: "Fleetwood Mac" },
      { kind: "book", title: "Good Omens", details: "Terry Pratchett&Neil Gaiman" },
      { kind: "game", title: "Hades" },
    ])).toBe("has *Rumours*, by Fleetwood Mac, on repeat, is reading *Good Omens*, by Terry Pratchett and Neil Gaiman, and keeps coming back to *Hades*");
  });

  it("joins two clauses with a bare and, and leaves one alone", () => {
    expect(sentence([{ kind: "game", title: "Hades" }, { kind: "project", title: "Refactoring UI", details: "Adam Wathan & Steve Schoger" }]))
      .toBe("keeps coming back to *Hades* and is studying *Refactoring UI*, by Adam Wathan and Steve Schoger");
    expect(sentence([{ kind: "game", title: "Hades" }])).toBe("keeps coming back to *Hades*");
  });

  it("fails the build on a Media kind it has no clause for", () => {
    expect(() => filters.flapClauses([{ kind: "film", title: "Heat" }])).toThrow('Media kind "film"');
  });
});
