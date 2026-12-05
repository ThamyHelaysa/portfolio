import matter from "@11ty/gray-matter";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { headingSlug } from "../../src/_config/headingSlug.js";
import gameLog from "../../src/_data/gameLog.js";
import { readOptionalFile, replaceFileIfUnchanged } from "./helpers.ts";
import {
  approveMedia,
  commitFolder,
  committedPreview,
  type FavoriteWorkflowPorts,
  type FolderCommit,
  planMedia,
  type ProcessedAsset,
  processInto,
  runSetFavorite,
  type SetFavoriteResult,
  type SourceChoice,
} from "./workflow.ts";

export interface AddGameOptions {
  projectRoot: string;
  /** Arriving from `fav set game`: the occupant's title, platforms and media. */
  from?: { title: string; platforms: string[]; media: ProcessedAsset[] };
}

export type AddGameResult =
  | { status: "cancelled" }
  | {
      status: "saved";
      title: string;
      /** The entry's preview file, for the Playing Favorite to copy. */
      media: ProcessedAsset[];
    };

const STATUS_CHOICES: SourceChoice[] = gameLog.statuses.map((status) => ({
  id: status,
  label: status,
}));
const MOOD_CHOICES: SourceChoice[] = gameLog.moods.map(({ value, label }) => ({
  id: value,
  label,
}));

/**
 * Parses a four-digit year that is not in the future; NaN otherwise.
 */
export function parseYear(value: string): number {
  const year = Number(value.trim());
  return /^\d{4}$/.test(value.trim()) && year <= new Date().getFullYear()
    ? year
    : NaN;
}

/**
 * Sets top-level frontmatter fields line by line, keeping every other line,
 * the quoting style and the body exactly as the author left them.
 *
 * shortcut: assumes one-line scalar values (the Game log schema); switch to a
 * YAML round-trip if entries gain nested or multi-line fields.
 */
export function setFrontmatterFields(
  source: string,
  fields: Record<string, number | string>,
): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
  if (!match) {
    throw new Error("Game log entry has no frontmatter.");
  }
  let block = match[1];
  for (const [key, value] of Object.entries(fields)) {
    const line = `${key}: ${JSON.stringify(value)}`;
    const pattern = new RegExp(`^${key}:.*$`, "m");
    block = pattern.test(block) ? block.replace(pattern, () => line) : `${block}\n${line}`;
  }
  return `---\n${block}\n---${source.slice(match[0].length)}`;
}

/**
 * Asks for one value of a closed set and refuses anything outside it.
 */
async function chooseClosed(
  message: string,
  choices: SourceChoice[],
  current: unknown,
  ports: FavoriteWorkflowPorts,
): Promise<string> {
  const chosen = await ports.selectOption(
    message,
    choices,
    typeof current === "string" ? current : undefined,
  );
  if (!choices.some(({ id }) => id === chosen)) {
    throw new Error(
      `${message} must be one of ${choices.map(({ id }) => id).join(", ")}; got "${chosen}".`,
    );
  }
  return chosen;
}

/**
 * Offers the platforms already known (the entry's own, then the IGDB pick's)
 * and falls back to free text, since IGDB names are long ("PC (Microsoft
 * Windows)") and the author may have played elsewhere.
 */
async function choosePlatform(
  platforms: string[],
  current: unknown,
  ports: FavoriteWorkflowPorts,
): Promise<string> {
  const known = [
    ...new Set([...(typeof current === "string" ? [current] : []), ...platforms]),
  ];
  const chosen = known.length
    ? await ports.selectOption(
        "Platform",
        [...known.map((name) => ({ id: name, label: name })), { id: "", label: "Other…" }],
        known[0],
      )
    : "";
  return chosen || ports.promptText("platform", "Platform");
}

/**
 * Adds a game to the Game log, or updates its entry when the slug already
 * exists, so a game never gets a duplicate file.
 *
 * A new entry gets an empty body and opens in the editor: the content test
 * fails until the prose is written, which keeps a forgotten entry off the site.
 */
