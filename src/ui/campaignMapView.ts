/**
 * The campaign map's pan and zoom. `zoom` is screen pixels per grid cell and
 * (x, y) is the grid point at the screen's top-left corner.
 */
import { pinchStep } from '../game/touch';

export interface MapView {
  x: number;
  y: number;
  zoom: number;
}

export const MAX_ZOOM = 24;
/** Room left round the world when it is fitted to the window, as a share of the window. */
const MARGIN = 0.04;

/** The grid rectangle [x0, x1) × [y0, y1) centred in a w × h window, with a margin on its tighter side. */
function fitRect(x0: number, y0: number, x1: number, y1: number, w: number, h: number): MapView {
  const zoom = Math.max(1e-6, Math.min((w * (1 - 2 * MARGIN)) / (x1 - x0), (h * (1 - 2 * MARGIN)) / (y1 - y0)));
  return { x: (x0 + x1) / 2 - w / 2 / zoom, y: (y0 + y1) / 2 - h / 2 / zoom, zoom };
}

/** The whole grid, centred, with a margin on its tighter side. */
export function fitView(gridW: number, gridH: number, w: number, h: number): MapView {
  return fitRect(0, 0, gridW, gridH, w, h);
}

/** The smallest rectangle of cells holding all the land (the whole grid if there is none). */
export function landBounds(grid: { w: number; h: number; cells: readonly number[] }): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = grid.w;
  let y0 = grid.h;
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < grid.cells.length; i++) {
    if ((grid.cells[i] as number) < 0) continue;
    const x = i % grid.w;
    const y = Math.floor(i / grid.w);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + 1);
    y1 = Math.max(y1, y + 1);
  }
  return x1 > x0 ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: grid.w, y1: grid.h };
}

/** The land, centred and as large as the window allows: where the map opens. */
export function fitLand(grid: { w: number; h: number; cells: readonly number[] }, w: number, h: number): MapView {
  const b = landBounds(grid);
  return fitRect(b.x0, b.y0, b.x1, b.y1, w, h);
}

export function screenToCell(v: MapView, sx: number, sy: number): { x: number; y: number } {
  return { x: v.x + sx / v.zoom, y: v.y + sy / v.zoom };
}

/** Zooms by `factor` about the screen point (sx, sy), between a little under the fitted zoom and MAX_ZOOM. */
export function zoomAt(v: MapView, sx: number, sy: number, factor: number, fit: MapView): MapView {
  const zoom = Math.min(MAX_ZOOM, Math.max(fit.zoom * 0.8, v.zoom * factor));
  const at = screenToCell(v, sx, sy);
  return { x: at.x - sx / zoom, y: at.y - sy / zoom, zoom };
}

/** The map follows a drag of (dx, dy) screen pixels. */
export function panBy(v: MapView, dx: number, dy: number): MapView {
  return { x: v.x - dx / v.zoom, y: v.y - dy / v.zoom, zoom: v.zoom };
}

/** Two fingers moved from (a0, b0) to (a1, b1): the map follows their midpoint and zooms by their spread. */
export function pinchView(v: MapView, a0: Point, b0: Point, a1: Point, b1: Point, fit: MapView): MapView {
  const p = pinchStep(a0, b0, a1, b1);
  return zoomAt(panBy(v, p.dx, p.dy), p.cx, p.cy, p.factor, fit);
}

interface Point {
  x: number;
  y: number;
}
