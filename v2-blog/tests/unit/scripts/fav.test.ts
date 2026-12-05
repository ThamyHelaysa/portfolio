import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  parseTime,
  readFavoriteSlot,
  replaceFavoriteOccupant,
} from "../../../scripts/fav/helpers.ts";
import {
  type FavoriteWorkflowPorts,
  runSetFavorite,
} from "../../../scripts/fav/workflow.ts";
import { headingSlug } from "../../../src/_config/headingSlug.js";

/** Keeps real I/O while allowing deterministic interrupts at async boundaries. */
vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof fs>();
  const mocked = {
    ...original,
    copyFile: vi.fn(original.copyFile),
    readFile: vi.fn(original.readFile),
    rm: vi.fn(original.rm),
  };
  return { ...mocked, default: mocked };
});

/**
 * Completes the workflow ports so each test only spells out what it exercises.
 *
 * Manual is the default source, which keeps every test that is not about an
 * adapter off the network.
 */
function favoritePorts(
  overrides: Partial<FavoriteWorkflowPorts>,
): FavoriteWorkflowPorts {
  return {
    promptText: async () => "",
    chooseSource: async () => "manual",
    selectOption: async (_message, choices) => choices[0].id,
    confirm: async () => false,
    openEditor: async () => undefined,
    pickCandidate: async () => null,
    acquireCandidate: async (_source, directory) =>
      path.join(directory, "candidate.png"),
    previewCandidate: async () => undefined,
    approveCandidate: async () => true,
    processImage: async () => undefined,
    processAudio: async () => undefined,
    processVideo: async () => undefined,
    log: () => undefined,
    ...overrides,
  };
}

