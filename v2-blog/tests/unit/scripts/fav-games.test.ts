import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  offerGameLog,
  offerPlaying,
  parseYear,
  runAddGame,
  setFrontmatterFields,
} from "../../../scripts/fav/games.ts";
import {
  type FavoriteWorkflowPorts,
  runSetFavorite,
} from "../../../scripts/fav/workflow.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Manual source, approve everything, decline every offer. */
function ports(overrides: Partial<FavoriteWorkflowPorts>): FavoriteWorkflowPorts {
  return {
    promptText: async () => "",
    chooseSource: async () => "manual",
    selectOption: async (_message, choices) => choices[0].id,
    confirm: async () => false,
    openEditor: async () => undefined,
    pickCandidate: async () => null,
    acquireCandidate: async (_source, directory) => {
      const candidatePath = path.join(directory, "candidate.png");
      await writeFile(candidatePath, "candidate");
      return candidatePath;
    },
    previewCandidate: async () => undefined,
    approveCandidate: async () => true,
    processImage: async (_source, output) => writeFile(output, "box art"),
    processAudio: async () => undefined,
    processVideo: async () => undefined,
    log: () => undefined,
    ...overrides,
  };
}

/** A project with the Playing slot and an empty Game log. */
async function makeProject(): Promise<string> {
  const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-games-"));
  await mkdir(path.join(projectRoot, "src/_data"), { recursive: true });
  await mkdir(path.join(projectRoot, "src/games"), { recursive: true });
  await writeFile(
    path.join(projectRoot, "src/_data/personal.json"),
    JSON.stringify({
      favorites: [{
        id: "game",
        kind: "game",
        category: "Playing",
        title: "Old game",
        details: "Old details",
        previewUrl: "/assets/favorites/game/preview.jpg",
        previewType: "image",
      }],
    }),
  );
  return projectRoot;
}

/** Answers a select by its message, failing loudly on an unexpected one. */
function selectBy(answers: Record<string, string>): FavoriteWorkflowPorts["selectOption"] {
  return async (message) => {
    if (!(message in answers)) throw new Error(`Unexpected select: ${message}`);
    return answers[message];
  };
}

