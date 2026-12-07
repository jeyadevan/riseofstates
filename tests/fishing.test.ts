import { describe, expect, it } from 'vitest';
import { FISH_RATE, FISH_SLOTS, SHOAL_SPACING } from '../src/sim/config';
import { validateCommand } from '../src/sim/commands';
import { freeShoal, shoalAt } from '../src/sim/economy/fishing';
import { T_WATER } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { buildingCenter, createWorld, placeBuilding, spawnUnit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

/** A flat world with a 24×24 sea at (60..83, 40..63) and a 3×3 pond at (20..22, 90..92). */
function seaWorld(): World {
  const map = flatMap();
  paint(map, 60, 40, 83, 63, T_WATER);
  paint(map, 20, 90, 22, 92, T_WATER);
  const world = emptyWorld(map);
  for (const p of world.players) {
    p.age = 2;
    p.stored = { food: 0, timber: 1e6, metal: 1e6, knowledge: 1e6, oil: 1e6 };
  }
  return world;
}

describe('shoals', () => {
  for (const seed of [1, 7, 42, 2024])
    it(`lie in open sea, spaced apart, as near one player's city as the other's (seed ${seed})`, () => {
      const world = createWorld({ seed, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
      expect(world.shoals.length).toBeGreaterThan(8);
      const { width } = world.map;
      for (const s of world.shoals) {
        expect(world.navigable[Math.floor(s.y) * width + Math.floor(s.x)]).toBe(1);
        expect(s.depth).toBeGreaterThanOrEqual(2);
      }
      for (let i = 0; i < world.shoals.length; i++)
        for (let j = i + 1; j < world.shoals.length; j++) {
          const a = world.shoals[i]!;
          const b = world.shoals[j]!;
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(SHOAL_SPACING - 1e-9);
        }
      const near = [...world.entities.values()]
        .filter((e) => e.type === 'building' && e.kind === 'city')
        .map((c) => {
          const p = buildingCenter(c as never);
          return Math.min(...world.shoals.map((s) => Math.hypot(s.x - p.x, s.y - p.y)));
        });
      expect(near[0]).toBeCloseTo(near[1] as number, 6);
      expect(near[0]).toBeLessThan(16);
    });

  it('are not found in ponds', () => {
    const world = seaWorld();
    expect(world.shoals.length).toBeGreaterThan(0);
    expect(world.shoals.every((s) => s.x > 59 && s.x < 84)).toBe(true);
  });
});

describe('fishing boats', () => {
  it('are built at the dock and go to fish on their own', () => {
    const world = seaWorld();
    placeBuilding(world, 0, 'city', 50, 48, true);
    const dock = placeBuilding(world, 0, 'dock', 58, 50, true);
    const s = new Session({ seed: 1, players: [] }, world);
    expect(s.issue(0, { kind: 'train', building: dock.id, unit: 'fishingBoat' }).ok).toBe(true);
    s.run(20 * 40);
    const boat = [...world.entities.values()].find((e) => e.type === 'unit' && e.kind === 'fishingBoat');
    expect(boat?.type === 'unit' && boat.order.type).toBe('fish');
    expect(boat?.type === 'unit' && boat.working).toBe(true);
    expect(world.players[0]!.rates.food.raw).toBe(FISH_RATE);
    expect(world.players[0]!.stored.food).toBeGreaterThan(0);
  });

  it(`fish a shoal ${FISH_SLOTS} at a time`, () => {
    const world = seaWorld();
    const shoal = world.shoals[0]!;
    const boats = [];
    for (let i = 0; i < FISH_SLOTS + 2; i++) boats.push(spawnUnit(world, 0, 'fishingBoat', shoal.x + (i % 3) - 1, shoal.y + Math.floor(i / 3) - 0.5));
    const s = new Session({ seed: 1, players: [] }, world);
    expect(s.issue(0, { kind: 'fish', units: boats.map((b) => b.id), shoal: 0 }).ok).toBe(true);
    s.run(20 * 15);
    expect(boats.filter((b) => b.working).length).toBeGreaterThan(FISH_SLOTS);
    expect(world.players[0]!.rates.food.raw).toBe(FISH_RATE * FISH_SLOTS);
    // and the next free shoal is another one
    expect(freeShoal(world, 0, shoal.x, shoal.y)).not.toBe(0);
  });

  it('only boats fish, and only in water they can reach', () => {
    const world = seaWorld();
    const boat = spawnUnit(world, 0, 'fishingBoat', 70.5, 50.5);
    const pondBoat = spawnUnit(world, 0, 'fishingBoat', 21.5, 91.5);
    const man = spawnUnit(world, 0, 'citizen', 50.5, 50.5);
    const ship = spawnUnit(world, 0, 'warship', 72.5, 50.5);
    expect(validateCommand(world, 0, { kind: 'fish', units: [boat.id], shoal: 0 }).ok).toBe(true);
    expect(validateCommand(world, 0, { kind: 'fish', units: [man.id], shoal: 0 })).toMatchObject({ ok: false });
    expect(validateCommand(world, 0, { kind: 'fish', units: [ship.id], shoal: 0 })).toMatchObject({ ok: false });
    expect(validateCommand(world, 0, { kind: 'fish', units: [pondBoat.id], shoal: 0 })).toMatchObject({ ok: false });
    expect(validateCommand(world, 0, { kind: 'fish', units: [boat.id], shoal: 99 })).toMatchObject({ ok: false });
    const s0 = world.shoals[0]!;
    expect(shoalAt(world, s0.x + 1, s0.y)).toBe(0);
  });

  it('can be sunk, and cannot fight back', () => {
    const world = seaWorld();
    const boat = spawnUnit(world, 1, 'fishingBoat', 70.5, 50.5);
    const ship = spawnUnit(world, 0, 'warship', 73.5, 50.5, 2);
    const s = new Session({ seed: 1, players: [] }, world);
    s.run(20 * 30);
    expect(world.entities.has(boat.id)).toBe(false);
    expect(ship.hp).toBe(ship.maxHp);
  });
});
