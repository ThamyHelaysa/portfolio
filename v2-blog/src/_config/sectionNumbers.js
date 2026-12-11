// Section numbers for cases and posts (#250), computed at build time.
// A markdown-it core rule puts each h2 and h3's number first inside it, as its own
// element: `<span class="section-number" aria-hidden="true">1.2 </span>`. The
// heading's text tokens are left alone, so its id (markdown-it-anchor + headingSlug)
// and its "Direct link to" text stay exactly as they were.
//
// Numbering is opt-in, through the render env's `sectionNumbers`:
// - `true` (posts, posts.11tydata.js): this render is the whole document,
//   h2 → 1, 2…; h3 → 1.1, 1.2…
// - a count from `sectionCount(chapter)`: pass the same one to every page of a
//   case, in order (bookPagesFor does), and the numbers run on across pages as
//   over the whole document: h2 → 1.1, 1.2…; h3 → 1.1.1…

/** Depth of each numbered heading: h2 is a section, h3 a subsection. */
const DEPTH = { h2: 0, h3: 1 };

/**
 * Starts the section count of one document.
 *
 * @param {number} [chapter] - The case's chapter number, put before every section number.
 * @returns {{chapter?: number, counts: number[]}} The count, advanced by `nextSectionNumber`.
 */
export function sectionCount(chapter) {
  return { chapter, counts: [] };
}

/**
 * Advances a section count by one heading and returns that heading's number.
 * A section restarts the subsections under it.
 *
 * @param {{chapter?: number, counts: number[]}} count - The document's count, changed in place.
 * @param {number} depth - 0 for a section (h2), 1 for a subsection (h3).
 * @returns {string} The number, e.g. "2", "2.1", or "1.2.1" with a chapter.
 */
export function nextSectionNumber(count, depth) {
  const { counts } = count;
  counts.length = depth + 1;
  for (let level = 0; level <= depth; level += 1) counts[level] ??= 0;
  counts[depth] += 1;
  return (count.chapter === undefined ? counts : [count.chapter, ...counts]).join(".");
}

/**
 * markdown-it plugin: numbers the h2s and h3s of renders that opt in (see above).
 *
 * @param md - The markdown-it instance.
 * @returns Nothing.
 */
export default function sectionNumbers(md) {
  md.core.ruler.push("section_numbers", (state) => {
    const option = state.env?.sectionNumbers;
    if (!option) return;
    const count = option === true ? sectionCount() : option;

    state.tokens.forEach((token, index) => {
      const depth = DEPTH[token.tag];
      if (token.type !== "heading_open" || depth === undefined) return;
      const number = new state.Token("html_inline", "", 0);
      number.content = `<span class="section-number" aria-hidden="true">${nextSectionNumber(count, depth)} </span>`;
      state.tokens[index + 1].children.unshift(number);
    });
  });
}
