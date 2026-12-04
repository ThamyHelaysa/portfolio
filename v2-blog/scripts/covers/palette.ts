/**
 * Cover palette extraction.
 *
 * Pure functions only (no I/O) so the rules stay unit-testable:
 * pixels → OKLab → k-means → merge near-identical tones → rank by share
 * → drop tones under MIN_SHARE → keep at most MAX_COLORS.
 *
 * Why the merge step: ranking raw clusters by share alone lets one surface
 * (a dark cover with a gradient) fill the top 5 with three blacks. Merging
 * clusters closer than MERGE_DISTANCE first makes "most used colors" mean
 * most used *visible* colors.
 */

export type Rgb = readonly [number, number, number];
export type Lab = readonly [number, number, number];

export interface PaletteColor {
  /** `#rrggbb` */
  hex: string;
  /** Fraction of the cover's pixels this tone covers, 0–1, before filtering. */
  share: number;
  lab: Lab;
}

export interface PaletteOptions {
  /** Hard cap on colors kept. */
  maxColors: number;
  /** Tones covering less than this fraction of the cover are dropped. */
  minShare: number;
  /** OKLab distance under which two clusters count as the same tone. */
  mergeDistance: number;
  /** Initial cluster count before merging; > maxColors on purpose. */
  clusters: number;
  iterations: number;
  seed: number;
}

/** Identity palette: the edition's few predominant colors (spine ink, accents, UI). */
export const DEFAULT_PALETTE_OPTIONS: PaletteOptions = {
  maxColors: 5,
  minShare: 0.03,
  mergeDistance: 0.09,
  clusters: 10,
  iterations: 16,
  seed: 1,
};

/** Detail palette: what the ASCII cells are colored with — enough tones to keep shapes and gradients. */
export const DETAIL_PALETTE_OPTIONS: PaletteOptions = {
  maxColors: 16,
  minShare: 0.002,
  mergeDistance: 0.035,
  clusters: 24,
  iterations: 20,
  seed: 1,
};

// --- color space -----------------------------------------------------------

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  const c = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(Math.max(c, 0), 1) * 255);
}

