/** Paints into an empty canvas with quarter-pixel vertical glyph placement. */
export function paintPortraitRows(
  target: CanvasRenderingContext2D,
  paint: (ctx: CanvasRenderingContext2D) => void,
): boolean {
  const { width, height } = target.canvas;
  const source = document.createElement("canvas");
  source.width = width;
  source.height = height * 4;
  const half = document.createElement("canvas");
  half.width = width;
  half.height = height * 2;
  const ctx = source.getContext("2d");
  const intermediate = half.getContext("2d");
  if (!ctx || !intermediate) return false;

  ctx.scale(1, 4);
  paint(ctx);
  // Two 2:1 passes average all four vertical samples and preserve horizontal pixels.
  intermediate.drawImage(source, 0, 0, width, half.height);
  target.drawImage(half, 0, 0, width, height);
  return true;
}
