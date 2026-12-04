import { describe, expect, it } from 'vitest';
import { POP_BASE, UNIT_DEFS } from '../src/sim/config';
import { popLimit } from '../src/sim/buildings/production';
import { validateCommand } from '../src/sim/commands';
import { Session } from '../src/sim/session';
import { antiFocusMultiplier, counterMultiplier, damageMultiplier, hitDamage } from '../src/sim/units/combat';
import type { MilitaryRole, UnitKind } from '../src/sim/types';
import { placeBuilding, spawnUnit, type Unit, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

const ROLES: MilitaryRole[] = ['light', 'heavy', 'ranged', 'cavalry', 'siege'];

/** Expected multiplier, attacker row × target column, written out by hand from spec §3.5. */
const EXPECTED: Record<MilitaryRole, Record<MilitaryRole, number>> = {
  //          vs light  heavy  ranged cavalry siege
  light: { light: 1, heavy: 0.67, ranged: 0.67, cavalry: 0.67, siege: 1.5 },
  heavy: { light: 1.5, heavy: 1, ranged: 0.67, cavalry: 1.5, siege: 1.5 },
  ranged: { light: 1.5, heavy: 1.5, ranged: 1, cavalry: 0.67, siege: 1.5 },
  cavalry: { light: 1.5, heavy: 0.67, ranged: 1.5, cavalry: 1, siege: 1.5 },
  siege: { light: 0.67, heavy: 0.67, ranged: 0.67, cavalry: 0.67, siege: 1 },
};

describe('counter matrix', () => {
  for (const a of ROLES)
    for (const t of ROLES)
      it(`${a} vs ${t} = ×${EXPECTED[a][t]}`, () => {
        expect(counterMultiplier(a, t)).toBe(EXPECTED[a][t]);
      });

  it('is consistent: a beats b implies b is penalised against a', () => {
    for (const a of ROLES)
      for (const b of ROLES) {
        if (counterMultiplier(a, b) === 1.5) expect(counterMultiplier(b, a)).toBe(0.67);
      }
  });

  it('siege deals ×4 to buildings and ×0.3 to units', () => {
    const world = emptyWorld(flatMap());
    const city = placeBuilding(world, 1, 'city', 60, 60, true);
    const heavy = spawnUnit(world, 1, 'heavy', 10, 10);
    const cit = spawnUnit(world, 1, 'citizen', 12, 10);
    expect(damageMultiplier('siege', city)).toBe(4);
    expect(damageMultiplier('siege', cit)).toBeCloseTo(0.3, 12);
    expect(damageMultiplier('siege', heavy)).toBeCloseTo(0.3 * 0.67, 12);
    expect(damageMultiplier('heavy', city)).toBeLessThan(1);
  });

  it('the counter table does not change across ages', () => {
    const world = emptyWorld(flatMap());
    for (let tier = 0; tier < 4; tier++) {
      const a = spawnUnit(world, 0, 'heavy', 10, 10, tier);
      const t = spawnUnit(world, 1, 'cavalry', 11, 10, tier);
      expect(damageMultiplier(a.kind, t)).toBe(1.5);
    }
  });
});

describe('anti-focus-fire', () => {
  it('multiplier is 1 / (1 + 0.25 (n − 1))', () => {
    expect(antiFocusMultiplier(1)).toBe(1);
    expect(antiFocusMultiplier(2)).toBeCloseTo(0.8, 12);
    expect(antiFocusMultiplier(5)).toBeCloseTo(0.5, 12);
  });

  function volley(n: number): number {
    // n ranged units in range of one target, all firing on the same tick
    const world = emptyWorld(flatMap());
    const target = spawnUnit(world, 1, 'heavy', 64.5, 64.5);
    target.hp = target.maxHp = 1e6;
    const s = new Session({ seed: 1, players: [] }, world);
    const shooters: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      shooters.push(spawnUnit(world, 0, 'ranged', 64.5 + Math.cos(a) * 3.5, 64.5 + Math.sin(a) * 3.5).id);
    }
    s.issue(0, { kind: 'attack', units: shooters, target: target.id });
    s.run(2); // one tick to apply orders, one to fire
    return 1e6 - target.hp;
  }

  it('ten units attacking one target deal provably less than ten times one unit', () => {
    const one = volley(1);
    const ten = volley(10);
    expect(one).toBeGreaterThan(0);
    expect(ten).toBeLessThan(10 * one);
    expect(ten).toBeCloseTo((10 * one) / 3.25, 6); // 10 × 1/(1 + 0.25·9)
  });

  it('hitDamage uses n for units only', () => {
    const world = emptyWorld(flatMap());
    const u = spawnUnit(world, 0, 'siege', 10, 10);
    const b = placeBuilding(world, 1, 'barracks', 40, 40, true);
    expect(hitDamage(u, b, 10)).toBe(hitDamage(u, b, 1));
  });
});

