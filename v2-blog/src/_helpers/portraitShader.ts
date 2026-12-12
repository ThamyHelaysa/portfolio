import { ASCII_RULES_GLSL, asciiShaderDefines } from "./asciiShader.ts";
import { GLYPH_GRID } from "./asciiShapes.ts";
import { shaderTables } from "./bookScene.ts";

const FRAGMENT_HEADER = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
`;

// Art direction from #265 and the portrait-light spike.
const LIGHT_GAIN = "0.5";
const LIGHT_RADIUS = "0.3";
const DIRECTIONAL = "0.1";
const LIGHT_HEIGHT = "0.35";
const BUMP = "6.0";
const HIGHLIGHT_MIX = "0.7";

/** Quarter-pixel variants keep the glyphs aligned to the fractional text grid. */
export const ATLAS_PHASES = 4;

/** A fullscreen triangle with UVs from the implicit WebGL2 vertex indices. */
export const PORTRAIT_VERTEX = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** First pass, ray-casting the fixed grid onto the tilted plane and writing both views. */
export const PORTRAIT_LIT_FRAGMENT = /* glsl */ `${FRAGMENT_HEADER}
layout(location = 0) out vec4 lit;
layout(location = 1) out vec4 unlit;
uniform sampler2D tPhoto;
uniform vec2 uGrid;
uniform vec2 uLight;
uniform float uStrength;
uniform vec2 uTilt;
uniform vec2 uRotation;
uniform float uAspect;
uniform float uDistance;

/** Linear RGB luminance for the portrait relief. */
float luminance(vec3 rgb) { return dot(rgb, vec3(0.2126, 0.7152, 0.0722)); }

/** Builds the tilt around the horizontal and vertical axes. */
mat3 planeRotation(vec2 angle) {
  vec2 c = cos(angle), s = sin(angle);
  return mat3(c.y, 0.0, -s.y, s.y * s.x, c.x, c.y * s.x, s.y * c.x, -s.x, c.y * c.x);
}

/** Samples the fine grid, with black beyond the photo's bounds. */
vec3 photo(vec2 uv) {
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec3(0.0);
  return texture(tPhoto, uv).rgb;
}

