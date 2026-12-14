import { execFileSync } from "node:child_process";
import { cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

/** Read a fresh Eleventy build so stale pages cannot mask a layout or pagination regression. */
it("renders the shared openings and paginated listings", () => {
  const buildDir = mkdtempSync(join(tmpdir(), "title-page-test-"));

  try {
    for (const entry of ["node_modules", "eleventy.config.ts"]) {
      symlinkSync(resolve(entry), join(buildDir, entry));
    }
    mkdirSync(join(buildDir, "src"));
    for (const entry of globSync("src/*", { exclude: ["src/posts"] })) {
      symlinkSync(resolve(entry), join(buildDir, entry));
    }
    cpSync("src/posts", join(buildDir, "src/posts"), { recursive: true });
    // Ensure pagination has a continuation even when there are fewer than ten published posts.
    for (let day = 1; day <= 11; day++) {
      const dir = join(buildDir, "src/posts", `listing-fixture-${day}`);
      mkdirSync(dir);
      writeFileSync(join(dir, "index.md"), `---\ntitle: Listing fixture ${day}\ndescription: Fixture description.\ndate: 2000-02-${String(day).padStart(2, "0")}\n---\nFixture text.`);
    }

    execFileSync(process.execPath, [
      "--import", "tsx", "--no-warnings", "node_modules/@11ty/eleventy/cmd.cjs",
      "--config=eleventy.config.ts", "--formats=njk,md", "--to=fs:templates", "--quiet",
    ], { cwd: buildDir, stdio: "pipe", timeout: 120_000 });

    const cwd = join(buildDir, "dist");
    /** Parse one page from this build. */
    const readPage = (file: string) => parse(readFileSync(join(cwd, file), "utf8"));
    const posts = globSync("blog/[0-9][0-9][0-9][0-9]/*/index.html", { cwd });
    const blogPages = globSync("blog/page/*/index.html", { cwd });
    const caseOpenings = globSync("work/*/index.html", { cwd });
    const titlePages = new Set([...posts, ...caseOpenings]);
    const partTitles = new Set([
      "about/index.html",
      "blog/index.html",
      "copyrighty/index.html",
      "games-that-i-may-or-may-not-play/index.html",
      "notes/index.html",
      "work/index.html",
      ...blogPages,
    ]);
    const files = globSync("**/*.html", { cwd });
    expect(posts.length).toBeGreaterThan(0);
    expect(caseOpenings.length).toBeGreaterThan(0);
    expect(files).toEqual(expect.arrayContaining([...partTitles]));

    for (const file of files) {
      const page = readPage(file);
      expect(page.querySelectorAll(".title-page").map((element) => element.tagName), file)
        .toEqual(titlePages.has(file) ? ["HEADER"] : []);
      expect(page.querySelectorAll(".part-title").map((element) => element.tagName), file)
        .toEqual(partTitles.has(file) ? ["HEADER"] : []);
    }

    /** Compare matched markup without whitespace between elements. */
    const markup = (page: ReturnType<typeof readPage>, selector: string) =>
      page.querySelectorAll(selector).map((item) => item.outerHTML);
    const home = readPage("index.html");
    const blog = readPage("blog/index.html");
    const pageTwo = readPage("blog/page/2/index.html");
    expect(markup(readPage("work/index.html"), "main ol > li")).toEqual(markup(home, "ol[aria-labelledby=contents-work] > li"));
    const latestWriting = markup(home, "ol[aria-labelledby=contents-writing] .item-title");
    expect(markup(blog, "main ol .item-title").slice(0, latestWriting.length)).toEqual(latestWriting);
    expect(markup(blog, "main ol > li")).toHaveLength(10);
    const fixtureDescriptions = [blog, ...blogPages.map(readPage)].flatMap(
      /** Find the excerpt belonging to each fixture's link on the listing. */
      (page) => page.querySelectorAll('main ol a[href^="/blog/2000/listing-fixture-"]')
        .map((link) => link.closest("li")?.querySelector("p")?.text),
    );
    expect(fixtureDescriptions).toEqual(Array(11).fill("Fixture description."));
    expect(blog.querySelector('main a[rel="next"]')?.getAttribute("href")).toBe("/blog/page/2/");
    expect(pageTwo.querySelector('main a[rel="prev"]')?.getAttribute("href")).toBe("/blog/");
    const pageOneLinks = blog.querySelectorAll("main ol a").map((link) => link.getAttribute("href"));
    const pageTwoLinks = pageTwo.querySelectorAll("main ol a").map((link) => link.getAttribute("href"));
    expect(pageTwoLinks.length).toBeGreaterThan(0);
    expect(pageTwoLinks.filter((href) => pageOneLinks.includes(href))).toEqual([]);
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
}, 125_000);
