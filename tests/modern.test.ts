import { describe, expect, it } from 'vitest';
import { AGE_NAMES, AGE_TECHS_REQUIRED, NUKE_LIMIT, NUKE_RADIUS, NUKE_RANGE, TRACK_MAX_LEVEL } from '../src/sim/config';
import { validateCommand } from '../src/sim/commands';
import { T_OIL } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { ageGateOk } from '../src/sim/tech/ages';
import { maxLevelForAge } from '../src/sim/tech/tracks';
import { Borders } from '../src/sim/territory/borders';
import { canHit } from '../src/sim/units/combat';
import { unitName } from '../src/sim/units/kinds';
import { LAST_AGE } from '../src/sim/types';
import { placeBuilding, spawnUnit } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

describe('eight ages', () => {
  it('runs Ancient to Information', () => {
    expect(LAST_AGE).toBe(7);
    expect(AGE_NAMES).toEqual(['Ancient', 'Classical', 'Medieval', 'Gunpowder', 'Enlightenment', 'Industrial', 'Modern', 'Information']);
    expect(AGE_TECHS_REQUIRED).toHaveLength(8);
    expect(TRACK_MAX_LEVEL).toBe(8);
  });

  it('caps research one level past the current age', () => {
    expect(maxLevelForAge(4)).toBe(5);
    expect(maxLevelForAge(7)).toBe(8);
  });

  it('needs every track up for the late ages', () => {
    expect(ageGateOk({ military: 7, commerce: 7, civics: 6, science: 6 }, 7)).toBe(true);
    expect(ageGateOk({ military: 8, commerce: 8, civics: 8, science: 5 }, 7)).toBe(false);
  });

  it('names units for their age', () => {
    expect(unitName('cavalry', 5)).toBe('Tank');
    expect(unitName('fighter', 7)).toBe('Stealth Fighter');
    expect(unitName('bomber', 7)).toBe('Stealth Bomber');
    expect(unitName('missile', 7)).toBe('ICBM');
  });
});

describe('aircraft', () => {
  it('can be hit only by fighters, ranged units and buildings', () => {
    const world = emptyWorld(flatMap());
    const plane = spawnUnit(world, 1, 'fighter', 60, 60, 5);
    const tank = spawnUnit(world, 1, 'cavalry', 62, 60, 5);
    expect(canHit('fighter', plane)).toBe(true);
    expect(canHit('ranged', plane)).toBe(true);
    expect(canHit('building', plane)).toBe(true);
    expect(canHit('cavalry', plane)).toBe(false);
    expect(canHit('heavy', plane)).toBe(false);
    expect(canHit('bomber', plane)).toBe(false);
    expect(canHit('bomber', tank)).toBe(true);
  });

  it('fly over mountains', () => {
    const map = flatMap();
    paint(map, 40, 30, 44, 90, 3); // a mountain wall
    const world = emptyWorld(map);
    const plane = spawnUnit(world, 0, 'fighter', 30.5, 60.5, 5);
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'move', units: [plane.id], to: { x: 55.5, y: 60.5 } });
    s.run(150);
    expect(plane.x).toBeGreaterThan(54);
    expect(Math.abs(plane.y - 60.5)).toBeLessThan(1);
  });

  it('cannot garrison', () => {
    const world = emptyWorld(flatMap());
    const city = placeBuilding(world, 0, 'city', 20, 20, true);
    const plane = spawnUnit(world, 0, 'fighter', 24, 24, 5);
    expect(validateCommand(world, 0, { kind: 'garrison', units: [plane.id], city: city.id }).ok).toBe(false);
  });
});

describe('nuclear missiles', () => {
  it('detonate on arrival, hurting everything in the blast and nothing outside', () => {
    const world = emptyWorld(flatMap());
    const m = spawnUnit(world, 0, 'missile', 40.5, 40.5, 6);
    const near = spawnUnit(world, 1, 'heavy', 60.5, 60.5, 6);
    const own = spawnUnit(world, 0, 'light', 61.5, 60.5, 6);
    const far = spawnUnit(world, 1, 'heavy', 60.5 + NUKE_RADIUS + 3, 60.5, 6);
    const s = new Session({ seed: 1, players: [] }, world);
    const v = s.issue(0, { kind: 'move', units: [m.id], to: { x: 60.5, y: 60.5 } });
    expect(v.ok).toBe(true);
    s.run(100);
    expect(world.entities.has(m.id)).toBe(false);
    expect(world.entities.has(near.id)).toBe(false);
    expect(world.entities.has(own.id)).toBe(false); // friendly fire
    expect(world.entities.get(far.id)?.hp).toBe(far.maxHp);
  });

  it('reach only so far until the Information Age makes them ICBMs', () => {
    const world = emptyWorld(flatMap());
    const short = spawnUnit(world, 0, 'missile', 10.5, 10.5, 6);
    const icbm = spawnUnit(world, 0, 'missile', 12.5, 10.5, 7);
    const far = { x: 10.5 + NUKE_RANGE + 20, y: 10.5 };
    expect(validateCommand(world, 0, { kind: 'move', units: [short.id], to: far }).ok).toBe(false);
    expect(validateCommand(world, 0, { kind: 'move', units: [icbm.id], to: far }).ok).toBe(true);
  });

  it(`are limited to ${NUKE_LIMIT} at once`, () => {
    const world = emptyWorld(flatMap());
    const p = world.players[0]!;
    p.age = 6;
    p.stored = { food: 1e6, timber: 1e6, metal: 1e6, knowledge: 1e6, oil: 1e6 };
    const silo = placeBuilding(world, 0, 'missileSilo', 30, 30, true);
    for (let i = 0; i < NUKE_LIMIT; i++) spawnUnit(world, 0, 'missile', 33.5 + i, 33.5, 6);
    expect(validateCommand(world, 0, { kind: 'train', building: silo.id, unit: 'missile' }).ok).toBe(false);
  });
});

describe('oil', () => {
  it('needs an oil seep beside the well', () => {
    const map = flatMap();
    paint(map, 50, 50, 51, 51, T_OIL);
    const world = emptyWorld(map);
    const p = world.players[0]!;
    p.age = 5;
    p.stored = { food: 1e6, timber: 1e6, metal: 1e6, knowledge: 1e6, oil: 1e6 };
    placeBuilding(world, 0, 'city', 44, 44, true);
    Borders.recompute(world);
    const worker = spawnUnit(world, 0, 'citizen', 48.5, 48.5);
    const build = (x: number, y: number) => validateCommand(world, 0, { kind: 'build', workers: [worker.id], building: 'oilWell', at: { tx: x, ty: y } });
    expect(build(52, 50)).toEqual({ ok: true });
    expect(build(40, 52)).toMatchObject({ ok: false, reason: expect.stringMatching(/oil seep/) });
  });
});
