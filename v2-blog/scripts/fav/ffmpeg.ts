import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface RunToolOptions {
  /** Skips diagnostics when the caller reports the failure in its own words. */
  silent?: boolean;
}

/**
 * Runs a local media tool (ffmpeg, ffprobe, yt-dlp) and returns its stdout,
 * printing its diagnostic output before propagating a failure. A tool that is
 * not installed fails with the install step instead, so a dependency only a
 * few sources use (yt-dlp) is required only when one of them runs.
 */
export async function runTool(
  command: string,
  args: string[],
  options: RunToolOptions = {},
): Promise<string> {
  try {
    const { stdout } = await execFileAsync(command, args);
    return stdout;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      // ffprobe ships inside the ffmpeg formula.
      const formula = command === "ffprobe" ? "ffmpeg" : command;
      throw new Error(
        `Missing system dependency: ${command}. Install it with \`brew install ${formula}\`.`,
        { cause: error },
      );
    }
    if (!options.silent) {
      const failure = error as Error & { stderr?: string };
      console.error(`${command} error:`, failure.stderr || failure);
    }
    throw error;
  }
}

/** Runs ffmpeg and prints its diagnostic output before propagating a failure. */
export async function runFfmpeg(
  args: string[],
  options: RunToolOptions = {},
): Promise<void> {
  await runTool("ffmpeg", args, options);
}

/** Reads a media file's length in seconds; NaN when ffprobe cannot tell. */
export async function probeDuration(mediaPath: string): Promise<number> {
  const stdout = await runTool("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    mediaPath,
  ]);
  return Number.parseFloat(stdout);
}
