import { describe, expect, it } from 'vitest';
import { COMMERCE_BASE, WORKER_RATE } from '../src/sim/config';
import { commerceCap, effectiveRate, knowledgeCap } from '../src/sim/economy/commerce';
import { T_FOREST } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { placeBuilding, spawnUnit, type Building, type World } from '../src/sim/world';
import { farmYield } from '../src/sim/economy/farms';
import { emptyWorld, flatMap, paint } from './helpers';

describe('effectiveRate (the commerce limit)', () => {
  it('passes the raw rate through under the cap', () => {
    expect(effectiveRate(60, 100)).toBe(60);
  });
  it('equals the cap exactly at the cap', () => {
    expect(effectiveRate(100, 100)).toBe(100);
  });
  it('clamps to the cap over the cap — overflow is discarded', () => {
    expect(effectiveRate(250, 100)).toBe(100);
    expect(effectiveRate(1e9, 300)).toBe(300);
  });
  it('is zero with no workers', () => {
    expect(effectiveRate(0, 100)).toBe(0);
  });
  it('commerce cap: 100 base, +100 per Commerce level, max 900', () => {
    expect([0, 1, 2, 3, 4, 5, 8, 12].map(commerceCap)).toEqual([100, 200, 300, 400, 500, 600, 900, 900]);
  });
  it('knowledge has its own cap, independent of Commerce', () => {
    expect(knowledgeCap(0)).toBeGreaterThan(0);
    expect(knowledgeCap(2)).toBeGreaterThan(knowledgeCap(0));
  });
});

/** A world where player 0 owns a city and some completed farms with workers already on them. */
function farmWorld(farms: number, workersPerFarm: number): { s: Session; world: World } {
  const world = emptyWorld(flatMap(), ['builders', 'legion']); // non-Traders: no nation bonus
  placeBuilding(world, 0, 'city', 20, 20, true);
  const s = new Session({ seed: 1, players: [] }, world);
  s.step(); // borders
  for (let f = 0; f < farms; f++) {
    const b = placeBuilding(world, 0, 'farm', 26 + f * 3, 22, true);
    b.farm = 'crops'; // the commerce sums below are in crop-field rates
    for (let k = 0; k < workersPerFarm; k++) {
      const u = spawnUnit(world, 0, 'citizen', b.tx + 2.6, b.ty + 0.4 + k * 0.4);
      u.order = { type: 'gather', site: b.id };
    }
  }
  return { s, world };
}

function foodPerMinute(farms: number, workersPerFarm: number): { income: number; raw: number; cap: number } {
  const { s, world } = farmWorld(farms, workersPerFarm);
  s.run(60); // let workers reach their posts
  const p = world.players[0]!; // player 0 exists in a two-player world
  const before = p.stored.food;
  s.run(20 * 60); // one minute
  return { income: p.stored.food - before, raw: p.rates.food.raw, cap: p.rates.food.cap };
}

describe('gathering under the commerce limit', () => {
  it('income below the cap scales with workers', () => {
    const two = foodPerMinute(1, 2);
    expect(two.raw).toBe(2 * WORKER_RATE.food);
    expect(two.income).toBeCloseTo(2 * WORKER_RATE.food, 6);
  });

  it('adding workers beyond the cap provably does not raise income', () => {
    const atCap = foodPerMinute(1, 4); // 4 × 25 = 100 = cap
    const over = foodPerMinute(2, 4); // 8 × 25 = 200 raw
    const wayOver = foodPerMinute(4, 4); // 16 × 25 = 400 raw
    expect(atCap.raw).toBe(COMMERCE_BASE);
    expect(over.raw).toBe(2 * COMMERCE_BASE);
    expect(wayOver.raw).toBe(4 * COMMERCE_BASE);
    expect(atCap.income).toBeCloseTo(COMMERCE_BASE, 6);
    expect(over.income).toBeCloseTo(atCap.income, 9);
    expect(wayOver.income).toBeCloseTo(atCap.income, 9);
  });

  it('raising Commerce raises the cap and therefore the income', () => {
    const { s, world } = farmWorld(2, 4);
    world.players[0]!.research.commerce = 1; // player 0 exists
    s.run(60);
    const p = world.players[0]!; // player 0 exists
    const before = p.stored.food;
    s.run(1200);
    expect(p.rates.food.cap).toBe(200);
    expect(p.stored.food - before).toBeCloseTo(200, 6);
  });

  it('metal and knowledge produce nothing before the Classical Age', () => {
    const map = flatMap();
    paint(map, 30, 18, 34, 19, T_FOREST);
    const world = emptyWorld(map, ['builders', 'legion']);
    placeBuilding(world, 0, 'city', 20, 20, true);
    const s = new Session({ seed: 1, players: [] }, world);
    const lib = placeBuilding(world, 0, 'library', 26, 22, true);
    for (let k = 0; k < 3; k++) spawnUnit(world, 0, 'citizen', 28.6, 22.5 + k * 0.5).order = { type: 'gather', site: lib.id };
    s.run(200);
    expect(world.players[0]!.stored.knowledge).toBe(0); // player 0 exists
    world.players[0]!.age = 1; // player 0 exists
    s.run(200);
    expect(world.players[0]!.stored.knowledge).toBeGreaterThan(0); // player 0 exists
  });
});

describe('citizens build and gather', () => {
  it('a citizen builds a farm, then works it', () => {
    const world = emptyWorld(flatMap(), ['builders', 'legion']);
    placeBuilding(world, 0, 'city', 20, 20, true);
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    const c = spawnUnit(world, 0, 'citizen', 22.5, 24.5);
    const timberBefore = world.players[0]!.stored.timber; // player 0 exists
    const v = s.issue(0, { kind: 'build', workers: [c.id], building: 'farm', at: { tx: 27, ty: 25 } });
    expect(v).toEqual({ ok: true });
    s.run(20 * 20);
    expect(world.players[0]!.stored.timber).toBe(timberBefore - 40); // player 0 exists
    const farm = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'farm');
    expect(farm?.type === 'building' && farm.progress).toBe(1);
    expect(c.order.type).toBe('gather');
    expect(c.working).toBe(true);
    // one worker, at whatever its farm's kind yields
    expect(world.players[0]!.rates.food.raw).toBeCloseTo(WORKER_RATE.food * farmYield(farm as Building), 9); // player 0 exists
  });

  it('a city trains a citizen for food', () => {
    const world = emptyWorld(flatMap(), ['builders', 'legion']);
    const city = placeBuilding(world, 0, 'city', 20, 20, true);
    const s = new Session({ seed: 1, players: [] }, world);
    expect(s.issue(0, { kind: 'train', building: city.id, unit: 'citizen' }).ok).toBe(true);
    s.run(20 * 7);
    const citizens = [...world.entities.values()].filter((e) => e.type === 'unit' && e.kind === 'citizen');
    expect(citizens).toHaveLength(1);
    expect(world.players[0]!.stored.food).toBe(250); // player 0 exists; 300 start − 50
  });
});
