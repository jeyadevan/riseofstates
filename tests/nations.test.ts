/**
 * Each nation bends exactly one core rule (spec §3.9). One block per nation,
 * every part of its power covered here or, where noted, next to the system it
 * bends.
 */
import { describe, expect, it } from 'vitest';
import {
  BORDER_RADIUS_BASE,
  BUILDERS_RADIUS_BONUS,
  COMMERCE_BASE,
  BUILDING_DEFS,
  DT,
  LARGE_CITY_HP,
  LEGION_MILITARY_DISCOUNT,
  SAGES_RESEARCH,
  START_STORED,
  TRACKS,
  TRADERS_MAX_OVER_CAP,
  UNIT_DEFS,
} from '../src/sim/config';
import { captureCity, promoteToLarge } from '../src/sim/buildings/cities';
import { trainTime } from '../src/sim/buildings/production';
import { playerEffectiveRate, tradersBonus } from '../src/sim/economy/commerce';
import { Session } from '../src/sim/session';
import { researchCost } from '../src/sim/tech/tracks';
import { borderRadius } from '../src/sim/territory/borders';
import type { NationKind } from '../src/sim/types';
import { placeBuilding, spawnUnit } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

/** Player 0 of `nation` with eight farmers (200 raw food, twice the base cap) and `stock` food stored. */
function foodIncome(nation: NationKind, stock: number): number {
  const world = emptyWorld(flatMap(), [nation, 'builders']);
  placeBuilding(world, 0, 'city', 20, 20, true);
  const s = new Session({ seed: 1, players: [] }, world);
  s.step();
  for (let f = 0; f < 2; f++) {
    const b = placeBuilding(world, 0, 'farm', 26 + f * 3, 22, true);
    for (let k = 0; k < 4; k++) spawnUnit(world, 0, 'citizen', b.tx + 2.6, b.ty + 0.4 + k * 0.4).order = { type: 'gather', site: b.id };
  }
  const p = world.players[0]!; // player 0 exists in a two-player world
  s.run(60); // workers reach their posts
  p.stored.food = stock;
  s.run(20 * 60);
  return p.stored.food - stock;
}

describe('Traders: stockpiles raise gather rates past the commerce limit', () => {
  it('+1 per 20 held above the starting amount, at most +50', () => {
    const world = emptyWorld(flatMap(), ['traders', 'builders']);
    const p = world.players[0]!; // player 0 exists
    p.stored.food = START_STORED.food;
    expect(tradersBonus(p, 'food')).toBe(0);
    p.stored.food = START_STORED.food + 19;
    expect(tradersBonus(p, 'food')).toBe(0);
    p.stored.food = START_STORED.food + 200;
    expect(tradersBonus(p, 'food')).toBe(10);
    p.stored.food = START_STORED.food + 100_000;
    expect(tradersBonus(p, 'food')).toBe(TRADERS_MAX_OVER_CAP);
  });

  it('the bonus lifts income above the cap; other nations stop at the cap', () => {
    const rich = START_STORED.food + 5000;
    expect(foodIncome('traders', rich)).toBeCloseTo(COMMERCE_BASE + TRADERS_MAX_OVER_CAP, 6);
    expect(foodIncome('legion', rich)).toBeCloseTo(COMMERCE_BASE, 6);
    expect(foodIncome('traders', START_STORED.food)).toBeLessThan(COMMERCE_BASE + 15); // no stockpile, (almost) no bonus
  });

  it('needs workers to apply, and never touches knowledge', () => {
    const world = emptyWorld(flatMap(), ['traders', 'builders']);
    const p = world.players[0]!; // player 0 exists
    p.stored.food = 10_000;
    p.stored.knowledge = 10_000;
    expect(playerEffectiveRate(p, 'food', 0)).toBe(0);
    expect(tradersBonus(p, 'knowledge')).toBe(0);
  });
});

describe('Builders: wider borders and an easier Large City', () => {
  it(`border radius is +${BUILDERS_RADIUS_BONUS}`, () => {
    const world = emptyWorld(flatMap(), ['builders', 'legion']);
    const mine = placeBuilding(world, 0, 'city', 20, 20, true);
    const theirs = placeBuilding(world, 1, 'city', 90, 90, true);
    expect(borderRadius(world, mine)).toBe(BORDER_RADIUS_BASE + BUILDERS_RADIUS_BONUS);
    expect(borderRadius(world, theirs)).toBe(BORDER_RADIUS_BASE);
    new Session({ seed: 1, players: [] }, world).step();
    // A tile just beyond the normal radius is claimed by Builders only.
    const reach = BORDER_RADIUS_BASE + 2;
    expect(world.owner[21 * world.map.width + 21 + reach]).toBe(0);
    expect(world.owner[91 * world.map.width + 91 - reach]).toBe(-1);
    expect(world.players[0]!.territory).toBeGreaterThan(world.players[1]!.territory); // both players exist
  });

  // Large tier at four building kinds: tests/territory.test.ts › 'Builders need only four kinds'.
});

