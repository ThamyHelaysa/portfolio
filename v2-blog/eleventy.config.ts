import fs from 'node:fs';
import path from 'node:path';
import esbuild from "esbuild";
import { createHash } from 'node:crypto';

import MarkdownIt from "markdown-it";
import markdownItAnchor from "markdown-it-anchor";
import Image, { ImageMetadata, ImageEntry } from "@11ty/eleventy-img";

import cssnano from 'cssnano';
import autoprefixer from 'autoprefixer';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';
import collections from './src/_config/collections.js';
import shortcodes from "./src/_config/shortcodes.js";
import filters from './src/_config/filters.js';
import { headingSlug } from './src/_config/headingSlug.js';
import { classifyTsInput, cssTargets } from './src/_config/buildConventions.js';
import tocPlugin from './src/_config/toc/index.js';
// Exemplar of a plugin that is not published to npm, but is used in this project.
// It is located in the `lib` folder and is imported directly from there.
// import typetron from "<path>/eleventy-plugin-typetron/lib/index.js";
import { bookPagesFor, bookSpread } from './src/_config/bookPages.js';
import { flowerHtml } from './src/_config/menuFlower.js';

export default function (eleventyConfig: any) {
  // eleventyConfig.addPlugin(typetron);

  // Plugin defaults match site policy; it also publishes `tocConfig`
  // global data for templates rendering their own TOC.
  eleventyConfig.addPlugin(tocPlugin);

  // Watch CSS files
  eleventyConfig.addWatchTarget("./src/assets/styles/**/*.css");

  const processor = postcss([
    tailwindcss(),
    autoprefixer(),
    cssnano({ preset: 'default' }),
  ]);

  eleventyConfig.addExtension("ts", {
    outputFileExtension: "js", // Output as .js
    compile: async (_: any, inputPath: string) => {
      // Convention: src/components/ and src/_helpers/ compile to browser JS,
      // known non-browser TS is ignored, anything else throws (no silent skip).
      if (classifyTsInput(inputPath) === "ignore") return;

      return async (_: any) => {
        // Compile using esbuild
        const result = await esbuild.build({
          entryPoints: [inputPath],
          write: false,
          bundle: true,     // Bundle dependencies
          format: "esm",
          minify: true,     // Minify for performance
          target: "es2020", // Modern JS target
          packages: "bundle"
        });

        // Return the compiled code
        return result.outputFiles[0].text;
      };
    },
  });

  eleventyConfig.addTemplateFormats("ts");

  const mdLib = MarkdownIt({ html: true })
    .use(markdownItAnchor, {
      slugify: headingSlug,
      permalink: markdownItAnchor.permalink.linkInsideHeader({
        symbol: "#",
        placement: "after",
        class: "header-anchor",
        ariaHidden: false, // Keep visible for screen readers
        // @ts-ignore
        assistiveText: (title) => `Direct link to “${title}”`,
        visuallyHiddenClass: "visually-hidden",
      }),
    });

  eleventyConfig.setLibrary("md", mdLib);

  eleventyConfig.addFilter("cspHash", (rawString: string) => {
    const hash = createHash("sha256").update(rawString).digest("base64");
    return `'sha256-${hash}'`;
  });

  // Compile tailwind
  eleventyConfig.on('eleventy.before', async () => {
    // Convention: every src/assets/styles/*.css (minus @import-only partials)
    // compiles to dist/assets/css/<basename> — see src/_config/buildConventions.ts.
    const styleDir = './src/assets/styles';
    const styleFiles = fs.readdirSync(path.resolve(styleDir));
    const targets = cssTargets(styleDir, './dist/assets/css', styleFiles);

    for (const target of targets) {
      const inputPath = path.resolve(target.input);
      const outputPath = path.resolve(target.output);

      // Ensure input exists to avoid crashing
      if (!fs.existsSync(inputPath)) {
        console.warn(`⚠️ CSS Input not found: ${inputPath}`);
        continue;
      }

      const cssContent = fs.readFileSync(inputPath, 'utf8');
      const outputDir = path.dirname(outputPath);

      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      // Process with Tailwind
      const result = await processor.process(cssContent, {
        from: inputPath,
        to: outputPath,
      });

      fs.writeFileSync(outputPath, result.css);
      console.log(`[Tailwind] Compiled: ${target.input} -> ${target.output}`);
    }
  });


  eleventyConfig.addCollection("work", collections.work);
  // Each case split into book pages at its `<!-- page -->` markers, rendered with the site's markdown.
  eleventyConfig.addCollection("workPages", (collectionApi: Parameters<typeof collections.work>[0]) =>
    bookPagesFor(collections.work(collectionApi), (markdown: string) => mdLib.render(markdown)),
  );
  eleventyConfig.addCollection("games", collections.games);
  eleventyConfig.addCollection("pages", collections.pages);
  eleventyConfig.addCollection("published", collections.published);
  eleventyConfig.addCollection("notesPublished", collections.notesPublished);

  // Filters
  eleventyConfig.addFilter("gameLogByMood", filters.gameLogByMood);
  eleventyConfig.addFilter("formatYear", filters.formatYear);
  eleventyConfig.addFilter("formatDatefull", filters.formatDateFull);
  eleventyConfig.addFilter("formatDateShort", filters.formatDateShort);
  eleventyConfig.addFilter("readingTime", filters.readingTime);
  eleventyConfig.addFilter("meterBar", filters.meterBar);
  eleventyConfig.addFilter("readingTimeMeter", filters.readingTimeMeter);
  eleventyConfig.addFilter("readingTimeCells", filters.readingTimeCells);
  eleventyConfig.addFilter("editions", filters.editions);
  eleventyConfig.addFilter("bookSpread", bookSpread);
  eleventyConfig.addFilter("flowerHtml", flowerHtml);

  // Shortcodes
  eleventyConfig.addPairedShortcode("sectionBlock", shortcodes.sectionBlock);
  eleventyConfig.addPairedShortcode("blogSectionBlock", shortcodes.blogSectionBlock);
  eleventyConfig.addPairedShortcode("videoContainer", shortcodes.videoContainer);
  // eleventyConfig.addPairedShortcode("imageContainer", shortcodes.imageContainer);

  eleventyConfig.addAsyncShortcode("imageContainer", async function (
    content: string,
    desktopSrc: string,
    mobileSrc: string | null | undefined,
    alt: string
  ) {

    const srcDir = "./src/assets/images/";
    const desktopPath = path.join(srcDir, desktopSrc);

    const commonOptions = {
      urlPath: "/assets/images/",
      outputDir: "./dist/assets/images/",
      formats: ["webp", "jpeg"],
    };

    // Generate Desktop Metadata
    const desktopStats = await Image(desktopPath, {
      ...commonOptions,
      widths: [800, "auto"], // Desktop width + original
    }) as ImageMetadata; // <--- Force TS to use our Interface

    // Generate Mobile Metadata (Square Crop)
    let mobileStats: ImageMetadata;

    if (mobileSrc) {
      // Manual file provided
      mobileStats = await Image(path.join(srcDir, mobileSrc), {
        ...commonOptions,
        widths: [425],
      }) as ImageMetadata;
    } else {
      // Auto-crop center using Sharp
      mobileStats = await Image(desktopPath, {
        ...commonOptions,
        widths: [425],
        sharpOptions: {
          animated: true,
          resize: {
            width: 425,
            height: 425,
            fit: "cover",
            position: "center",
          },
        },
      }) as ImageMetadata;
    }

    // Prepare HTML Parts
    const jpegEntries = desktopStats["jpeg"];

    if (!jpegEntries || jpegEntries.length === 0) {
      throw new Error(`No JPEG generated for ${desktopSrc}`);
    }
    const fallbackSrc = jpegEntries[jpegEntries.length - 1];
    let sourceHTML = "";

    // A. Mobile Sources (Square, max-width 425px)
    for (const [format, entries] of Object.entries(mobileStats)) {
      if (!entries || entries.length === 0) continue;
      const entry = entries[0];

      sourceHTML += `<source 
        media="(max-width: 425px)" 
        srcset="${entry.srcset}" 
        type="${entry.sourceType}"
        width="${entry.width}" 
        height="${entry.height}">`; // <--- Prevents CLS on mobile
    }

    // B. Desktop Sources (Landscape, min-width 426px)
    for (const [format, entries] of Object.entries(desktopStats)) {
      if (!entries || entries.length === 0) continue;
      const entry = entries[0];

      // Only use WebP for source (JPEG is fallback)
      if (entry.format === 'webp') {
        const srcset = entries.map(e => e.srcset).join(", ");
        sourceHTML += `<source 
                media="(min-width: 426px)" 
                srcset="${srcset}" 
                type="${entry.sourceType}"
                sizes="100vw">`;
      }
    }

    // 4. Return HTML
    return `
    <figure class="image-wrapper">
      <picture>
        ${sourceHTML}
        <img 
            src="${fallbackSrc.url}" 
            width="${fallbackSrc.width}" 
            height="${fallbackSrc.height}" 
            alt="${alt}"
            loading="lazy"
            decoding="async">
      </picture>
      <figcaption>${content}</figcaption>
    </figure>
    `;
  });

  // Passthrough
  eleventyConfig.addPassthroughCopy({ "src/assets/images": "assets/images" });
  eleventyConfig.addPassthroughCopy("src/assets/fonts");
  // Licensed webfonts live untracked in ./fonts (EULA: never in the public repo);
  // builds without them fall back to the generic font stacks.
  const hasLicensedFonts = fs.existsSync("./fonts");
  // Lets the head skip font preloads that would 404 when the files are absent.
  eleventyConfig.addGlobalData("hasLicensedFonts", hasLicensedFonts);
  if (hasLicensedFonts) {
    eleventyConfig.addPassthroughCopy({ "fonts/*.{woff,woff2}": "assets/fonts/licensed" });
  } else {
    console.warn("⚠️ ./fonts not found: licensed webfonts skipped, site will use fallback fonts.");
  }
  eleventyConfig.addPassthroughCopy({
    "src/assets/videos": "assets/videos"
  });

  eleventyConfig.addPassthroughCopy({
    "src/assets/audio": "assets/audio"
  });

  eleventyConfig.addPassthroughCopy({
    "src/assets/asciiart": "assets/asciiart"
  });

  eleventyConfig.addPassthroughCopy({
    "src/assets/favorites": "assets/favorites"
  });

  // Game log media, one folder per entry, written by `npm run fav -- games add`.
  eleventyConfig.addPassthroughCopy({
    "src/assets/games": "assets/games"
  });

  // Generated by `npm run covers` (see scripts/README.md): textures + art.json per book.
  eleventyConfig.addPassthroughCopy({
    "src/assets/books": "assets/books"
  });

  eleventyConfig.addPassthroughCopy({ "src/_headers": "_headers" });

  return {
    dir: {
      input: 'src',
      output: 'dist',
      includes: '_includes',
      layouts: '_layouts'
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
}
