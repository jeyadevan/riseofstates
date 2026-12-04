/**
 * Uniform-grid spatial index over entity positions (in tiles).
 * Rebuilt once per tick with a counting sort: O(n), no per-tick allocation
 * once capacity has grown to fit. Radius queries visit only the cells the
 * query circle overlaps, so a query is O(r²) for uniform density and
 * independent of how many entities exist elsewhere.
 */
export class SpatialGrid {
  readonly cols: number;
  readonly rows: number;
  private cellStart: Int32Array;
  private cellFill: Int32Array;
  private ids: Int32Array;
  private xs: Float64Array;
  private ys: Float64Array;
  private cellOf: Int32Array;
  // staging (insertion order)
  private sIds: Int32Array;
  private sXs: Float64Array;
  private sYs: Float64Array;
  private count = 0;
  /** Instrumentation: entities examined by the last query. */
  lastExamined = 0;

  constructor(
    readonly widthTiles: number,
    readonly heightTiles: number,
    readonly cellSize: number,
    capacity = 512,
  ) {
    this.cols = Math.ceil(widthTiles / cellSize);
    this.rows = Math.ceil(heightTiles / cellSize);
    this.cellStart = new Int32Array(this.cols * this.rows + 1);
    this.cellFill = new Int32Array(this.cols * this.rows);
    this.ids = new Int32Array(capacity);
    this.xs = new Float64Array(capacity);
    this.ys = new Float64Array(capacity);
    this.cellOf = new Int32Array(capacity);
    this.sIds = new Int32Array(capacity);
    this.sXs = new Float64Array(capacity);
    this.sYs = new Float64Array(capacity);
  }

  get size(): number {
    return this.count;
  }

  begin(): void {
    this.count = 0;
  }

  add(id: number, x: number, y: number): void {
    if (this.count === this.sIds.length) this.grow();
    this.sIds[this.count] = id;
    this.sXs[this.count] = x;
    this.sYs[this.count] = y;
    this.count++;
  }

  finish(): void {
    const n = this.count;
    const cells = this.cols * this.rows;
    this.cellStart.fill(0);
    for (let i = 0; i < n; i++) {
      const c = this.cellIndex(this.sXs[i] as number, this.sYs[i] as number);
      this.cellOf[i] = c;
      this.cellStart[c + 1]++;
    }
    for (let c = 0; c < cells; c++) this.cellStart[c + 1] += this.cellStart[c] as number;
    this.cellFill.set(this.cellStart.subarray(0, cells));
    for (let i = 0; i < n; i++) {
      const c = this.cellOf[i] as number;
      const slot = this.cellFill[c]++;
      this.ids[slot] = this.sIds[i] as number;
      this.xs[slot] = this.sXs[i] as number;
      this.ys[slot] = this.sYs[i] as number;
    }
  }

  /**
   * Fills `out` with the ids of entities within `r` of (x, y), in ascending
   * id order (deterministic). Returns the count.
   */
  queryRadius(x: number, y: number, r: number, out: number[]): number {
    out.length = 0;
    const cs = this.cellSize;
    const c0 = Math.max(0, Math.floor((x - r) / cs));
    const c1 = Math.min(this.cols - 1, Math.floor((x + r) / cs));
    const r0 = Math.max(0, Math.floor((y - r) / cs));
    const r1 = Math.min(this.rows - 1, Math.floor((y + r) / cs));
    const r2 = r * r;
    let examined = 0;
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const c = row * this.cols + col;
        const end = this.cellStart[c + 1] as number;
        for (let k = this.cellStart[c] as number; k < end; k++) {
          examined++;
          const dx = (this.xs[k] as number) - x;
          const dy = (this.ys[k] as number) - y;
          if (dx * dx + dy * dy <= r2) out.push(this.ids[k] as number);
        }
      }
    }
    this.lastExamined = examined;
    if (out.length > 1) out.sort(ascending);
    return out.length;
  }

  private cellIndex(x: number, y: number): number {
    let col = Math.floor(x / this.cellSize);
    let row = Math.floor(y / this.cellSize);
    if (col < 0) col = 0;
    else if (col >= this.cols) col = this.cols - 1;
    if (row < 0) row = 0;
    else if (row >= this.rows) row = this.rows - 1;
    return row * this.cols + col;
  }

  private grow(): void {
    const cap = this.sIds.length * 2;
    const g32 = (a: Int32Array) => {
      const b = new Int32Array(cap);
      b.set(a);
      return b;
    };
    const g64 = (a: Float64Array) => {
      const b = new Float64Array(cap);
      b.set(a);
      return b;
    };
    this.sIds = g32(this.sIds);
    this.sXs = g64(this.sXs);
    this.sYs = g64(this.sYs);
    this.ids = new Int32Array(cap);
    this.xs = new Float64Array(cap);
    this.ys = new Float64Array(cap);
    this.cellOf = new Int32Array(cap);
  }
}

function ascending(a: number, b: number): number {
  return a - b;
}