/** Projects one sub-sample and applies the pointer's light to the source colour. */
void main() {
  vec2 centre = (floor(vUv * uGrid) + 0.5) / uGrid * 2.0 - 1.0;
  if (dot(centre, centre) > 1.0) {
    lit = unlit = vec4(0.0);
    return;
  }

  mat3 rotation = planeRotation(uRotation);
  vec3 camera = vec3(0.0, 0.0, uDistance);
  vec3 normal = rotation[2];
  vec3 direction = vec3((vUv.x - 0.5) * uAspect, vUv.y - 0.5, 0.0) - camera;
  vec3 hit = camera - direction * (dot(camera, normal) / dot(direction, normal));
  vec3 local = transpose(rotation) * hit;
  vec2 uv = vec2(local.x / uAspect, local.y) + 0.5;
  vec3 base = photo(uv);

  vec2 texels = 2.0 / vec2(textureSize(tPhoto, 0));
  vec2 dx = vec2(texels.x, 0.0), dy = vec2(0.0, texels.y);
  float horizontal = luminance(photo(uv - dx)) - luminance(photo(uv + dx));
  float vertical = luminance(photo(uv - dy)) - luminance(photo(uv + dy));
  vec3 bumped = rotation * normalize(vec3(vec2(horizontal, vertical) * ${BUMP}, 1.0));
  vec3 lamp = vec3((uLight.x - 0.5) * uAspect, uLight.y - 0.5, ${LIGHT_HEIGHT});
  float lambert = max(dot(bumped, normalize(lamp - hit)), 0.0);
  vec2 delta = hit.xy - lamp.xy;
  float sigma = ${LIGHT_RADIUS} * uAspect;
  float pool = exp(-dot(delta, delta) / (2.0 * sigma * sigma));
  float directional = 1.0 + ${DIRECTIONAL} * clamp(dot(uTilt, vUv * 2.0 - 1.0), -1.0, 1.0);
  float gain = (1.0 + ${LIGHT_GAIN} * pool * (0.4 + 0.6 * lambert)) * directional;

  unlit = vec4(base, 1.0);
  lit = vec4(base * mix(1.0, gain, uStrength), 1.0);
}`;

/** Pairs the portrait's cell shader with the shared glyph and palette tables it reads. */
export function portraitCellPass(palette: string[]) {
  const tables = shaderTables({ detailPalette: palette, detailPaletteRaw: palette });
  const defines = Object.entries(asciiShaderDefines(tables))
    /** Defines the shared rule's GLSL macros. */
    .map(([name, value]) => `#define ${name} ${value}\n`).join("");
  const fragment = /* glsl */ `${FRAGMENT_HEADER}${defines}${ASCII_RULES_GLSL}
out vec4 result;
uniform sampler2D tLit;
uniform sampler2D tUnlit;
uniform vec3 uHighlight;

/** Chooses glyphs from lit ink, and lifts the palette tone snapped from unlit ink. */
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  float ink[9];
  vec3 weightedBase = vec3(0.0), baseSum = vec3(0.0), litSum = vec3(0.0);
  float weight = 0.0;
  for (int y = 0; y < ${GLYPH_GRID}; y++) {
    for (int x = 0; x < ${GLYPH_GRID}; x++) {
      ivec2 at = cell * ${GLYPH_GRID} + ivec2(x, ${GLYPH_GRID - 1} - y);
      vec4 sampleLit = texelFetch(tLit, at, 0);
      if (sampleLit.a == 0.0) { result = vec4(0.0); return; }
      vec3 base = texelFetch(tUnlit, at, 0).rgb;
      float baseInk = inkOf(toOklab(base).x);
      ink[y * ${GLYPH_GRID} + x] = inkOf(toOklab(sampleLit.rgb).x);
      baseSum += base;
      litSum += sampleLit.rgb;
      weight += baseInk;
      weightedBase += base * baseInk;
    }
  }
  int glyph = matchGlyph(ink, -1);
  if (glyph < 0) { result = vec4(0.0); return; }
  vec3 display = snapToPalette(weight > 1e-3 ? weightedBase / weight : baseSum / 9.0);
  vec3 luma = vec3(0.2126, 0.7152, 0.0722);
  float gain = dot(litSum, luma) / max(dot(baseSum, luma), 9e-4);
  float lift = clamp((gain - 1.0) / ${LIGHT_GAIN}, 0.0, 1.0);
  result = vec4(mix(display, uHighlight, lift * ${HIGHLIGHT_MIX}), float(glyph + 1) / 255.0);
}`;
  return { fragment, tables };
}

/** Final pass, sampling the glyph atlas with premultiplied alpha for the browser compositor. */
export const PORTRAIT_SCREEN_FRAGMENT = /* glsl */ `${FRAGMENT_HEADER}
out vec4 result;
uniform sampler2D tCells;
uniform sampler2D tAtlas;
uniform vec2 uCellSize;
uniform ivec2 uTileSize;
uniform float uHeight;

/** Maps each screen pixel to a glyph rasterized at the cell's subpixel position. */
void main() {
  ivec2 grid = textureSize(tCells, 0);
  vec2 pixel = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
  ivec2 at = min(ivec2(pixel / uCellSize), grid - 1);
  vec4 cell = texelFetch(tCells, ivec2(at.x, grid.y - 1 - at.y), 0);
  if (cell.a == 0.0) { result = vec4(0.0); return; }
  int glyph = int(round(cell.a * 255.0)) - 1;
  ivec2 origin = ivec2(round(vec2(at) * uCellSize * float(${ATLAS_PHASES})));
  ivec2 phase = origin % ${ATLAS_PHASES};
  ivec2 offset = ivec2(pixel) - origin / ${ATLAS_PHASES};
  ivec2 tile = ivec2(glyph * ${ATLAS_PHASES} + phase.x, phase.y);
  float mask = texelFetch(tAtlas, tile * uTileSize + clamp(offset, ivec2(0), uTileSize - 1), 0).a;
  result = vec4(cell.rgb * mask, mask);
}`;
