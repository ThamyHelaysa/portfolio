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
  /** Title and committed media from a Game log entry; skips acquisition. */
  preset?: { title: string; media: ProcessedAsset[] };
}

export type PromptField =
  | "details"
  | "offset"
  | "platform"
  | "query"
  | "source"
  | "title"
  | "yearPlayed";

export interface SourceChoice {
  id: string;
  label: string;
}

export interface FavoriteWorkflowPorts {
  promptText(
    field: PromptField,
    message: string,
    defaultValue?: string,
  ): Promise<string>;
  chooseSource(choices: SourceChoice[]): Promise<string>;
  /** Picks one value from a closed list (status, Mood, platform). */
  selectOption(
    message: string,
    choices: SourceChoice[],
    defaultId?: string,
  ): Promise<string>;
  confirm(message: string): Promise<boolean>;
  openEditor(filePath: string): Promise<void>;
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

export type SetFavoriteResult =
  | { status: "cancelled" }
  | {
      status: "updated";
      title: string;
      /** Platform names from the picked Candidate; empty when the source had none. */
      platforms: string[];
      /** The slot's committed files, for the Game log to copy. */
      media: ProcessedAsset[];
    };

/** Which media a slot needs, derived from the preview type it already holds. */
type MediaRole = "cover" | "preview";

export interface RoleSpec {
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

export interface ApprovedCandidate {
  spec: RoleSpec;
  candidatePath: string;
  /** Where timed media is cut from; 0 for images. */
  startSeconds: number;
}

export interface ProcessedAsset extends RoleSpec {
  /** Where the file sits: a temp file before the commit, the repo file after. */
  processedPath: string;
}

/**
 * Describes a committed preview file so the other side of the
 * Favorite↔Game log link can copy it under its own fixed name.
 */
export function committedPreview(
  previewType: string,
  filePath: string,
): ProcessedAsset {
  const spec = ROLE_SPECS[previewType]?.find(({ role }) => role === "preview");
  if (!spec) {
    throw new Error(`Unsupported preview type: ${previewType}.`);
  }
  return { ...spec, processedPath: filePath };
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
  defaultQuery?: string,
): Promise<SourceCandidate | null> {
  const query = await ports.promptText(
    "query",
    adapter.fromUrl ? "Search or paste URL" : "Search",
    defaultQuery,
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

/** The media a run will acquire: the search pick, if any, and what it fills. */
export interface MediaPlan {
  picked: SourceCandidate | null;
  specs: RoleSpec[];
}

/**
 * Asks for the source and, for a search adapter, the pick.
 *
 * `manualPreviewType` decides the media when the author goes manual; a
 * search adapter decides it otherwise.
 */
export async function planMedia(
  kind: string,
  manualPreviewType: string,
  ports: FavoriteWorkflowPorts,
  defaultQuery?: string,
): Promise<MediaPlan> {
  const adapter = await resolveSource(kind, ports);
  const specs =
    ROLE_SPECS[adapter === "manual" ? manualPreviewType : adapter.previewType];
  const picked =
    adapter === "manual"
      ? null
      : await pickFromSource(adapter, ports, defaultQuery);
  return { picked, specs };
}

/**
 * Acquires, previews and approves each Candidate the plan needs.
 *
 * Returns null when the author rejects one, before anything is processed.
 */
export async function approveMedia(
  { picked, specs }: MediaPlan,
  temporaryDirectory: string,
  ports: FavoriteWorkflowPorts,
): Promise<ApprovedCandidate[] | null> {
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
      return null;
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
  return approved;
}

/**
 * Processes approved Candidates into a temp folder, for `commitFolder`.
 */
export function processInto(
  approved: ApprovedCandidate[],
  temporaryDirectory: string,
  ports: FavoriteWorkflowPorts,
): (signal: AbortSignal) => Promise<ProcessedAsset[]> {
  return (signal) =>
    processApproved(
      approved,
      path.join(temporaryDirectory, "processed"),
      ports,
      signal,
    );
}

export interface FolderCommit {
  projectRoot: string;
  /** Media folder the commit replaces wholesale. */
  directory: string;
  /** Name of the previous folder's backup inside the lock directory. */
  backupName: string;
  /** Produces the files to place; runs inside the SIGINT window. */
  prepare(signal: AbortSignal): Promise<ProcessedAsset[]>;
  /** Writes the data file once the folder holds the new files. */
  write(media: ProcessedAsset[], signal: AbortSignal): Promise<void>;
}

/**
 * Replaces a media folder and the data file that points at it as one unit,
 * rolling both back on failure or Ctrl-C. Returns the committed files.
 */
export async function commitFolder(
  commit: FolderCommit,
): Promise<ProcessedAsset[]> {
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
  // Every fav write shares this lock. An exclusive directory also keeps the
  // previous files on the same filesystem for an atomic restore.
  const lockDirectory = path.join(commit.projectRoot, ".fav-update");
  const previousDirectory = path.join(lockDirectory, commit.backupName);
  try {
    const prepared = await commit.prepare(controller.signal);
    try {
      await mkdir(lockDirectory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new Error("A fav update is in progress or was interrupted. Check .fav-update before retrying.", {
          cause: error,
        });
      }
      throw error;
    }
    let needsRecovery = false;
    try {
      // Moving the old folder aside empties it, so a Preview type change
      // never leaves a stale file next to the new one.
      const hadPrevious = await moveAside(commit.directory, previousDirectory);
      const committed = prepared.map((asset) => ({
        ...asset,
        processedPath: path.join(commit.directory, asset.fileName),
      }));
      try {
        await mkdir(commit.directory, { recursive: true });
        for (const [index, asset] of prepared.entries()) {
          await copyFile(asset.processedPath, committed[index].processedPath);
          controller.signal.throwIfAborted();
        }
        await commit.write(committed, controller.signal);
      } catch (error) {
        // Keep the lock and backup if rollback itself fails.
        needsRecovery = true;
        await rm(commit.directory, { recursive: true, force: true });
        if (hadPrevious) {
          await rename(previousDirectory, commit.directory);
        }
        needsRecovery = false;
        throw error;
      }
      // Committed; a late Ctrl-C only sets the flag, so the old files still go.
      try {
        await rm(previousDirectory, { recursive: true, force: true });
      } catch (error) {
        needsRecovery = true;
        throw new Error(`Update committed, but backup cleanup failed at ${previousDirectory}.`, { cause: error });
      }
      return committed;
    } finally {
      if (!needsRecovery) await rmdir(lockDirectory);
    }
  } finally {
    process.off("SIGINT", interruptCommit);
  }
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
    // Every prompt happens before the commit window opens, so Ctrl-C keeps
    // its usual meaning while the author is still answering questions.
    let title: string;
    let details: string;
    let platforms: string[] = [];
    let prepare: FolderCommit["prepare"];
    if (options.preset) {
      const { media } = options.preset;
      title = options.preset.title;
      details = await ports.promptText("details", "Details");
      prepare = async () => media;
    } else {
      const plan = await planMedia(
        slot.favorite.kind,
        slot.favorite.previewType,
        ports,
      );
      title = plan.picked?.title || (await ports.promptText("title", "Title"));
      details =
        plan.picked?.details || (await ports.promptText("details", "Details"));
      const approved = await approveMedia(plan, temporaryDirectory, ports);
      if (!approved) {
        return { status: "cancelled" };
      }
      platforms = plan.picked?.platforms ?? [];
      prepare = processInto(approved, temporaryDirectory, ports);
    }

    const media = await commitFolder({
      projectRoot: options.projectRoot,
      directory: path.join(sourceRoot, "assets", "favorites", options.slotId),
      backupName: options.slotId,
      prepare,
      write: (committed, signal) =>
        replaceFavoriteOccupant(
          dataPath,
          slot,
          buildOccupant(options.slotId, title, details, committed),
          signal,
        ),
    });

    ports.log(`Updated Favorite slot "${options.slotId}".`);
    return { status: "updated", title, platforms, media };
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
