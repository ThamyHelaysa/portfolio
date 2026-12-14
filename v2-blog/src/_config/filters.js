import { URL } from "node:url";
import tagDisplayNames from "../_data/tagDisplayNames.json" with { type: "json" };

export default {
  gameLogByMood,
  editions,
  flapClauses,

  /** Formats an Eleventy calendar date without shifting it to the build machine's zone. */
  publicationDate(input) {
    return new Date(input).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
  },

  /** The collection tag is metadata. Humanize the first letter and preserve acronyms. */
  postSubjects(tags) {
    return tags.filter(
      /** Skip Eleventy's collection tag. */
      tag => tag !== "posts",
    ).map(
      /** Use the display name when set and humanize other tags. */
      tag => {
        if (Object.hasOwn(tagDisplayNames, tag)) return tagDisplayNames[tag];
        return tag.charAt(0).toUpperCase() + tag.slice(1).replaceAll("-", " ");
      },
    );
  },

  /** Resolve catalogue links against the imprint and only publish web addresses. */
  catalogueUrl(value, website) {
    if (!value || !URL.canParse(value, website)) return "";
    const url = new URL(value, website);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  },

  formatYear: function () {
    return new Date().getFullYear();
  },

  /** Shortens each month before a year in a period: "July 2026 – July 2027" → "Jul 2026 – Jul 2027". */
  shortMonths(period) {
    return String(period ?? "").replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?= \d{4})/g, "$1");
  },

  /** "Dec 29, 2025", in UTC like publicationDate. */
  formatDateFull: function (inputDate) {
    return new Date(inputDate).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit", timeZone: "UTC" });
  },

  // Numeric DD/MM/YYYY, used by the post meta header.
  // Date-only strings (YYYY-MM-DD) are read as calendar parts so the day
  // does not shift under the local timezone (new Date() would treat them as UTC).
  formatDateShort: function (inputDate) {
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(inputDate).trim());
    if (isoMatch) {
      const [, year, month, day] = isoMatch;
      return `${day}/${month}/${year}`;
    }

    const date = new Date(inputDate);
    const day = date.getDate().toString().padStart(2, "0");
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const year = date.getFullYear();

    return `${day}/${month}/${year}`;
  },

  // Estimated reading time in whole minutes at ~200 wpm.
  // Accepts rendered HTML (post content); strips tags before counting.
  readingTime: function (content) {
    const text = String(content || "").replace(/<[^>]*>/g, " ");
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 200));
  },

  // Segmented block meter: `value` filled cells out of `max`, clamped.
  // Filled = ▌, empty = ░. Used for mood level and reading-time length.
  meterBar: function (value, max = 5) {
    const total = Math.max(1, Math.floor(max));
    const filled = Math.min(total, Math.max(0, Math.round(Number(value) || 0)));
    return "▌".repeat(filled) + "░".repeat(total - filled);
  },

  // Reading-time length as meter cells (0..5): ~15 min = full bar.
  readingTimeMeter: function (minutes, max = 5) {
    const total = Math.max(1, Math.floor(max));
    const cells = readingCells(minutes, total);
    return "▌".repeat(cells) + "░".repeat(total - cells);
  },

  // Same scale as readingTimeMeter, but as a number — feeds meter-bar's
  // `value` attribute while the glyph string stays as its fallback child.
  readingTimeCells: function (minutes, max = 5) {
    return readingCells(minutes, Math.max(1, Math.floor(max)));
  },
}

/**
 * Selects the Game log entries carrying one Mood.
 *
 * @param {Array<{ data?: { mood?: string } }>} entries Game log entries.
 * @param {string} mood Mood value to select.
 * @returns {Array<{ data?: { mood?: string } }>} Matching entries.
 */
function gameLogByMood(entries, mood) {
  return entries.filter(entry => entry.data?.mood === mood);
}

function readingCells(minutes, total) {
  return Math.min(total, Math.round((Number(minutes) || 0) / 15 * total));
}

/** Each Media kind's clause in the author's flap: the verb before the title and what follows it, given the details. */
const FLAP_CLAUSES = {
  book: { verb: "is reading", tail: /** By the author. */ (by) => `, by ${by}` },
  album: { verb: "has", tail: /** By the artist, on repeat. */ (by) => `, by ${by}, on repeat` },
  game: { verb: "keeps coming back to", tail: /** A game's details are a blurb, not a maker. */ () => "" },
  project: { verb: "is studying", tail: /** By the authors. */ (by) => `, by ${by}` },
};

/**
 * Turns the Favorites into the clauses of the author's flap (#259), joined with
 * commas and a final "and". The template prints each title, inside its Media
 * preview, between `before` and `after`; `&` in the details reads "and".
 *
 * @template {{ kind: string, title: string, details?: string }} F
 * @param {F[]} favorites The Favorites, in slot order.
 * @returns {Array<{ before: string, favorite: F, after: string }>} One clause per Favorite.
 */
function flapClauses(favorites) {
  const last = favorites.length - 1;
  return favorites.map((favorite, i) => {
    const clause = FLAP_CLAUSES[favorite.kind];
    if (!clause) throw new Error(`The author's flap has no clause for the Media kind "${favorite.kind}".`);
    const joint = i === 0 ? "" : i < last ? ", " : last > 1 ? ", and " : " and ";
    const details = String(favorite.details ?? "").replace(/\s*&\s*/g, " and ");
    return { before: `${joint}${clause.verb} `, favorite, after: clause.tail(details) };
  });
}

const EDITION_WORDS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];

/**
 * Turns the experience list (newest job first) into a book's edition history:
 * the newest job is the latest edition, labelled with the year it started.
 *
 * @param {Array<{ company?: string, role?: string, period?: string }> | undefined} experience Jobs, newest first.
 * @returns {Array<{ label: string, company?: string, role?: string }>} One edition per job, in the same order.
 */
function editions(experience) {
  const jobs = Array.isArray(experience) ? experience : [];
  return jobs.map((job, i) => {
    const number = jobs.length - i;
    const ordinal = EDITION_WORDS[number - 1] ?? `${number}th`;
    const year = /\d{4}/.exec(String(job.period ?? ""))?.[0];
    return {
      label: year ? `${ordinal} edition, ${year}` : `${ordinal} edition`,
      company: job.company,
      role: job.role,
    };
  });
}
