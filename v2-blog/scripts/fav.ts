import { confirm, input, select } from "@inquirer/prompts";
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  acquireCandidate,
  type CandidateMediaType,
  MEDIA_NOUNS,
} from "./fav/acquisition.ts";
import { probeDuration, runFfmpeg } from "./fav/ffmpeg.ts";
import {
  offerGameLog,
  offerPlaying,
  parseYear,
  runAddGame,
} from "./fav/games.ts";
import { FAVORITE_SLOT_IDS, parseTime } from "./fav/helpers.ts";
import type { SourceCandidate } from "./fav/sources.ts";
import {
  type FavoriteWorkflowPorts,
  type PromptField,
  runSetFavorite,
  type SourceChoice,
} from "./fav/workflow.ts";

/** Seconds of the acquired audio that reach the committed excerpt. */
const AUDIO_EXCERPT_SECONDS = 5;
/** Fade applied at both ends, matching scripts/audio-preview.js. */
const AUDIO_FADE_SECONDS = 0.3;
/** Seconds of the acquired video that become the Preview clip, as scripts/generate-previews.js. */
const CLIP_SECONDS = 3;

const execFileAsync = promisify(execFile);
const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

/**
 * Rejects blank answers for required Favorite occupant fields.
 */
function validateRequired(value: string): true | string {
  return value.trim() ? true : "Value is required.";
}

/**
 * Rejects a start offset that is neither seconds nor clock notation.
 */
function validateTime(value: string): true | string {
  return Number.isNaN(parseTime(value)) ? "Use seconds (71.5) or m:ss (1:55)." : true;
}

/**
 * Rejects a year that is not four digits or lies in the future.
 */
function validateYear(value: string): true | string {
  return Number.isNaN(parseYear(value)) ? "Use a four-digit year, not in the future." : true;
}

/** Field-specific checks; every other field only has to be non-blank. */
const VALIDATORS: Partial<Record<PromptField, (value: string) => true | string>> = {
  offset: validateTime,
  yearPlayed: validateYear,
};

/**
 * Prompts for one required text field; a start offset defaults to the top.
 */
async function promptRequiredText(
  field: PromptField,
  message: string,
  defaultValue?: string,
): Promise<string> {
  return (
    await input({
      message,
      default: defaultValue ?? (field === "offset" ? "0" : undefined),
      validate: VALIDATORS[field] ?? validateRequired,
    })
  ).trim();
}

/**
 * Picks one value from a closed list, starting on the current one.
 */
async function selectOption(
  message: string,
  choices: SourceChoice[],
  defaultId?: string,
): Promise<string> {
  return select({
    message,
    choices: choices.map(({ id, label }) => ({ name: label, value: id })),
    default: defaultId,
  });
}

/**
 * Asks a yes/no question that defaults to no, like every other write offer.
 */
async function confirmOffer(message: string): Promise<boolean> {
  return confirm({ message, default: false });
}

/**
 * Opens a file in $VISUAL/$EDITOR and waits for it to close, or in the
 * macOS default text editor when neither is set.
 */
async function openEditor(filePath: string): Promise<void> {
  const editor = process.env.VISUAL || process.env.EDITOR;
  if (!editor) {
    await execFileAsync("open", ["-t", filePath]);
    return;
  }
  // The variable may carry flags ("code --wait"), so a shell splits it; the
  // path travels as $1 and is never parsed.
  await new Promise<void>((resolve, reject) => {
    spawn("/bin/sh", ["-c", `${editor} "$1"`, "sh", filePath], { stdio: "inherit" })
      .on("error", reject)
      .on("close", () => resolve());
  });
}

/**
 * Asks which acquisition source to use for this slot.
 */
async function chooseSource(choices: SourceChoice[]): Promise<string> {
  return select({
    message: "Source",
    choices: choices.map(({ id, label }) => ({ name: label, value: id })),
  });
}

/**
 * Presents search results and returns the pick, or null to go manual.
 */
async function pickCandidate(
  candidates: SourceCandidate[],
): Promise<SourceCandidate | null> {
  return select<SourceCandidate | null>({
    message: "Result",
    choices: [
      ...candidates.map((candidate) => ({
        name: candidate.label,
        value: candidate,
      })),
      { name: "None of these — enter a source manually", value: null },
    ],
  });
}

/**
 * Opens candidate media in the default macOS viewer.
 */
async function previewCandidate(candidatePath: string): Promise<void> {
  await execFileAsync("open", [candidatePath]);
}

/**
 * Requires explicit approval after visual inspection.
 */
async function approveCandidate(
  _candidatePath: string,
  mediaType: CandidateMediaType,
): Promise<boolean> {
  return confirm({
    message: `Use this ${MEDIA_NOUNS[mediaType].toLowerCase()}?`,
    default: false,
  });
}

/**
 * Resizes and compresses an approved image into a small JPEG.
 */
