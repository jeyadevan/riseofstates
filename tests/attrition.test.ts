import { describe, expect, it } from 'vitest';
import { Session } from '../src/sim/session';
import { suffersAttrition } from '../src/sim/territory/attrition';
import { placeBuilding, spawnUnit, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

/** Player 1 owns a city at (60, 60); player 0 has an army parked inside its border. */
function invasion(defenderAge: 0 | 1 = 1): { world: World; s: Session } {
  const world = emptyWorld(flatMap());
  placeBuilding(world, 1, 'city', 60, 60, true);
  world.players[1]!.age = defenderAge; // player 1 exists
  const s = new Session({ seed: 1, players: [] }, world);
  s.step();
  return { world, s };
}

describe('attrition', () => {
  it('a unit parked in enemy territory loses 2 HP/s and stops at 20%', () => {
    const { world, s } = invasion();
    const u = spawnUnit(world, 0, 'heavy', 51.5, 61.5); // inside the border, outside the city’s arrow range
    const hp0 = u.hp;
    s.run(20 * 10);
    expect(hp0 - u.hp).toBeCloseTo(20, 6); // 10 s × 2 HP/s
    s.run(20 * 120);
    expect(u.hp).toBeCloseTo(u.maxHp * 0.2, 6);
    s.run(20 * 30);
    expect(u.hp).toBeCloseTo(u.maxHp * 0.2, 6); // never below the floor
    expect(world.entities.has(u.id)).toBe(true);
  });

  it('the same unit within 8 tiles of a supply wagon takes none', () => {
    const { world, s } = invasion();
    const u = spawnUnit(world, 0, 'heavy', 51.5, 61.5);
    spawnUnit(world, 0, 'supply', 51.5 - 7.5, 61.5); // 7.5 tiles away
    s.run(20 * 20);
    expect(u.hp).toBe(u.maxHp);
  });

  it('a general negates attrition too', () => {
    const { world, s } = invasion();
    const u = spawnUnit(world, 0, 'heavy', 51.5, 61.5);
    spawnUnit(world, 0, 'general', 51.5, 61.5 - 6);
    s.run(20 * 20);
    expect(u.hp).toBe(u.maxHp);
  });

  it('a wagon just beyond 8 tiles does not help', () => {
    const { world, s } = invasion();
    const u = spawnUnit(world, 0, 'heavy', 51.5, 61.5);
    spawnUnit(world, 0, 'supply', 51.5 - 8.6, 61.5);
    s.run(20 * 10);
    expect(u.maxHp - u.hp).toBeCloseTo(20, 6);
  });

  it('an enemy wagon gives no supply', () => {
    const { world, s } = invasion();
    const u = spawnUnit(world, 0, 'heavy', 51.5, 61.5);
    spawnUnit(world, 1, 'supply', 51.5, 63.5);
    s.run(20 * 5);
    expect(u.hp).toBeLessThan(u.maxHp);
  });

  it('does not apply before the defender reaches the Classical Age', () => {
    const { world, s } = invasion(0);
    const u = spawnUnit(world, 0, 'heavy', 51.5, 61.5);
    s.run(20 * 20);
    expect(u.hp).toBe(u.maxHp);
  });

  it('does not apply in your own or neutral territory', () => {
    const { world, s } = invasion();
    const own = spawnUnit(world, 1, 'heavy', 51.5, 61.5);
    const neutral = spawnUnit(world, 0, 'heavy', 20.5, 20.5);
    s.run(20 * 20);
    expect(own.hp).toBe(own.maxHp);
    expect(neutral.hp).toBe(neutral.maxHp);
    expect(suffersAttrition(world, neutral)).toBe(false);
  });
});
