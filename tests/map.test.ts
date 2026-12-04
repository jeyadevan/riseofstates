import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/sim/map/generate';
import { SpatialGrid } from '../src/sim/map/spatial';
import { T_FOREST, T_HILLS, T_WATER, terrainPassable } from '../src/sim/map/tiles';
import { createRng, nextFloat } from '../src/sim/rng';

function fnv(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i] as number;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

describe('map generation', () => {
  it('produces a byte-identical map from the same seed across 100 runs', () => {
    const first = generateMap(1234);
    const ref = fnv(first.terrain);
    for (let i = 0; i < 100; i++) {
      const m = generateMap(1234);
      expect(m.terrain.length).toBe(first.terrain.length);
      expect(fnv(m.terrain)).toBe(ref);
      expect(Buffer.compare(Buffer.from(m.terrain), Buffer.from(first.terrain))).toBe(0);
    }
  });

  it('different seeds produce different maps', () => {
    expect(fnv(generateMap(1).terrain)).not.toBe(fnv(generateMap(2).terrain));
  });

  it('is 128×128 with all five terrain kinds and two symmetric starts', () => {
    const m = generateMap(99);
    expect(m.width).toBe(128);
    expect(m.height).toBe(128);
    const kinds = new Set(m.terrain);
    expect(kinds.size).toBe(5);
    expect(m.starts).toHaveLength(2);
    const [a, b] = m.starts;
    expect(a!.tx + b!.tx).toBe(127);
    expect(a!.ty + b!.ty).toBe(127);
    // point symmetry
    for (let i = 0; i < m.terrain.length; i++) expect(m.terrain[i]).toBe(m.terrain[m.terrain.length - 1 - i]);
  });

  it('every start has open ground, forest and hills nearby, for many seeds', () => {
    for (let seed = 0; seed < 30; seed++) {
      const m = generateMap(seed);
      for (const s of m.starts) {
        let forest = 0;
        let hills = 0;
        for (let dy = -11; dy <= 11; dy++)
          for (let dx = -11; dx <= 11; dx++) {
            const t = m.terrain[(s.ty + dy) * m.width + s.tx + dx];
            if (t === T_FOREST) forest++;
            if (t === T_HILLS) hills++;
          }
        expect(forest).toBeGreaterThan(5);
        expect(hills).toBeGreaterThan(5);
        expect(terrainPassable(m.terrain[s.ty * m.width + s.tx]!)).toBe(true);
        expect(m.terrain[s.ty * m.width + s.tx]).not.toBe(T_WATER);
      }
    }
  });
});

describe('spatial grid', () => {
  function populated(n: number, seed: number, size = 128) {
    const g = new SpatialGrid(size, size, 4);
    const rng = createRng(seed);
    const pts: [number, number][] = [];
    g.begin();
    for (let i = 0; i < n; i++) {
      const x = nextFloat(rng) * size;
      const y = nextFloat(rng) * size;
      pts.push([x, y]);
      g.add(i + 1, x, y);
    }
    g.finish();
    return { g, pts };
  }

  it('returns exactly the entities within the radius, sorted by id', () => {
    const { g, pts } = populated(3000, 5);
    const out: number[] = [];
    g.queryRadius(60, 70, 9.5, out);
    const brute = pts
      .map(([x, y], i) => ({ id: i + 1, d: Math.hypot(x - 60, y - 70) }))
      .filter((p) => p.d <= 9.5)
      .map((p) => p.id);
    expect(out).toEqual(brute);
  });

  it('benchmark: work per query is O(r²) and independent of total entity count', () => {
    const density = 1; // entities per tile²
    const examinedAt = (r: number, n: number) => {
      const { g } = populated(n, 11);
      const out: number[] = [];
      let total = 0;
      let samples = 0;
      for (let y = 30; y <= 98; y += 17)
        for (let x = 30; x <= 98; x += 17) {
          g.queryRadius(x, y, r, out);
          total += g.lastExamined;
          samples++;
        }
      return total / samples;
    };
    const n = 128 * 128 * density;
    const per: number[] = [];
    for (const r of [4, 8, 16, 24]) per.push(examinedAt(r, n) / (r * r));
    // examined / r² stays within a constant band across a 6× change in r (36× in area)
    const lo = Math.min(...per);
    const hi = Math.max(...per);
    expect(hi / lo).toBeLessThan(2.5);

    // Same radius, 4× the entities spread over the same area: examined grows with
    // local density only — and a query in an empty region costs nothing even
    // when the map holds many entities elsewhere.
    const g = new SpatialGrid(128, 128, 4);
    const rng = createRng(3);
    g.begin();
    for (let i = 0; i < 20000; i++) g.add(i + 1, nextFloat(rng) * 40, nextFloat(rng) * 40); // packed in one corner
    g.finish();
    const out: number[] = [];
    g.queryRadius(100, 100, 8, out);
    expect(out.length).toBe(0);
    expect(g.lastExamined).toBe(0);
  });

  it('benchmark: query time scales with r², not with N (timed)', () => {
    const { g } = populated(16384, 17);
    const out: number[] = [];
    const time = (r: number) => {
      const reps = 400;
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < reps; i++) g.queryRadius(40 + (i % 40), 40 + ((i * 7) % 40), r, out);
      return Number(process.hrtime.bigint() - t0) / reps;
    };
    time(4); // warm up
    const t4 = Math.min(time(4), time(4), time(4));
    const t16 = Math.min(time(16), time(16), time(16));
    // 16× the area: allow for timer noise but reject O(N) behaviour (which would make them equal-ish and large)
    expect(t16 / t4).toBeGreaterThan(4);
    expect(t16 / t4).toBeLessThan(40);
  });
});
