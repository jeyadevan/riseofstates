import { describe, expect, it } from 'vitest';
import { RESEARCH_COST } from '../src/sim/config';
import { validateCommand } from '../src/sim/commands';
import { Session } from '../src/sim/session';
import { ageAdvanceCost, ageBlocker, ageGateOk } from '../src/sim/tech/ages';
import { researchBlocker, researchCost } from '../src/sim/tech/tracks';
import type { TrackKind } from '../src/sim/types';
import { placeBuilding, spawnUnit, type Player, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

const L = (military: number, commerce: number, civics: number, science: number): Record<TrackKind, number> => ({
  military, commerce, civics, science,
});

function rich(world: World, id = 0): Player {
  const p = world.players[id]!; // tests use two-player worlds
  p.stored = { food: 1e6, timber: 1e6, metal: 1e6, knowledge: 1e6, oil: 1e6 };
  return p;
}

function libraryWorld(nations: ['traders' | 'builders' | 'legion', 'traders' | 'builders' | 'legion'] = ['traders', 'builders']) {
  const world = emptyWorld(flatMap(), nations);
  placeBuilding(world, 0, 'city', 20, 20, true);
  placeBuilding(world, 0, 'library', 26, 22, true);
  placeBuilding(world, 1, 'city', 100, 100, true);
  placeBuilding(world, 1, 'library', 96, 98, true);
  return world;
}

describe('the age gate', () => {
  it('rejects a single-track rush at every age', () => {
    expect(ageGateOk(L(2, 0, 0, 0), 1)).toBe(false); // one track to 2: only one track at ≥1
    expect(ageGateOk(L(4, 0, 0, 0), 1)).toBe(false);
    expect(ageGateOk(L(4, 4, 0, 0), 2)).toBe(false); // two deep tracks, two empty ones
    expect(ageGateOk(L(4, 1, 1, 1), 2)).toBe(false); // only one track at ≥2
    expect(ageGateOk(L(4, 4, 4, 1), 3)).toBe(false); // science left behind
  });

  it('accepts a valid broad spread', () => {
    expect(ageGateOk(L(1, 1, 0, 0), 1)).toBe(true);
    expect(ageGateOk(L(2, 2, 1, 1), 2)).toBe(true);
    expect(ageGateOk(L(3, 3, 2, 2), 3)).toBe(true);
    expect(ageGateOk(L(3, 2, 3, 2), 3)).toBe(true);
  });

  it('a rushing player is told why, and a broad player may advance', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.research = L(1, 0, 0, 0);
    expect(ageBlocker(world, p)).toMatch(/1 more/);
    p.research = L(1, 1, 0, 0);
    expect(ageBlocker(world, p)).toBeNull();
    p.age = 1;
    p.research = L(2, 2, 2, 0); // 6 techs, but Science still at 0
    expect(ageBlocker(world, p)).toMatch(/Every track must reach level 1/);
    p.research = L(2, 2, 1, 1);
    expect(ageBlocker(world, p)).toBeNull();
    p.age = 2;
    p.research = L(3, 3, 2, 2); // 10 techs: gate ok, total short of 12
    expect(ageBlocker(world, p)).toMatch(/2 more/);
    p.research = L(3, 3, 3, 3);
    expect(ageBlocker(world, p)).toBeNull();
  });

  it('a track cannot run more than one level ahead of the age', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.research = L(1, 0, 0, 0);
    expect(researchBlocker(world, p, 'military')).toMatch(/Classical/);
    p.age = 1;
    expect(researchBlocker(world, p, 'military')).toBeNull();
  });

  it('research needs a library', () => {
    const world = emptyWorld(flatMap());
    placeBuilding(world, 0, 'city', 20, 20, true);
    const p = rich(world);
    expect(researchBlocker(world, p, 'commerce')).toMatch(/Library/);
  });

  it('commands drive research and advancement end to end', () => {
    const world = libraryWorld();
    const p = rich(world);
    const s = new Session({ seed: 1, players: [] }, world);
    expect(validateCommand(world, 0, { kind: 'advanceAge' }).ok).toBe(false);
    s.issue(0, { kind: 'research', track: 'commerce' });
    s.issue(0, { kind: 'research', track: 'civics' });
    s.step();
    expect(p.research.commerce).toBe(1);
    expect(p.research.civics).toBe(1);
    expect(s.issue(0, { kind: 'advanceAge' }).ok).toBe(true);
    s.step();
    expect(p.age).toBe(1);
  });
});