async function processImage(
  candidatePath: string,
  outputPath: string,
): Promise<void> {
  await runFfmpeg([
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    candidatePath,
    "-vf",
    "scale='min(1200,iw)':-2:flags=lanczos",
    "-frames:v",
    "1",
    "-q:v",
    "3",
    "-map_metadata",
    "-1",
    outputPath,
  ]);
}

/**
 * Refuses a start past the end of the media, where ffmpeg would write an
 * empty file and still exit 0.
 */
async function assertStartInside(
  candidatePath: string,
  startSeconds: number,
): Promise<void> {
  const duration = await probeDuration(candidatePath);
  if (startSeconds >= duration) {
    throw new Error(
      `Start ${startSeconds}s is past the end of the candidate (${Math.floor(duration)}s).`,
    );
  }
}

/**
 * Cuts a short faded excerpt from approved audio at the author's offset.
 *
 * Mirrors the bitrate, fade and duration of scripts/audio-preview.js so the
 * committed file sits beside the excerpts already in the repo.
 */
async function processAudio(
  candidatePath: string,
  outputPath: string,
  startSeconds: number,
): Promise<void> {
  await assertStartInside(candidatePath, startSeconds);
  const fadeOutStart = Math.max(
    0,
    AUDIO_EXCERPT_SECONDS - AUDIO_FADE_SECONDS,
  );
  await runFfmpeg([
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    String(startSeconds),
    "-t",
    String(AUDIO_EXCERPT_SECONDS),
    "-i",
    candidatePath,
    "-af",
    `afade=t=in:d=${AUDIO_FADE_SECONDS},afade=t=out:st=${fadeOutStart}:d=${AUDIO_FADE_SECONDS}`,
    "-b:a",
    "96k",
    "-map_metadata",
    "-1",
    outputPath,
  ]);
}

/**
 * Cuts a short silent Preview clip from approved video at the author's offset.
 *
 * Same encoder settings as scripts/generate-previews.js, except the height
 * rounds to an even number (-2), which libx264 requires.
 */
async function processVideo(
  candidatePath: string,
  outputPath: string,
  startSeconds: number,
): Promise<void> {
  await assertStartInside(candidatePath, startSeconds);
  await runFfmpeg([
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    String(startSeconds),
    "-t",
    String(CLIP_SECONDS),
    "-i",
    candidatePath,
    "-vf",
    "scale=640:-2:flags=lanczos",
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "28",
    "-movflags",
    "+faststart",
    "-map_metadata",
    "-1",
    outputPath,
  ]);
}

/**
 * Writes one workflow status line.
 */
function logStatus(message: string): void {
  console.log(message);
}

/**
 * Checks local-only runtime requirements before prompting.
 */
async function checkRuntime(): Promise<void> {
  if (process.env.CI) {
    throw new Error("fav is a local-only tool and cannot run in CI.");
  }
  if (process.platform !== "darwin") {
    throw new Error("fav requires macOS for candidate preview via open.");
  }

  // yt-dlp is checked when a yt-dlp source runs: most slots never need it.
  try {
    await runFfmpeg(["-version"], { silent: true });
  } catch {
    throw new Error(
      "Missing system dependency: ffmpeg. Install it with `brew install ffmpeg`.",
    );
  }
}

/**
 * Parses the CLI command and runs one Favorite replacement or Game log
 * entry, then offers the other side of the Favorite↔Game log link.
 */
async function main(): Promise<void> {
  await checkRuntime();
  // Local-only source keys (IGDB); without a .env, keyed sources explain what is missing.
  try {
    process.loadEnvFile(path.join(PROJECT_ROOT, ".env"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  const [command, target, ...extraArgs] = process.argv.slice(2);
  const usage = `Usage: npm run fav -- set <${FAVORITE_SLOT_IDS.join("|")}> | games add`;
  if (!target || extraArgs.length > 0) {
    throw new Error(usage);
  }

  const ports: FavoriteWorkflowPorts = {
    promptText: promptRequiredText,
    chooseSource,
    selectOption,
    confirm: confirmOffer,
    openEditor,
    pickCandidate,
    acquireCandidate,
    previewCandidate,
    approveCandidate,
    processImage,
    processAudio,
    processVideo,
    log: logStatus,
  };
  if (command === "set") {
    const result = await runSetFavorite({ projectRoot: PROJECT_ROOT, slotId: target }, ports);
    if (target === "game") await offerGameLog(PROJECT_ROOT, result, ports);
  } else if (command === "games" && target === "add") {
    const result = await runAddGame({ projectRoot: PROJECT_ROOT }, ports);
    await offerPlaying(PROJECT_ROOT, result, ports);
  } else {
    throw new Error(usage);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`fav: ${message}`);
  process.exitCode = error instanceof Error && error.name === "AbortError" ? 130 : 1;
});