describe('Legion: cheaper military research and intact captured cities', () => {
  it(`Military research costs ${LEGION_MILITARY_DISCOUNT * 100}% of the usual; other tracks do not`, () => {
    const world = emptyWorld(flatMap(), ['legion', 'traders']);
    const [legion, other] = world.players as [NonNullable<(typeof world.players)[0]>, NonNullable<(typeof world.players)[1]>];
    expect(researchCost(legion, 'military')?.food).toBeCloseTo((researchCost(other, 'military')?.food ?? 0) * LEGION_MILITARY_DISCOUNT, 9);
    expect(researchCost(legion, 'commerce')).toEqual(researchCost(other, 'commerce'));
  });

  // Full HP on capture: tests/capture.test.ts › 'Legion keeps full HP on capture'.
});

describe('Sages: cheaper research', () => {
  it('every track costs 90% of the usual', () => {
    const world = emptyWorld(flatMap(), ['sages', 'traders']);
    for (const t of TRACKS) expect(researchCost(world.players[0]!, t)?.food ?? 0).toBeCloseTo((researchCost(world.players[1]!, t)?.food ?? 0) * SAGES_RESEARCH, 9);
  });
});

describe('Riders: quicker cavalry', () => {
  it('cavalry trains a fifth faster; nothing else does, nor for others', () => {
    expect(trainTime({ nation: 'riders' }, 'cavalry')).toBeCloseTo(UNIT_DEFS.cavalry.trainTime / 1.2, 9);
    expect(trainTime({ nation: 'riders' }, 'light')).toBe(UNIT_DEFS.light.trainTime);
    expect(trainTime({ nation: 'legion' }, 'cavalry')).toBe(UNIT_DEFS.cavalry.trainTime);
  });

  it('a stable turns one out that much sooner', () => {
    const ready = (nation: NationKind): number => {
      const world = emptyWorld(flatMap(), [nation, 'traders']);
      placeBuilding(world, 0, 'city', 20, 20, true);
      const stable = placeBuilding(world, 0, 'stable', 27, 20, true);
      stable.queue.push('cavalry');
      const s = new Session({ seed: 1, players: [] }, world);
      let ticks = 0;
      while (stable.queue.length > 0 && ticks < 1000) {
        s.step();
        ticks++;
      }
      return ticks * DT;
    };
    expect(ready('builders')).toBeCloseTo(UNIT_DEFS.cavalry.trainTime, 0);
    expect(ready('riders')).toBeCloseTo(UNIT_DEFS.cavalry.trainTime / 1.2, 0);
  });
});

describe('Wardens: stronger cities and forts', () => {
  it('cities, Large ones too, and forts have 15% more health; other buildings do not', () => {
    const world = emptyWorld(flatMap(), ['wardens', 'traders']);
    const city = placeBuilding(world, 0, 'city', 20, 20, true);
    const fort = placeBuilding(world, 0, 'fort', 27, 20, true);
    expect([city.hp, city.maxHp]).toEqual([Math.round(BUILDING_DEFS.city.hp * 1.15), Math.round(BUILDING_DEFS.city.hp * 1.15)]);
    expect(fort.maxHp).toBe(Math.round(BUILDING_DEFS.fort.hp * 1.15));
    expect(placeBuilding(world, 0, 'barracks', 33, 20, true).maxHp).toBe(BUILDING_DEFS.barracks.hp);
    expect(placeBuilding(world, 1, 'city', 60, 60, true).maxHp).toBe(BUILDING_DEFS.city.hp);
    promoteToLarge(world, city);
    expect([city.hp, city.maxHp]).toEqual([2875, 2875]);
    expect(LARGE_CITY_HP).toBe(2500);
  });

  it('the extra goes with the owner when a city falls', () => {
    const world = emptyWorld(flatMap(), ['wardens', 'traders']);
    const city = placeBuilding(world, 0, 'city', 20, 20, true);
    const fort = placeBuilding(world, 0, 'fort', 26, 20, true);
    new Session({ seed: 1, players: [] }, world).step();
    fort.hp = fort.maxHp / 2;
    captureCity(world, city, 1);
    expect(city.maxHp).toBe(BUILDING_DEFS.city.hp);
    expect(city.hp).toBeLessThanOrEqual(city.maxHp);
    expect(fort.owner).toBe(1);
    expect([fort.hp, fort.maxHp]).toEqual([BUILDING_DEFS.fort.hp / 2, BUILDING_DEFS.fort.hp]);
    captureCity(world, city, 0);
    expect(city.maxHp).toBe(Math.round(BUILDING_DEFS.city.hp * 1.15));
    expect(fort.maxHp).toBe(Math.round(BUILDING_DEFS.fort.hp * 1.15));
  });
});
