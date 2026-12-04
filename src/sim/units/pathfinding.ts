/**
 * Grid pathfinding on the tile passability grid.
 *  - A* (octile, 8-way, no corner cutting) for single units.
 *  - Flow fields (Dijkstra from the goal over the whole grid) for group moves:
 *    one field serves every unit heading to the same tile.
 * All scratch storage is typed arrays reused across calls; generation counters
 * avoid clearing them per search.
 */

const SQRT2 = Math.SQRT2;
const DX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const DY = [0, 0, 1, -1, 1, -1, 1, -1] as const;
const STEP = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2] as const;

/** Binary min-heap of (node, key) with lazy deletion. */
class MinHeap {
  nodes: Int32Array;
  keys: Float64Array;
  size = 0;
  constructor(capacity: number) {
    this.nodes = new Int32Array(capacity);
    this.keys = new Float64Array(capacity);
  }
  clear(): void {
    this.size = 0;
  }
  push(node: number, key: number): void {
    if (this.size === this.nodes.length) {
      const n = new Int32Array(this.size * 2);
      n.set(this.nodes);
      const k = new Float64Array(this.size * 2);
      k.set(this.keys);
      this.nodes = n;
      this.keys = k;
    }
    let i = this.size++;
    const nodes = this.nodes;
    const keys = this.keys;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pk = keys[p] as number;
      if (pk < key || (pk === key && (nodes[p] as number) <= node)) break;
      nodes[i] = nodes[p] as number;
      keys[i] = pk;
      i = p;
    }
    nodes[i] = node;
    keys[i] = key;
  }
  /** Pops the minimum node; caller checks size > 0 first. */
  pop(): number {
    const nodes = this.nodes;
    const keys = this.keys;
    const top = nodes[0] as number;
    const n = --this.size;
    if (n > 0) {
      const lastN = nodes[n] as number;
      const lastK = keys[n] as number;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        let c = l;
        if (r < n) {
          const lk = keys[l] as number;
          const rk = keys[r] as number;
          if (rk < lk || (rk === lk && (nodes[r] as number) < (nodes[l] as number))) c = r;
        }
        const ck = keys[c] as number;
        if (ck > lastK || (ck === lastK && (nodes[c] as number) >= lastN)) break;
        nodes[i] = nodes[c] as number;
        keys[i] = ck;
        i = c;
      }
      nodes[i] = lastN;
      keys[i] = lastK;
    }
    return top;
  }
}

function canStep(passable: Uint8Array, w: number, x: number, y: number, d: number): boolean {
  const nx = x + DX[d];
  const ny = y + DY[d];
  if (!passable[ny * w + nx]) return false;
  if (d >= 4) {
    // diagonal: both orthogonal neighbours must be open (no corner cutting)
    if (!passable[y * w + nx] || !passable[ny * w + x]) return false;
  }
  return true;
}

export class PathFinder {
  private g: Float64Array;
  private parent: Int32Array;
  private seen: Uint32Array;
  private closed: Uint32Array;
  private gen = 0;
  private heap: MinHeap;
  /** Instrumentation: nodes expanded by the last search. */
  lastExpanded = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    const n = width * height;
    this.g = new Float64Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new MinHeap(n);
  }

  /**
   * Finds a path from tile `start` to tile `goal`. Writes tile indices
   * (excluding start, including goal) into `out`. If the goal is unreachable,
   * paths to the explored tile closest to it and returns false.
   */
  find(passable: Uint8Array, start: number, goal: number, out: number[], maxExpand = this.width * this.height): boolean {
    out.length = 0;
    const w = this.width;
    const h = this.height;
    if (start === goal) return true;
    this.gen = (this.gen + 1) >>> 0;
    if (this.gen === 0) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.gen = 1;
    }
    const gen = this.gen;
    const gx = goal % w;
    const gy = (goal / w) | 0;
    const heur = (i: number) => {
      const dx = Math.abs((i % w) - gx);
      const dy = Math.abs(((i / w) | 0) - gy);
      return dx > dy ? dx + (SQRT2 - 1) * dy : dy + (SQRT2 - 1) * dx;
    };
    const heap = this.heap;
    heap.clear();
    this.g[start] = 0;
    this.parent[start] = -1;
    this.seen[start] = gen;
    heap.push(start, heur(start));
    let best = start;
    let bestH = heur(start);
    let expanded = 0;
    let found = false;
    while (heap.size > 0) {
      const cur = heap.pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      expanded++;
      if (cur === goal) {
        found = true;
        break;
      }
      const hc = heur(cur);
      if (hc < bestH) {
        bestH = hc;
        best = cur;
      }
      if (expanded >= maxExpand) break;
      const x = cur % w;
      const y = (cur / w) | 0;
      const gc = this.g[cur] as number;
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (this.closed[ni] === gen) continue;
        if (!canStep(passable, w, x, y, d)) continue;
        const ng = gc + STEP[d];
        if (this.seen[ni] !== gen || ng < (this.g[ni] as number)) {
          this.seen[ni] = gen;
          this.g[ni] = ng;
          this.parent[ni] = cur;
          heap.push(ni, ng + heur(ni));
        }
      }
    }
    this.lastExpanded = expanded;
    let node = found ? goal : best;
    while (node !== start && node >= 0) {
      out.push(node);
      node = this.parent[node] as number;
    }
    out.reverse();
    return found;
  }
}

