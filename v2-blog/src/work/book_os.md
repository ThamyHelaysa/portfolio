---
title: "A bookshelf drawn in characters"
permalink: /work/book-os/
description: "My books, in the editions I read, turn in 3D as ASCII art drawn by a shader I wrote. The page also loads faster than it did before."
bookFigure:
  id: "037"
  title: "A Outra Volta do Parafuso"
  caption: "Figure 3.1. A Outra Volta do Parafuso, as the shader draws it. It pauses on hover."
case:
  index: "03"
  client: "Personal"
  year: "2026"
  role: "Design + code"
  scope:
    - three.js
    - GLSL
    - Web Components
    - Performance
  numbers:
    - "Lighthouse 1.00"
    - "LCP 1.4 s"
    - "0 CLS"
    - "8 KB until it's on screen"
  live: "/books/a-volta-do-parafuso/"
  fullPost: ""
---

My bookshelf lives in a terminal. On this site, `/books` is a small fake OS: you type `list`, then a title, and the book opens. I wanted each book page to show the edition I read, turning in 3D and drawn in characters like the rest of the terminal.

I also wanted the page to stay as fast as it was with SSR and that requirement turned out to be the real project.

## The editions

Every cover starts from the copy I held. A small CLI looks the book up by ISBN on Open Library and asks me: *is this your edition?* If it isn't, I take a photo. After choosing the cover, an offline build step then turns it into what the page needs: a texture of at most 512 px, a palette and the ASCII art. The build is deterministic, so rebuilding it gives byte-identical files. A diff only appears when I change something.

## Glyphs chosen by shape

Most ASCII art maps brightness to characters: dark is `@`, light is `.`. That works for photos and turns book covers into mush. Titles and edges disappear.

So each character cell here is a 3×3 grid of "ink". The code compares it with the **measured shape** of every glyph in DejaVu Sans Mono. Curves become `( )`, diagonals become `/ \` and solid areas become `@ #`. I left letters and digits out on purpose, because in a cover they read as text that isn't there. Even so, you can still read "DONNA TARTT" on my edition of *A História Secreta*.

Colors come from the cover too. The build picks up to five colors that define it, plus a wider palette for detail. It works in OKLab, where merging close colors matches what the eye sees.

## The shader

The 3D book runs on three.js, and I wrote the ASCII shader myself. It works in three steps:

1. The scene renders at 6× the character grid.
2. One pass **per character** measures the ink in its 3×3 cells and picks the glyph by shape. It uses the same masks, levels and palette as the build step.
3. The shader draws each glyph from an atlas.

The build step and the shader share the same rules, because one TypeScript file feeds both. As a result, the flat cover and the turning book match. The 3D book is the same picture, in motion.

## Making it fast

The first version worked and scored **0.80** on Lighthouse, with an LCP of **4.5 s**. It drew the flat cover with JavaScript after a fetch, and it loaded three.js too early.

Four changes fixed it:

- **The server renders the flat cover.** It's the LCP element, and it works without JavaScript.
- **three.js loads only when the book is on screen and the page is idle.** Until then, the page carries an 8 KB (gzipped) component.
- **Devices without a real GPU keep the flat cover.** So do visitors who prefer reduced motion or whose browser lacks WebGL2. A software rasterizer counts as no GPU, because every frame would be CPU work. In all these cases, the browser never downloads three.js.
- **The scene runs at 30 fps and compiles shaders asynchronously.** If the GPU context is lost, the page falls back to the flat cover.

| `/books/a-seca/` | before (no 3D) | first version | now |
|---|---|---|---|
| Performance | 0.99 | 0.80 | **1.00** |
| LCP | 1.6 s | 4.5 s | **1.4 s** |
| CLS | 0.011 | 0 | **0** |
| Accessibility | 0.94 | 0.95 | **0.95** |

That page now runs in Lighthouse CI, so CI catches it if the page gets slower.

## Accessibility

- The flat cover is a picture made of characters. Its glyphs are CSS-generated content, so screen readers skip them. The frame is an image named after the book.
- The book stops turning on hover, on focus, off screen and in background tabs. On touch, a tap pauses and resumes it.
- A visible pause button covers WCAG 2.2.2. An explicit "play" now overrides every automatic pause. The tests caught a bug where it didn't.
- The CSP blocks inline `style=""`, so each page puts its colors in a hashed `<style>` block.

## What's still open

The spine title is too narrow to read in 3D (and kinda ugly). At about eight characters wide, it turns into texture. The readable title lives in the HTML next to the book.

Next comes the shelf. Each book will stand on its spine and turn to show its cover on hover or focus. The shelf will use CSS 3D only.

<!-- [See it live →](/books/a-seca/) -->
