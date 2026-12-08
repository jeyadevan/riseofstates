import { describe, expect, it } from 'vitest';
import { validateCommand } from '../src/sim/commands';
import { REPAIR_SLOWDOWN } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { placeBuilding, spawnUnit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';
import { T_FOREST } from '../src/sim/map/tiles';
import { tick } from '../src/sim/tick';

const SECOND = 20;

function town(): { world: World; s: Session } {
  const world = emptyWorld();
  placeBuilding(world, 0, 'city', 20, 20, true);
  const s = new Session({ seed: 1, players: [] }, world);
  return { world, s };
}

describe('repair', () => {
  it('a citizen sent to a damaged building restores it, more slowly than it was built, for nothing', () => {
    const { world, s } = town();
    const barracks = placeBuilding(world, 0, 'barracks', 28, 20, true);
    barracks.hp = barracks.maxHp / 2;
    const timber = world.players[0]!.stored.timber;
    const u = spawnUnit(world, 0, 'citizen', 27.5, 21.5);
    expect(s.issue(0, { kind: 'construct', units: [u.id], site: barracks.id }).ok).toBe(true);
    let told = false;
    let t = 0;
    while (barracks.hp < barracks.maxHp && t < 120 * SECOND) {
      s.step();
      t++;
      told ||= world.events.some((e) => e.kind === 'notice' && e.text === 'Barracks repaired');
    }
    expect(barracks.hp).toBe(barracks.maxHp);
    expect(told).toBe(true);
    // half its strength, at REPAIR_SLOWDOWN × 18 s for the whole: about 18 s (and a moment to walk)
    expect(t / SECOND).toBeGreaterThan((18 * REPAIR_SLOWDOWN) / 2 - 1);
    expect(t / SECOND).toBeLessThan((18 * REPAIR_SLOWDOWN) / 2 + 4);
    expect(world.players[0]!.stored.timber).toBe(timber);
    s.run(2);
    expect(u.order.type).toBe('idle');
  });

  it('is refused for a building that is whole', () => {
    const { world } = town();
    const barracks = placeBuilding(world, 0, 'barracks', 28, 20, true);
    const u = spawnUnit(world, 0, 'citizen', 27.5, 21.5);
    expect(validateCommand(world, 0, { kind: 'construct', units: [u.id], site: barracks.id })).toMatchObject({ ok: false, reason: 'Not damaged' });
  });

  it('goes on in the middle of a fight, and the repairers of a farm then work it', () => {
    const { world, s } = town();
    const farm = placeBuilding(world, 0, 'farm', 28, 24, true);
    farm.hp = 50;
    for (let i = 0; i < 3; i++) spawnUnit(world, 1, 'heavy', 34.5 + i, 30.5); // enemies about, not attacking
    const a = spawnUnit(world, 0, 'citizen', 27.5, 25.5);
    const b = spawnUnit(world, 0, 'citizen', 27.5, 26.5);
    s.issue(0, { kind: 'construct', units: [a.id, b.id], site: farm.id });
    s.run(40 * SECOND);
    expect(farm.hp).toBe(farm.maxHp);
    expect(a.order.type).toBe('gather');
    expect(b.order.type).toBe('gather');
  });

  it('brings a reduced city back: it stands again once the enemy has gone', () => {
    const { world, s } = town();
    const city = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city')!;
    if (city.type !== 'building') throw new Error('no city');
    city.hp = 0;
    city.reduced = true;
    const us = [0, 1, 2, 3].map((i) => spawnUnit(world, 0, 'citizen', 19.5 + i, 24.5));
    s.issue(0, { kind: 'construct', units: us.map((u) => u.id), site: city.id });
    s.run(30 * SECOND);
    expect(city.reduced).toBe(false);
    expect(city.hp).toBeGreaterThan(city.maxHp * 0.25);
  });

  it('the computer repairs its damaged buildings once no enemy is near', () => {
    // sandbox: nobody wins by default while the other side has nothing
    const world = emptyWorld();
    world.players[1]!.ai = 'normal';
    placeBuilding(world, 1, 'city', 90, 90, true);
    const barracks = placeBuilding(world, 1, 'barracks', 96, 92, true);
    barracks.hp = 100;
    spawnUnit(world, 1, 'citizen', 94.5, 94.5);
    const s = new Session({ seed: 1, players: [] }, world);
    s.run(60 * SECOND);
    expect(barracks.hp).toBe(barracks.maxHp);
  });
});

describe('builders and forest', () => {
  it('a builder whose nearest side of a foundation is forest goes round to an open side', () => {
    // the ground where an AI's library once stood unbuilt for good: forest between the builder and the foundation
    const map = flatMap();
    paint(map, 35, 37, 36, 38, T_FOREST);
    paint(map, 34, 39, 35, 39, T_FOREST);
    paint(map, 28, 40, 35, 40, T_FOREST);
    const world = emptyWorld(map);
    placeBuilding(world, 0, 'city', 32, 36, true);
    const lib = placeBuilding(world, 0, 'library', 36, 39, false);
    const u = spawnUnit(world, 0, 'citizen', 35.48, 36.97);
    tick(world, [{ player: 0, cmd: { kind: 'construct', units: [u.id], site: lib.id } }]);
    for (let i = 0; i < 30 * 20; i++) tick(world, []);
    expect(lib.progress).toBeGreaterThan(0);
  });
});
