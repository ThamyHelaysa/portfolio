import { copyFile, mkdir, mkdtemp, rename, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  type AcquireCandidateOptions,
  type CandidateMediaType,
  MEDIA_NOUNS,
} from "./acquisition.ts";
import {
  type FavoriteOccupant,
  type FavoritePreviewType,
  parseTime,
  readFavoriteSlot,
  replaceFavoriteOccupant,
} from "./helpers.ts";
import {
  searchIgdbGames,
  searchItunesTracks,
  searchOpenLibraryBooks,
  searchYouTube,
  type SourceCandidate,
  ytDlpPageCandidate,
} from "./sources.ts";

export interface SetFavoriteOptions {
  projectRoot: string;
  slotId: string;
}

export type PromptField = "details" | "offset" | "query" | "source" | "title";

export interface SourceChoice {
  id: string;
  label: string;
}

export interface FavoriteWorkflowPorts {
  promptText(field: PromptField, message: string): Promise<string>;
  chooseSource(choices: SourceChoice[]): Promise<string>;
  pickCandidate(candidates: SourceCandidate[]): Promise<SourceCandidate | null>;
  acquireCandidate(
    source: string,
    temporaryDirectory: string,
    options?: AcquireCandidateOptions,
  ): Promise<string>;
  previewCandidate(candidatePath: string): Promise<void>;
  approveCandidate(
    candidatePath: string,
    mediaType: CandidateMediaType,
  ): Promise<boolean>;
  processImage(candidatePath: string, outputPath: string): Promise<void>;
  processAudio(
    candidatePath: string,
    outputPath: string,
    startSeconds: number,
  ): Promise<void>;
  processVideo(
    candidatePath: string,
    outputPath: string,
    startSeconds: number,
  ): Promise<void>;
  log(message: string): void;
}

export type SetFavoriteResult = "cancelled" | "updated";

/** Which media a slot needs, derived from the preview type it already holds. */
type MediaRole = "cover" | "preview";

interface RoleSpec {
  role: MediaRole;
  mediaType: CandidateMediaType;
  /** Fixed name the file takes inside its slot folder (ADR-0003). */
  fileName: string;
}

const ROLE_SPECS: Record<string, RoleSpec[]> = {
  audio: [
    { role: "preview", mediaType: "audio", fileName: "preview.mp3" },
    { role: "cover", mediaType: "image", fileName: "cover.jpg" },
  ],
  image: [{ role: "preview", mediaType: "image", fileName: "preview.jpg" }],
  video: [{ role: "preview", mediaType: "video", fileName: "preview.mp4" }],
};

interface SourceAdapter {
  id: string;
  label: string;
  /** Preview type the slot takes when this source fills it. */
  previewType: FavoritePreviewType;
  search(query: string): Promise<SourceCandidate[]>;
  /** Turns a pasted URL straight into the pick, skipping search. */
  fromUrl?(url: string): SourceCandidate;
}

const YT_DLP = { id: "yt-dlp", search: searchYouTube, fromUrl: ytDlpPageCandidate };

/**
 * Search adapters, by the Favorite kind each one can fill.
 *
 * A kind absent here is manual-only. Manual stays offered for every kind, so
 * an adapter that returns nothing useful is never a dead end. When a kind has
 * several, the author's pick also decides the slot's Preview type (a game
 * shows IGDB box art or a yt-dlp gameplay clip).
 */
const KIND_SOURCES: Record<string, SourceAdapter[]> = {
  album: [
    {
      id: "itunes",
      label: "iTunes search (artwork + 30s excerpt)",
      previewType: "audio",
      search: searchItunesTracks,
    },
    { ...YT_DLP, label: "yt-dlp search or URL (audio excerpt)", previewType: "audio" },
  ],
  book: [
    {
      id: "openlibrary",
      label: "OpenLibrary search (title or ISBN)",
      previewType: "image",
      search: searchOpenLibraryBooks,
    },
  ],
  game: [
    {
      id: "igdb",
      label: "IGDB search (cover art, needs keys in .env)",
      previewType: "image",
      search: searchIgdbGames,
    },
    { ...YT_DLP, label: "yt-dlp search or URL (gameplay clip)", previewType: "video" },
  ],
};

interface ApprovedCandidate {
  spec: RoleSpec;
  candidatePath: string;
  /** Where timed media is cut from; 0 for images. */
  startSeconds: number;
}

