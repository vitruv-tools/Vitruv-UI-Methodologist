/** A class box in diagram content coordinates. */
export interface MinimapBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Maps content coordinates to the minimap: `map = (content - min) * scale + d`. */
export interface MinimapFit {
  minX: number;
  minY: number;
  scale: number;
  dx: number;
  dy: number;
}

const PADDING = 8;
/** A diagram with only a few classes is not blown up beyond this scale. */
const MAX_SCALE = 0.25;

/** Scales and centers all boxes so the whole diagram fits into a map of the given size. */
export function fitMinimapContent(boxes: ReadonlyArray<MinimapBox>, mapW: number, mapH: number): MinimapFit {
  if (boxes.length === 0) return { minX: 0, minY: 0, scale: MAX_SCALE, dx: PADDING, dy: PADDING };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of boxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const scale = Math.min(
    MAX_SCALE,
    (mapW - 2 * PADDING) / contentW,
    (mapH - 2 * PADDING) / contentH,
  );
  return {
    minX,
    minY,
    scale,
    dx: (mapW - contentW * scale) / 2,
    dy: (mapH - contentH * scale) / 2,
  };
}

/** Inverse of the fit: the content point under a minimap point. */
export function minimapToContent(fit: MinimapFit, mapX: number, mapY: number): { x: number; y: number } {
  return {
    x: fit.minX + (mapX - fit.dx) / fit.scale,
    y: fit.minY + (mapY - fit.dy) / fit.scale,
  };
}
