import { GLYPH_GRID, type InkLevels } from "./asciiShapes.ts";
import { CELL_ASPECT, hexToUnit } from "./bookScene.ts";
import type { PortraitLight } from "./portraitMotion.ts";
import { paintPortraitRows } from "./portraitRows.ts";
import { ATLAS_PHASES, PORTRAIT_LIT_FRAGMENT, PORTRAIT_SCREEN_FRAGMENT, PORTRAIT_VERTEX, portraitCellPass } from "./portraitShader.ts";

const MAX_TILT_RADIANS = 10 * Math.PI / 180;
const PERSPECTIVE_PX = 800;
const HIGHLIGHT = "#f2cfae";

export interface PortraitArt {
  cols: number;
  rows: number;
  palette: string[];
  levels: InkLevels;
}

export interface PortraitTextLayout {
  width: number;
  height: number;
  font: string;
  advance: number;
  lineTop: number;
}

/** Compiles one shader and reports the driver error when it fails. */
function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not allocate a portrait shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "Portrait shader failed");
  return shader;
}

/** Links a fullscreen pass and releases its fragment shader after linking. */
function link(gl: WebGL2RenderingContext, vertex: WebGLShader, source: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error("Could not allocate a portrait program");
  const fragment = compile(gl, gl.FRAGMENT_SHADER, source);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.detachShader(program, fragment);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Portrait program failed");
  return program;
}

/** Binds a single-level, edge-clamped texture to its own unit for the three passes. */
function texture(gl: WebGL2RenderingContext, unit: number, filter: number): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error("Could not allocate a portrait texture");
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

/** Attaches one or more textures as the outputs of a pass. */
function framebuffer(gl: WebGL2RenderingContext, textures: WebGLTexture[]): WebGLFramebuffer {
  const target = gl.createFramebuffer();
  if (!target) throw new Error("Could not allocate a portrait framebuffer");
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  const attachments: number[] = [];
  for (const [index, tex] of textures.entries()) {
    const attachment = gl.COLOR_ATTACHMENT0 + index;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, tex, 0);
    attachments.push(attachment);
  }
  gl.drawBuffers(attachments);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error("Portrait framebuffer is incomplete");
  }
  return target;
}

/** Rasterizes the shared font at fractional device-pixel offsets for direct texel reads. */
function glyphAtlas(
  chars: string,
  { font, lineTop }: PortraitTextLayout,
  scaleX: number,
  scaleY: number,
  tileWidth: number,
  tileHeight: number,
): HTMLCanvasElement {
  const atlas = document.createElement("canvas");
  atlas.width = tileWidth * chars.length * ATLAS_PHASES;
  atlas.height = tileHeight * ATLAS_PHASES;
  const ctx = atlas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the portrait glyph atlas");
  /** Paints each glyph phase with the same vertical sampling as the static canvas. */
  const painted = paintPortraitRows(ctx, (raster) => {
    raster.font = font;
    raster.fillStyle = "#fff";
    const baseline = lineTop + raster.measureText("@").fontBoundingBoxAscent;
    for (let index = 0; index < chars.length; index++) {
      for (let phaseY = 0; phaseY < ATLAS_PHASES; phaseY++) {
        for (let phaseX = 0; phaseX < ATLAS_PHASES; phaseX++) {
          const x = (index * ATLAS_PHASES + phaseX) * tileWidth;
          const y = phaseY * tileHeight;
          raster.save();
          raster.beginPath();
          raster.rect(x, y, tileWidth, tileHeight);
          raster.clip();
          raster.translate(x + phaseX / ATLAS_PHASES, y + phaseY / ATLAS_PHASES);
          raster.scale(scaleX, scaleY);
          raster.fillText(chars[index], 0, baseline);
          raster.restore();
        }
      }
    }
  });
  if (!painted) throw new Error("Could not sample the portrait glyph atlas");
  return atlas;
}

