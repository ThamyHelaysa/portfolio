# scripts/

The audio and video preview generators need `ffmpeg` on PATH. Install
[`yt-dlp`](https://github.com/yt-dlp/yt-dlp) (`brew install yt-dlp`) for
`audio-preview.js` and the yt-dlp source in `fav.ts`.

## og.ts — regenerate the default link preview

Run `npm run og` with Playwright Chromium installed (`npx playwright install chromium`)
and the licensed `fonts/dreamer-culture-regular.woff2` available locally. Commit the
resulting `src/assets/og/default.png`. Production builds copy the PNG as an asset.

## fav.ts — replace a Favorite occupant

Interactive local-only CLI for replacing the occupant of one fixed Favorite slot:

```bash
npm run fav -- set game
```

Valid slot ids: `album`, `books`, `game`, `learning`. Album, book and game
slots can search iTunes / OpenLibrary / IGDB; every slot also takes a manual URL
or local path. IGDB needs a Twitch app's keys in `.env` (names in
`.env.example`); the build and CI never read them.

Album and game slots also offer yt-dlp: paste a URL (skips the search) or
search YouTube (`ytsearch5:`, listed by title, channel and duration). For an
album it yields the Audio excerpt (the cover is asked for separately); for a
game it yields a ~3s silent Preview clip and switches the slot to
`previewType: video`. The source you pick decides the slot's Preview type, so
IGDB switches a game back to box art. After approving audio or video, the CLI
asks where to start the cut (seconds or `m:ss`, default `0`). yt-dlp downloads
the whole media, so prefer short uploads over hour-long playthroughs.

Each candidate is copied to an OS temp directory, opened with macOS `open`, and
needs explicit approval. Only then is it processed and written to the slot's
own folder under fixed names, and `src/_data/personal.json` updated. It
preserves each slot's `id`, `kind`, and `category`.

```text
src/assets/favorites/<slot-id>/
├── preview.jpg | preview.mp3 | preview.mp4   # the slot's Media preview
└── cover.jpg                   # only when the kind has a Cover
```

The slot owns its folder: nothing else links into `assets/favorites/`, so
replacing an occupant clears the folder and writes the new files in place. The
previous occupant's files stay in git history. `previewUrl` / `coverUrl` are
constant per slot.

### games add — add or update a Game log entry

```bash
npm run fav -- games add
```

Asks for the title, then checks `src/games/<slug>.md`. A new game runs the
same source/approve pipeline as the game slot (IGDB box art, a yt-dlp clip or
a manual source), then asks platform (IGDB's platforms are offered, plus free
text), year played, status and Mood (closed sets from `src/_data/gameLog.js`).
It writes the entry with an **empty body** and opens it in `$VISUAL` /
`$EDITOR` (or the macOS default text editor): the content test fails until the
prose is written, so a forgotten entry never ships. A game already in the log
switches to update mode: status, Mood, platform and (on request) media change
in place, every other line and the body stay untouched.

Entry media lives in its own folder, mirroring the slot folders:

```text
src/assets/games/<slug>/preview.jpg | preview.mp4
```

The two sides offer each other at the end, never writing without a yes:
`fav set game` offers to add/update the game in the Game log, and `games add`
offers to make it the Playing Favorite. Either way the processed file is
copied, not downloaded again, and never shared by URL.

Only one update can write at a time. If a run is forcibly terminated, check
that no `fav` process is active before recovering `.fav-update/` in the
project root. Its slot (or `game-log-<slug>`) folder, if present, contains the
previous media.
Compare the current media with `personal.json`, restore the backup if needed,
then remove the recovery directory before retrying.

Manual sources are limited to 25 MiB. Downloads are capped while streaming;
local file sizes are checked before copying to temp storage.

The CLI never commits changes and refuses to run when `CI` is set.

---

## audio-preview.js — short MP3 previews from URLs

Downloads audio from a URL (anything yt-dlp supports: YouTube, SoundCloud, Bandcamp, …), caches the full track locally, and cuts a short faded MP3 preview at an exact second mark.

```
npm run audio:preview -- <url> <name> [--start <sec>] [--dur <sec>]
npm run audio:preview -- <name> --start <sec> [--dur <sec>]        # re-cut, no download
```

| Flag | Default | Meaning |
|-----------|---------|--------------------------------------------|
| `--start` | `0` | Where the preview begins. |
| `--dur` | `5` | Preview length. |

Both flags accept plain seconds or clock notation — all equivalent ways to say 1 min 55.5 s:

```
--start 115.5      --start 1:55.5      --start 0:01:55.5
```

### Where files go

| Path | What | Committed? |
|---------------------------------------------|--------------------|------------|
| `media-src/audio-full/<name>.mp3` | full download (cache) | No — `media-src/` is gitignored |
| `src/assets/audio/previews/<name>.preview.mp3` | the preview | Yes — served at `/assets/audio/previews/<name>.preview.mp3` |

Previews are 96 kbps with a 0.3 s fade in/out. The passthrough copy for `src/assets/audio` is already wired in `eleventy.config.ts`.

### Typical workflow: hunting for the right mark

Download once, then re-cut (name-only form) until the mark feels right — no re-downloading:

```bash
# 1. First pass — download and take a guess at the chorus
npm run audio:preview -- "https://www.youtube.com/watch?v=dQw4w9WgXcQ" never-gonna --start 43

# 2. Listen. Too early? Re-cut from the cache — instant
npm run audio:preview -- never-gonna --start 45.5

# 3. Want a longer taste? Bump duration
npm run audio:preview -- never-gonna --start 45.5 --dur 4
```