export async function runAddGame(
  options: AddGameOptions,
  ports: FavoriteWorkflowPorts,
): Promise<AddGameResult> {
  const sourceRoot = path.join(options.projectRoot, "src");
  const title =
    options.from?.title ?? (await ports.promptText("title", "Title"));
  const slug = headingSlug(title);
  if (!slug) {
    throw new Error(`Cannot build a Game log file name from "${title}".`);
  }
  const entryPath = path.join(sourceRoot, "games", `${slug}.md`);
  const entryName = path.relative(options.projectRoot, entryPath);
  const original = await readOptionalFile(entryPath);
  const current: Record<string, unknown> =
    original === null ? {} : matter(original).data;
  if (original !== null) {
    ports.log(`"${title}" is already in the Game log (${entryName}); updating it.`);
  }

  const temporaryDirectory = await mkdtemp(path.join(tmpdir(), "fav-"));
  try {
    // Every prompt happens before the commit, as in `fav set`.
    let prepare: FolderCommit["prepare"] | null = null;
    let platforms = options.from?.platforms ?? [];
    const replaceMedia =
      original === null ||
      (await ports.confirm(
        options.from ? "Use the Playing Favorite's media for this entry?" : "Replace the media?",
      ));
    if (replaceMedia && options.from) {
      const { media } = options.from;
      prepare = async () => media;
    } else if (replaceMedia) {
      const plan = await planMedia("game", "image", ports, title);
      const approved = await approveMedia(plan, temporaryDirectory, ports);
      if (!approved) {
        return { status: "cancelled" };
      }
      platforms = plan.picked?.platforms ?? [];
      prepare = processInto(approved, temporaryDirectory, ports);
    }

    const fields: Record<string, number | string> = {
      platform: await choosePlatform(platforms, current.platform, ports),
    };
    if (original === null) {
      const yearPlayed = parseYear(
        await ports.promptText(
          "yearPlayed",
          "Year played",
          String(new Date().getFullYear()),
        ),
      );
      if (Number.isNaN(yearPlayed)) {
        throw new Error("Year played must be a four-digit year, not in the future.");
      }
      fields.yearPlayed = yearPlayed;
    }
    fields.status = await chooseClosed("Status", STATUS_CHOICES, current.status, ports);
    fields.mood = await chooseClosed("Mood", MOOD_CHOICES, current.mood, ports);

    /** Writes the entry once its media, if replaced, is in place. */
    const write = async (media: ProcessedAsset[], signal?: AbortSignal) => {
      const preview = media.find(({ role }) => role === "preview");
      const next = preview
        ? {
            ...fields,
            previewUrl: `/assets/games/${slug}/${preview.fileName}`,
            previewType: preview.mediaType,
          }
        : fields;
      await replaceFileIfUnchanged(
        entryPath,
        original === null
          ? setFrontmatterFields(`---\ntitle: ${JSON.stringify(title)}\n---\n\n`, next)
          : setFrontmatterFields(original, next),
        original,
        `${entryName} changed during selection; run fav again.`,
        signal,
      );
    };

    let media: ProcessedAsset[];
    if (prepare) {
      media = await commitFolder({
        projectRoot: options.projectRoot,
        directory: path.join(sourceRoot, "assets", "games", slug),
        backupName: `game-log-${slug}`,
        prepare,
        write,
      });
    } else {
      await write([]);
      media = [
        committedPreview(
          String(current.previewType),
          path.join(sourceRoot, String(current.previewUrl)),
        ),
      ];
    }

    ports.log(`${original === null ? "Added" : "Updated"} ${entryName}.`);
    if (original === null) {
      await ports.openEditor(entryPath);
    }
    return { status: "saved", title, media };
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

/**
 * After `fav set game`: offers to add or update the new occupant in the Game
 * log with the media the run already processed.
 */
export async function offerGameLog(
  projectRoot: string,
  result: SetFavoriteResult,
  ports: FavoriteWorkflowPorts,
): Promise<AddGameResult | null> {
  if (
    result.status !== "updated" ||
    !(await ports.confirm("Add/update this game in the Game log?"))
  ) {
    return null;
  }
  return runAddGame({ projectRoot, from: result }, ports);
}

/**
 * After `games add`: offers to make the entry the Playing Favorite with the
 * media the entry already holds.
 */
export async function offerPlaying(
  projectRoot: string,
  result: AddGameResult,
  ports: FavoriteWorkflowPorts,
): Promise<SetFavoriteResult | null> {
  if (
    result.status !== "saved" ||
    !(await ports.confirm("Set as the Playing Favorite?"))
  ) {
    return null;
  }
  return runSetFavorite(
    {
      projectRoot,
      slotId: "game",
      preset: { title: result.title, media: result.media },
    },
    ports,
  );
}
