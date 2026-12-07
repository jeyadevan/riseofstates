import { describe, expect, it } from 'vitest';
import { UNIT_DEFS } from '../src/sim/config';
import { Fog } from '../src/render/fog';
import { Session } from '../src/sim/session';
import { placeBuilding, spawnUnit } from '../src/sim/world';
import { emptyWorld } from './helpers';

describe('fog of war', () => {
  it('sees round own units as far as their sight, and nothing beyond', () => {
    const world = emptyWorld();
    const scout = spawnUnit(world, 0, 'light', 40.5, 40.5);
    const fog = new Fog(world, 0);
    fog.update(true);
    const r = UNIT_DEFS.light.sight;
    expect(fog.sees(40.5 + r - 0.5, 40.5)).toBe(true);
    expect(fog.sees(40.5 + r + 1.5, 40.5)).toBe(false);
    expect(fog.sees(scout.x, scout.y)).toBe(true);
  });

  it('hides enemy units out of sight, and shows them when they come near', () => {
    const world = emptyWorld();
    spawnUnit(world, 0, 'light', 40.5, 40.5);
    const foe = spawnUnit(world, 1, 'cavalry', 80.5, 40.5);
    const fog = new Fog(world, 0);
    fog.update(true);
    expect(fog.shows(foe)).toBe(false);
    foe.x = 44.5;
    fog.update(true);
    expect(fog.shows(foe)).toBe(true);
  });

  it('remembers enemy buildings once seen, though they are out of sight now', () => {
    const world = emptyWorld();
    const scout = spawnUnit(world, 0, 'light', 60.5, 60.5);
    const farm = placeBuilding(world, 1, 'farm', 62, 60, true);
    const far = placeBuilding(world, 1, 'farm', 100, 100, true);
    const fog = new Fog(world, 0);
    fog.update(true);
    expect(fog.shows(farm)).toBe(true);
    expect(fog.shows(far)).toBe(false);
    scout.x = 20.5;
    fog.update(true);
    expect(fog.sees(62.5, 60.5)).toBe(false);
    expect(fog.shows(farm)).toBe(true);
  });

  it('sees all of the own territory', () => {
    const world = emptyWorld();
    placeBuilding(world, 0, 'city', 30, 30, true);
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    const fog = new Fog(world, 0);
    fog.update(true);
    const { width } = world.map;
    for (let i = 0; i < world.owner.length; i++) if (world.owner[i] === 0) expect(fog.sees((i % width) + 0.5, Math.floor(i / width) + 0.5)).toBe(true);
  });

  it('shows everything when turned off', () => {
    const world = emptyWorld();
    const foe = spawnUnit(world, 1, 'light', 100.5, 100.5);
    const fog = new Fog(world, 0);
    fog.update(true);
    expect(fog.shows(foe)).toBe(false);
    fog.enabled = false;
    expect(fog.shows(foe)).toBe(true);
  });
});
