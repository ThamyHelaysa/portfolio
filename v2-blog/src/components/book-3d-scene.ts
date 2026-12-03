/**
 * The 3D ASCII book: a three.js box (the edition's cover, a spine sampled
 * from the cover's left edge, page edges) rendered through a hand-written
 * ASCII shader. Loaded on demand by <book-3d> (its own bundle: three.js never
 * ships on pages that don't show a book).
 *
 * Three passes per frame:
 *   1. scene  → `sceneTarget`: the book at 6× the character grid (2×2 texels
 *      per sub-sample, so a bilinear read at a sub-sample's center averages it)
 *   2. cells  → `cellTarget` (one texel per character): reads each cell's 3×3
 *      ink, picks the glyph by *shape* (same masks, levels, gamma and charset
 *      as scripts/covers), snaps the ink-weighted color to the art's palette
 *   3. screen → canvas: draws each cell's glyph from a DejaVu Sans Mono atlas
 *
 * Pass 2 runs once per character, not per pixel, so matching ~32 glyph shapes
 * stays cheap even on phones.
 */
import {
  BoxGeometry,
  CanvasTexture,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { INK_GAMMA, QUIET_INK, SHAPE_CONTRAST } from "../_helpers/asciiShapes.ts";
import {
  BOOK_DEPTH_RATIO,
  type BookSceneArt,
  CELL_ASPECT,
  gridFor,
  MAX_PALETTE,
  quietestTone,
  shaderTables,
  TURN_MS,
} from "../_helpers/bookScene.ts";

export type { BookSceneArt };

export interface BookScene {
  /** Starts (or resumes) the turn. */
  play(): void;
  /** Freezes on the current frame. */
  pause(): void;
  /** Pauses and shows the book at `angle` radians (0 = cover facing the viewer). */
  turnTo(angle: number): void;
  /** Re-fits the canvas to its CSS box (call on resize). */
  resize(): void;
  /** Releases every GPU resource and listener. The canvas can be dropped after. */
  dispose(): void;
}

export interface BookSceneOptions {
  /** Called once if the GL context is lost; the caller should fall back to the static art. */
  onLost?: () => void;
  /** Font family for the glyph atlas (the #ascii-area font). */
  fontFamily?: string;
}

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const CELL_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform sampler2D tScene;
uniform vec2 uGrid;               // cols, rows
uniform vec3 uLevels;             // lo, hi, paper (0/1)
uniform vec3 uShapes[GLYPHS * 3]; // 3×3 shape per glyph, row by row (top row first)
uniform vec3 uPaletteLab[PALETTE];
uniform vec3 uPaletteDisplay[PALETTE];
uniform int uPaletteSize;

vec3 toOklab(vec3 c) {
  float l = pow(max(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b, 0.0), 1.0 / 3.0);
  float m = pow(max(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b, 0.0), 1.0 / 3.0);
  float s = pow(max(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  );
}

float inkOf(float L) {
  float level = clamp((L - uLevels.x) / max(uLevels.y - uLevels.x, 1e-6), 0.0, 1.0);
  return pow(uLevels.z > 0.5 ? 1.0 - level : level, INK_GAMMA);
}

void main() {
  vec2 cell = floor(vUv * uGrid);
  float ink[9];
  vec3 rgb[9];
  float coverage = 0.0;
  float inkMax = 0.0;
  float inkSum = 0.0;
  float inkMean = 0.0;

  // sub-sample (sx, sy), sy = 0 is the TOP row like the masks; texture v grows upward
  for (int sy = 0; sy < 3; sy++) {
    for (int sx = 0; sx < 3; sx++) {
      vec2 sub = vec2(float(sx) + 0.5, 2.0 - float(sy) + 0.5);
      vec4 texel = texture2D(tScene, (cell * 3.0 + sub) / (uGrid * 3.0));
      int i = sy * 3 + sx;
      rgb[i] = texel.rgb / max(texel.a, 1e-4);
      coverage += texel.a;
      ink[i] = texel.a * inkOf(toOklab(rgb[i]).x);
      inkMax = max(inkMax, ink[i]);
      inkSum += ink[i];
    }
  }
  coverage /= 9.0;
  if (coverage < 0.5) {               // outside the book: no character at all
    gl_FragColor = vec4(0.0);
    return;
  }
  inkMean = inkSum / 9.0;

  int best = QUIET_INDEX;
  if (inkMax >= QUIET_INK) {
    float bestDistance = 1e9;
    for (int g = 0; g < GLYPHS; g++) {
      float d = 0.0;
      for (int r = 0; r < 3; r++) {
        vec3 shape = uShapes[g * 3 + r];
        vec3 v = clamp(inkMean + (vec3(ink[r * 3], ink[r * 3 + 1], ink[r * 3 + 2]) - inkMean) * SHAPE_CONTRAST, 0.0, 1.0);
        vec3 diff = v - shape;
        d += dot(diff, diff);
      }
      if (d < bestDistance) { bestDistance = d; best = g; }
    }
  }

  // ink-weighted color (plain average for a blank cell), snapped to the palette
  vec3 color = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float w = inkSum > 1e-3 ? ink[i] / inkSum : 1.0 / 9.0;
    color += rgb[i] * w;
  }
  vec3 lab = toOklab(color);
  int nearest = 0;
  float nearestDistance = 1e9;
  for (int p = 0; p < PALETTE; p++) {
    if (p >= uPaletteSize) break;
    vec3 diff = lab - uPaletteLab[p];
    float d = dot(diff, diff);
    if (d < nearestDistance) { nearestDistance = d; nearest = p; }
  }
  vec3 display = uPaletteDisplay[0];
  for (int p = 0; p < PALETTE; p++) {
    if (p == nearest) display = uPaletteDisplay[p];
  }
  gl_FragColor = vec4(display, (float(best) + 1.0) / 255.0);
}`;

const SCREEN_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tCells;
uniform sampler2D tAtlas;
uniform vec2 uGrid;

void main() {
  vec2 grid = vUv * uGrid;
  vec4 cell = texture2D(tCells, (floor(grid) + 0.5) / uGrid);
  if (cell.a < 0.5 / 255.0) { gl_FragColor = vec4(0.0); return; }
  float glyph = floor(cell.a * 255.0 + 0.5) - 1.0;
  vec2 local = fract(grid);
  float mask = texture2D(tAtlas, vec2((glyph + local.x) / float(GLYPHS), local.y)).a;
  gl_FragColor = vec4(cell.rgb * mask, mask);  // premultiplied
}`;

/** Glyph atlas: one row, one DejaVu cell per glyph, laid out like the masks were measured. */
function glyphAtlas(chars: string, fontFamily: string): CanvasTexture {
  const height = 64;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `${height}px ${fontFamily}`;
  ctx.font = font;
  const width = Math.round(height * CELL_ASPECT);
  canvas.width = width * chars.length;
  canvas.height = height;
  ctx.font = font;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "alphabetic";
  [...chars].forEach((char, i) => {
    const m = ctx.measureText(char);
    const ascent = m.fontBoundingBoxAscent || height * 0.76;
    const descent = m.fontBoundingBoxDescent || height * 0.24;
    const baseline = (height - (ascent + descent)) / 2 + ascent; // CSS half-leading
    ctx.save();
    ctx.beginPath();
    ctx.rect(i * width, 0, width, height); // keep neighbours from bleeding in
    ctx.clip();
    ctx.fillText(char, i * width, baseline);
    ctx.restore();
  });
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  return texture;
}

/** Page edges: thin stripes so the ASCII pass draws them as rules. */
function pagesTexture(vertical: boolean): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = vertical ? 64 : 4;
  canvas.height = vertical ? 4 : 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#e9e2d2";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#b9ae98";
  for (let i = 0; i < 64; i += 6) {
    if (vertical) ctx.fillRect(i, 0, 2, 4);
    else ctx.fillRect(0, i, 4, 2);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The spine: the cover's 4–18% slice (same slice the flat art uses). */
function spineTexture(cover: Texture): CanvasTexture {
  const image = cover.image as HTMLImageElement | ImageBitmap;
  const sliceFrom = 0.04;
  const sliceTo = 0.18;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * (sliceTo - sliceFrom)));
  canvas.height = image.height;
  canvas
    .getContext("2d")!
    .drawImage(image, image.width * sliceFrom, 0, canvas.width, image.height, 0, 0, canvas.width, image.height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export async function createBookScene(
  canvas: HTMLCanvasElement,
  art: BookSceneArt,
  options: BookSceneOptions = {},
): Promise<BookScene> {
  const fontFamily = options.fontFamily ?? "dejavu-sans-mono, monospace";
  // the atlas must be drawn with the real font, not a fallback
  try {
    await document.fonts.load(`64px ${fontFamily}`);
  } catch {
    /* fall through: the atlas uses whatever monospace is available */
  }

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = true;

  const tables = shaderTables(art);
  const GLYPHS = tables.chars.length;

  // --- the book ---------------------------------------------------------
  const cover = await new TextureLoader().loadAsync(art.texture.src);
  cover.colorSpace = SRGBColorSpace;
  const spine = spineTexture(cover);
  const pagesSide = pagesTexture(true);
  const pagesTop = pagesTexture(false);

  const width = art.texture.width / art.texture.height;
  const depth = width * BOOK_DEPTH_RATIO;
  const geometry = new BoxGeometry(width, 1, depth);
  const back = new MeshBasicMaterial({ color: quietestTone(art) });
  const materials = [
    new MeshBasicMaterial({ map: pagesSide }), // +x: fore-edge
    new MeshBasicMaterial({ map: spine }), //     -x: spine
    new MeshBasicMaterial({ map: pagesTop }), //  +y: head
    new MeshBasicMaterial({ map: pagesTop }), //  -y: tail
    new MeshBasicMaterial({ map: cover }), //     +z: front cover
    back, //                                       -z: back cover
  ];
  const book = new Mesh(geometry, materials);
  const pivot = new Group();
  pivot.rotation.x = 0.14; // seen a little from above
  pivot.add(book);
  const scene = new Scene();
  scene.add(pivot);

  const camera = new PerspectiveCamera(22, 1, 0.1, 20);
  camera.position.set(0, 0, 1.36 / 2 / Math.tan((22 * Math.PI) / 360));
  camera.lookAt(new Vector3(0, 0, 0));

  // --- the ASCII passes ------------------------------------------------
  const sceneTarget = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType, // linear values: 8 bits would band the darks
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
  });
  const cellTarget = new WebGLRenderTarget(1, 1, {
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthBuffer: false,
  });
  const atlas = glyphAtlas(tables.chars, fontFamily);

  const quad = new PlaneGeometry(2, 2);
  const ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const defines = {
    GLYPHS,
    PALETTE: MAX_PALETTE,
    QUIET_INDEX: tables.quietIndex,
    INK_GAMMA: INK_GAMMA.toFixed(4),
    QUIET_INK: QUIET_INK.toFixed(4),
    SHAPE_CONTRAST: SHAPE_CONTRAST.toFixed(4),
  };
  const cellMaterial = new ShaderMaterial({
    defines,
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: CELL_FRAGMENT,
    uniforms: {
      tScene: { value: sceneTarget.texture },
      uGrid: { value: new Vector2(1, 1) },
      uLevels: { value: new Vector3(art.cover.levels.lo, art.cover.levels.hi, art.cover.levels.paper ? 1 : 0) },
      uShapes: { value: tables.shapes.map(([x, y, z]) => new Vector3(x, y, z)) },
      uPaletteLab: { value: tables.paletteLab.map(([x, y, z]) => new Vector3(x, y, z)) },
      uPaletteDisplay: { value: tables.paletteDisplay.map(([x, y, z]) => new Vector3(x, y, z)) },
      uPaletteSize: { value: tables.paletteSize },
    },
    depthTest: false,
    depthWrite: false,
  });
  const screenMaterial = new ShaderMaterial({
    defines,
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: SCREEN_FRAGMENT,
    uniforms: {
      tCells: { value: cellTarget.texture },
      tAtlas: { value: atlas },
      uGrid: { value: new Vector2(1, 1) },
    },
    blending: NoBlending, // the shader already writes premultiplied color over a cleared canvas
    depthTest: false,
    depthWrite: false,
  });
  const cellQuad = new Mesh(quad, cellMaterial);
  const screenQuad = new Mesh(quad, screenMaterial);
  cellQuad.frustumCulled = false; // the vertex shader ignores the camera
  screenQuad.frustumCulled = false;
  const cellScene = new Scene().add(cellQuad);
  const screenScene = new Scene().add(screenQuad);

  // --- sizing ------------------------------------------------------------
  function resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = canvas.clientWidth || 1;
    const cssHeight = canvas.clientHeight || 1;
    renderer.setPixelRatio(dpr);
    renderer.setSize(cssWidth, cssHeight, false);
    const grid = gridFor(cssWidth * dpr, cssHeight * dpr);
    sceneTarget.setSize(grid.cols * 6, grid.rows * 6);
    cellTarget.setSize(grid.cols, grid.rows);
    (cellMaterial.uniforms.uGrid.value as Vector2).set(grid.cols, grid.rows);
    (screenMaterial.uniforms.uGrid.value as Vector2).set(grid.cols, grid.rows);
    // the grid's cells are CELL_ASPECT wide, so the scene image is squeezed by the same amount
    camera.aspect = (grid.cols * CELL_ASPECT) / grid.rows;
    camera.updateProjectionMatrix();
    canvas.dataset.grid = `${grid.cols}x${grid.rows}`; // for tests and devtools
    render(lastAngle);
  }

  // --- frame loop --------------------------------------------------------
  let raf = 0;
  let playing = false;
  let lastTime = 0;
  let lastAngle = 0.55; // start turned so the spine shows

  function render(angle: number): void {
    book.rotation.y = angle;
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(cellTarget);
    renderer.render(cellScene, ortho);
    renderer.setRenderTarget(null);
    renderer.render(screenScene, ortho);
  }

  // 30 fps is plenty for a slow turn drawn in characters, and halves the GPU work.
  const FRAME_MS = 1000 / 30;
  let lastRender = 0;

  function tick(now: number): void {
    if (!playing) return;
    raf = requestAnimationFrame(tick);
    if (lastTime) lastAngle += ((now - lastTime) / TURN_MS) * Math.PI * 2;
    lastTime = now;
    if (now - lastRender < FRAME_MS - 1) return;
    lastRender = now;
    render(lastAngle);
  }

  let lost = false;
  const onContextLost = (event: Event) => {
    event.preventDefault();
    if (lost) return;
    lost = true;
    playing = false;
    cancelAnimationFrame(raf);
    options.onLost?.();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);

  // Compile the three programs off the main thread where the driver allows it
  // (KHR_parallel_shader_compile), instead of blocking inside the first render.
  await Promise.all([
    renderer.compileAsync(scene, camera),
    renderer.compileAsync(cellScene, ortho),
    renderer.compileAsync(screenScene, ortho),
  ]);

  resize();

  return {
    play() {
      if (playing || lost) return;
      playing = true;
      lastTime = 0;
      lastRender = 0;
      raf = requestAnimationFrame(tick);
    },
    pause() {
      playing = false;
      cancelAnimationFrame(raf);
    },
    turnTo(angle: number) {
      playing = false;
      cancelAnimationFrame(raf);
      lastAngle = angle;
      if (!lost) render(angle);
    },
    resize() {
      if (!lost) resize();
    },
    dispose() {
      playing = false;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      geometry.dispose();
      quad.dispose();
      materials.forEach((m) => m.dispose());
      [cover, spine, pagesSide, pagesTop, atlas].forEach((t) => t.dispose());
      cellMaterial.dispose();
      screenMaterial.dispose();
      sceneTarget.dispose();
      cellTarget.dispose();
      renderer.dispose();
    },
  };
}
