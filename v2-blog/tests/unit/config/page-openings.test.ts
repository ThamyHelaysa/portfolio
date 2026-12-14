import { execFileSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { expect, it } from "vitest";

/** Built HTML cannot identify the template that emitted a class. Check that at the source. */
it("declares the title-page class in one shared macro", () => {
  const declarations = globSync("src/**/*.{njk,md,html}")
    .flatMap((file) => Array.from(
      readFileSync(file, "utf8").matchAll(/\bclass\s*=\s*["'](?:[^"'<>]*\s)?title-page(?=[\s{"'])/g),
      () => file,
    ));

  expect(declarations).toEqual(["src/_includes/macros/title-page.njk"]);
});

/** Check the source as output alone cannot tell where a heading was authored. */
it("keeps part titles in their partial and h1 markup out of page templates", () => {
  const declarations = globSync("src/**/*.{njk,md,html}")
    .flatMap((file) => Array.from(
      readFileSync(file, "utf8").matchAll(/\bclass\s*=\s*["'](?:[^"'<>]*\s)?part-title(?=[\s{"'])/g),
      () => file,
    ));

  expect(declarations).toEqual(["src/_includes/partials/part-title.njk"]);

  for (const entry of globSync("src/pages/**/*", { withFileTypes: true })) {
    if (entry.isFile()) {
      const file = join(entry.parentPath, entry.name);
      expect(readFileSync(file, "utf8"), file).not.toMatch(/<h1\b/i);
    }
  }
});

/** Read fresh Eleventy output so stale files in the development build cannot mask a regression. */
it("renders one shared header on each part, post and case opening", () => {
  const buildDir = mkdtempSync(join(tmpdir(), "title-page-test-"));

  try {
    for (const entry of ["src", "node_modules", "eleventy.config.ts"]) {
      symlinkSync(resolve(entry), join(buildDir, entry));
    }

    execFileSync(process.execPath, [
      "--import", "tsx", "--no-warnings", "node_modules/@11ty/eleventy/cmd.cjs",
      "--config=eleventy.config.ts", "--formats=njk,md", "--to=fs:templates", "--quiet",
    ], { cwd: buildDir, stdio: "pipe", timeout: 120_000 });

    const cwd = join(buildDir, "dist");
    const posts = globSync("blog/*/*/index.html", { cwd });
    const caseOpenings = globSync("work/*/index.html", { cwd });
    const titlePages = new Set([...posts, ...caseOpenings]);
    const partTitles = new Set([
      "about/index.html",
      "blog/index.html",
      "copyrighty/index.html",
      "games-that-i-may-or-may-not-play/index.html",
      "notes/index.html",
      "work/index.html",
    ]);
    const files = globSync("**/*.html", { cwd });
    expect(posts.length).toBeGreaterThan(0);
    expect(caseOpenings.length).toBeGreaterThan(0);
    expect(files).toEqual(expect.arrayContaining([...partTitles]));

    for (const file of files) {
      const page = parse(readFileSync(join(cwd, file), "utf8"));
      expect(page.querySelectorAll(".title-page").map((element) => element.tagName), file)
        .toEqual(titlePages.has(file) ? ["HEADER"] : []);
      expect(page.querySelectorAll(".part-title").map((element) => element.tagName), file)
        .toEqual(partTitles.has(file) ? ["HEADER"] : []);
    }
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
}, 125_000);
