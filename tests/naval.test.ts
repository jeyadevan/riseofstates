import { describe, expect, it } from 'vitest';
import { BATTLESHIP_VS_BUILDING, BUILDING_DEFS, DOCK_MIN_WATER, NON_SIEGE_VS_BUILDING, SHORE_VS_SHIP, SUB_VS_BATTLESHIP, WARSHIP_VS_SUB } from '../src/sim/config';
import { checkPlacement } from '../src/sim/buildings/placement';
import { validateCommand } from '../src/sim/commands';
import { T_WATER } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { Borders } from '../src/sim/territory/borders';
import { canHit, damageMultiplier } from '../src/sim/units/combat';
import { unitName } from '../src/sim/units/kinds';
import { buildingCenter, createWorld, placeBuilding, spawnUnit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

/** A flat world with a 24×24 sea at (60..83, 40..63) and a 3×3 pond at (20..22, 90..92). */
function seaWorld(): World {
  const map = flatMap();
  paint(map, 60, 40, 83, 63, T_WATER);
  paint(map, 20, 90, 22, 92, T_WATER);
  const world = emptyWorld(map);
  for (const p of world.players) {
    p.age = 6;
    p.stored = { food: 1e6, timber: 1e6, metal: 1e6, knowledge: 1e6, oil: 1e6 };
  }
  return world;
}

describe('the sea on the map', () => {
  for (const seed of [1, 7, 99, 2024])
    it(`gives both players a harbour inside their first border (seed ${seed})`, () => {
      const world = createWorld({ seed, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
      Borders.recompute(world);
      for (const p of world.players) {
        p.age = 1;
        const city = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city' && e.owner === p.id);
        expect(city).toBeDefined();
        const c = buildingCenter(city as never);
        let found = false;
        for (let y = Math.floor(c.y) - 12; y <= c.y + 12 && !found; y++)
          for (let x = Math.floor(c.x) - 12; x <= c.x + 12 && !found; x++) if (checkPlacement(world, p.id, 'dock', x, y).ok) found = true;
        expect(found).toBe(true);
      }
    });

  it('labels connected water into bodies', () => {
    const world = seaWorld();
    const sea = world.waterBody[50 * 128 + 70] as number;
    const pond = world.waterBody[91 * 128 + 21] as number;
    expect(sea).toBeGreaterThan(0);
    expect(pond).toBeGreaterThan(0);
    expect(sea).not.toBe(pond);
    expect(world.waterSize[sea]).toBe(24 * 24);
    expect(world.waterSize[pond]).toBe(9);
  });
});

describe('docks', () => {
  it('stand on the shore of open water', () => {
    const world = seaWorld();
    placeBuilding(world, 0, 'city', 50, 48, true);
    placeBuilding(world, 0, 'city', 22, 84, true);
    Borders.recompute(world);
    expect(checkPlacement(world, 0, 'dock', 58, 50)).toEqual({ ok: true });
    expect(checkPlacement(world, 0, 'dock', 54, 56)).toMatchObject({ ok: false, reason: expect.stringMatching(/shore/) });
    expect(DOCK_MIN_WATER).toBeGreaterThan(9);
    expect(checkPlacement(world, 0, 'dock', 23, 90)).toMatchObject({ ok: false, reason: expect.stringMatching(/too small/) });
  });

  it('launch their ships onto the water', () => {
    const world = seaWorld();
    placeBuilding(world, 0, 'city', 50, 48, true);
    const dock = placeBuilding(world, 0, 'dock', 58, 50, true);
    const s = new Session({ seed: 1, players: [] }, world);
    expect(s.issue(0, { kind: 'train', building: dock.id, unit: 'warship' }).ok).toBe(true);
    s.run(20 * 20);
    const ship = [...world.entities.values()].find((e) => e.type === 'unit' && e.kind === 'warship');
    expect(ship).toBeDefined();
    if (ship && ship.type === 'unit') expect(world.navigable[Math.floor(ship.y) * 128 + Math.floor(ship.x)]).toBe(1);
    expect(BUILDING_DEFS.dock.trains).toEqual(['fishingBoat', 'transport', 'merchant', 'warship', 'battleship', 'submarine']);
  });
});

describe('ships', () => {
  it('sail only on water: sent inland, they stop at the shore', () => {
    const world = seaWorld();
    const ship = spawnUnit(world, 0, 'warship', 70.5, 50.5, 6);
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'move', units: [ship.id], to: { x: 90.5, y: 50.5 } });
    for (let i = 0; i < 300; i++) {
      s.step();
      expect(world.navigable[Math.floor(ship.y) * 128 + Math.floor(ship.x)]).toBe(1);
    }
    expect(ship.x).toBeGreaterThan(81);
  });

  it('cannot garrison', () => {
    const world = seaWorld();
    const city = placeBuilding(world, 0, 'city', 50, 48, true);
    const ship = spawnUnit(world, 0, 'warship', 62.5, 50.5, 6);
    expect(validateCommand(world, 0, { kind: 'garrison', units: [ship.id], city: city.id })).toMatchObject({ ok: false });
  });

  it('are out of reach of swords and horses, not of bows, guns, forts or aircraft', () => {
    const world = seaWorld();
    const ship = spawnUnit(world, 1, 'warship', 70.5, 50.5, 6);
    for (const k of ['light', 'heavy', 'cavalry', 'general', 'citizen'] as const) expect(canHit(k, ship)).toBe(false);
    for (const k of ['ranged', 'siege', 'building', 'fighter', 'bomber', 'warship', 'battleship', 'submarine'] as const) expect(canHit(k, ship)).toBe(true);
  });

  it('find a submarine only with warships and submarines; a submarine hits only ships', () => {
    const world = seaWorld();
    const sub = spawnUnit(world, 1, 'submarine', 70.5, 50.5, 6);
    const tank = spawnUnit(world, 1, 'cavalry', 50.5, 50.5, 6);
    const fort = placeBuilding(world, 1, 'fort', 40, 40, true);
    expect(canHit('warship', sub)).toBe(true);
    expect(canHit('submarine', sub)).toBe(true);
    for (const k of ['battleship', 'ranged', 'fighter', 'bomber', 'building'] as const) expect(canHit(k, sub)).toBe(false);
    expect(canHit('submarine', tank)).toBe(false);
    expect(canHit('submarine', fort)).toBe(false);
  });

  it('counter one another: warships hunt submarines, submarines sink battleships, battleships shell the shore', () => {
    const world = seaWorld();
    const sub = spawnUnit(world, 1, 'submarine', 70.5, 50.5, 6);
    const big = spawnUnit(world, 1, 'battleship', 72.5, 50.5, 6);
    const fort = placeBuilding(world, 1, 'fort', 40, 40, true);
    const ship = spawnUnit(world, 1, 'warship', 74.5, 50.5, 6);
    expect(damageMultiplier('warship', sub)).toBe(WARSHIP_VS_SUB);
    expect(damageMultiplier('submarine', big)).toBe(SUB_VS_BATTLESHIP);
    expect(damageMultiplier('battleship', fort)).toBe(BATTLESHIP_VS_BUILDING);
    expect(damageMultiplier('warship', fort)).toBe(NON_SIEGE_VS_BUILDING);
    expect(damageMultiplier('ranged', ship)).toBe(SHORE_VS_SHIP);
  });

  it('are named for their age', () => {
    expect(unitName('warship', 0)).toBe('War Galley');
    expect(unitName('warship', 4)).toBe('Frigate');
    expect(unitName('battleship', 5)).toBe('Dreadnought');
    expect(unitName('battleship', 6)).toBe('Battleship');
    expect(unitName('submarine', 7)).toBe('Nuclear Submarine');
  });
});