Each re-cut overwrites `src/assets/audio/previews/never-gonna.preview.mp3`.

To find the mark faster, scrub the cached file directly:

```bash
open media-src/audio-full/never-gonna.mp3   # opens in Music/QuickTime, note the timestamp
```

### More examples

```bash
# Bandcamp track, preview from the top (start defaults to 0)
npm run audio:preview -- "https://artist.bandcamp.com/track/some-song" some-song

# Fractional start + short 3 s stinger
npm run audio:preview -- "https://soundcloud.com/artist/track" stinger --start 62.25 --dur 3

# Plain node, no npm wrapper
node scripts/audio-preview.js "https://www.youtube.com/watch?v=..." my-song --start 90
```

Gotcha: with `npm run`, the `--` before the arguments is required — without it npm eats the flags.

---

## generate-previews.js — short MP4 previews from local videos

Batch-converts every video in `media-src/full/` into a 3 s muted preview clip in `src/assets/videos/previews/`.

```
npm run generate:previews
```

The cut point is encoded in the **source filename** with an `@<seconds>` suffix; the suffix is stripped from the output name:

| Source file in `media-src/full/` | Preview starts at | Output |
|----------------------------------|-------------------|-----------------------------|
| `feature-1.mp4` | 0 s | `feature-1.preview.mp4` |
| `feature-1@8.mp4` | 8 s | `feature-1.preview.mp4` |
| `feature-1@8.5.mov` | 8.5 s | `feature-1.preview.mp4` |

To change a cut point, rename the source file (e.g. `feature-1@8.mp4` → `feature-1@12.mp4`) and re-run.

## covers.ts — book cover → 3D/ASCII art for /books

```bash
npm run covers -- status          # books in src/books, which have an approved cover, ISBN problems
npm run covers -- set <id>        # macOS: Open Library by ISBN, or your photo/URL → approve by eye → build
npm run covers -- build [id...]   # rebuild art from approved originals (no network)
```

`set` downloads the cover for the frontmatter ISBN (Open Library), opens it with
`open`, and asks whether it is **your** edition. If not, take a photo of the
cover and give its path. The approved original is normalized into
`media-src/covers/<id>.jpg` (local only — `media-src/` is gitignored) and its
provenance into `media-src/covers/sources.json`.

`build` writes, per book, what the site uses (commit these):

```text
src/assets/books/<id>/
├── cover.webp   # ≤512px-tall texture for the 3D book on the book page
└── art.json     # palettes, ASCII cover face, ASCII spine face
```

Two palettes (`scripts/covers/palette.ts`), both k-means in OKLab:

- **identity** (≤ 5): merge tones closer than 0.09 → drop tones under 3% →
  keep the 5 most used. Used for the spine ink and accents.
- **detail** (≤ 16): what each ASCII cell is colored with, so shapes and
  gradients survive. Glyph colors are lifted to OKLab L ≥ 0.42 (hue kept) so
  dark parts of a cover stay visible on the dark backing.

Faces (`scripts/covers/ascii.ts`), rendered at `line-height: 1` (0.6em cells):

- **every cell has a glyph** — the background is ASCII too (`.` where blank);
- glyphs are picked **by shape**: each cell is sampled as a 3×3 grid of ink
  and matched against the measured shape of each glyph
  (`src/_helpers/asciiGlyphMasks.ts`, generated from DejaVu Sans Mono — the
  `#ascii-area` font — by `npx tsx scripts/covers/glyph-masks.gen.ts`). The
  rules live in `src/_helpers/asciiShapes.ts`, shared with the 3D book shader
  so both draw a cover the same way. Letters and digits are left
  out of the set — they read as text and turn texture into letter soup;
- ink = lightness, contrast-stretched per cover, gamma 1.6 (keeps mid-tones
  quiet); light covers flip polarity (dark = ink, like ink on paper);
- each cell's color is its ink-weighted color, snapped to the detail palette;
- cover: 56 rows; spine: the 4–18% slice of the cover (skips a photo's edge)
  turned into a landscape 93×8 grid (CSS rotates it), title + author across
  the middle row on a calm band, ink ≥ 4.5:1 against the `#111114` backing.

Every run opens a local review sheet (OS temp dir) with the original, both
palettes, the faces on the dark backing and on each theme, and a CSS-3D mock.

## menu-flower.ts — the header's ASCII orchid

```bash
npm run flower
```

Reads `media-src/menu-flower/{closed,half,open}.png` (local only, like the
cover originals; drawn on black, bright = ink) and writes
`src/assets/menu-flower/art.json` (not copied to `dist/`), which
`src/_data/menuFlower.js` turns into the header's frames and colour classes
at build time. Each frame goes through the covers' shape matching
(`scripts/covers/ascii.ts`), with the cells snapped to the orchid's own
palette (`FLOWER_PALETTE`, written into the JSON). Background cells are
written as a space, since `.` is also an ink glyph. The JSON's frame order is
the order they play.

The art is `--flower-cols` glyphs of `--flower-advance` em, shown
`--flower-width` wide (tokens in `src/assets/styles/config-theme.css`). The
script's `FLOWER_COLS` / `GLYPH_ADVANCE` copy the first two; change the tokens
and the constants together, then rerun. `tests/unit/config/menuFlower.test.ts`
fails while the JSON and the tokens disagree. No network; never runs in the
Netlify build.
