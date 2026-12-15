export const layout = "post.njk";
export const tags = ["posts"];
// Number the post's h2/h3 from 1 (markdown-it reads this from the render env; src/_config/sectionNumbers.js).
export const sectionNumbers = true;
export const eleventyComputed = {
  permalink: data => {
    // Drafts are not written to dist (the `published` collection drops them too).
    if (data.draft === true) return false;
    // 1. Get the date safely
    const d = new Date(data.date || new Date());
    const year = d.getFullYear();
    // 2. Slugify the title
    const slug = data.page.fileSlug;
    // 3. Return the new path
    return `/blog/${year}/${slug}/`;
  }
};