/** sRGB (0–255) → OKLab (Björn Ottosson). */
export function rgbToOklab([r8, g8, b8]: Rgb): Lab {
  const r = srgbToLinear(r8);
  const g = srgbToLinear(g8);
  const b = srgbToLinear(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab → sRGB (0–255), clamped to gamut. */
export function oklabToRgb([L, a, bb]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * bb) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * bb) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * bb) ** 3;
  return [
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export function labDistance(x: Lab, y: Lab): number {
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

export function rgbToHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// --- contrast (WCAG 2.x) ---------------------------------------------------

export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(x: Rgb, y: Rgb): number {
  const a = relativeLuminance(x);
  const b = relativeLuminance(y);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// --- clustering --------------------------------------------------------------

/** Small deterministic PRNG so committed palettes never change between runs. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface Cluster {
  lab: Lab;
  count: number;
}

/** k-means++ seeding + Lloyd iterations over OKLab points. */
function kMeans(points: Lab[], k: number, iterations: number, seed: number): Cluster[] {
  const random = mulberry32(seed);
  const centers: Lab[] = [points[Math.floor(random() * points.length)]];
  const nearest = new Float64Array(points.length).fill(Infinity);

  while (centers.length < Math.min(k, points.length)) {
    const last = centers[centers.length - 1];
    let total = 0;
    for (let i = 0; i < points.length; i++) {
      const d = labDistance(points[i], last) ** 2;
      if (d < nearest[i]) nearest[i] = d;
      total += nearest[i];
    }
    if (total === 0) break; // every point already sits on a center
    let pick = random() * total;
    let index = 0;
    while (pick > nearest[index] && index < points.length - 1) {
      pick -= nearest[index];
      index++;
    }
    centers.push(points[index]);
  }

  const assignment = new Int32Array(points.length);
  let counts: number[] = [];
  for (let iter = 0; iter < iterations; iter++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts = centers.map(() => 0);
    let moved = false;
    for (let i = 0; i < points.length; i++) {
      let best = 0;
      let bestDistance = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = labDistance(points[i], centers[c]);
        if (d < bestDistance) {
          bestDistance = d;
          best = c;
        }
      }
      if (assignment[i] !== best) moved = true;
      assignment[i] = best;
      counts[best]++;
      sums[best][0] += points[i][0];
      sums[best][1] += points[i][1];
      sums[best][2] += points[i][2];
    }
    for (let c = 0; c < centers.length; c++) {
      if (counts[c] > 0) {
        centers[c] = [sums[c][0] / counts[c], sums[c][1] / counts[c], sums[c][2] / counts[c]];
      }
    }
    if (!moved && iter > 0) break;
  }

  return centers
    .map((lab, c) => ({ lab, count: counts[c] ?? 0 }))
    .filter((cluster) => cluster.count > 0);
}

/** Repeatedly fuses the closest pair of clusters while they are within `distance`. */
function mergeClose(clusters: Cluster[], distance: number): Cluster[] {
  const merged = clusters.map((c) => ({ ...c }));
  for (;;) {
    let pair: [number, number] | null = null;
    let closest = distance;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const d = labDistance(merged[i].lab, merged[j].lab);
        if (d < closest) {
          closest = d;
          pair = [i, j];
        }
      }
    }
    if (!pair) return merged;
    const [i, j] = pair;
    const a = merged[i];
    const b = merged[j];
    const count = a.count + b.count;
    merged[i] = {
      count,
      lab: [
        (a.lab[0] * a.count + b.lab[0] * b.count) / count,
        (a.lab[1] * a.count + b.lab[1] * b.count) / count,
        (a.lab[2] * a.count + b.lab[2] * b.count) / count,
      ],
    };
    merged.splice(j, 1);
  }
}

/**
 * Extracts the cover's predominant colors.
 *
 * Always returns at least one color (the dominant tone) even if nothing
 * clears `minShare`, so downstream rendering never gets an empty palette.
 */
export function extractPalette(
  pixels: readonly Rgb[],
  options: Partial<PaletteOptions> = {},
): PaletteColor[] {
  const opts = { ...DEFAULT_PALETTE_OPTIONS, ...options };
  if (pixels.length === 0) throw new Error("extractPalette: no pixels");

  const points = pixels.map(rgbToOklab);
  const clusters = mergeClose(
    kMeans(points, opts.clusters, opts.iterations, opts.seed),
    opts.mergeDistance,
  ).sort((a, b) => b.count - a.count);

  const ranked = clusters.map((cluster) => {
    const rgb = oklabToRgb(cluster.lab);
    return {
      hex: rgbToHex(rgb),
      share: cluster.count / points.length,
      lab: rgbToOklab(rgb), // re-derive so lab matches the stored hex exactly
    };
  });

  const kept = ranked.filter((color) => color.share >= opts.minShare).slice(0, opts.maxColors);
  return kept.length > 0 ? kept : ranked.slice(0, 1);
}

/** Index of the palette color nearest (OKLab) to a pixel. */
export function nearestPaletteIndex(lab: Lab, palette: readonly PaletteColor[]): number {
  let best = 0;
  let bestDistance = Infinity;
  palette.forEach((color, i) => {
    const d = labDistance(lab, color.lab);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  });
  return best;
}

/**
 * Raises a tone's lightness into [floor, 1] keeping hue and chroma, so dark
 * parts of a cover stay visible as glyphs on a dark backing. Glyph density
 * already encodes the original luminance, so the color is free to be lifted.
 */
export function liftLightness(hex: string, floor: number): string {
  const [L, a, b] = rgbToOklab(hexToRgb(hex));
  return rgbToHex(oklabToRgb([floor + (1 - floor) * L, a, b]));
}