/** Straight-line walkability for a body of radius `r`, sampled every 0.25 tiles. */
export function lineClear(
  passable: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 1e-9) return true;
  const px = (-dy / len) * r;
  const py = (dx / len) * r;
  const steps = Math.ceil(len / 0.25);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    if (!open(passable, w, h, x, y) || !open(passable, w, h, x + px, y + py) || !open(passable, w, h, x - px, y - py))
      return false;
  }
  return true;
}

function open(passable: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= w || ty >= h) return false;
  return passable[ty * w + tx] === 1;
}

/** Removes waypoints that can be skipped with a clear straight line (string pulling). */
export function smoothPath(passable: Uint8Array, w: number, h: number, sx: number, sy: number, path: number[], r: number): void {
  if (path.length < 2) return;
  const outPath: number[] = [];
  let ax = sx;
  let ay = sy;
  let i = 0;
  while (i < path.length) {
    let j = path.length - 1;
    // furthest waypoint visible from the anchor
    for (; j > i; j--) {
      const t = path[j] as number;
      if (lineClear(passable, w, h, ax, ay, (t % w) + 0.5, Math.floor(t / w) + 0.5, r)) break;
    }
    const t = path[j] as number;
    outPath.push(t);
    ax = (t % w) + 0.5;
    ay = Math.floor(t / w) + 0.5;
    i = j + 1;
  }
  path.length = 0;
  for (const t of outPath) path.push(t);
}

// ── Flow fields ─────────────────────────────────────────────────────────────

export interface FlowField {
  goal: number;
  passVersion: number;
  dist: Float32Array;
}

const flowHeapCache = new Map<number, MinHeap>();

export function buildFlowField(passable: Uint8Array, w: number, h: number, goal: number, passVersion: number): FlowField {
  const n = w * h;
  const dist = new Float32Array(n).fill(Infinity);
  let heap = flowHeapCache.get(n);
  if (!heap) {
    heap = new MinHeap(n);
    flowHeapCache.set(n, heap);
  }
  heap.clear();
  dist[goal] = 0;
  heap.push(goal, 0);
  while (heap.size > 0) {
    const cur = heap.pop();
    const dc = dist[cur] as number;
    const x = cur % w;
    const y = (cur / w) | 0;
    for (let d = 0; d < 8; d++) {
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      // Reverse edge: moving from (nx,ny) to (x,y) must be legal; the grid is symmetric.
      if (!canStep(passable, w, x, y, d)) continue;
      const ni = ny * w + nx;
      const nd = dc + STEP[d];
      if (nd < (dist[ni] as number)) {
        dist[ni] = nd;
        heap.push(ni, nd);
      }
    }
  }
  return { goal, passVersion, dist };
}

/** The neighbour tile that descends the flow field from `tile`, or -1 at the goal / unreachable. */
export function flowNext(field: FlowField, passable: Uint8Array, w: number, h: number, tile: number): number {
  const here = field.dist[tile] as number;
  if (!(here < Infinity) || here === 0) return -1;
  const x = tile % w;
  const y = (tile / w) | 0;
  let best = -1;
  let bestD = here;
  for (let d = 0; d < 8; d++) {
    const nx = x + DX[d];
    const ny = y + DY[d];
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    if (!canStep(passable, w, x, y, d)) continue;
    const ni = ny * w + nx;
    const nd = field.dist[ni] as number;
    if (nd < bestD) {
      bestD = nd;
      best = ni;
    }
  }
  return best;
}
