/**
 * Deterministic map generation. Same seed → byte-identical map, always.
 * Uses only integer RNG output and +,−,×,÷ (no trig), so results are
 * identical on every JS engine.
 */
import { MAP_HEIGHT, MAP_SIZE_FOUR, MAP_WIDTH, START_INSET } from '../config';
import { createRng, nextFloat, type Rng } from '../rng';
import type { TilePos } from '../types';
import { T_FOREST, T_GRASS, T_HILLS, T_MOUNTAIN, T_OIL, T_WATER, terrainPassable, type TileMap } from './tiles';

export interface GeneratedMap extends TileMap {
  seed: number;
  starts: TilePos[];
}

/**
 * The lie of the land: one continent with a sea in the middle, or islands
 * (each side on its own, with smaller islands between to fight over), where
 * armies cross the water only by ship.
 */
export type MapKind = 'continent' | 'islands';
export const MAP_KINDS: readonly MapKind[] = ['continent', 'islands'];

/**
 * How many starts a map is laid out for: two in opposite corners (the map
 * turned 180° onto itself), or one in each corner (the top-left quarter turned
 * 90° three times; the map must be square). A match for three uses the
 * four-corner map with one corner left empty.
 */
export type Seats = 2 | 4;

export function seatsFor(players: number): Seats {
  return players > 2 ? 4 : 2;
}

/** The layout a map was made for, read from its starts. */
export function seatsOf(starts: readonly TilePos[]): Seats {
  return starts.length > 2 ? 4 : 2;
}

/**
 * The tiles that share a tile's terrain under the map's symmetry, the tile
 * itself first: its point mirror, or its three quarter turns about the centre.
 */
export function orbit(i: number, width: number, height: number, seats: Seats): number[] {
  const n = width * height;
  if (seats === 2) return i === n - 1 - i ? [i] : [i, n - 1 - i];
  const x = i % width;
  const y = (i / width) | 0;
  return [i, x * width + (width - 1 - y), (height - 1 - y) * width + (width - 1 - x), (height - 1 - x) * width + y];
}

/** Is this tile the one its orbit is made from (in the first half, or the top-left quarter)? */
export function inFirstPart(i: number, width: number, height: number, seats: Seats): boolean {
  if (seats === 2) return i < (width * height) / 2;
  return i % width < width / 2 && ((i / width) | 0) < height / 2;
}

/** The starts, in turn order: opposite corners, or every corner clockwise from the top left. */
function startsFor(width: number, height: number, seats: Seats): TilePos[] {
  const a = START_INSET;
  const s: TilePos[] = [{ tx: a, ty: a }];
  if (seats === 4) s.push({ tx: width - 1 - a, ty: a });
  s.push({ tx: width - 1 - a, ty: height - 1 - a });
  if (seats === 4) s.push({ tx: a, ty: height - 1 - a });
  return s;
}

/** A match's map: the classic size for two, a larger four-corner one for three or four. */
export function matchMap(seed: number, kind: MapKind = 'continent', players = 2): GeneratedMap {
  const seats = seatsFor(players);
  return seats === 4 ? generateMap(seed, MAP_SIZE_FOUR, MAP_SIZE_FOUR, kind, 4) : generateMap(seed, MAP_WIDTH, MAP_HEIGHT, kind, 2);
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

/** Copy the first half (or quarter) onto the rest, turned about the centre, so every start is fair. */
function mirror(map: TileMap, seats: Seats): void {
  const { width, height, terrain } = map;
  const n = width * height;
  for (let i = 0; i < n; i++) {
    if (!inFirstPart(i, width, height, seats)) continue;
    for (const j of orbit(i, width, height, seats)) terrain[j] = terrain[i] as number;
  }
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

/** Like stamp, but only over open land (never water or mountain). */
function stampOn(map: TileMap, cx: number, cy: number, r: number, t: number): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const i = y * map.width + x;
      const was = map.terrain[i];
      if (was === T_WATER || was === T_MOUNTAIN) continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) map.terrain[i] = t;
    }
}

