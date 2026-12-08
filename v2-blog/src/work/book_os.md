---
title: "A bookshelf drawn in characters"
permalink: /work/book-os/
description: "The books I read, as the editions I read them in, turning in 3D and drawn entirely in ASCII by a shader I wrote. Without making the page slower."
case:
  index: "03"
  client: "Personal"
  year: "2026"
  role: "Design + code"
  scope: "three.js · GLSL · Web Components · Performance"
  numbers:
    - "Lighthouse 1.00"
    - "LCP 1.4 s"
    - "0 CLS"
    - "8 KB until it's on screen"
  live: "/books/a-seca/"
  fullPost: ""
tags:
    - three.js
    - GLSL
    - Web Components
    - Performance
---

<!--
DRAFT v0 (07/12/2026), written from the project doc portfolio-3d-ascii.md (M1 + M2)
and the PR description in .git/claude-pr/books-3d.md.
- Numbers: Lighthouse 12 on /books/a-seca/, with gzip as in LHCI (03/12/2026).
- Target: 3–4 min read. No marks of hers yet: everything here is mine, cut freely.
- Card on the home: "A bookshelf drawn in characters." (texto v1 no doc do Project).
-->

My bookshelf lives in a terminal. `/books` on this site is a small fake OS: you type `list`, you type a title, and the book opens. I wanted each book page to show the edition I actually read, turning in 3D, and I wanted it drawn in characters, like everything else in there.

I also didn't want the page to get slower for it. That turned out to be the real project.

## The edition I read

Every cover starts from the copy I held. A small CLI looks the book up by ISBN on Open Library and asks me one question: *is this your edition?* If it isn't, I take a photo. Nothing goes in without that yes.

Then a build step, with no network, turns the cover into everything the page needs: a texture of at most 512 px, a palette and the ASCII art. It's deterministic. Rebuild it and you get the same files, byte for byte, so a diff only ever means I changed something.

## Glyphs by shape, not brightness

Most ASCII art maps brightness to characters: dark is `@`, light is `.`. It works for photos and turns book covers into mush. Titles and edges disappear.

So each character cell here is a 3×3 grid of "ink", compared with the **measured shape** of every glyph in DejaVu Sans Mono. Curves become `( )`, diagonals `/ \`, solid areas `@ #`. Letters and digits are left out on purpose: in a cover, they read as text that isn't there. Even so, on my edition of *A História Secreta* you can still read "DONNA TARTT".

Colors come from the cover too: up to five that define it, and a wider palette for detail, all picked in OKLab so the merge between close colors looks right to the eye.

## The shader

The 3D book is three.js, but the ASCII is a shader I wrote:

1. The scene renders at 6× the character grid.
2. One pass **per character** measures the ink in its 3×3 cells and picks the glyph by shape, with the same masks, levels and palette as the build step.
3. The glyph is drawn from an atlas.

Because the build step and the shader share the same rules (one TypeScript file feeds both), the flat cover and the turning book match. The 3D isn't a different picture; it's the same one, moving.

## Making it fast

The first version worked and scored **0.80** on Lighthouse, with an LCP of **4.5 s**. It drew the flat cover with JavaScript after a fetch, and it loaded three.js too early.

What fixed it:

- **The flat cover is rendered on the server.** It's the LCP element, and it works without JavaScript.
- **three.js loads only when the book is on screen and the page is idle.** Until then, the page carries an 8 KB (gzipped) component.
- **No GPU, no 3D.** With reduced motion, no WebGL2, or a software rasterizer (where every frame would be CPU work), visitors keep the flat cover and three.js is never downloaded.
- **30 fps, shaders compiled asynchronously**, and losing the GPU context falls back to the flat cover.

| `/books/a-seca/` | before (no 3D) | first version | now |
|---|---|---|---|
| Performance | 0.99 | 0.80 | **1.00** |
| LCP | 1.6 s | 4.5 s | **1.4 s** |
| CLS | 0.011 | 0 | **0** |
| Accessibility | 0.94 | 0.95 | **0.95** |

That page now runs in Lighthouse CI, so it can't quietly get slower again.

## Accessible, not decorative

- The flat cover is a picture made of characters, not text. The glyphs are generated content, so screen readers don't spell out `@ @ # (`, and the frame carries the book's name as an image.
- It stops turning on hover, on focus, off screen and in background tabs. On touch, a tap pauses and resumes it. A visible pause button covers WCAG 2.2.2, and an explicit "play" wins over every automatic pause (a bug the tests caught).
- The CSP allows no inline `style=""`, so each page's colors go into a hashed `<style>` block instead.

## What's still open

The title on the spine isn't legible in 3D: at about eight characters wide, it becomes texture. The readable title lives in the HTML next to the book. Next up is the shelf itself, where each book stands on its spine and turns to show its cover on hover or focus, in CSS 3D, with no WebGL at all.

## Reflection

The flat cover isn't the fallback. It's the page. The 3D is an upgrade that has to earn its place: it only shows up when the device can afford it, the reader wants motion, and the page is already done loading.

<!-- [See it live →](/books/a-seca/) -->