/** Builds the three passes and keeps their fixed-size GPU targets across resizes. */
export function createPortraitRenderer(
  gl: WebGL2RenderingContext,
  { cols, rows, palette, levels }: PortraitArt,
  photo: HTMLImageElement,
) {
  const subWidth = cols * GLYPH_GRID;
  const subHeight = rows * GLYPH_GRID;
  if (!gl.getExtension("EXT_color_buffer_float") || photo.naturalWidth !== subWidth || photo.naturalHeight !== subHeight) {
    throw new Error("Portrait needs float targets and a fine grid matching the art");
  }
  const { fragment, tables } = portraitCellPass(palette);
  const vertex = compile(gl, gl.VERTEX_SHADER, PORTRAIT_VERTEX);
  const lit = link(gl, vertex, PORTRAIT_LIT_FRAGMENT);
  const cell = link(gl, vertex, fragment);
  const screen = link(gl, vertex, PORTRAIT_SCREEN_FRAGMENT);
  for (const program of [lit, cell, screen]) gl.detachShader(program, vertex);
  gl.deleteShader(vertex);

  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  texture(gl, 0, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, photo);
  const litTextures: WebGLTexture[] = [];
  for (const unit of [1, 2]) {
    litTextures.push(texture(gl, unit, gl.NEAREST));
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, subWidth, subHeight);
  }
  const litTarget = framebuffer(gl, litTextures);
  const cellTexture = texture(gl, 3, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, cols, rows);
  const cellTarget = framebuffer(gl, [cellTexture]);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  const atlas = texture(gl, 4, gl.NEAREST);

  gl.useProgram(lit);
  gl.uniform1i(gl.getUniformLocation(lit, "tPhoto"), 0);
  gl.uniform2f(gl.getUniformLocation(lit, "uGrid"), cols, rows);
  gl.uniform1f(gl.getUniformLocation(lit, "uAspect"), cols * CELL_ASPECT / rows);
  const distance = gl.getUniformLocation(lit, "uDistance");
  const lightPosition = gl.getUniformLocation(lit, "uLight");
  const strength = gl.getUniformLocation(lit, "uStrength");
  const tilt = gl.getUniformLocation(lit, "uTilt");
  const rotation = gl.getUniformLocation(lit, "uRotation");

  gl.useProgram(cell);
  gl.uniform1i(gl.getUniformLocation(cell, "tLit"), 1);
  gl.uniform1i(gl.getUniformLocation(cell, "tUnlit"), 2);
  gl.uniform3f(gl.getUniformLocation(cell, "uLevels"), levels.lo, levels.hi, Number(levels.paper));
  gl.uniform3fv(gl.getUniformLocation(cell, "uShapes[0]"), tables.shapes.flat());
  gl.uniform3fv(gl.getUniformLocation(cell, "uPaletteLab[0]"), tables.paletteLab.flat());
  gl.uniform3fv(gl.getUniformLocation(cell, "uPaletteDisplay[0]"), tables.paletteDisplay.flat());
  gl.uniform1i(gl.getUniformLocation(cell, "uPaletteSize"), tables.paletteSize);
  gl.uniform3f(gl.getUniformLocation(cell, "uHighlight"), ...hexToUnit(HIGHLIGHT));

  gl.useProgram(screen);
  gl.uniform1i(gl.getUniformLocation(screen, "tCells"), 3);
  gl.uniform1i(gl.getUniformLocation(screen, "tAtlas"), 4);
  const cellSize = gl.getUniformLocation(screen, "uCellSize");
  const tileSize = gl.getUniformLocation(screen, "uTileSize");
  const screenHeight = gl.getUniformLocation(screen, "uHeight");
  let width = 0;
  let height = 0;

  /** Rebuilds the native-size atlas and updates the screen pass for the resized canvas. */
  function resize(layout: PortraitTextLayout, ovalHeight: number): void {
    width = gl.drawingBufferWidth;
    height = gl.drawingBufferHeight;
    const scaleX = width / layout.width;
    const scaleY = height / layout.height;
    const cellWidth = layout.advance * scaleX;
    const cellHeight = height / rows;
    const tileWidth = Math.ceil(cellWidth) + 1;
    const tileHeight = Math.ceil(cellHeight) + 1;
    const glyphs = glyphAtlas(tables.chars, layout, scaleX, scaleY, tileWidth, tileHeight);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, glyphs);

    gl.useProgram(lit);
    gl.uniform1f(distance, PERSPECTIVE_PX / ovalHeight);
    gl.useProgram(screen);
    gl.uniform2f(cellSize, cellWidth, cellHeight);
    gl.uniform2i(tileSize, tileWidth, tileHeight);
    gl.uniform1f(screenHeight, height);
  }

  /** Draws the lit and unlit grids, matches the cells, then draws the glyphs. */
  function render(light: PortraitLight): void {
    gl.useProgram(lit);
    const angle = MAX_TILT_RADIANS * light.strength;
    gl.uniform2f(lightPosition, light.x, light.y);
    gl.uniform1f(strength, light.strength);
    gl.uniform2f(tilt, light.tiltX, light.tiltY);
    gl.uniform2f(rotation, -light.tiltY * angle, light.tiltX * angle);
    gl.bindFramebuffer(gl.FRAMEBUFFER, litTarget);
    gl.viewport(0, 0, subWidth, subHeight);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(cell);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cellTarget);
    gl.viewport(0, 0, cols, rows);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(screen);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return { resize, render };
}
