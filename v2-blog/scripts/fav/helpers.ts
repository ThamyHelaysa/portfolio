import { randomUUID } from "node:crypto";
import { renameSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";

export type FavoritePreviewType = "audio" | "image" | "video";

export interface FavoriteOccupant {
  title: string;
  details: string;
  previewUrl: string;
  previewType: FavoritePreviewType;
  coverUrl?: string;
}

export interface FavoriteRecord {
  id: string;
  kind: string;
  category: string;
  title: string;
  details: string;
  previewUrl: string;
  previewType: string;
  coverUrl?: string;
}

interface PersonalData {
  favorites: FavoriteRecord[];
  [key: string]: unknown;
}

/** Preview types the set workflow knows how to acquire and commit. */
const SUPPORTED_PREVIEW_TYPES = new Set<string>(["audio", "image", "video"]);
export const FAVORITE_SLOT_IDS = ["album", "books", "game", "learning"];

/**
 * Parses a start offset in plain seconds or clock notation, like
 * scripts/audio-preview.js: "115", "71.5", "1:55", "1:02:03.5". NaN otherwise.
 */
export function parseTime(value: string): number {
  const time = value.trim();
  if (!/^\d+(?::[0-5]?\d){0,2}(?:\.\d+)?$/.test(time)) return NaN;
  return time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

export interface FavoriteSlot {
  data: PersonalData;
  favorite: FavoriteRecord;
  originalContents: string;
}

/**
 * Reads and validates one fixed Favorite slot before media work starts.
 */
export async function readFavoriteSlot(
  dataPath: string,
  slotId: string,
): Promise<FavoriteSlot> {
  const originalContents = await readFile(dataPath, "utf8");
  const data = JSON.parse(originalContents) as PersonalData;
  if (!Array.isArray(data.favorites)) {
    throw new Error(`Favorite data has no favorites array: ${dataPath}`);
  }

  const favorite = data.favorites.find(({ id }) => id === slotId);
  if (!favorite || !FAVORITE_SLOT_IDS.includes(slotId)) {
    throw new Error(`Unknown Favorite slot: ${slotId}`);
  }
  if (!SUPPORTED_PREVIEW_TYPES.has(favorite.previewType)) {
    throw new Error(
      `Favorite slot "${slotId}" holds an unsupported preview type: ${favorite.previewType}.`,
    );
  }

  return { data, favorite, originalContents };
}

/**
 * Atomically replaces a validated occupant while preserving slot identity and display copy.
 */
export async function replaceFavoriteOccupant(
  dataPath: string,
  slot: FavoriteSlot,
  occupant: FavoriteOccupant,
  signal?: AbortSignal,
): Promise<void> {
  const currentOccupant = slot.favorite;
  const nextFavorite: FavoriteRecord = { ...currentOccupant, ...occupant };
  if (occupant.coverUrl === undefined) {
    delete nextFavorite.coverUrl;
  }
  const nextData = {
    ...slot.data,
    favorites: slot.data.favorites.map((favorite) =>
      favorite === currentOccupant ? nextFavorite : favorite,
    ),
  };

  await replaceFileIfUnchanged(
    dataPath,
    `${JSON.stringify(nextData, null, 2)}\n`,
    slot.originalContents,
    "Favorite data changed during selection; run fav again.",
    signal,
  );
}

/**
 * Reads a text file, or null when it does not exist.
 */
export async function readOptionalFile(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Atomically writes a file the CLI read earlier, refusing when someone edited
 * it meanwhile. `original` null means the file must still not exist.
 */
export async function replaceFileIfUnchanged(
  filePath: string,
  contents: string,
  original: string | null,
  changedMessage: string,
  signal?: AbortSignal,
): Promise<void> {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, contents, { signal });
    // The CLI lock coordinates fav writers. Check separately for hand edits.
    if ((await readOptionalFile(filePath)) !== original) {
      throw new Error(changedMessage);
    }
    signal?.throwIfAborted();
    // Keep the abort check and commit in one turn so SIGINT cannot race the rename.
    renameSync(temporaryPath, filePath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}