describe("fav games add", () => {
  it("scaffolds a new entry with media, an empty body and the editor open, then sets it as Playing", async () => {
    const projectRoot = await makeProject();
    const prompts: [string, string | undefined][] = [];
    const answers: Record<string, string> = {
      title: "Hollow Knight",
      source: "/tmp/box.png",
      platform: "Switch",
      yearPlayed: "2024",
      details: "Bugs with swords",
    };
    const openEditor = vi.fn(async () => undefined);
    const acquireCandidate = vi.fn(ports({}).acquireCandidate);
    const run = ports({
      promptText: async (field, _message, defaultValue) => {
        prompts.push([field, defaultValue]);
        return answers[field];
      },
      selectOption: selectBy({ Status: "dropped", Mood: "rage" }),
      confirm: async () => true,
      openEditor,
      acquireCandidate,
    });

    try {
      const added = await runAddGame({ projectRoot }, run);
      const entryPath = path.join(projectRoot, "src/games/hollow-knight.md");
      expect(await readFile(entryPath, "utf8")).toBe(
        [
          "---",
          'title: "Hollow Knight"',
          'platform: "Switch"',
          "yearPlayed: 2024",
          'status: "dropped"',
          'mood: "rage"',
          'previewUrl: "/assets/games/hollow-knight/preview.jpg"',
          'previewType: "image"',
          "---",
          "",
          "",
        ].join("\n"),
      );
      expect(prompts.map(([field]) => field)).toEqual([
        "title", "source", "platform", "yearPlayed",
      ]);
      expect(prompts.at(-1)?.[1]).toBe(String(new Date().getFullYear()));
      expect(openEditor).toHaveBeenCalledWith(entryPath);
      await expect(
        readFile(path.join(projectRoot, "src/assets/games/hollow-knight/preview.jpg"), "utf8"),
      ).resolves.toBe("box art");

      // The Playing offer copies the entry's file instead of acquiring again.
      await expect(offerPlaying(projectRoot, added, run)).resolves.toMatchObject({
        status: "updated",
        title: "Hollow Knight",
      });
      expect(acquireCandidate).toHaveBeenCalledTimes(1);
      const favorite = JSON.parse(
        await readFile(path.join(projectRoot, "src/_data/personal.json"), "utf8"),
      ).favorites[0];
      expect(favorite).toMatchObject({
        title: "Hollow Knight",
        details: "Bugs with swords",
        previewUrl: "/assets/favorites/game/preview.jpg",
        previewType: "image",
      });
      await expect(
        readFile(path.join(projectRoot, "src/assets/favorites/game/preview.jpg"), "utf8"),
      ).resolves.toBe("box art");
      await expect(readdir(projectRoot)).resolves.toEqual(["src"]);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("updates an existing entry in place instead of adding a duplicate", async () => {
    const projectRoot = await makeProject();
    const entryPath = path.join(projectRoot, "src/games/chocolatier.md");
    const original = [
      "---",
      'title: "Chocolatier"',
      'platform: "PC"',
      "yearPlayed: 2026 # roughly",
      'status: "replaying"',
      'mood: "loved"',
      'previewUrl: "/assets/games/chocolatier/preview.jpg"',
      'previewType: "image"',
      "---",
      "",
      "Prose with a --- rule and $& in it.",
      "",
    ].join("\n");
    const prompts: string[] = [];
    const logged: string[] = [];
    const openEditor = vi.fn(async () => undefined);
    const acquireCandidate = vi.fn();

    try {
      await writeFile(entryPath, original);
      const result = await runAddGame({ projectRoot }, ports({
        promptText: async (field) => {
          prompts.push(field);
          return "Chocolatier!";
        },
        selectOption: selectBy({ Platform: "PC", Status: "finished", Mood: "nostalgia" }),
        confirm: async () => false,
        openEditor,
        acquireCandidate,
        log: (message) => logged.push(message),
      }));

      expect(logged[0]).toMatch(/already in the Game log.*updating/);
      expect(prompts).toEqual(["title"]);
      expect(acquireCandidate).not.toHaveBeenCalled();
      expect(openEditor).not.toHaveBeenCalled();
      await expect(readdir(path.join(projectRoot, "src/games"))).resolves.toEqual(["chocolatier.md"]);
      expect(await readFile(entryPath, "utf8")).toBe(
        original
          .replace('"replaying"', '"finished"')
          .replace('"loved"', '"nostalgia"'),
      );
      expect(result).toEqual({
        status: "saved",
        title: "Chocolatier!",
        media: [expect.objectContaining({
          fileName: "preview.jpg",
          mediaType: "image",
          processedPath: path.join(projectRoot, "src/assets/games/chocolatier/preview.jpg"),
        })],
      });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("refuses a Mood outside the closed set without writing", async () => {
    const projectRoot = await makeProject();
    try {
      await expect(runAddGame({ projectRoot }, ports({
        promptText: async (field) => (field === "yearPlayed" ? "2020" : "Celeste"),
        selectOption: selectBy({ Status: "finished", Mood: "angry" }),
      }))).rejects.toThrow('Mood must be one of loved, rage, nostalgia, masochism, meh; got "angry".');
      await expect(readdir(path.join(projectRoot, "src/games"))).resolves.toEqual([]);
      await expect(readdir(path.join(projectRoot, "src"))).resolves.not.toContain("assets");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});

describe("fav set game → Game log offer", () => {
  it("returns the IGDB platforms and slot media, and the offer reuses both", async () => {
    const projectRoot = await makeProject();
    vi.stubEnv("IGDB_CLIENT_ID", "client-id");
    vi.stubEnv("IGDB_CLIENT_SECRET", "client-secret");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "token" })))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        name: "Chocolatier",
        first_release_date: 1180000000,
        platforms: [{ name: "PC (Microsoft Windows)", abbreviation: "PC" }, { name: "Mac" }],
        cover: { image_id: "co1abc" },
      }]))));
    const platformChoices: string[] = [];
    const acquireCandidate = vi.fn(ports({}).acquireCandidate);
    const run = ports({
      promptText: async (field) => {
        const answers: Partial<Record<string, string>> = {
          query: "chocolatier",
          details: "Sweet",
          yearPlayed: String(new Date().getFullYear()),
        };
        return answers[field] ?? "";
      },
      chooseSource: async () => "igdb",
      pickCandidate: async (candidates) => candidates[0],
      selectOption: async (message, choices, defaultId) => {
        if (message === "Platform") {
          platformChoices.push(...choices.map(({ id }) => id));
          expect(defaultId).toBe("PC (Microsoft Windows)");
          return "Mac";
        }
        return message === "Status" ? "replaying" : "loved";
      },
      confirm: async () => true,
      acquireCandidate,
    });

    try {
      const result = await runSetFavorite({ projectRoot, slotId: "game" }, run);
      const slotFile = path.join(projectRoot, "src/assets/favorites/game/preview.jpg");
      expect(result).toEqual({
        status: "updated",
        title: "Chocolatier",
        platforms: ["PC (Microsoft Windows)", "Mac"],
        media: [expect.objectContaining({ mediaType: "image", processedPath: slotFile })],
      });

      await expect(offerGameLog(projectRoot, result, run)).resolves.toMatchObject({ status: "saved" });
      expect(acquireCandidate).toHaveBeenCalledTimes(1);
      expect(platformChoices).toEqual(["PC (Microsoft Windows)", "Mac", ""]);
      const entry = await readFile(path.join(projectRoot, "src/games/chocolatier.md"), "utf8");
      expect(entry).toContain('platform: "Mac"');
      expect(entry).toContain('previewUrl: "/assets/games/chocolatier/preview.jpg"');
      await expect(
        readFile(path.join(projectRoot, "src/assets/games/chocolatier/preview.jpg"), "utf8"),
      ).resolves.toBe("box art");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("writes nothing to the Game log when the offer is declined", async () => {
    const projectRoot = await makeProject();
    try {
      const result = await runSetFavorite({ projectRoot, slotId: "game" }, ports({
        promptText: async () => "Celeste",
      }));
      await expect(offerGameLog(projectRoot, result, ports({}))).resolves.toBeNull();
      await expect(readdir(path.join(projectRoot, "src/games"))).resolves.toEqual([]);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});

describe("Game log helpers", () => {
  it("sets frontmatter fields line by line, appending missing ones", () => {
    expect(
      setFrontmatterFields('---\ntitle: "A"\nmood: meh # old\n---\nBody\n---\n', {
        mood: "loved",
        status: "finished",
      }),
    ).toBe('---\ntitle: "A"\nmood: "loved"\nstatus: "finished"\n---\nBody\n---\n');
  });

  it.each([
    ["2024", 2024],
    [" 1999 ", 1999],
    ["99", NaN],
    ["2024.5", NaN],
    [String(new Date().getFullYear() + 1), NaN],
  ])("parses year played %j", (value, year) => {
    expect(parseYear(value)).toBe(year);
  });
});
