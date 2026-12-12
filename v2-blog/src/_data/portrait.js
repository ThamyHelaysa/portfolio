import art from "../assets/portrait/art.json" with { type: "json" };

export default {
  ...art,
  // Escape tag openers before embedding raw JSON in the HTML script element.
  colourData: JSON.stringify([art.palette, art.colors, art.levels]).replaceAll("<", "\\u003c"),
};