/** Stamp a run of circles along the segment (x0, y0)–(x1, y1), one per half tile. */
function carveLine(map: TileMap, x0: number, y0: number, x1: number, y1: number, r: number, t: number, rng?: Rng): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
  for (let k = 0; k <= steps; k++) {
    const x = x0 + ((x1 - x0) * k) / steps;
    const y = y0 + ((y1 - y0) * k) / steps;
    stamp(map, x, y, rng ? r + nextFloat(rng) * 0.6 : r, t);
  }
}

/**
 * Open water for fleets: a sea in the middle of the map with a ragged shore,
 * and an inlet winding from it to within a short walk of the first start
 * (mirroring gives the second start its own). A dock at home reaches the sea.
 */
function carveSea(map: TileMap, rng: Rng, s0: TilePos): void {
  const c = (map.width - 1) / 2;
  stamp(map, c, c, 9, T_WATER);
  for (let k = 0; k < 10; k++) {
    const ox = (nextFloat(rng) - 0.5) * 20;
    const oy = (nextFloat(rng) - 0.5) * 20;
    stamp(map, c + ox, c + oy, 3 + nextFloat(rng) * 3, T_WATER);
  }
  const pts: [number, number][] = [
    [c, c],
    [c - 13 + nextFloat(rng) * 3, c - 17 + nextFloat(rng) * 3],
    [c - 25 + nextFloat(rng) * 3, c - 26 + nextFloat(rng) * 3],
    [s0.tx + 10, s0.ty + 8],
  ];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as [number, number];
    const b = pts[i + 1] as [number, number];
    carveLine(map, a[0], a[1], b[0], b[1], 1.7, T_WATER, rng);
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

/** Open land smaller than this, shut in by forest, is grown over rather than given a track. */
const POCKET = 5;

/**
 * Forest stops armies, so make sure no open land is cut off by it: tiny
 * clearings shut in by trees are grown over, and every larger stretch of open
 * land is joined to the land around the first start by a track two tiles wide
 * cleared through the shortest run of forest. Land cut off by water or
 * mountains only is left alone (ships carry troops there). Each change is
 * made to a tile and to its images under the map's symmetry, so a symmetric
 * map stays symmetric. Deterministic, and changes nothing on a map it has
 * already been run on.
 */
export function openLand(map: TileMap, from: TilePos, seats: Seats = 2): void {
  const { width, height, terrain } = map;
  const n = width * height;
  const walk = (i: number) => terrainPassable(terrain[i] as number);
  const set = (i: number, t: number) => {
    for (const j of orbit(i, width, height, seats)) terrain[j] = t;
  };
  const nbrs = (i: number, out: number[]) => {
    const x = i % width;
    const y = (i / width) | 0;
    out[0] = x > 0 ? i - 1 : -1;
    out[1] = x < width - 1 ? i + 1 : -1;
    out[2] = y > 0 ? i - width : -1;
    out[3] = y < height - 1 ? i + width : -1;
  };
  const nb = [0, 0, 0, 0];
  const queue = new Int32Array(n);

  // 1. grow over small clearings (the start's own land is never small)
  const label = new Int32Array(n);
  let next = 0;
  for (let s = 0; s < n; s++) {
    if (label[s] || !walk(s)) continue;
    next++;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    label[s] = next;
    while (head < tail) {
      nbrs(queue[head++] as number, nb);
      for (const j of nb) {
        if (j < 0 || label[j] || !walk(j)) continue;
        label[j] = next;
        queue[tail++] = j;
      }
    }
    if (tail < POCKET) {
      // a pocket in the woods: only if forest is all that shuts it in
      let woods = true;
      for (let k = 0; k < tail && woods; k++) {
        nbrs(queue[k] as number, nb);
        for (const j of nb) if (j >= 0 && !walk(j) && terrain[j] !== T_FOREST) woods = false;
      }
      if (woods) for (let k = 0; k < tail; k++) set(queue[k] as number, T_FOREST);
    }
  }

  // 2. join every other stretch of open land to the start's, nearest first
  const linked = new Uint8Array(n);
  const flood = (s: number) => {
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    linked[s] = 1;
    while (head < tail) {
      nbrs(queue[head++] as number, nb);
      for (const j of nb) {
        if (j < 0 || linked[j] || !walk(j)) continue;
        linked[j] = 1;
        queue[tail++] = j;
      }
    }
  };
  const start = from.ty * width + from.tx;
  if (!walk(start)) return;
  flood(start);
  const parent = new Int32Array(n);
  for (;;) {
    // breadth-first through forest from all linked land; the first open tile reached is the nearest cut-off land
    parent.fill(-2);
    let head = 0;
    let tail = 0;
    for (let i = 0; i < n; i++)
      if (linked[i]) {
        parent[i] = -1;
        queue[tail++] = i;
      }
    let found = -1;
    while (head < tail && found < 0) {
      const i = queue[head++] as number;
      nbrs(i, nb);
      for (const j of nb) {
        if (j < 0 || parent[j] !== -2) continue;
        const t = terrain[j] as number;
        if (t !== T_FOREST && !walk(j)) continue;
        parent[j] = i;
        if (walk(j)) {
          found = j;
          break;
        }
        queue[tail++] = j;
      }
    }
    if (found < 0) return;
    // clear the track, two tiles wide, back to the linked land, then link all it opens
    for (let i = parent[found] as number; i >= 0 && !linked[i]; i = parent[i] as number)
      for (const k of [i, i + 1, i + width])
        if (k < n && terrain[k] === T_FOREST && !(k === i + 1 && k % width === 0)) set(k, T_GRASS);
    linked.fill(0);
    flood(start);
  }
}

/** The features every start gets, the same on any map: open ground, two groves, hills and an oil seep. */
function homeFeatures(map: TileMap, s0: TilePos): void {
  stamp(map, s0.tx + 1, s0.ty + 1, 7, T_GRASS);
  stamp(map, s0.tx + 9, s0.ty - 1, 2.6, T_FOREST);
  stamp(map, s0.tx - 2, s0.ty + 9, 2.2, T_HILLS);
  stamp(map, s0.tx + 6, s0.ty + 7, 1.8, T_FOREST);
  stamp(map, s0.tx + 3, s0.ty - 8, 1.5, T_OIL);
}

/**
 * Islands: each start on a home island in its corner, with a bay reaching in
 * close to the city for its first harbour, and a small stepping stone off
 * each home. For two: a large island in each of the other two corners and one
 * in the middle on each side. For four: an island off each home toward the
 * next corner, and four round the middle. Everything else is one sea, so any
 * dock reaches any shore. Built on the first half (or quarter) and turned
 * onto the rest, like the continent.
 */
function generateIslands(seed: number, width: number, height: number, seats: Seats): GeneratedMap {
  const rng = createRng((seed ^ 0x51ed270b) >>> 0);
  const ragged = fractal(rng, width, height, [
    [7, 1],
    [3, 0.5],
  ]);
  const hills = fractal(rng, width, height, [
    [9, 1],
    [4, 0.4],
  ]);
  const woods = fractal(rng, width, height, [
    [11, 1],
    [5, 0.45],
  ]);
  const starts = startsFor(width, height, seats);
  const s0 = starts[0] as TilePos;
  const jitter = (k: number) => (nextFloat(rng) - 0.5) * 2 * k;
  // [x, y, radius]; all in the first part (top half, or top-left quarter) so turning it makes the others'
  const islands: [number, number, number][] =
    seats === 4
      ? [
          [START_INSET - 2, START_INSET - 2, 18],
          [width / 2 - 14 + jitter(2), 16 + jitter(2), 9 + jitter(1)],
          [width / 2 - 14 + jitter(2), height / 2 - 14 + jitter(2), 7 + jitter(1)],
          [START_INSET + 22 + jitter(2), START_INSET + 26 + jitter(2), 5.5 + jitter(0.8)],
        ]
      : [
          [START_INSET - 2, START_INSET - 2, 18],
          [width - 28 + jitter(3), 26 + jitter(3), 11 + jitter(1.5)],
          [width / 2 + jitter(4), height / 2 - 14 + jitter(2), 8 + jitter(1)],
          [START_INSET + 22 + jitter(2), START_INSET + 26 + jitter(2), 5.5 + jitter(0.8)],
        ];
  const terrain = new Uint8Array(width * height).fill(T_WATER);
  for (let y = 2; y < height - 2; y++)
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      const rough = ((ragged[i] as number) - 0.5) * 0.55;
      let land = false;
      for (const [cx, cy, r] of islands) {
        const d2 = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) / (r * r);
        if (d2 < (1 + rough) * (1 + rough)) land = true;
      }
      if (!land) continue;
      const e = hills[i] as number;
      terrain[i] = e > 0.9 ? T_MOUNTAIN : e > 0.74 ? T_HILLS : (woods[i] as number) > 0.58 ? T_FOREST : T_GRASS;
    }
  const map: GeneratedMap = { seed, width, height, terrain, starts };
  homeFeatures(map, s0);
  // the bay: open ground where it comes ashore, then water out to the sea
  stampOn(map, s0.tx + 10, s0.ty + 8, 4.5, T_GRASS);
  carveLine(map, s0.tx + 10, s0.ty + 8, s0.tx + 24, s0.ty + 22, 1.7, T_WATER, rng);
  // the other islands: a clearing at the heart, and oil on the bigger ones
  for (const [cx, cy, r] of islands.slice(1)) {
    stampOn(map, cx, cy, 2, T_GRASS);
    if (r >= 7) stampOn(map, cx + jitter(r / 3), cy + jitter(r / 3), 1.4, T_OIL);
  }
  mirror(map, seats);
  openLand(map, s0, seats);
  for (const [cx, cy] of islands.slice(1)) openLand(map, { tx: Math.floor(cx), ty: Math.floor(cy) }, seats);
  return map;
}