describe('research costs', () => {
  it('Science level 2 reduces a known research cost by exactly 27.75% (0.85²)', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.age = 3;
    p.research = L(2, 0, 0, 0);
    const base = researchCost(p, 'commerce'); // commerce level 1, base cost RESEARCH_COST[0]
    p.research.science = 2;
    const cheap = researchCost(p, 'commerce');
    for (const r of ['food', 'timber'] as const) {
      const b = base?.[r] ?? 0;
      const c = cheap?.[r] ?? 0;
      expect(b).toBe(RESEARCH_COST[0]![r]); // level 1 cost exists
      expect(1 - c / b).toBeCloseTo(0.2775, 12);
    }
  });

  it('Science discounts compound and apply to every track including itself', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.age = 3;
    p.research = L(1, 1, 1, 3);
    const k = researchCost(p, 'military')?.knowledge ?? 0;
    expect(k).toBeCloseTo((RESEARCH_COST[1]!.knowledge ?? 0) * 0.85 ** 3, 9); // level 2 cost exists
  });

  it('Legion pays 25% less for Military research only', () => {
    const world = libraryWorld(['legion', 'traders']);
    const p = rich(world);
    expect(researchCost(p, 'military')?.food).toBeCloseTo((RESEARCH_COST[0]!.food ?? 0) * 0.75, 9); // level 1 cost exists
    expect(researchCost(p, 'commerce')?.food).toBe(RESEARCH_COST[0]!.food); // level 1 cost exists
  });

  it('Military research raises existing units to the new tier', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.age = 1;
    p.research = L(0, 1, 1, 0);
    const u = spawnUnit(world, 0, 'heavy', 30.5, 30.5);
    const hp0 = u.maxHp;
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'research', track: 'military' });
    s.step();
    expect(u.tier).toBe(1);
    expect(u.maxHp).toBeGreaterThan(hp0);
  });
});

describe('catch-up discount', () => {
  it('no discount when nobody is ahead', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.age = 1;
    expect(ageAdvanceCost(world, p)).toEqual({ food: 400, knowledge: 400 });
  });

  it('opponent already in the next age: 20% off knowledge, 10% off others', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.age = 1;
    world.players[1]!.age = 2; // player 1 exists
    const c = ageAdvanceCost(world, p);
    expect(c?.knowledge).toBeCloseTo(320, 9);
    expect(c?.food).toBeCloseTo(360, 9);
  });

  it('opponent two or more ages ahead: 40% / 20%', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.age = 1;
    world.players[1]!.age = 3; // player 1 exists
    const c = ageAdvanceCost(world, p);
    expect(c?.knowledge).toBeCloseTo(240, 9);
    expect(c?.food).toBeCloseTo(320, 9);
  });

  it('an opponent in the same age gives nothing; an eliminated one does not count', () => {
    const world = libraryWorld();
    const p = rich(world);
    p.age = 2;
    world.players[1]!.age = 2; // player 1 exists
    expect(ageAdvanceCost(world, p)).toEqual({ food: 800, knowledge: 1200 });
    world.players[1]!.age = 3; // player 1 exists
    world.players[1]!.eliminated = true; // player 1 exists
    expect(ageAdvanceCost(world, p)).toEqual({ food: 800, knowledge: 1200 });
  });
});
