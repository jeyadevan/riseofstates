import { describe, expect, it } from 'vitest';
import { newCampaign } from '../src/campaign/generate';
import { startGarrison } from '../src/campaign/config';
import type { Campaign, CampaignSetup } from '../src/campaign/types';
import { RARE_GOODS } from '../src/sim/config';

const setup = (seed: number, rivals: 4 | 5 | 6 = 5): CampaignSetup => ({ seed, nation: 'traders', rivals, difficulty: 'normal', startAge: 0 });

const links = (c: Campaign, i: number): number[] => [...c.provinces[i]!.land, ...c.provinces[i]!.sea];

/** Provinces reachable from `from`, moving only through those `keep` allows. */
function reach(c: Campaign, from: number, keep: (i: number) => boolean = () => true): Set<number> {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const i = queue.shift()!;
    for (const j of links(c, i)) {
      if (seen.has(j) || !keep(j)) continue;
      seen.add(j);
      queue.push(j);
    }
  }
  return seen;
}

const dist = (c: Campaign, a: number, b: number) => Math.hypot(c.provinces[a]!.cx - c.provinces[b]!.cx, c.provinces[a]!.cy - c.provinces[b]!.cy);

describe('the campaign world', () => {
  it('makes about six provinces per power, all owned, each power one contiguous block round its capital', () => {
    for (let seed = 1; seed <= 10; seed++)
      for (const rivals of [4, 5, 6] as const) {
        const c = newCampaign(setup(seed, rivals));
        const powers = rivals + 1;
        expect(c.powers).toHaveLength(powers);
        expect(c.provinces.length).toBeGreaterThanOrEqual(6 * powers - 3);
        expect(c.provinces.length).toBeLessThanOrEqual(6 * powers + 3);
        for (const p of c.provinces) {
          expect(p.owner).toBeGreaterThanOrEqual(0);
          expect(p.owner).toBeLessThanOrEqual(rivals);
        }
        for (const power of c.powers) {
          const mine = c.provinces.filter((p) => p.owner === power.id).map((p) => p.id);
          expect(mine.length).toBeGreaterThanOrEqual(4);
          expect(mine.length).toBeLessThanOrEqual(9);
          expect(c.provinces[power.capital]).toMatchObject({ owner: power.id, level: 3 });
          expect(reach(c, power.capital, (i) => c.provinces[i]!.owner === power.id).size).toBe(mine.length);
        }
      }
  });

  it('joins every province to every other by land or sea', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const c = newCampaign(setup(seed));
      expect(reach(c, 0).size).toBe(c.provinces.length);
    }
  });

  it('keeps neighbour lists symmetric, sorted and free of self-links', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const c = newCampaign(setup(seed));
      for (const p of c.provinces)
        for (const key of ['land', 'sea'] as const) {
          const list = p[key];
          expect([...list].sort((a, b) => a - b)).toEqual(list);
          expect(new Set(list).size).toBe(list.length);
          expect(list).not.toContain(p.id);
          for (const j of list) expect(c.provinces[j]![key]).toContain(p.id);
        }
    }
  });

  it('grid cells name existing provinces, and each province owns at least 12 cells', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const c = newCampaign(setup(seed));
      expect(c.grid.cells).toHaveLength(c.grid.w * c.grid.h);
      const count = new Map<number, number>();
      for (const v of c.grid.cells) {
        expect(v).toBeGreaterThanOrEqual(-1);
        expect(v).toBeLessThan(c.provinces.length);
        if (v >= 0) count.set(v, (count.get(v) ?? 0) + 1);
      }
      for (const p of c.provinces) expect(count.get(p.id) ?? 0).toBeGreaterThanOrEqual(12);
    }
  });

  it('places rare goods on about a quarter of provinces, never on a capital, later-age goods further from capitals', () => {
    const late: number[] = [];
    const early: number[] = [];
    for (let seed = 1; seed <= 10; seed++) {
      const c = newCampaign(setup(seed));
      const capitals = c.powers.map((p) => p.capital);
      const withGood = c.provinces.filter((p) => p.good);
      expect(withGood.length / c.provinces.length).toBeGreaterThanOrEqual(0.15);
      expect(withGood.length / c.provinces.length).toBeLessThanOrEqual(0.35);
      for (const p of c.provinces) {
        if (p.level === 3) expect(p.good).toBeNull();
        else expect(p.level === 2).toBe(p.good !== null);
      }
      for (const p of withGood) {
        const d = Math.min(...capitals.map((k) => dist(c, p.id, k)));
        const age = RARE_GOODS[p.good!].age;
        if (age >= 4) late.push(d);
        if (age === 1) early.push(d);
      }
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(late.length).toBeGreaterThan(0);
    expect(early.length).toBeGreaterThan(0);
    expect(mean(late)).toBeGreaterThan(mean(early));
  });

  it('starts every power with treasury 100, the start age, a fort in its capital and garrisons', () => {
    const c = newCampaign({ ...setup(3), startAge: 2 });
    for (const power of c.powers) expect(power).toMatchObject({ treasury: 100, age: 2, alive: true, attacked: false });
    expect(c.powers[0]!.ai).toBeNull();
    for (const power of c.powers.slice(1)) expect(power.ai).toBe('normal');
    for (const p of c.provinces) {
      const capital = p.level === 3;
      expect(p.forts).toBe(capital ? 1 : 0);
      expect(p.garrison).toEqual(startGarrison(2, capital));
      expect(startGarrison(2, capital).heavy).toBeGreaterThan(0);
      expect(p.fresh).toEqual({});
    }
    expect(c).toMatchObject({ round: 1, turn: 0, outcome: 'playing', winner: -1, pending: null, log: [] });
  });

  it('leaves out units the start age cannot train', () => {
    const c = newCampaign(setup(4));
    for (const p of c.provinces) {
      expect(p.garrison.heavy).toBeUndefined();
      expect(p.garrison.cavalry).toBeUndefined();
      expect(p.garrison.siege).toBeUndefined();
      expect(Object.values(p.garrison).reduce((a, b) => a + (b ?? 0), 0)).toBeGreaterThan(0);
    }
  });

  it('is deterministic and names are unique', () => {
    const a = newCampaign(setup(9));
    expect(JSON.stringify(newCampaign(setup(9)))).toBe(JSON.stringify(a));
    expect(new Set(a.provinces.map((p) => p.name)).size).toBe(a.provinces.length);
    expect(new Set(a.powers.map((p) => p.name)).size).toBe(a.powers.length);
    expect(JSON.stringify(newCampaign(setup(10)))).not.toBe(JSON.stringify(a));
  });
});
