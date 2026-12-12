/** Renderers that mean "no GPU": continuous WebGL there would eat the CPU. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/**
 * Can this device run a continuous WebGL2 effect well (the 3D book)? Needs
 * WebGL2 and a real GPU: on a software rasterizer every frame is CPU work, so
 * those visitors keep the static art (same as reduced motion).
 */
export function hasHardwareWebgl2(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // don't keep a probe context alive
    return !SOFTWARE_RENDERER.test(renderer);
  } catch {
    return false;
  }
}