interface ProcessedAsset extends RoleSpec {
  /** Where the processed file waits before it enters the repo. */
  processedPath: string;
}

/**
 * Moves a slot folder out of the way, reporting whether there was one to move.
 */
async function moveAside(from: string, to: string): Promise<boolean> {
  try {
    await rename(from, to);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

/**
 * Asks the author which source to acquire from, skipping the question when
 * manual is the only option.
 */
async function resolveSource(
  kind: string,
  ports: FavoriteWorkflowPorts,
): Promise<"manual" | SourceAdapter> {
  const adapters = KIND_SOURCES[kind] ?? [];
  if (adapters.length === 0) {
    return "manual";
  }

  const chosen = await ports.chooseSource([
    ...adapters.map(({ id, label }) => ({ id, label })),
    { id: "manual", label: "Manual URL or local file" },
  ]);
  return adapters.find(({ id }) => id === chosen) ?? "manual";
}

/**
 * Searches a source and returns the picked candidate, or null to fall back.
 */
async function pickFromSource(
  adapter: SourceAdapter,
  ports: FavoriteWorkflowPorts,
): Promise<SourceCandidate | null> {
  const query = await ports.promptText(
    "query",
    adapter.fromUrl ? "Search or paste URL" : "Search",
  );
  if (adapter.fromUrl && /^https?:\/\//i.test(query)) {
    return adapter.fromUrl(query);
  }
  const candidates = await adapter.search(query);
  if (candidates.length === 0) {
    ports.log("No results. Falling back to a manual source.");
    return null;
  }
  return ports.pickCandidate(candidates);
}

/**
 * Names the media a source prompt is asking for.
 */
function sourceLabel(spec: RoleSpec): string {
  return spec.role === "cover" ? "Cover" : MEDIA_NOUNS[spec.mediaType];
}

/**
 * Compresses each approved candidate under the fixed name its slot folder uses.
 *
 * Output goes to its own directory so a candidate already called
 * `preview.jpg` is never both ffmpeg's input and output.
 */
async function processApproved(
  approved: ApprovedCandidate[],
  processedDirectory: string,
  ports: FavoriteWorkflowPorts,
  signal: AbortSignal,
): Promise<ProcessedAsset[]> {
  await mkdir(processedDirectory, { recursive: true });
  const processed: ProcessedAsset[] = [];
  for (const { spec, candidatePath, startSeconds } of approved) {
    const processedPath = path.join(processedDirectory, spec.fileName);
    if (spec.mediaType === "audio") {
      await ports.processAudio(candidatePath, processedPath, startSeconds);
    } else if (spec.mediaType === "video") {
      await ports.processVideo(candidatePath, processedPath, startSeconds);
    } else {
      await ports.processImage(candidatePath, processedPath);
    }
    signal.throwIfAborted();
    processed.push({ ...spec, processedPath });
  }
  return processed;
}

/**
 * Maps the committed assets onto the occupant fields the data file carries.
 */
function buildOccupant(
  slotId: string,
  title: string,
  details: string,
  processed: ProcessedAsset[],
): FavoriteOccupant {
  const preview = processed.find((asset) => asset.role === "preview");
  if (!preview) {
    throw new Error(`Favorite slot "${slotId}" produced no preview asset.`);
  }
  const cover = processed.find((asset) => asset.role === "cover");
  /** Public URL of an asset inside the slot folder, constant per slot. */
  const urlOf = (asset: ProcessedAsset) =>
    `/assets/favorites/${slotId}/${asset.fileName}`;
  return {
    title,
    details,
    previewUrl: urlOf(preview),
    previewType: preview.mediaType,
    ...(cover ? { coverUrl: urlOf(cover) } : {}),
  };
}

/**
 * Runs one interactive Favorite replacement while keeping unapproved media
 * outside the repo.
 */
export async function runSetFavorite(
  options: SetFavoriteOptions,
  ports: FavoriteWorkflowPorts,
): Promise<SetFavoriteResult> {
  const sourceRoot = path.join(options.projectRoot, "src");
  const dataPath = path.join(sourceRoot, "_data", "personal.json");
  const slot = await readFavoriteSlot(dataPath, options.slotId);

  const temporaryDirectory = await mkdtemp(path.join(tmpdir(), "fav-"));

  try {
    const adapter = await resolveSource(slot.favorite.kind, ports);
    const specs =
      ROLE_SPECS[adapter === "manual" ? slot.favorite.previewType : adapter.previewType];
    const picked =
      adapter === "manual" ? null : await pickFromSource(adapter, ports);

    const title =
      picked?.title || (await ports.promptText("title", "Title"));
    const details =
      picked?.details || (await ports.promptText("details", "Details"));

    // Every prompt happens before the commit window opens, so Ctrl-C keeps
    // its usual meaning while the author is still answering questions.
    const approved: ApprovedCandidate[] = [];
    for (const spec of specs) {
      const suggestedUrl = {
        audio: picked?.audioUrl,
        image: picked?.imageUrl,
        video: picked?.videoUrl,
      }[spec.mediaType];
      const source =
        suggestedUrl ??
        (await ports.promptText("source", `${sourceLabel(spec)} URL or local path`));

      const candidatePath = await ports.acquireCandidate(
        source,
        temporaryDirectory,
        {
          mediaType: spec.mediaType,
          name: spec.role,
          ytDlp: suggestedUrl !== undefined && picked?.ytDlp === true,
        },
      );
      await ports.previewCandidate(candidatePath);
      if (!(await ports.approveCandidate(candidatePath, spec.mediaType))) {
        ports.log("Candidate rejected. No repo files changed.");
        return "cancelled";
      }
      // Asked after the preview, once the author has heard or seen the moment.
      const startSeconds =
        spec.mediaType === "image"
          ? 0
          : parseTime(await ports.promptText("offset", "Start at (seconds or m:ss)"));
      if (Number.isNaN(startSeconds)) {
        throw new Error("Start must be seconds or m:ss.");
      }
      approved.push({ spec, candidatePath, startSeconds });
    }

    const controller = new AbortController();
    /** Defers SIGINT termination until the pending write can roll back safely. */
    function interruptCommit(): void {
      if (controller.signal.aborted) {
        // A second Ctrl-C means the author wants out now, so restore the
        // default termination this listener suppressed.
        process.off("SIGINT", interruptCommit);
        process.kill(process.pid, "SIGINT");
        return;
      }
      controller.abort();
    }
    process.on("SIGINT", interruptCommit);
    const slotDirectory = path.join(
      sourceRoot,
      "assets",
      "favorites",
      options.slotId,
    );
    // All slots commit to the same personal.json. An exclusive directory also
    // keeps the previous files on the same filesystem for an atomic restore.
    const lockDirectory = path.join(options.projectRoot, ".fav-update");
    const previousDirectory = path.join(lockDirectory, options.slotId);
    try {
      const processed = await processApproved(
        approved,
        path.join(temporaryDirectory, "processed"),
        ports,
        controller.signal,
      );
      try {
        await mkdir(lockDirectory);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") {
          throw new Error("Favorite update in progress or interrupted. Check .fav-update before retrying.", {
            cause: error,
          });
        }
        throw error;
      }
      let needsRecovery = false;
      try {
        // Moving the old folder aside empties the slot, so a Preview type change
        // never leaves a stale file next to the new one.
        const hadPrevious = await moveAside(slotDirectory, previousDirectory);
        try {
          await mkdir(slotDirectory, { recursive: true });
          for (const asset of processed) {
            await copyFile(
              asset.processedPath,
              path.join(slotDirectory, asset.fileName),
            );
            controller.signal.throwIfAborted();
          }
          await replaceFavoriteOccupant(
            dataPath,
            slot,
            buildOccupant(options.slotId, title, details, processed),
            controller.signal,
          );
        } catch (error) {
          // Keep the lock and backup if rollback itself fails.
          needsRecovery = true;
          await rm(slotDirectory, { recursive: true, force: true });
          if (hadPrevious) {
            await rename(previousDirectory, slotDirectory);
          }
          needsRecovery = false;
          throw error;
        }
        // Committed; a late Ctrl-C only sets the flag, so the old files still go.
        try {
          await rm(previousDirectory, { recursive: true, force: true });
        } catch (error) {
          needsRecovery = true;
          throw new Error(`Favorite updated, but backup cleanup failed at ${previousDirectory}.`, { cause: error });
        }
      } finally {
        if (!needsRecovery) await rmdir(lockDirectory);
      }
    } finally {
      process.off("SIGINT", interruptCommit);
    }

    ports.log(`Updated Favorite slot "${options.slotId}".`);
    return "updated";
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
