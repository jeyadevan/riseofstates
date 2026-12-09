import { describe, expect, it } from 'vitest';
import { SUPPLY_RADIUS, WAGON_HEAL_RATE } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { spawnUnit, type Unit } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

const SECOND = 20;

/** An empty field with player 0's supply wagon at (40, 40). */
function field() {
  const world = emptyWorld(flatMap());
  const wagon = spawnUnit(world, 0, 'supply', 40, 40);
  const s = new Session({ seed: 1, players: [] }, world);
  return { world, s, wagon };
}
const hurt = (u: Unit, share = 0.3) => {
  u.hp = u.maxHp * share;
  return u;
};

describe('healing by supply wagons', () => {
  it('a hurt soldier inside a wagon’s circle heals 2% of its full hit points a second, up to full', () => {
    const { world, s } = field();
    const u = hurt(spawnUnit(world, 0, 'heavy', 40 + SUPPLY_RADIUS - 1, 40));
    expect(WAGON_HEAL_RATE).toBe(0.02);
    s.run(10 * SECOND);
    expect(u.hp).toBeCloseTo(u.maxHp * (0.3 + 10 * 0.02), 3);
    s.run(60 * SECOND);
    expect(u.hp).toBe(u.maxHp);
  });

  it('outside the circle, or beside an enemy wagon, nothing heals', () => {
    const one = field();
    const far = hurt(spawnUnit(one.world, 0, 'heavy', 40 + SUPPLY_RADIUS + 1, 40));
    one.s.run(10 * SECOND);
    expect(far.hp).toBe(far.maxHp * 0.3);
    // an enemy wagon: player 1's own hurt citizen beside player 0's wagon (no one to fight)
    const two = field();
    const theirs = hurt(spawnUnit(two.world, 1, 'citizen', 41, 40));
    two.s.run(10 * SECOND);
    expect(theirs.hp).toBe(theirs.maxHp * 0.3);
  });

  it('two wagons heal no faster than one, and a wagon does not heal itself', () => {
    const { world, s, wagon } = field();
    spawnUnit(world, 0, 'supply', 41, 41);
    hurt(wagon);
    const u = hurt(spawnUnit(world, 0, 'light', 40, 42));
    s.run(10 * SECOND);
    expect(u.hp).toBeCloseTo(u.maxHp * 0.5, 3);
    // the other wagon heals this one: wagons heal each other, not themselves
    expect(wagon.hp).toBeCloseTo(wagon.maxHp * 0.5, 3);
  });

  it('a lone wagon does not heal itself, and generals do not heal', () => {
    const world = emptyWorld(flatMap());
    const wagon = hurt(spawnUnit(world, 0, 'supply', 40, 40));
    spawnUnit(world, 0, 'general', 50, 50);
    const u = hurt(spawnUnit(world, 0, 'light', 51, 50));
    const s = new Session({ seed: 1, players: [] }, world);
    s.run(10 * SECOND);
    expect(wagon.hp).toBe(wagon.maxHp * 0.3);
    expect(u.hp).toBe(u.maxHp * 0.3);
  });
});
