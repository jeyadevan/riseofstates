/**
 * Oil seeps: the patches of oil ground an Oil Well is built beside, found
 * from the terrain (it never changes in a match, so a map's seeps are worked
 * out once).
 */
import { RESOURCE_ADJACENCY } from '../config';
import { T_OIL, type TileMap } from './tiles';

export interface Seep {
  /** Its tiles (row by row indices), ascending. */
  tiles: number[];
  /** Its centre, in tiles. */
  x: number;
  y: number;
  /** Tiles from the centre to its farthest tile's far corner. */
  r: number;
}

const found = new WeakMap<Uint8Array, Seep[]>();

/** The map's seeps: oil tiles that touch (side by side) make one, in the order of their first tile. */
export function oilSeeps(map: TileMap): Seep[] {
  const known = found.get(map.terrain);
  if (known) return known;
  const { width, height, terrain } = map;
  const seen = new Uint8Array(width * height);
  const seeps: Seep[] = [];
  for (let start = 0; start < terrain.length; start++) {
    if (terrain[start] !== T_OIL || seen[start]) continue;
    const tiles: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      tiles.push(i);
      const x = i % width;
      const y = (i - x) / width;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (terrain[j] === T_OIL && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    tiles.sort((a, b) => a - b);
    let sx = 0;
    let sy = 0;
    for (const i of tiles) {
      sx += (i % width) + 0.5;
      sy += Math.floor(i / width) + 0.5;
    }
    const cx = sx / tiles.length;
    const cy = sy / tiles.length;
    let r = 0;
    for (const i of tiles) r = Math.max(r, Math.hypot(Math.abs((i % width) + 0.5 - cx) + 0.5, Math.abs(Math.floor(i / width) + 0.5 - cy) + 0.5));
    seeps.push({ tiles, x: cx, y: cy, r });
  }
  found.set(terrain, seeps);
  return seeps;
}

/** Does a building of `size` at (tx, ty) stand near enough to the seep to draw oil from it (the placement rule)? */
export function seepFeeds(map: { width: number }, seep: Seep, tx: number, ty: number, size: number): boolean {
  const reach = RESOURCE_ADJACENCY;
  return seep.tiles.some((i) => {
    const x = i % map.width;
    const y = (i - x) / map.width;
    return x >= tx - reach && x < tx + size + reach && y >= ty - reach && y < ty + size + reach;
  });
}
