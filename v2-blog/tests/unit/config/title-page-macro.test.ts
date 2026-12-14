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

/** Read fresh Eleventy output so stale files in the development build cannot mask a regression. */
it("renders one title-page header on each post and case opening", () => {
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
    const openings = new Set([...posts, ...caseOpenings]);
    expect(posts.length).toBeGreaterThan(0);
    expect(caseOpenings.length).toBeGreaterThan(0);

    for (const file of globSync("**/*.html", { cwd })) {
      const page = parse(readFileSync(join(cwd, file), "utf8"));
      const titlePages = page.querySelectorAll(".title-page");
      expect(titlePages.map((element) => element.tagName), file)
        .toEqual(openings.has(file) ? ["HEADER"] : []);
    }
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
}, 125_000);
