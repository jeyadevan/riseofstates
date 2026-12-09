import { describe, expect, it } from 'vitest';
import { SMALL_CITY_HP } from '../src/sim/config';
import { Session } from '../src/sim/session';
import type { NationKind } from '../src/sim/types';
import { placeBuilding, spawnUnit, type Building, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

/** Player 1 owns a developed city at (60,60); player 0 stands an army next to it. */
function siege(attackerNation: NationKind = 'traders') {
  const world = emptyWorld(flatMap(), [attackerNation, 'builders']);
  const city = placeBuilding(world, 1, 'city', 60, 60, true);
  const farm = placeBuilding(world, 1, 'farm', 64, 60, true);
  const library = placeBuilding(world, 1, 'library', 56, 63, true);
  const s = new Session({ seed: 1, players: [] }, world);
  s.step();
  return { world, s, city, farm, library };
}

function reduce(s: Session, city: Building): void {
  city.hp = 0; // as if siege had just finished it off
  s.step();
}

function army(world: World, owner: number, n: number, x = 59.5, y = 66.5) {
  return Array.from({ length: n }, (_, i) => spawnUnit(world, owner, 'heavy', x + i, y));
}

const ownerAt = (w: World, x: number, y: number) => w.owner[y * w.map.width + x];

describe('city capture', () => {
  it('cities are reduced, never destroyed', () => {
    const { world, s, city } = siege();
    city.hp = -500;
    s.step();
    expect(world.entities.has(city.id)).toBe(true);
    expect(city.reduced).toBe(true);
    expect(city.hp).toBeLessThan(1); // regeneration may already have begun
  });

  it('reducing then holding a city for 10 s transfers it with its buildings', () => {
    const { world, s, city, farm, library } = siege();
    reduce(s, city);
    army(world, 0, 3);
    s.run(20 * 9);
    expect(city.owner).toBe(1);
    expect(city.captureBy).toBe(0);
    s.run(20 * 1 + 2);
    expect(city.owner).toBe(0);
    expect(farm.owner).toBe(0);
    expect(library.owner).toBe(0);
    expect(city.reduced).toBe(false);
    expect(city.hp).toBeGreaterThanOrEqual(SMALL_CITY_HP * 0.5);
    expect(city.hp).toBeLessThan(SMALL_CITY_HP * 0.5 + 5); // half HP, plus a tick or two of regeneration
  });

  it('two units are not enough', () => {
    const { world, s, city } = siege();
    reduce(s, city);
    army(world, 0, 2);
    s.run(20 * 15);
    expect(city.owner).toBe(1);
  });

  it('a single defending unit entering the radius resets the timer', () => {
    const { world, s, city } = siege();
    reduce(s, city);
    const attackers = army(world, 0, 5);
    s.run(20 * 6);
    expect(city.captureTime).toBeGreaterThan(5);
    const defender = spawnUnit(world, 1, 'light', 61.5, 57.5);
    s.step();
    expect(city.captureBy).toBe(-1);
    expect(city.captureTime).toBe(0);
    // the attackers deal with the defender; the hold must then start over
    s.issue(0, { kind: 'attack', units: attackers.map((u) => u.id), target: defender.id });
    let t = 0;
    while (world.entities.has(defender.id) && t++ < 20 * 30) s.step();
    expect(world.entities.has(defender.id)).toBe(false);
    s.run(20 * 5);
    expect(city.owner).toBe(1); // only ~5 s of the new hold so far
    s.run(20 * 6);
    expect(city.owner).toBe(0);
  });

  it('capturing visibly moves the border', () => {
    const { world, s, city } = siege();
    expect(ownerAt(world, 61, 61)).toBe(1);
    expect(ownerAt(world, 70, 61)).toBe(1);
    reduce(s, city);
    army(world, 0, 4);
    s.run(20 * 11);
    expect(ownerAt(world, 61, 61)).toBe(0);
    expect(ownerAt(world, 70, 61)).toBe(0);
    expect(world.players[0]!.territory).toBeGreaterThan(0); // player 0 exists
    expect(world.players[1]!.territory).toBe(0); // player 1 exists
  });

  it('Legion keeps full HP on capture', () => {
    const { world, s, city } = siege('legion');
    reduce(s, city);
    army(world, 0, 3);
    s.run(20 * 11);
    expect(city.owner).toBe(0);
    expect(city.hp).toBe(city.maxHp);
  });

  it('a reduced city left alone stays reduced: only citizens repairing it bring it back', () => {
    const { s, city } = siege();
    reduce(s, city);
    s.run(20 * 120);
    expect(city.reduced).toBe(true);
    expect(city.hp).toBe(0);
  });

  it('a damaged city does not heal on its own', () => {
    const { s, city } = siege();
    city.hp = city.maxHp / 2;
    s.run(20 * 60);
    expect(city.hp).toBe(city.maxHp / 2);
  });
});
