import { describe, expect, it } from 'vitest';
import { validateCommand } from '../src/sim/commands';
import { Session } from '../src/sim/session';
import { canHit, damageMultiplier } from '../src/sim/units/combat';
import { unitName } from '../src/sim/units/kinds';
import type { Age } from '../src/sim/types';
import { placeBuilding, spawnUnit, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

const SECOND = 20;

function rich(world: World, id: number, age: Age): void {
  const p = world.players[id]!;
  p.age = age;
  for (const r of ['food', 'timber', 'metal', 'knowledge', 'oil'] as const) p.stored[r] = 5000;
}

describe('gunship helicopters', () => {
  it('are trained at the airfield from the Modern Age', () => {
    const world = emptyWorld(flatMap());
    rich(world, 0, 5);
    const field = placeBuilding(world, 0, 'airfield', 30, 30, true);
    expect(validateCommand(world, 0, { kind: 'train', building: field.id, unit: 'helicopter' }).ok).toBe(false);
    world.players[0]!.age = 6;
    expect(validateCommand(world, 0, { kind: 'train', building: field.id, unit: 'helicopter' }).ok).toBe(true);
    expect(unitName('helicopter', 6)).toBe('Gunship');
    expect(unitName('helicopter', 7)).toBe('Attack Helicopter');
  });

  it('hit what is on the ground or the water, never aircraft, and are hit like aircraft', () => {
    const world = emptyWorld(flatMap());
    const heli = spawnUnit(world, 1, 'helicopter', 60, 60, 6);
    const plane = spawnUnit(world, 1, 'fighter', 62, 60, 6);
    const tank = spawnUnit(world, 1, 'cavalry', 64, 60, 6);
    const ship = spawnUnit(world, 1, 'warship', 66, 60, 6);
    expect(canHit('helicopter', tank)).toBe(true);
    expect(canHit('helicopter', ship)).toBe(true);
    expect(canHit('helicopter', plane)).toBe(false);
    expect(canHit('helicopter', heli)).toBe(false);
    for (const k of ['fighter', 'ranged', 'building', 'warship'] as const) expect(canHit(k, heli)).toBe(true);
    for (const k of ['light', 'heavy', 'cavalry', 'siege', 'bomber'] as const) expect(canHit(k, heli)).toBe(false);
  });

  it('are hardest on siege and armour, and of little use against buildings', () => {
    const world = emptyWorld(flatMap());
    const siege = spawnUnit(world, 1, 'siege', 60, 60, 6);
    const light = spawnUnit(world, 1, 'light', 62, 60, 6);
    const barracks = placeBuilding(world, 1, 'barracks', 70, 70, true);
    const vsSiege = damageMultiplier('helicopter', siege);
    const vsLight = damageMultiplier('helicopter', light);
    expect(vsSiege).toBeGreaterThan(vsLight);
    expect(damageMultiplier('helicopter', barracks)).toBeLessThan(vsLight);
  });

  it('cut down infantry that cannot shoot back', () => {
    const world = emptyWorld(flatMap());
    const s = new Session({ seed: 1, players: [] }, world);
    world.players[0]!.age = 6;
    world.players[1]!.age = 6;
    const heli = spawnUnit(world, 0, 'helicopter', 40.5, 40.5, 6);
    const troops = Array.from({ length: 3 }, (_, i) => spawnUnit(world, 1, 'light', 42.5 + i * 0.8, 41.5, 6));
    s.run(60 * SECOND);
    expect(troops.every((u) => !world.entities.has(u.id))).toBe(true);
    expect(heli.hp).toBe(heli.maxHp);
  });

  it('the AI builds gunships to answer a big army on the ground', () => {
    const world = emptyWorld(flatMap());
    const s = new Session({ seed: 1, players: [] }, world);
    rich(world, 0, 6);
    world.players[0]!.ai = 'normal';
    placeBuilding(world, 0, 'city', 20, 20, true);
    placeBuilding(world, 0, 'airfield', 28, 20, true);
    for (let i = 0; i < 16; i++) spawnUnit(world, 1, 'heavy', 90.5 + (i % 4), 90.5 + Math.floor(i / 4), 6);
    s.run(90 * SECOND);
    const gunships = [...world.entities.values()].filter((e) => e.type === 'unit' && e.owner === 0 && e.kind === 'helicopter');
    expect(gunships.length).toBeGreaterThanOrEqual(1);
  });
});
