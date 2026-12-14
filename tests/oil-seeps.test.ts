import { describe, expect, it } from 'vitest';
import { checkPlacement } from '../src/sim/buildings/placement';
import { oilSeeps, seepFeeds } from '../src/sim/map/seeps';
import { T_GRASS, T_OIL } from '../src/sim/map/tiles';
import { createWorld } from '../src/sim/world';

const tiny = (rows: string[]) => {
  const height = rows.length;
  const width = rows[0]!.length;
  const terrain = new Uint8Array(width * height);
  rows.forEach((r, y) => [...r].forEach((ch, x) => (terrain[y * width + x] = ch === 'o' ? T_OIL : T_GRASS)));
  return { width, height, terrain };
};

describe('oil seeps', () => {
  it('groups touching oil tiles into one seep, centred on them', () => {
    const seeps = oilSeeps(tiny(['oo......', 'oo......', '........', '.......o']));
    expect(seeps).toHaveLength(2);
    expect(seeps[0]!.tiles).toHaveLength(4);
    expect(seeps[0]!.x).toBeCloseTo(1);
    expect(seeps[0]!.y).toBeCloseTo(1);
    expect(seeps[1]!.tiles).toEqual([3 * 8 + 7]);
  });

  it('every oil tile of a real map is in exactly one seep, and every start has one inside its border', () => {
    const w = createWorld({ seed: 3, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'legion', ai: 'normal' }] });
    const seeps = oilSeeps(w.map);
    const all = seeps.flatMap((s) => s.tiles);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(w.map.terrain.filter((t) => t === T_OIL).length);
    for (const p of [0, 1]) expect(seeps.some((s) => s.tiles.some((i) => w.owner[i] === p))).toBe(true);
  });

  it('an oil well feeds on a seep exactly where the placement rules accept it', () => {
    const w = createWorld({ seed: 3, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'legion', ai: 'normal' }] });
    w.players[0]!.age = 5;
    const seeps = oilSeeps(w.map);
    const { width, height } = w.map;
    let ok = 0;
    for (let ty = 0; ty < height; ty++)
      for (let tx = 0; tx < width; tx++) {
        const r = checkPlacement(w, 0, 'oilWell', tx, ty);
        const fed = seeps.some((s) => seepFeeds(w.map, s, tx, ty, 2));
        if (r.ok) {
          ok++;
          expect(fed).toBe(true);
        }
        if (!fed && w.owner[ty * width + tx] === 0) expect(r.ok).toBe(false);
      }
    expect(ok).toBeGreaterThan(0);
  });
});
