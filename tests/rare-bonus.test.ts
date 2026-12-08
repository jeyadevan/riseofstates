import { describe, expect, it } from 'vitest';
import { applyCommand } from '../src/sim/commands';
import { UNIT_DEFS } from '../src/sim/config';
import { buildCost, unitCost } from '../src/sim/buildings/kinds';
import { capFor } from '../src/sim/economy/commerce';
import { updateEconomy } from '../src/sim/economy/gather';
import { campIncome, goodFactor, hasGood, updateGoods } from '../src/sim/economy/rare';
import { loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { ageAdvanceCost } from '../src/sim/tech/ages';
import { researchCost } from '../src/sim/tech/tracks';
import { tick } from '../src/sim/tick';
import type { RareGood, ResourceKind } from '../src/sim/types';
import { placeBuilding, removeEntity, spawnUnit, type Building, type World } from '../src/sim/world';
import { emptyWorld } from './helpers';

function camp(world: World, good: RareGood, x: number, owner = 0): Building {
  const b = placeBuilding(world, owner, 'tradingCamp', x, 60, true);
  b.good = good;
  return b;
}

function world(age = 2): World {
  const w = emptyWorld();
  for (const p of w.players) p.age = age as World['players'][number]['age'];
  return w;
}

/** Stored resources after one minute of the economy alone. */
function aMinute(w: World): Record<ResourceKind, number> {
  const p = w.players[0]!;
  const before = { ...p.stored };
  for (let i = 0; i < 1200; i++) updateEconomy(w);
  return { food: p.stored.food - before.food, timber: p.stored.timber - before.timber, metal: p.stored.metal - before.metal, knowledge: p.stored.knowledge - before.knowledge, oil: p.stored.oil - before.oil };
}

describe('camp income', () => {
  it('a camp pays 30 + 5 per age a minute, outside the commerce limit', () => {
    const w = world(2);
    camp(w, 'spice', 30);
    const got = aMinute(w);
    expect(got.food).toBeCloseTo(40, 2);
    expect(got.timber).toBeCloseTo(0, 5);
    expect(w.players[0]!.rates.food.raw).toBe(0);
  });

  it('gold splits its income three ways; rare earths two', () => {
    const w = world(5);
    camp(w, 'gold', 30);
    camp(w, 'rareEarths', 40);
    const got = aMinute(w);
    expect(got.food).toBeCloseTo(55 / 3, 2);
    expect(got.timber).toBeCloseTo(55 / 3, 2);
    expect(got.metal).toBeCloseTo(55 / 3 + 27.5, 2);
    expect(got.oil).toBeCloseTo(27.5, 2);
    expect(campIncome(w, 0).oil).toBeCloseTo(27.5, 5);
  });

  it('a sabotaged camp pays nothing but keeps its bonus', () => {
    const w = world(2);
    camp(w, 'spice', 30).disabledUntil = 1e9;
    expect(aMinute(w).food).toBeCloseTo(0, 5);
    expect(hasGood(w.players[0]!, 'spice')).toBe(true);
  });

  it('pays for each camp, but gives a bonus once', () => {
    const w = world(2);
    camp(w, 'spice', 30);
    camp(w, 'spice', 40);
    expect(aMinute(w).food).toBeCloseTo(80, 2);
    expect(goodFactor(w.players[0]!, 'food')).toBe(1.1);
  });

  it('an unfinished or another player’s camp gives no bonus', () => {
    const w = world(2);
    camp(w, 'tin', 30, 1);
    updateGoods(w);
    expect(hasGood(w.players[0]!, 'tin')).toBe(false);
    expect(hasGood(w.players[1]!, 'tin')).toBe(true);
  });
});

describe('good bonuses', () => {
  const held = (good: RareGood, age = 6) => {
    const w = world(age);
    camp(w, good, 30);
    updateGoods(w);
    return { w, p: w.players[0]! };
  };
  const bare = (age = 6) => {
    const w = world(age);
    return { w, p: w.players[0]! };
  };

  it('Ironwood: buildings cost 10% less timber', () => {
    expect(buildCost(held('ironwood').w, held('ironwood').p, 'library').timber).toBeCloseTo(buildCost(bare().w, bare().p, 'library').timber! * 0.9, 6);
  });

  it('Papyrus: research 10% cheaper', () => {
    const base = researchCost(bare().p, 'commerce')!;
    const cut = researchCost(held('papyrus').p, 'commerce')!;
    expect(Object.keys(base).length).toBeGreaterThan(0);
    for (const r of Object.keys(base) as ResourceKind[]) expect(cut[r]).toBeCloseTo(base[r]! * 0.9, 6);
  });

  it('Jade and Rare Earths: new ages cheaper, together ×0.765', () => {
    const base = ageAdvanceCost(bare(2).w, bare(2).p)!;
    const j = held('jade', 2);
    expect(ageAdvanceCost(j.w, j.p)!.food).toBeCloseTo(base.food! * 0.9, 6);
    const r = held('rareEarths', 2);
    expect(ageAdvanceCost(r.w, r.p)!.food).toBeCloseTo(base.food! * 0.85, 6);
    camp(j.w, 'rareEarths', 40);
    updateGoods(j.w);
    expect(ageAdvanceCost(j.w, j.p)!.food).toBeCloseTo(base.food! * 0.765, 6);
  });

  it('Wild Horses: cavalry 15% cheaper; Lithium: aircraft 10% cheaper', () => {
    expect(unitCost(held('horses').p, 'cavalry').food).toBeCloseTo(UNIT_DEFS.cavalry.cost.food! * 0.85, 6);
    expect(unitCost(held('horses').p, 'heavy')).toEqual(UNIT_DEFS.heavy.cost);
    for (const k of ['fighter', 'bomber', 'helicopter'] as const) expect(unitCost(held('lithium').p, k).metal).toBeCloseTo(UNIT_DEFS[k].cost.metal! * 0.9, 6);
  });

  it('Gold: commerce limit +10%, knowledge unchanged', () => {
    expect(capFor(held('gold').p, 'food')).toBeCloseTo(capFor(bare().p, 'food') * 1.1, 6);
    expect(capFor(held('gold').p, 'knowledge')).toBe(capFor(bare().p, 'knowledge'));
  });

  it('Gold: the raised limit is a whole number, for the top bar', () => {
    for (let age = 1; age <= 7; age++) {
      const { p } = held('gold', age);
      for (let level = 0; level <= 5; level++) {
        p.research.commerce = level;
        expect(Number.isInteger(capFor(p, 'food'))).toBe(true);
      }
    }
  });

  it('Spice and Tin: +10% food and metal gathered', () => {
    expect(goodFactor(held('spice').p, 'food')).toBe(1.1);
    expect(goodFactor(held('tin').p, 'metal')).toBe(1.1);
    expect(goodFactor(held('tin').p, 'food')).toBe(1);
    // and it reaches the gathered rate
    const w = world(2);
    const farm = placeBuilding(w, 0, 'farm', 20, 20, true);
    farm.farm = 'crops';
    for (let k = 0; k < 2; k++) {
      const u = spawnUnit(w, 0, 'citizen', 20.5 + k * 0.4, 22.4);
      u.order = { type: 'gather', site: farm.id };
      u.working = true;
    }
    updateEconomy(w);
    const plain = w.players[0]!.rates.food.raw;
    camp(w, 'spice', 30);
    updateEconomy(w);
    expect(w.players[0]!.rates.food.raw).toBeCloseTo(plain * 1.1, 6);
  });

  it('Saltpetre: siege deals 10% more damage', () => {
    const lost = (good: RareGood | null) => {
      const w = world(3);
      if (good) camp(w, good, 30);
      updateGoods(w);
      const target = placeBuilding(w, 1, 'library', 60, 40, true);
      const gun = spawnUnit(w, 0, 'siege', 58, 43, 3);
      const full = target.hp;
      for (let i = 0; i < 400 && target.hp === full; i++) tick(w, i === 0 ? [{ player: 0, cmd: { kind: 'attack', units: [gun.id], target: target.id } }] : []);
      return full - target.hp;
    };
    const plain = lost(null);
    expect(plain).toBeGreaterThan(0);
    expect(lost('saltpetre')).toBeCloseTo(plain * 1.1, 4);
    expect(lost('spice')).toBeCloseTo(plain, 6);
  });
});

describe('paying and refunds', () => {
  it('cancelling refunds what was paid, even after the good is lost', () => {
    const w = world(2);
    const c = camp(w, 'horses', 30);
    updateGoods(w);
    const stable = placeBuilding(w, 0, 'stable', 20, 20, true);
    const p = w.players[0]!;
    p.stored = { food: 1000, timber: 1000, metal: 1000, knowledge: 0, oil: 0 };
    const before = { ...p.stored };
    applyCommand(w, 0, { kind: 'train', building: stable.id, unit: 'cavalry' });
    expect(p.stored.food).toBeCloseTo(before.food - UNIT_DEFS.cavalry.cost.food! * 0.85, 6);
    removeEntity(w, c.id);
    updateGoods(w);
    applyCommand(w, 0, { kind: 'cancelTrain', building: stable.id });
    expect(p.stored).toEqual(before);
  });

  it('an old save loads with no goods held, and list prices', () => {
    const w = world(2);
    const s = new Session({ seed: 1, players: [] }, w);
    const old = JSON.parse(saveGame(s)) as { world: { players: Record<string, unknown>[] } };
    for (const p of old.world.players) delete p.goods;
    const p = loadGame(JSON.stringify(old)).world.players[0]!;
    expect(typeof p.goods).toBe('number');
    expect(unitCost(p, 'cavalry')).toEqual(UNIT_DEFS.cavalry.cost);
  });
});
