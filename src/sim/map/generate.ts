/**
 * Deterministic map generation. Same seed → byte-identical map, always.
 * Uses only integer RNG output and +,−,×,÷ (no trig), so results are
 * identical on every JS engine.
 */
import { MAP_HEIGHT, MAP_WIDTH, START_INSET } from '../config';
import { createRng, nextFloat, type Rng } from '../rng';
import type { TilePos } from '../types';
import { T_FOREST, T_GRASS, T_HILLS, T_MOUNTAIN, T_WATER, terrainPassable, type TileMap } from './tiles';

export interface GeneratedMap extends TileMap {
  seed: number;
  starts: TilePos[];
}

function makeLattice(rng: Rng, w: number, h: number, cell: number) {
  const gw = Math.ceil(w / cell) + 2;
  const gh = Math.ceil(h / cell) + 2;
  const values = new Float64Array(gw * gh);
  for (let i = 0; i < values.length; i++) values[i] = nextFloat(rng);
  return { gw, cell, values };
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function sampleLattice(l: ReturnType<typeof makeLattice>, x: number, y: number): number {
  const fx = x / l.cell;
  const fy = y / l.cell;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const v = l.values;
  const a = v[y0 * l.gw + x0] as number;
  const b = v[y0 * l.gw + x0 + 1] as number;
  const c = v[(y0 + 1) * l.gw + x0] as number;
  const d = v[(y0 + 1) * l.gw + x0 + 1] as number;
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}

function fractal(rng: Rng, w: number, h: number, octaves: readonly [number, number][]): Float64Array {
  const out = new Float64Array(w * h);
  for (const [cell, amp] of octaves) {
    const l = makeLattice(rng, w, h, cell);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] += sampleLattice(l, x, y) * amp;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < out.length; i++) {
    const v = out[i] as number;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  for (let i = 0; i < out.length; i++) out[i] = ((out[i] as number) - lo) / span;
  return out;
}

/** Copy the first half onto the second, rotated 180°, so both starts are fair. */
function mirror(terrain: Uint8Array): void {
  const n = terrain.length;
  for (let i = 0; i < n >> 1; i++) terrain[n - 1 - i] = terrain[i] as number;
}

function stamp(map: TileMap, cx: number, cy: number, r: number, t: number): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) map.terrain[y * map.width + x] = t;
    }
}

function reachable(map: TileMap, from: TilePos, to: TilePos): boolean {
  const { width, height, terrain } = map;
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const start = from.ty * width + from.tx;
  const goal = to.ty * width + to.tx;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const i = queue[head++] as number;
    if (i === goal) return true;
    const x = i % width;
    const y = (i / width) | 0;
    const nbrs = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
    for (const j of nbrs) {
      if (j < 0 || seen[j] || !terrainPassable(terrain[j] as number)) continue;
      seen[j] = 1;
      queue[tail++] = j;
    }
  }
  return false;
}

export function generateMap(seed: number, width = MAP_WIDTH, height = MAP_HEIGHT): GeneratedMap {
  const rng = createRng((seed ^ 0x9e3779b9) >>> 0);
  const elevation = fractal(rng, width, height, [
    [24, 1],
    [10, 0.5],
    [5, 0.25],
  ]);
  const moisture = fractal(rng, width, height, [
    [14, 1],
    [6, 0.45],
  ]);
  const terrain = new Uint8Array(width * height);
  for (let i = 0; i < terrain.length; i++) {
    const e = elevation[i] as number;
    const m = moisture[i] as number;
    let t = T_GRASS;
    if (e < 0.2) t = T_WATER;
    else if (e > 0.86) t = T_MOUNTAIN;
    else if (e > 0.72) t = T_HILLS;
    else if (m > 0.62) t = T_FOREST;
    terrain[i] = t;
  }
  const map: GeneratedMap = { seed, width, height, terrain, starts: [] };

  const s0: TilePos = { tx: START_INSET, ty: START_INSET };
  const s1: TilePos = { tx: width - 1 - START_INSET, ty: height - 1 - START_INSET };
  map.starts = [s0, s1];

  // Fair, playable start: open ground around the city, wood and hills within
  // the starting border so the opening economy is always possible.
  stamp(map, s0.tx + 1, s0.ty + 1, 7, T_GRASS);
  stamp(map, s0.tx + 9, s0.ty - 1, 2.6, T_FOREST);
  stamp(map, s0.tx - 2, s0.ty + 9, 2.2, T_HILLS);
  stamp(map, s0.tx + 6, s0.ty + 7, 1.8, T_FOREST);
  mirror(terrain);

  if (!reachable(map, s0, s1)) {
    // Carve a corridor from the first start to the centre; mirroring carves the other half.
    const cx = width / 2;
    const cy = height / 2;
    const steps = Math.ceil(Math.max(Math.abs(cx - s0.tx), Math.abs(cy - s0.ty)));
    for (let k = 0; k <= steps; k++) {
      const x = s0.tx + ((cx - s0.tx) * k) / steps;
      const y = s0.ty + ((cy - s0.ty) * k) / steps;
      stamp(map, x, y, 1.6, T_GRASS);
    }
    mirror(terrain);
  }
  return map;
}