/** A map laid out for two starts (any size) or four (a square map; see Seats). */
export function generateMap(seed: number, width = MAP_WIDTH, height = MAP_HEIGHT, kind: MapKind = 'continent', seats: Seats = 2): GeneratedMap {
  if (seats === 4 && width !== height) throw new Error('A four-corner map must be square');
  if (kind === 'islands') return generateIslands(seed, width, height, seats);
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
  const starts = startsFor(width, height, seats);
  const map: GeneratedMap = { seed, width, height, terrain, starts };
  const s0 = starts[0] as TilePos;

  // open ground where the inlet comes ashore near home, so there is room for a harbour
  // (forest cannot be built on)
  stampOn(map, s0.tx + 10, s0.ty + 8, 4.5, T_GRASS);
  carveSea(map, rng, s0);

  // Fair, playable start: open ground around the city, wood and hills within
  // the starting border so the opening economy is always possible.
  homeFeatures(map, s0);
  // oil: one seep inside the home border (above), and a few out in the contested land
  for (let k = 0; k < 3; k++) {
    const x = 8 + Math.floor(nextFloat(rng) * ((seats === 4 ? width / 2 - 4 : width - 8) - 8));
    const y = 30 + Math.floor(nextFloat(rng) * (height / 2 - 34));
    stampOn(map, x, y, 1.4, T_OIL);
  }
  mirror(map, seats);
  openLand(map, s0, seats);

  if (starts.some((s) => !reachable(map, s0, s))) {
    // The sea holds the middle, so the road goes round it.
    const mid = height / 2 - 1;
    if (seats === 4) {
      // Along the top to the middle column, and down the side to the middle
      // row: each corner's road meets the next corner's at the quarter line.
      carveLine(map, s0.tx, s0.ty, width / 2 - 1, s0.ty, 1.6, T_GRASS);
      carveLine(map, s0.tx, s0.ty, s0.tx, mid, 1.6, T_GRASS);
    } else {
      // Down the first start's side, and across then down the far side.
      // Mirroring adds the other half; the two meet at the middle row.
      const far = width - 1 - s0.tx;
      carveLine(map, s0.tx, s0.ty, s0.tx, mid, 1.6, T_GRASS);
      carveLine(map, s0.tx, s0.ty, far, s0.ty, 1.6, T_GRASS);
      carveLine(map, far, s0.ty, far, mid, 1.6, T_GRASS);
    }
    mirror(map, seats);
    openLand(map, s0, seats);
  }
  return map;
}
