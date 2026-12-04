import { afterEach, describe, expect, it, vi } from 'vitest';
import { BORDER_RADIUS_BASE, LARGE_CITY_HP } from '../src/sim/config';
import { updateCityTiers } from '../src/sim/buildings/cities';
import { checkPlacement } from '../src/sim/buildings/placement';
import { validateCommand } from '../src/sim/commands';
import { T_FOREST, T_HILLS } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { Borders, borderRadius } from '../src/sim/territory/borders';
import { placeBuilding, spawnUnit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

function cityWorld(nations: ['builders' | 'legion' | 'traders', 'builders' | 'legion' | 'traders'] = ['legion', 'traders']) {
  const map = flatMap();
  paint(map, 30, 14, 33, 16, T_FOREST);
  paint(map, 14, 30, 16, 33, T_HILLS);
  const world = emptyWorld(map, nations);
  const city = placeBuilding(world, 0, 'city', 20, 20, true);
  const s = new Session({ seed: 1, players: [] }, world);
  s.step();
  return { world, s, city };
}

const owned = (w: World, x: number, y: number) => w.owner[y * w.map.width + x];

afterEach(() => vi.restoreAllMocks());

describe('borders', () => {
  it('a city claims tiles within its radius', () => {
    const { world, city } = cityWorld();
    expect(borderRadius(world, city)).toBe(BORDER_RADIUS_BASE);
    expect(owned(world, 21, 21)).toBe(0);
    expect(owned(world, 21 + 11, 21)).toBe(0);
    expect(owned(world, 21 + 14, 21)).toBe(-1);
    expect(world.players[0]!.territory).toBeGreaterThan(400); // player 0 exists
  });

  it('founding a second city expands the border', () => {
    const { world, s } = cityWorld();
    const before = world.players[0]!.territory; // player 0 exists
    expect(owned(world, 40, 21)).toBe(-1);
    const c = spawnUnit(world, 0, 'citizen', 28.5, 22.5);
    const v = s.issue(0, { kind: 'build', workers: [c.id], building: 'city', at: { tx: 29, ty: 20 } });
    expect(v).toEqual({ ok: true });
    s.run(20 * 50);
    expect(owned(world, 40, 21)).toBe(0);
    expect(world.players[0]!.territory).toBeGreaterThan(before + 150); // player 0 exists
  });

  it('rejects placement outside territory with a reason', () => {
    const { world } = cityWorld();
    const c = spawnUnit(world, 0, 'citizen', 22.5, 24.5);
    const r = checkPlacement(world, 0, 'farm', 60, 60);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/territory/i);
    const v = validateCommand(world, 0, { kind: 'build', workers: [c.id], building: 'farm', at: { tx: 60, ty: 60 } });
    expect(v.ok).toBe(false);
    expect(!v.ok && v.reason).toMatch(/territory/i);
    // straddling the border is also outside
    expect(checkPlacement(world, 0, 'farm', 32, 21).ok).toBe(false);
    expect(checkPlacement(world, 0, 'farm', 25, 21).ok).toBe(true);
  });

  it('cannot build in an enemy nation either', () => {
    const { world } = cityWorld();
    placeBuilding(world, 1, 'city', 60, 60, true);
    Borders.recompute(world);
    expect(checkPlacement(world, 0, 'farm', 62, 62).ok).toBe(false);
    expect(checkPlacement(world, 1, 'farm', 62, 64).ok).toBe(true);
  });

  it('enforces the city limit and city spacing', () => {
    const { world } = cityWorld();
    expect(checkPlacement(world, 0, 'city', 24, 20).ok).toBe(false); // too close
    placeBuilding(world, 0, 'city', 29, 20, true); // second city: limit 2
    Borders.recompute(world);
    const r = checkPlacement(world, 0, 'city', 40, 22);
    expect(!r.ok && r.reason).toMatch(/limit/i);
  });

  it('resource buildings need the right terrain', () => {
    const { world } = cityWorld();
    world.players[0]!.age = 1; // player 0 exists; mines unlock in the Classical Age
    expect(checkPlacement(world, 0, 'woodcutter', 31, 18).ok).toBe(true);
    expect(checkPlacement(world, 0, 'woodcutter', 24, 26).ok).toBe(false);
    expect(checkPlacement(world, 0, 'mine', 18, 30).ok).toBe(true);
    expect(checkPlacement(world, 0, 'mine', 26, 24).ok).toBe(false);
  });
});

describe('city tiers', () => {
  function fiveKinds(world: World, owner: number, kinds: ('farm' | 'library' | 'barracks' | 'woodcutter' | 'mine')[]) {
    const spots: Record<string, [number, number]> = {
      farm: [25, 20], library: [25, 24], barracks: [18, 25], woodcutter: [30, 17], mine: [16, 28],
    };
    for (const k of kinds) {
      const [tx, ty] = spots[k]!; // every kind used here has a spot
      placeBuilding(world, owner, k, tx, ty, true);
    }
  }

  it('five distinct building kinds in radius upgrade a city to Large (Medieval)', () => {
    const { world, s, city } = cityWorld();
    world.players[0]!.age = 2; // player 0 exists
    fiveKinds(world, 0, ['farm', 'library', 'barracks', 'woodcutter']);
    updateCityTiers(world, true);
    expect(city.tier).toBe(0);
    fiveKinds(world, 0, ['mine']);
    const radiusBefore = borderRadius(world, city);
    s.run(30);
    expect(city.tier).toBe(1);
    expect(city.maxHp).toBe(LARGE_CITY_HP);
    expect(borderRadius(world, city)).toBe(radiusBefore + 4);
    expect(owned(world, 21 + 14, 21)).toBe(0); // border grew
  });

  it('the Large City upgrade needs the Medieval Age', () => {
    const { world, city } = cityWorld();
    world.players[0]!.age = 1; // player 0 exists
    fiveKinds(world, 0, ['farm', 'library', 'barracks', 'woodcutter', 'mine']);
    updateCityTiers(world, true);
    expect(city.tier).toBe(0);
  });

  it('Builders need only four kinds', () => {
    const { world, city } = cityWorld(['builders', 'legion']);
    world.players[0]!.age = 2; // player 0 exists
    fiveKinds(world, 0, ['farm', 'library', 'barracks', 'woodcutter']);
    updateCityTiers(world, true);
    expect(city.tier).toBe(1);
  });
});

describe('border recompute frequency', () => {
  it('does not run per tick — only when a city or Civics changes', () => {
    const { world, s } = cityWorld();
    for (let i = 0; i < 6; i++) spawnUnit(world, 0, 'citizen', 24.5 + i, 26.5);
    const spy = vi.spyOn(Borders, 'recompute');
    s.run(400);
    expect(spy).toHaveBeenCalledTimes(0);

    // founding a city triggers exactly one recompute when it completes
    const c = spawnUnit(world, 0, 'citizen', 28.5, 22.5);
    s.issue(0, { kind: 'build', workers: [c.id], building: 'city', at: { tx: 29, ty: 20 } });
    s.run(20 * 50);
    expect(spy).toHaveBeenCalledTimes(1);

    // a Civics level marks borders dirty → one more recompute
    world.players[0]!.research.civics = 1; // player 0 exists
    world.bordersDirty = true;
    s.run(100);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
