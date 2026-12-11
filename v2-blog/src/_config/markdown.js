import MarkdownIt from "markdown-it";
import markdownItAnchor from "markdown-it-anchor";

import { headingSlug } from "./headingSlug.js";
import sectionNumbers from "./sectionNumbers.js";

/**
 * The site's markdown pipeline, shared by Eleventy (posts, notes, pages) and the
 * case book pages: raw HTML allowed, a slug id and a "#" permalink in every heading,
 * and section numbers where the render opts in (src/_config/sectionNumbers.js).
 *
 * @returns A configured markdown-it instance.
 */
export function createMarkdown() {
  return MarkdownIt({ html: true })
    .use(markdownItAnchor, {
      slugify: headingSlug,
      permalink: markdownItAnchor.permalink.linkInsideHeader({
        symbol: "#",
        placement: "after",
        class: "header-anchor",
        ariaHidden: false, // Keep visible for screen readers
        assistiveText: (title) => `Direct link to “${title}”`,
        visuallyHiddenClass: "visually-hidden",
      }),
    })
    .use(sectionNumbers);
}
