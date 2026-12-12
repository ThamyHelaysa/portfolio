import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

import { toAsciiFace } from "./covers/ascii.ts";
import { hexToRgb, rgbToOklab, type Rgb } from "./covers/palette.ts";
import { maskPortrait, portraitCrop, portraitGrid } from "./portraitGeometry.ts";
import { CELL_ASPECT } from "../src/_helpers/bookScene.ts";

const SOURCE = new URL("../media-src/portrait/photo.jpg", import.meta.url);
const OUTPUT = new URL("../src/assets/portrait/", import.meta.url);
const PALETTE = ["#bd967e", "#cba387", "#aa836f", "#7b5e57", "#d8b195", "#60504d", "#90766c"];

/** Generates the committed art and lossless fine grid from the local JPG. */
async function main(): Promise<void> {
  const photo = sharp(await readFile(SOURCE));
  const { width: photoWidth, height: photoHeight, orientation = 1 } = await photo.metadata();
  if (!photoWidth || !photoHeight) throw new Error("Could not read the dimensions of media-src/portrait/photo.jpg");
  // EXIF orientations 5 through 8 exchange the photo's axes.
  const swapsAxes = orientation >= 5;
  const crop = portraitCrop(
    swapsAxes ? photoHeight : photoWidth,
    swapsAxes ? photoWidth : photoHeight,
  );
  const { cols, rows, width, height } = portraitGrid(crop.width, crop.height);
  const data = await photo.rotate()
    .extract(crop)
    .resize(width, height, { fit: "fill", kernel: "lanczos3" })
    .toColourspace("srgb")
    .raw()
    .toBuffer();

  const pixels: Rgb[] = [];
  for (let i = 0; i < data.length; i += 3) {
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }
  // Convert the fixed photo tones to the cover matcher's OKLab palette.
  const palette = PALETTE.map((hex) => ({ hex, share: 0, lab: rgbToOklab(hexToRgb(hex)) }));
  const { levels, lines, colors } = toAsciiFace({ width, height, pixels }, cols, rows, palette, {
    paper: false,
    background: " ",
  });
  const art = { cols, rows, advance: CELL_ASPECT, palette: PALETTE, levels, lines: maskPortrait(lines, cols, rows), colors };
  const png = await sharp(data, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer();

  await mkdir(OUTPUT, { recursive: true });
  await writeFile(new URL("sub.png", OUTPUT), png);
  await writeFile(new URL("art.json", OUTPUT), JSON.stringify(art) + "\n");
  console.log(`portrait: ${cols}×${rows} characters, ${width}×${height} fine pixels`);
}

await main();