describe('battles', () => {
  function fight(a: UnitKind, b: UnitKind, n = 6): { aliveA: number; aliveB: number } {
    const world = emptyWorld(flatMap());
    for (const p of world.players) p.age = 1;
    const s = new Session({ seed: 1, players: [] }, world);
    const as: Unit[] = [];
    const bs: Unit[] = [];
    for (let i = 0; i < n; i++) as.push(spawnUnit(world, 0, a, 58.5, 58.5 + i));
    for (let i = 0; i < n; i++) bs.push(spawnUnit(world, 1, b, 66.5, 58.5 + i));
    s.issue(0, { kind: 'attackMove', units: as.map((u) => u.id), to: { x: 70.5, y: 61 } });
    s.issue(1, { kind: 'attackMove', units: bs.map((u) => u.id), to: { x: 54.5, y: 61 } });
    s.run(20 * 90);
    return { aliveA: as.filter((u) => world.entities.has(u.id)).length, aliveB: bs.filter((u) => world.entities.has(u.id)).length };
  }

  it('heavy infantry beats cavalry', () => {
    const r = fight('heavy', 'cavalry');
    expect(r.aliveA).toBeGreaterThan(0);
    expect(r.aliveB).toBe(0);
  });

  it('cavalry beats ranged infantry', () => {
    const r = fight('cavalry', 'ranged');
    expect(r.aliveA).toBeGreaterThan(0);
    expect(r.aliveB).toBe(0);
  });

  it('ranged infantry beats heavy infantry', () => {
    const r = fight('ranged', 'heavy');
    expect(r.aliveA).toBeGreaterThan(0);
    expect(r.aliveB).toBe(0);
  });

  it('idle units defend themselves against attackers in sight', () => {
    const world = emptyWorld(flatMap());
    const s = new Session({ seed: 1, players: [] }, world);
    const guard = spawnUnit(world, 0, 'light', 60.5, 60.5);
    const raider = spawnUnit(world, 1, 'light', 65.5, 60.5);
    s.run(10);
    expect(guard.target).toBe(raider.id);
    expect(raider.target).toBe(guard.id);
  });
});

describe('population limit', () => {
  function cityWith(pop: number): { world: World; s: Session; cityId: number } {
    const world = emptyWorld(flatMap());
    const city = placeBuilding(world, 0, 'city', 20, 20, true);
    world.players[0]!.stored.food = 1e6; // player 0 exists
    for (let i = 0; i < pop; i++) spawnUnit(world, 0, 'citizen', 30.5 + (i % 10), 30.5 + Math.floor(i / 10));
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    return { world, s, cityId: city.id };
  }

  it('limit is 50 + 25 per Military level, max 150', () => {
    const world = emptyWorld(flatMap());
    const p = world.players[0]!; // player 0 exists
    const limits = [0, 1, 2, 3, 4].map((m) => {
      p.research.military = m;
      return popLimit(world, 0);
    });
    expect(limits).toEqual([50, 75, 100, 125, 150]);
    expect(POP_BASE).toBe(50);
  });

  it('blocks training at the cap', () => {
    const { world, cityId } = cityWith(50);
    const v = validateCommand(world, 0, { kind: 'train', building: cityId, unit: 'citizen' });
    expect(v.ok).toBe(false);
    expect(!v.ok && v.reason).toMatch(/Population limit/);
  });

  it('counts queued units against the cap', () => {
    const { world, s, cityId } = cityWith(48);
    expect(s.issue(0, { kind: 'train', building: cityId, unit: 'citizen' }).ok).toBe(true);
    s.step();
    expect(s.issue(0, { kind: 'train', building: cityId, unit: 'citizen' }).ok).toBe(true);
    s.step();
    expect(validateCommand(world, 0, { kind: 'train', building: cityId, unit: 'citizen' }).ok).toBe(false);
    s.run(20 * 20);
    expect(world.players[0]!.pop).toBe(50); // player 0 exists
  });

  it('Military research raises the cap so training resumes', () => {
    const { world, cityId } = cityWith(50);
    world.players[0]!.research.military = 1; // player 0 exists
    expect(validateCommand(world, 0, { kind: 'train', building: cityId, unit: 'citizen' }).ok).toBe(true);
    expect(UNIT_DEFS.citizen.cost.food).toBe(50);
  });
});
