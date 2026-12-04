/**
 * Reads the terminal's books (src/books/*.md frontmatter) — the same set
 * `collections.books` feeds into /books — and checks their ISBNs.
 */
import matter from "@11ty/gray-matter";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { normalizeIsbn } from "../fav/sources.ts";

export interface BookRecord {
  id: string;
  title: string;
  author: string;
  /** Normalized ISBN-10/13, or null when missing/malformed. */
  isbn: string | null;
  file: string;
}

export async function readBooks(projectRoot: string): Promise<BookRecord[]> {
  const dir = path.join(projectRoot, "src", "books");
  const files = (await readdir(dir)).filter((name) => name.endsWith(".md")).sort();
  const books: BookRecord[] = [];
  for (const name of files) {
    const { data } = matter(await readFile(path.join(dir, name), "utf8"));
    if (data.id === undefined) continue;
    books.push({
      id: String(data.id),
      title: String(data.title ?? ""),
      author: String(data.author ?? ""),
      isbn: data.isbn ? normalizeIsbn(String(data.isbn)) : null,
      file: path.join("src", "books", name),
    });
  }
  return books;
}

export interface IsbnProblem {
  kind: "missing" | "duplicate";
  ids: string[];
  isbn?: string;
}

/** Two different books can't share an edition: a shared ISBN means one is wrong. */
export function findIsbnProblems(books: readonly BookRecord[]): IsbnProblem[] {
  const problems: IsbnProblem[] = [];
  const byIsbn = new Map<string, string[]>();
  for (const book of books) {
    if (!book.isbn) {
      problems.push({ kind: "missing", ids: [book.id] });
      continue;
    }
    byIsbn.set(book.isbn, [...(byIsbn.get(book.isbn) ?? []), book.id]);
  }
  for (const [isbn, ids] of byIsbn) {
    if (ids.length > 1) problems.push({ kind: "duplicate", ids, isbn });
  }
  return problems;
}
