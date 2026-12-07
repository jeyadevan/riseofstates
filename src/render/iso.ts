/**
 * Isometric (2:1) projection shared by the renderer, camera and minimap.
 *
 * The sim works on a square tile grid. On screen each tile is a diamond
 * `2 * ISO_HW` wide and `2 * ISO_HH` tall at zoom 1: +x runs down-right,
 * +y runs down-left. "Iso pixels" are screen pixels at zoom 1 before the
 * camera offset; "ground pixels" are tiles × TILE_PX (what the sim's
 * world-pixel helpers and the camera API exchange).
 */
import { TILE_PX } from '../sim/config';

/** Half a tile's diamond width, in iso pixels. */
export const ISO_HW = TILE_PX;
/** Half a tile's diamond height, in iso pixels. */
export const ISO_HH = TILE_PX / 2;

/** Tile coordinates → iso pixels. */
export function tileToIso(x: number, y: number): { x: number; y: number } {
  return { x: (x - y) * ISO_HW, y: (x + y) * ISO_HH };
}

/** Iso pixels → tile coordinates. */
export function isoToTile(ix: number, iy: number): { x: number; y: number } {
  return { x: (ix / ISO_HW + iy / ISO_HH) / 2, y: (iy / ISO_HH - ix / ISO_HW) / 2 };
}

/** Ground pixels → iso pixels (ISO_HW === TILE_PX, so this is a pure shear). */
export function groundToIso(gx: number, gy: number): { x: number; y: number } {
  return { x: gx - gy, y: (gx + gy) / 2 };
}

/** Iso pixels → ground pixels. */
export function isoToGround(ix: number, iy: number): { x: number; y: number } {
  return { x: iy + ix / 2, y: iy - ix / 2 };
}

/** A circle of radius `r` tiles on the ground is an ellipse of these radii in iso pixels. */
export function groundEllipse(r: number): { rx: number; ry: number } {
  return { rx: r * ISO_HW * Math.SQRT2, ry: r * ISO_HH * Math.SQRT2 };
}
