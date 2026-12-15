export const layout = "work.njk";
export const eleventyComputed = {
  // Drafts are not written to dist (the `work` collection drops them too).
  permalink: (data) => (data.draft === true ? false : data.permalink),
};
