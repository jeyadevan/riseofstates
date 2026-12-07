import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/sim/map/generate';
import { SpatialGrid } from '../src/sim/map/spatial';
import { T_FOREST, T_HILLS, T_WATER, terrainPassable } from '../src/sim/map/tiles';
import { createRng, nextFloat } from '../src/sim/rng';
import { buildingCenter, createWorld, landRegionAt } from '../src/sim/world';
import { Borders } from '../src/sim/territory/borders';
import { checkPlacement } from '../src/sim/buildings/placement';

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

  it('is 128×128 with all six terrain kinds (oil included) and two symmetric starts', () => {
    const m = generateMap(99);
    expect(m.width).toBe(128);
    expect(m.height).toBe(128);
    const kinds = new Set(m.terrain);
    expect(kinds.size).toBe(6);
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

describe('island maps', () => {
  it('are deterministic and point-symmetric', () => {
    const a = generateMap(77, 128, 128, 'islands');
    const b = generateMap(77, 128, 128, 'islands');
    expect(fnv(a.terrain)).toBe(fnv(b.terrain));
    expect(fnv(a.terrain)).not.toBe(fnv(generateMap(77).terrain));
    for (let i = 0; i < a.terrain.length; i++) expect(a.terrain[i]).toBe(a.terrain[a.terrain.length - 1 - i]);
  });

  it('put each start on its own island, with one sea joining them and a harbour inside the first border', () => {
    for (let seed = 0; seed < 20; seed++) {
      const world = createWorld({ seed, mapKind: 'islands', players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
      Borders.recompute(world);
      const [a, b] = world.starts;
      const ra = landRegionAt(world, a!.tx + 0.5, a!.ty + 0.5);
      const rb = landRegionAt(world, b!.tx + 0.5, b!.ty + 0.5);
      expect(ra).toBeGreaterThan(0);
      expect(rb).toBeGreaterThan(0);
      expect(ra).not.toBe(rb);
      // one body of water covers most of the sea
      const biggest = Math.max(...world.waterSize);
      const water = world.waterSize.reduce((s, n) => s + n, 0);
      expect(biggest / water).toBeGreaterThan(0.95);
      for (const p of world.players) {
        p.age = 1;
        const city = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city' && e.owner === p.id);
        const c = buildingCenter(city as never);
        let found = false;
        for (let y = Math.floor(c.y) - 12; y <= c.y + 12 && !found; y++)
          for (let x = Math.floor(c.x) - 12; x <= c.x + 12 && !found; x++) if (checkPlacement(world, p.id, 'dock', x, y).ok) found = true;
        expect(found).toBe(true);
      }
    }
  });

  it('give every start open ground, forest and hills nearby', () => {
    for (let seed = 0; seed < 20; seed++) {
      const m = generateMap(seed, 128, 128, 'islands');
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
      }
    }
  });
});