describe("Favorite CLI helpers", () => {
  it("rejects an unsupported slot in personal.json before touching media", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-invalid-slot-"));
    const dataDirectory = path.join(projectRoot, "src/_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const sibling = path.join(projectRoot, "src/assets/favorites/books");
    const contents = JSON.stringify({ favorites: [{ id: ".", kind: "game", previewType: "image" }] });
    const acquireCandidate = vi.fn();
    try {
      await mkdir(dataDirectory, { recursive: true });
      await mkdir(sibling, { recursive: true });
      await writeFile(dataPath, contents);
      await writeFile(path.join(sibling, "preview.jpg"), "book cover");
      await expect(runSetFavorite({ projectRoot, slotId: "." }, favoritePorts({
        acquireCandidate,
      }))).rejects.toThrow("Unknown Favorite slot");
      expect(acquireCandidate).not.toHaveBeenCalled();
      expect(await readFile(dataPath, "utf8")).toBe(contents);
      expect(await readFile(path.join(sibling, "preview.jpg"), "utf8")).toBe("book cover");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it.each(["game", "books"])("keeps game consistent during an overlapping %s update", async (otherSlot) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-overlap-"));
    const dataDirectory = path.join(projectRoot, "src/_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const slotDirectory = path.join(projectRoot, "src/assets/favorites/game");
    const { copyFile } = await vi.importActual<typeof fs>("node:fs/promises");
    /** Runs a complete replacement whose image identifies its occupant. */
    const update = (title: string, slotId = "game") => runSetFavorite({ projectRoot, slotId }, favoritePorts({
      promptText: async () => title,
      processImage: async (_source, output) => writeFile(output, title),
    }));

    try {
      await mkdir(dataDirectory, { recursive: true });
      await mkdir(slotDirectory, { recursive: true });
      await writeFile(path.join(slotDirectory, "preview.jpg"), "Original");
      await writeFile(dataPath, JSON.stringify({
        favorites: [
          { id: "game", kind: "game", previewType: "image" },
          { id: "books", kind: "book", previewType: "image" },
        ],
      }));
      /** Start a competing writer after the media copy and before the JSON commit. */
      vi.mocked(fs.copyFile).mockImplementationOnce(async (...args) => {
        await copyFile(...args);
        await expect(update("Second", otherSlot)).rejects.toThrow(/update.*in progress/i);
      });
      await expect(update("First")).resolves.toMatchObject({ status: "updated" });
      expect(JSON.parse(await readFile(dataPath, "utf8")).favorites[0].title).toBe("First");
      expect(await readFile(path.join(slotDirectory, "preview.jpg"), "utf8")).toBe("First");
      await expect(update("Retry")).resolves.toMatchObject({ status: "updated" });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it.each([
    ["Pokémon Y (3DS)", "pokemon-y-3ds"],
    ["Don't Starve", "dont-starve"],
    ["Don’t Starve", "dont-starve"],
    ["Cafe\u0301 & Tea", "cafe-and-tea"],
    ["① Fullwidth Ａ", "fullwidth"],
    ["東京", ""],
  ])("creates the canonical slug for %s", (title, slug) => {
    expect(headingSlug(title)).toBe(slug);
  });

  it("replaces only occupant fields in a Favorite slot", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "fav-writer-"));
    const dataPath = path.join(directory, "personal.json");
    const initialData = {
      info: { displayName: "Thamires" },
      favorites: [
        {
          id: "game",
          kind: "game",
          category: "Playing",
          title: "Old game",
          details: "Old details",
          previewUrl: "/assets/images/previews/old.jpg",
          previewType: "image",
        },
        {
          id: "learning",
          kind: "project",
          category: "Studying",
          title: "TypeScript",
          details: "Deep dive",
          previewUrl: "/assets/images/previews/typescript.jpg",
          previewType: "image",
        },
      ],
    };

    try {
      await writeFile(dataPath, `${JSON.stringify(initialData, null, 2)}\n`);

      const slot = await readFavoriteSlot(dataPath, "game");
      await replaceFavoriteOccupant(dataPath, slot, {
        title: "Pokémon Y",
        details: "Nintendo 3DS",
        previewUrl: "/assets/images/previews/pokemon-y.jpg",
        previewType: "image",
      });

      const writtenData = JSON.parse(await readFile(dataPath, "utf8"));
      expect(writtenData).toEqual({
        ...initialData,
        favorites: [
          {
            id: "game",
            kind: "game",
            category: "Playing",
            title: "Pokémon Y",
            details: "Nintendo 3DS",
            previewUrl: "/assets/images/previews/pokemon-y.jpg",
            previewType: "image",
          },
          initialData.favorites[1],
        ],
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("leaves the slot snapshot reusable after a rejected write", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "fav-writer-"));
    const dataPath = path.join(directory, "personal.json");
    const occupant = {
      id: "game",
      kind: "game",
      category: "Playing",
      title: "Old game",
      details: "Old details",
      previewUrl: "/assets/images/previews/old.jpg",
      previewType: "image",
    };
    const initialContents = `${JSON.stringify({ favorites: [occupant] }, null, 2)}\n`;
    const replacement = {
      title: "Pokémon Y",
      details: "Nintendo 3DS",
      previewUrl: "/assets/images/previews/pokemon-y.jpg",
      previewType: "image",
    } as const;

    try {
      await writeFile(dataPath, initialContents);
      const slot = await readFavoriteSlot(dataPath, "game");

      await writeFile(dataPath, `${initialContents}\n`);
      await expect(
        replaceFavoriteOccupant(dataPath, slot, replacement),
      ).rejects.toThrow("Favorite data changed during selection; run fav again.");

      expect(slot.favorite).toEqual(occupant);

      await writeFile(dataPath, initialContents);
      await expect(
        replaceFavoriteOccupant(dataPath, slot, replacement),
      ).resolves.toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("leaves the repo untouched when candidate media is rejected", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-workflow-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const answers = ["New game", "New details", "/tmp/new-game.png"];
    const events: string[] = [];
    let processed = false;

    try {
      await mkdir(dataDirectory, { recursive: true });
      await writeFile(
        dataPath,
        `${JSON.stringify(
          {
            favorites: [
              {
                id: "game",
                kind: "game",
                category: "Playing",
                title: "Old game",
                details: "Old details",
                previewUrl: "/assets/images/previews/old-game.jpg",
                previewType: "image",
              },
            ],
          },
          null,
          2,
        )}\n`,
      );
      const before = await readFile(dataPath, "utf8");

      const result = await runSetFavorite(
        { projectRoot, slotId: "game" },
        favoritePorts({
          promptText: async () => answers.shift() ?? "",
          acquireCandidate: async () => {
            events.push("acquire");
            return "/tmp/fav-candidate.png";
          },
          previewCandidate: async () => {
            events.push("preview");
          },
          approveCandidate: async () => {
            events.push("approve");
            return false;
          },
          processImage: async () => {
            processed = true;
          },
          log: () => undefined,
        }),
      );

      expect(result).toEqual({ status: "cancelled" });
      expect(events).toEqual(["acquire", "preview", "approve"]);
      expect(processed).toBe(false);
      await expect(readFile(dataPath, "utf8")).resolves.toBe(before);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it.each([
    [
      "album",
      "embed",
      'Favorite slot "album" holds an unsupported preview type: embed.',
    ],
    ["missing", "audio", "Unknown Favorite slot: missing"],
  ])(
    "refuses %s before any interactive work",
    async (slotId, previewType, message) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-workflow-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const events: string[] = [];

    try {
      await mkdir(dataDirectory, { recursive: true });
      await writeFile(
        dataPath,
        `${JSON.stringify(
          {
            favorites: [
              {
                id: "album",
                kind: "album",
                category: "On Repeat",
                title: "Cochise",
                details: "Audioslave",
                previewUrl: "/assets/audio/previews/cochise.mp3",
                previewType,
                coverUrl: "/assets/images/previews/cochise.jpg",
              },
            ],
          },
          null,
          2,
        )}\n`,
      );
      const before = await readFile(dataPath, "utf8");

      await expect(
        runSetFavorite(
          { projectRoot, slotId },
          favoritePorts({
            promptText: async () => {
              events.push("prompt");
              return "";
            },
            acquireCandidate: async () => {
              events.push("acquire");
              return "/tmp/fav-candidate.png";
            },
            previewCandidate: async () => {
              events.push("preview");
            },
            approveCandidate: async () => {
              events.push("approve");
              return false;
            },
            processImage: async () => {
              events.push("process");
            },
            log: () => undefined,
          }),
        ),
      ).rejects.toThrow(message);

      expect(events).toEqual([]);
      await expect(readFile(dataPath, "utf8")).resolves.toBe(before);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
    },
  );

  it.each([false, true])("overwrites the slot folder in place (SIGINT after commit: %s)", async (interrupt) => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-workflow-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const slotDirectory = path.join(projectRoot, "src", "assets", "favorites", "game");
    const dataPath = path.join(dataDirectory, "personal.json");
    const answers = ["Don’t Starve & Play", "Fresh details", "/tmp/new-game.png"];
    const logged: string[] = [];
    const { rm } = await vi.importActual<typeof fs>("node:fs/promises");

    try {
      await mkdir(dataDirectory, { recursive: true });
      await mkdir(slotDirectory, { recursive: true });
      await writeFile(path.join(slotDirectory, "preview.jpg"), "old image");
      await writeFile(
        dataPath,
        `${JSON.stringify(
          {
            favorites: [
              {
                id: "game",
                kind: "game",
                category: "Playing",
                title: "Old game",
                details: "Old details",
                previewUrl: "/assets/favorites/game/preview.jpg",
                previewType: "image",
              },
            ],
          },
          null,
          2,
        )}\n`,
      );

      const initialContents = await readFile(dataPath, "utf8");
      const parse = vi.spyOn(JSON, "parse");
      const update = runSetFavorite(
        { projectRoot, slotId: "game" },
        favoritePorts({
          promptText: async () => answers.shift() ?? "",
          acquireCandidate: async (_source, temporaryDirectory) => {
            const candidatePath = path.join(temporaryDirectory, "candidate.png");
            await writeFile(candidatePath, "source image");
            return candidatePath;
          },
          processImage: async (_candidatePath, outputPath) => {
            await writeFile(outputPath, "compressed image");
            if (interrupt) {
              /** Interrupts after the atomic commit but before its promise resolves. */
              vi.mocked(fs.rm).mockImplementationOnce(async (...args) => {
                await rm(...args);
                expect(JSON.parse(await readFile(dataPath, "utf8")).favorites[0])
                  .toMatchObject({ title: "Don’t Starve & Play" });
                process.emit("SIGINT");
              });
            }
          },
          log: (message) => logged.push(message),
        }),
      );

      await expect(update).resolves.toMatchObject({ status: "updated" });
      expect(logged.at(-1)).toBe('Updated Favorite slot "game".');
      expect(
        parse.mock.calls.filter(([contents]) => contents === initialContents),
      ).toHaveLength(1);
      const writtenData = JSON.parse(await readFile(dataPath, "utf8"));
      expect(writtenData.favorites[0]).toEqual({
        id: "game",
        kind: "game",
        category: "Playing",
        title: "Don’t Starve & Play",
        details: "Fresh details",
        previewUrl: "/assets/favorites/game/preview.jpg",
        previewType: "image",
      });
      await expect(
        readFile(path.join(slotDirectory, "preview.jpg"), "utf8"),
      ).resolves.toBe("compressed image");
      await expect(
        fs.readdir(path.dirname(slotDirectory)),
      ).resolves.toEqual(["game"]);
      // The previous occupant's files are gone, backup included.
      await expect(fs.readdir(projectRoot)).resolves.toEqual(["src"]);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("preserves edits made during selection and restores the previous slot files", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-workflow-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const initialData = {
      info: { displayName: "Thamires" },
      favorites: [
        {
          id: "game",
          kind: "game",
          category: "Playing",
          title: "Old game",
          details: "Old details",
          previewUrl: "/assets/images/previews/old-game.jpg",
          previewType: "image",
        },
      ],
    };
    const editedContents = JSON.stringify({
      ...initialData,
      info: { displayName: "Edited while selecting" },
    });
    const answers = ["New game", "Fresh details", "/tmp/new-game.png"];
    const favoritesDirectory = path.join(projectRoot, "src", "assets", "favorites");

    try {
      await mkdir(dataDirectory, { recursive: true });
      await mkdir(path.join(favoritesDirectory, "game"), { recursive: true });
      await writeFile(path.join(favoritesDirectory, "game", "preview.jpg"), "old image");
      await writeFile(dataPath, JSON.stringify(initialData));

      await expect(
        runSetFavorite(
          { projectRoot, slotId: "game" },
          favoritePorts({
            promptText: async () => answers.shift() ?? "",
            acquireCandidate: async (_source, directory) =>
              path.join(directory, "candidate.png"),
            previewCandidate: async () => undefined,
            approveCandidate: async () => true,
            processImage: async (_candidatePath, outputPath) => {
              await writeFile(dataPath, editedContents);
              await writeFile(outputPath, "compressed image");
            },
            log: () => undefined,
          }),
        ),
      ).rejects.toThrow("Favorite data changed during selection; run fav again.");

      await expect(readFile(dataPath, "utf8")).resolves.toBe(editedContents);
      await expect(fs.readdir(favoritesDirectory)).resolves.toEqual(["game"]);
      await expect(
        readFile(path.join(favoritesDirectory, "game", "preview.jpg"), "utf8"),
      ).resolves.toBe("old image");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it.each(["processing", "asset copy", "data validation"])(
    "rolls back SIGINT during %s and restores the previous slot files",
    async (phase) => {
      const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-interrupt-"));
      const dataDirectory = path.join(projectRoot, "src", "_data");
      const dataPath = path.join(dataDirectory, "personal.json");
      const favoritesDirectory = path.join(projectRoot, "src", "assets", "favorites");
      const initialContents = JSON.stringify({
        favorites: [{
          id: "game",
          kind: "game",
          category: "Playing",
          title: "Old game",
          details: "Old details",
          previewUrl: "/assets/images/previews/old.jpg",
          previewType: "image",
        }],
      });
      const answers = ["New game", "New details", "/tmp/candidate.png"];
      const listenersBefore = process.listeners("SIGINT");
      const { copyFile, readFile } = await vi.importActual<typeof fs>(
        "node:fs/promises",
      );

      try {
        await mkdir(dataDirectory, { recursive: true });
        await mkdir(path.join(favoritesDirectory, "game"), { recursive: true });
        await writeFile(path.join(favoritesDirectory, "game", "preview.jpg"), "old image");
        await writeFile(dataPath, initialContents);
        if (phase === "asset copy") {
          /** Places SIGINT exactly between the asset copy and data write. */
          vi.mocked(fs.copyFile).mockImplementationOnce(async (...args) => {
            await copyFile(...args);
            process.emit("SIGINT");
          });
        }

        await expect(runSetFavorite({ projectRoot, slotId: "game" }, favoritePorts({
          promptText: async () => answers.shift() ?? "",
          acquireCandidate: async (_source, directory) =>
            path.join(directory, "candidate.png"),
          previewCandidate: async () => undefined,
          approveCandidate: async () => true,
          processImage: async (_source, output) => {
            await writeFile(output, "compressed image");
            if (phase === "processing") process.emit("SIGINT");
            if (phase === "data validation") {
              /** Interrupts at the final async step before the data commit. */
              vi.mocked(fs.readFile).mockImplementationOnce(async (...args) => {
                const contents = await readFile(...args);
                process.emit("SIGINT");
                return contents;
              });
            }
          },
          log: () => undefined,
        }))).rejects.toThrow(/aborted/i);

        await expect(readFile(dataPath, "utf8")).resolves.toBe(initialContents);
        await expect(fs.readdir(favoritesDirectory)).resolves.toEqual(["game"]);
        await expect(
          readFile(path.join(favoritesDirectory, "game", "preview.jpg"), "utf8"),
        ).resolves.toBe("old image");
        await expect(fs.readdir(dataDirectory)).resolves.toEqual(["personal.json"]);
        await expect(fs.readdir(projectRoot)).resolves.toEqual(["src"]);
        expect(process.listeners("SIGINT")).toEqual(listenersBefore);
      } finally {
        vi.restoreAllMocks();
        await rm(projectRoot, { recursive: true, force: true });
      }
    },
  );

  it("restores default termination when SIGINT arrives twice", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-interrupt-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const answers = ["New game", "New details", "/tmp/candidate.png"];
    const listenersBefore = process.listeners("SIGINT");
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);

    try {
      await mkdir(dataDirectory, { recursive: true });
      await writeFile(
        dataPath,
        JSON.stringify({
          favorites: [{
            id: "game",
            kind: "game",
            category: "Playing",
            title: "Old game",
            details: "Old details",
            previewUrl: "/assets/images/previews/old.jpg",
            previewType: "image",
          }],
        }),
      );

      await expect(runSetFavorite({ projectRoot, slotId: "game" }, favoritePorts({
        promptText: async () => answers.shift() ?? "",
        acquireCandidate: async (_source, directory) =>
          path.join(directory, "candidate.png"),
        previewCandidate: async () => undefined,
        approveCandidate: async () => true,
        processImage: async (_source, output) => {
          await writeFile(output, "compressed image");
          // The first Ctrl-C defers; the second must hand control back to Node.
          process.emit("SIGINT");
          expect(kill).not.toHaveBeenCalled();
          process.emit("SIGINT");
        },
        log: () => undefined,
      }))).rejects.toThrow(/aborted/i);

      expect(kill).toHaveBeenCalledWith(process.pid, "SIGINT");
      expect(process.listeners("SIGINT")).toEqual(listenersBefore);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("leaves only the new files when a slot changes Preview type", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-kind-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const slotDirectory = path.join(projectRoot, "src", "assets", "favorites", "album");
    const answers = ["Some image", "Some details", "/tmp/image.png"];

    try {
      await mkdir(dataDirectory, { recursive: true });
      await mkdir(slotDirectory, { recursive: true });
      await writeFile(path.join(slotDirectory, "preview.mp3"), "old excerpt");
      await writeFile(path.join(slotDirectory, "cover.jpg"), "old cover");
      // The author switched the slot to an image preview by hand.
      await writeFile(
        dataPath,
        JSON.stringify({
          favorites: [{
            id: "album",
            kind: "album",
            category: "On Repeat",
            title: "Old song",
            details: "Old artist",
            previewUrl: "/assets/favorites/album/preview.mp3",
            previewType: "image",
            coverUrl: "/assets/favorites/album/cover.jpg",
          }],
        }),
      );

      await expect(runSetFavorite(
        { projectRoot, slotId: "album" },
        favoritePorts({
          promptText: async () => answers.shift() ?? "",
          processImage: async (_candidatePath, outputPath) =>
            writeFile(outputPath, "new image"),
        }),
      )).resolves.toMatchObject({ status: "updated" });

      await expect(fs.readdir(slotDirectory)).resolves.toEqual(["preview.jpg"]);
      await expect(
        fs.readdir(path.dirname(slotDirectory)),
      ).resolves.toEqual(["album"]);
      const written = JSON.parse(await readFile(dataPath, "utf8"));
      expect(written.favorites[0]).toMatchObject({
        previewUrl: "/assets/favorites/album/preview.jpg",
        previewType: "image",
      });
      expect(written.favorites[0]).not.toHaveProperty("coverUrl");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("fills the album slot from an iTunes pick", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-album-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const sources: string[] = [];
    const approvals: string[] = [];
    const prompts: string[] = [];

    try {
      await mkdir(dataDirectory, { recursive: true });
      await writeFile(
        dataPath,
        JSON.stringify({
          favorites: [{
            id: "album",
            kind: "album",
            category: "On Repeat",
            title: "Old song",
            details: "Old artist",
            previewUrl: "/assets/audio/previews/old.preview.mp3",
            previewType: "audio",
            coverUrl: "/assets/images/previews/old-cover.jpg",
          }],
        }),
      );
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({
            results: [{
              trackName: "Cochise",
              artistName: "Audioslave",
              collectionName: "Audioslave",
              trackTimeMillis: 221978,
              previewUrl: "https://audio.example/preview.m4a",
              artworkUrl100: "https://images.example/a.jpg/100x100bb.jpg",
            }],
          })),
        ),
      );

      const result = await runSetFavorite(
        { projectRoot, slotId: "album" },
        favoritePorts({
          promptText: async (field) => {
            prompts.push(field);
            return field === "offset" ? "0:12" : "audioslave cochise";
          },
          chooseSource: async (choices) => choices[0].id,
          pickCandidate: async (candidates) => candidates[0],
          acquireCandidate: async (source, directory, options) => {
            sources.push(source);
            expect(options?.ytDlp).toBe(false);
            const candidatePath = path.join(
              directory,
              `${options?.name}.${options?.mediaType}`,
            );
            await writeFile(candidatePath, "candidate");
            return candidatePath;
          },
          approveCandidate: async (_candidatePath, mediaType) => {
            approvals.push(mediaType);
            return true;
          },
          processImage: async (_candidatePath, outputPath) =>
            writeFile(outputPath, "cover jpeg"),
          processAudio: async (_candidatePath, outputPath, startSeconds) => {
            expect(startSeconds).toBe(12);
            await writeFile(outputPath, "excerpt mp3");
          },
        }),
      );

      expect(result).toMatchObject({ status: "updated" });
      // The pick carries both media URLs, so only the search and cut were prompted.
      expect(prompts).toEqual(["query", "offset"]);
      expect(sources).toEqual([
        "https://audio.example/preview.m4a",
        "https://images.example/a.jpg/600x600bb.jpg",
      ]);
      expect(approvals).toEqual(["audio", "image"]);

      const written = JSON.parse(await readFile(dataPath, "utf8"));
      expect(written.favorites[0]).toEqual({
        id: "album",
        kind: "album",
        category: "On Repeat",
        title: "Cochise",
        details: "Audioslave",
        previewUrl: "/assets/favorites/album/preview.mp3",
        previewType: "audio",
        coverUrl: "/assets/favorites/album/cover.jpg",
      });
      await expect(
        readFile(path.join(projectRoot, "src/assets/favorites/album/preview.mp3"), "utf8"),
      ).resolves.toBe("excerpt mp3");
      await expect(
        readFile(path.join(projectRoot, "src/assets/favorites/album/cover.jpg"), "utf8"),
      ).resolves.toBe("cover jpeg");
    } finally {
      vi.unstubAllGlobals();
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it.each([
    ["115", 115],
    ["71.5", 71.5],
    ["1:55", 115],
    ["1:02:03.5", 3723.5],
    [" 0 ", 0],
    ["1:75", NaN],
    ["-5", NaN],
    ["", NaN],
  ])("parses start offset %j", (value, seconds) => {
    expect(parseTime(value)).toBe(seconds);
  });

  it("turns the game slot into a Preview clip from a pasted yt-dlp URL", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-clip-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const slotDirectory = path.join(projectRoot, "src", "assets", "favorites", "game");
    const url = "https://www.youtube.com/watch?v=uzeO29PNpeQ";
    const answers: Record<string, string> = {
      query: url,
      title: "Chocolatier",
      details: "All time favorite",
      offset: "1:05",
    };
    const prompts: string[] = [];
    const sourceChoices: string[] = [];
    const pickCandidate = vi.fn();
    const acquireCandidate = vi.fn<FavoriteWorkflowPorts["acquireCandidate"]>(
      async (_source, directory) => {
        const candidatePath = path.join(directory, "preview.mp4");
        await writeFile(candidatePath, "full video");
        return candidatePath;
      },
    );
    const processVideo = vi.fn<FavoriteWorkflowPorts["processVideo"]>(
      async (_candidatePath, outputPath) => writeFile(outputPath, "clip"),
    );

    try {
      await mkdir(dataDirectory, { recursive: true });
      await mkdir(slotDirectory, { recursive: true });
      await writeFile(path.join(slotDirectory, "preview.jpg"), "box art");
      await writeFile(dataPath, JSON.stringify({
        favorites: [{
          id: "game",
          kind: "game",
          category: "Playing",
          title: "Old game",
          details: "Old details",
          previewUrl: "/assets/favorites/game/preview.jpg",
          previewType: "image",
        }],
      }));

      await expect(runSetFavorite({ projectRoot, slotId: "game" }, favoritePorts({
        promptText: async (field) => {
          prompts.push(field);
          return answers[field];
        },
        chooseSource: async (choices) => {
          sourceChoices.push(...choices.map(({ id }) => id));
          return "yt-dlp";
        },
        pickCandidate,
        acquireCandidate,
        approveCandidate: async (_candidatePath, mediaType) => mediaType === "video",
        processVideo,
      }))).resolves.toMatchObject({ status: "updated" });

      // Both sources stay on offer: the pick decides box art or clip.
      expect(sourceChoices).toEqual(["igdb", "yt-dlp", "manual"]);
      expect(pickCandidate).not.toHaveBeenCalled();
      expect(prompts).toEqual(["query", "title", "details", "offset"]);
      expect(acquireCandidate).toHaveBeenCalledWith(url, expect.any(String), {
        mediaType: "video",
        name: "preview",
        ytDlp: true,
      });
      expect(processVideo).toHaveBeenCalledWith(
        expect.stringMatching(/preview\.mp4$/),
        expect.any(String),
        65,
      );
      await expect(fs.readdir(slotDirectory)).resolves.toEqual(["preview.mp4"]);
      const written = JSON.parse(await readFile(dataPath, "utf8"));
      expect(written.favorites[0]).toMatchObject({
        title: "Chocolatier",
        details: "All time favorite",
        previewUrl: "/assets/favorites/game/preview.mp4",
        previewType: "video",
      });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("cuts album audio from yt-dlp and asks for the cover it cannot supply", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-ytdlp-album-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const url = "https://www.youtube.com/watch?v=abc";
    const answers: Record<string, string> = {
      query: url,
      title: "Cochise",
      details: "Audioslave",
      offset: "63",
      source: "/tmp/cover.png",
    };
    const prompts: string[] = [];
    const acquired: [string, boolean | undefined][] = [];
    const processAudio = vi.fn<FavoriteWorkflowPorts["processAudio"]>(
      async (_candidatePath, outputPath) => writeFile(outputPath, "excerpt"),
    );

    try {
      await mkdir(dataDirectory, { recursive: true });
      await writeFile(dataPath, JSON.stringify({
        favorites: [{
          id: "album",
          kind: "album",
          category: "On Repeat",
          title: "Old song",
          details: "Old artist",
          previewUrl: "/assets/favorites/album/preview.mp3",
          previewType: "audio",
          coverUrl: "/assets/favorites/album/cover.jpg",
        }],
      }));

      await expect(runSetFavorite({ projectRoot, slotId: "album" }, favoritePorts({
        promptText: async (field) => {
          prompts.push(field);
          return answers[field];
        },
        chooseSource: async () => "yt-dlp",
        acquireCandidate: async (source, directory, options) => {
          acquired.push([source, options?.ytDlp]);
          const candidatePath = path.join(directory, `${options?.name}.bin`);
          await writeFile(candidatePath, "candidate");
          return candidatePath;
        },
        processAudio,
        processImage: async (_candidatePath, outputPath) =>
          writeFile(outputPath, "cover"),
      }))).resolves.toMatchObject({ status: "updated" });

      expect(prompts).toEqual(["query", "title", "details", "offset", "source"]);
      expect(acquired).toEqual([[url, true], ["/tmp/cover.png", false]]);
      expect(processAudio).toHaveBeenCalledWith(
        expect.stringMatching(/preview\.bin$/),
        expect.any(String),
        63,
      );
      const written = JSON.parse(await readFile(dataPath, "utf8"));
      expect(written.favorites[0]).toMatchObject({
        title: "Cochise",
        previewUrl: "/assets/favorites/album/preview.mp3",
        previewType: "audio",
        coverUrl: "/assets/favorites/album/cover.jpg",
      });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("prompts for the occupant text an ISBN lookup cannot supply", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-books-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const prompts: string[] = [];
    const answers = ["9780140328721", "Matilda", "Roald Dahl"];

    try {
      await mkdir(dataDirectory, { recursive: true });
      await writeFile(
        dataPath,
        JSON.stringify({
          favorites: [{
            id: "books",
            kind: "book",
            category: "Last Read",
            title: "Old book",
            details: "Old author",
            previewUrl: "/assets/images/previews/old.jpg",
            previewType: "image",
          }],
        }),
      );

      const result = await runSetFavorite(
        { projectRoot, slotId: "books" },
        favoritePorts({
          promptText: async (field) => {
            prompts.push(field);
            return answers.shift() ?? "";
          },
          chooseSource: async (choices) => choices[0].id,
          pickCandidate: async (candidates) => candidates[0],
          acquireCandidate: async (_source, directory) => {
            const candidatePath = path.join(directory, "cover.jpg");
            await writeFile(candidatePath, "candidate");
            return candidatePath;
          },
          processImage: async (_candidatePath, outputPath) =>
            writeFile(outputPath, "cover jpeg"),
        }),
      );

      expect(result).toMatchObject({ status: "updated" });
      expect(prompts).toEqual(["query", "title", "details"]);
      const written = JSON.parse(await readFile(dataPath, "utf8"));
      expect(written.favorites[0]).toMatchObject({
        title: "Matilda",
        details: "Roald Dahl",
        previewUrl: "/assets/favorites/books/preview.jpg",
        previewType: "image",
      });
      expect(written.favorites[0]).not.toHaveProperty("coverUrl");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("falls back to a manual source when no result is picked", async () => {
    const projectRoot = await mkdtemp(path.join(tmpdir(), "fav-fallback-"));
    const dataDirectory = path.join(projectRoot, "src", "_data");
    const dataPath = path.join(dataDirectory, "personal.json");
    const prompts: string[] = [];
    const answers = ["canterville", "The Canterville Ghost", "Oscar Wilde", "/tmp/cover.png"];

    try {
      await mkdir(dataDirectory, { recursive: true });
      await writeFile(
        dataPath,
        JSON.stringify({
          favorites: [{
            id: "books",
            kind: "book",
            category: "Last Read",
            title: "Old book",
            details: "Old author",
            previewUrl: "/assets/images/previews/old.jpg",
            previewType: "image",
          }],
        }),
      );
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({
            docs: [{ title: "Some Book", author_name: ["A"], cover_i: 1 }],
          })),
        ),
      );

      const result = await runSetFavorite(
        { projectRoot, slotId: "books" },
        favoritePorts({
          promptText: async (field) => {
            prompts.push(field);
            return answers.shift() ?? "";
          },
          chooseSource: async (choices) => choices[0].id,
          pickCandidate: async () => null,
          acquireCandidate: async (_source, directory) => {
            const candidatePath = path.join(directory, "cover.jpg");
            await writeFile(candidatePath, "candidate");
            return candidatePath;
          },
          processImage: async (_candidatePath, outputPath) =>
            writeFile(outputPath, "cover jpeg"),
        }),
      );

      expect(result).toMatchObject({ status: "updated" });
      expect(prompts).toEqual(["query", "title", "details", "source"]);
    } finally {
      vi.unstubAllGlobals();
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});
