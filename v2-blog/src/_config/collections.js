export default {
  work: function (collectionApi) {
    // Case studies, ordered by their `case.index` ("01", "02", …).
    return collectionApi.getFilteredByGlob('src/work/**/*.md')
      .filter((item) => item.data.draft !== true)
      .sort((a, b) => String(a.data.case?.index ?? "").localeCompare(String(b.data.case?.index ?? "")));
  },
  games: function (collectionApi) {
    return collectionApi.getFilteredByGlob('src/games/**/*.md');
  },
  pages: function (collectionApi) {
    // Top-level pages (home, blog, notes, books, about, games, work, copyright).
    return collectionApi.getFilteredByGlob('src/pages/**/*.{njk,md}');
  },
  published: function (collectionApi) {
    const now = new Date();

    return collectionApi.getFilteredByGlob('src/posts/**/*.md').filter(post => {

      // console.log(`Post: ${post.fileSlug}, Date: ${post.date}, Type: ${typeof post.date}`);

      // Draft Check
      if (post.data.draft === true) { return false; }

      // Future Check
      const postDate = new Date(post.date);
      if (postDate > now) { return false; }

      return true;
    });
  },
  notesPublished: function (collectionApi) {
    const now = new Date();

    return collectionApi.getFilteredByGlob('src/notes/**/*.md').filter(note => {

      // console.log(`note: ${note.fileSlug}, Date: ${note.date}, Type: ${typeof note.date}`);

      // Draft Check
      if (note.data.draft === true) { return false; }

      // Future Check
      const noteDate = new Date(note.date);
      if (noteDate > now) { return false; }

      return true;
    });
  }
};