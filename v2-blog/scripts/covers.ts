/**
 * Book cover → 3D/ASCII art pipeline for /books.
 *
 *   npm run covers -- status            which books have an approved cover; ISBN problems
 *   npm run covers -- set <id>          fetch by ISBN (or photo/URL), approve by eye, build   [macOS]
 *   npm run covers -- build [id...]     rebuild art from approved originals (no network)
 *
 * See scripts/README.md → "covers".
 */
import { confirm, input, select } from "@inquirer/prompts";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp";
import { type BookRecord, findIsbnProblems, readBooks } from "./covers/books.ts";
import { type BookArt, buildBookArt, originalPath } from "./covers/build.ts";
import { renderPreview } from "./covers/preview.ts";
import { acquireCandidate } from "./fav/acquisition.ts";
import { openLibraryIsbnCover } from "./fav/sources.ts";

const execFileAsync = promisify(execFile);
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Local-only (media-src/ is gitignored); provenance is also copied into each art.json. */
const SOURCES_FILE = path.join(PROJECT_ROOT, "media-src", "covers", "sources.json");
/** Originals are normalized to this height; plenty for a 512px texture. */
const ORIGINAL_MAX_HEIGHT = 1600;

interface SourceEntry {
  from: "isbn" | "url" | "photo";
  origin: string;
  approvedAt: string;
}
type SourcesManifest = Record<string, SourceEntry>;

async function readSources(): Promise<SourcesManifest> {
  if (!existsSync(SOURCES_FILE)) return {};
  return JSON.parse(await readFile(SOURCES_FILE, "utf8")) as SourcesManifest;
}

async function writeSources(sources: SourcesManifest): Promise<void> {
  const sorted = Object.fromEntries(Object.entries(sources).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(SOURCES_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
}

async function openOnMac(target: string): Promise<void> {
  if (process.platform === "darwin") await execFileAsync("open", [target]);
}

function findBook(books: BookRecord[], id: string): BookRecord {
  const book = books.find((b) => b.id === id || b.id === id.padStart(3, "0"));
  if (!book) throw new Error(`No book with id "${id}" in src/books. Try: npm run covers -- status`);
  return book;
}

async function writePreview(arts: BookArt[]): Promise<string> {
  const file = path.join(tmpdir(), "v2-blog-covers-preview.html");
  await writeFile(
    file,
    renderPreview(arts.map((art) => ({ art, originalPath: originalPath(PROJECT_ROOT, art.id) }))),
  );
  return file;
}

// --- commands ----------------------------------------------------------------

async function status(): Promise<void> {
  const books = await readBooks(PROJECT_ROOT);
  const sources = await readSources();
  for (const book of books) {
    const src = sources[book.id];
    const state = src && existsSync(originalPath(PROJECT_ROOT, book.id)) ? `✓ ${src.from}` : "· pending";
    console.log(`${state.padEnd(10)} [${book.id}] ${book.title} — ${book.author} (isbn ${book.isbn ?? "—"})`);
  }
  for (const problem of findIsbnProblems(books)) {
    console.warn(
      problem.kind === "duplicate"
        ? `⚠ ISBN ${problem.isbn} is shared by ${problem.ids.join(", ")} — at least one is wrong.`
        : `⚠ [${problem.ids[0]}] has no valid ISBN — use a photo.`,
    );
  }
}

async function set(id: string): Promise<void> {
  if (process.env.CI) throw new Error("covers set is local-only.");
  if (process.platform !== "darwin") throw new Error("covers set needs macOS (`open`) to preview candidates.");

  const books = await readBooks(PROJECT_ROOT);
  const book = findBook(books, id);
  const duplicate = findIsbnProblems(books).find((p) => p.kind === "duplicate" && p.ids.includes(book.id));
  console.log(`[${book.id}] ${book.title} — ${book.author} · isbn ${book.isbn ?? "—"}`);
  if (duplicate) console.warn(`⚠ This ISBN is also used by ${duplicate.ids.filter((x) => x !== book.id).join(", ")}: check the frontmatter.`);

  const temp = await mkdtemp(path.join(tmpdir(), "covers-"));
  try {
    for (;;) {
      const choice = await select({
        message: "Cover source",
        choices: [
          ...(book.isbn ? [{ name: `Open Library (ISBN ${book.isbn})`, value: "isbn" as const }] : []),
          { name: "My photo (local path) or an image URL", value: "manual" as const },
          { name: "Cancel", value: "cancel" as const },
        ],
      });
      if (choice === "cancel") return;

      let origin: string;
      let from: SourceEntry["from"];
      if (choice === "isbn" && book.isbn) {
        // default=false → 404 instead of a blank placeholder when there's no cover
        origin = `${openLibraryIsbnCover(book.isbn)}?default=false`;
        from = "isbn";
      } else {
        origin = (await input({ message: "Path or URL", validate: (v) => (v.trim() ? true : "Required") })).trim();
        from = /^https?:\/\//i.test(origin) ? "url" : "photo";
      }

      let candidate: string;
      try {
        candidate = await acquireCandidate(origin, temp, { name: `cover-${book.id}` });
      } catch (error) {
        console.warn(`✗ ${(error as Error).message} — try a photo.`);
        continue;
      }

      await openOnMac(candidate);
      const isMine = await confirm({ message: "Is this exactly YOUR edition?", default: false });
      if (!isMine) {
        console.log("Not your edition → take a photo of the cover and pick the second option.");
        continue;
      }

      await mkdir(path.dirname(originalPath(PROJECT_ROOT, book.id)), { recursive: true });
      await sharp(candidate)
        .rotate()
        .resize({ height: ORIGINAL_MAX_HEIGHT, withoutEnlargement: true })
        .jpeg({ quality: 90, mozjpeg: true })
        .toFile(originalPath(PROJECT_ROOT, book.id));

      const sources = await readSources();
      sources[book.id] = { from, origin: from === "photo" ? path.basename(origin) : origin, approvedAt: new Date().toISOString() };
      await writeSources(sources);

      const art = await buildBookArt(PROJECT_ROOT, book, sources[book.id]);
      const preview = await writePreview([art]);
      console.log(`✓ [${book.id}] art written to src/assets/books/${book.id}/ · preview: ${preview}`);
      await openOnMac(preview);
      return;
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function build(ids: string[]): Promise<void> {
  const books = await readBooks(PROJECT_ROOT);
  const sources = await readSources();
  const targets = ids.length > 0
    ? ids.map((id) => findBook(books, id))
    : books.filter((b) => existsSync(originalPath(PROJECT_ROOT, b.id)));

  const arts: BookArt[] = [];
  for (const book of targets) {
    if (!existsSync(originalPath(PROJECT_ROOT, book.id))) {
      console.warn(`· [${book.id}] no approved original yet — run: npm run covers -- set ${book.id}`);
      continue;
    }
    const art = await buildBookArt(PROJECT_ROOT, book, sources[book.id] ?? null);
    arts.push(art);
    const fallback = art.spine.inkIsFallback ? " (spine ink: neutral fallback)" : "";
    console.log(`✓ [${book.id}] ${art.palette.length} colors · cover ${art.cover.cols}×${art.cover.rows}${fallback}`);
  }
  if (arts.length > 0) {
    const preview = await writePreview(arts);
    console.log(`preview: ${preview}`);
    await openOnMac(preview);
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "status" && args.length === 0) return status();
  if (command === "set" && args.length === 1) return set(args[0]);
  if (command === "build") return build(args);
  throw new Error("Usage: npm run covers -- status | set <id> | build [id...]");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`covers: ${message}`);
  process.exitCode = error instanceof Error && error.name === "ExitPromptError" ? 130 : 1;
});
