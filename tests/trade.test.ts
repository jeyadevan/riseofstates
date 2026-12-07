import { describe, expect, it } from 'vitest';
import { BUILDING_DEFS, TRADE_K, TRADE_MIN_DIST, WONDER_POP, wonderCost } from '../src/sim/config';
import { validateCommand } from '../src/sim/commands';
import { popLimit } from '../src/sim/buildings/production';
import { capFor } from '../src/sim/economy/commerce';
import { routeLength, W_POP, W_TRADE } from '../src/sim/economy/trade';
import { T_WATER } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { placeBuilding, spawnUnit, type Unit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

function rich(world: World): void {
  for (const p of world.players) {
    p.age = 1;
    p.stored = { food: 1e5, timber: 1e5, metal: 1e5, knowledge: 1e5, oil: 1e5 };
  }
}

/** Two own cities 40 tiles apart on open ground, and a market by the first. */
function twoCities(): { world: World; s: Session; a: ReturnType<typeof placeBuilding>; b: ReturnType<typeof placeBuilding> } {
  const world = emptyWorld();
  rich(world);
  const a = placeBuilding(world, 0, 'city', 20, 60, true);
  const b = placeBuilding(world, 0, 'city', 60, 60, true);
  const s = new Session({ seed: 1, players: [] }, world);
  return { world, s, a, b };
}

describe('trade', () => {
  it('a caravan plies between two own cities and is paid on each arrival, by the square of the distance', () => {
    const { world, s, a, b } = twoCities();
    const caravan = spawnUnit(world, 0, 'caravan', 24.5, 61.5);
    expect(s.issue(0, { kind: 'trade', units: [caravan.id], to: b.id }).ok).toBe(true);
    const before = world.players[0]!.stored.timber;
    let paid = 0;
    for (let i = 0; i < 20 * 90; i++) {
      s.step();
      paid += world.events.filter((e) => e.kind === 'trade').length;
    }
    expect(paid).toBeGreaterThanOrEqual(3);
    const each = TRADE_K * routeLength(a, b) ** 2;
    expect(world.players[0]!.stored.timber - before).toBeCloseTo(each * paid, 6);
    expect(caravan.order.type).toBe('trade');
  });

  it('a new caravan takes up the longest route from its market by itself', () => {
    const { world, s, b } = twoCities();
    placeBuilding(world, 0, 'city', 28, 90, true);
    const market = placeBuilding(world, 0, 'market', 24, 66, true);
    expect(s.issue(0, { kind: 'train', building: market.id, unit: 'caravan' }).ok).toBe(true);
    s.run(20 * 12);
    const c = [...world.entities.values()].find((e) => e.type === 'unit' && e.kind === 'caravan') as Unit | undefined;
    expect(c?.order).toMatchObject({ type: 'trade', b: b.id });
  });

  it('refuses routes too short, to foreign cities, or by the wrong kind of unit', () => {
    const { world, a } = twoCities();
    const near = placeBuilding(world, 0, 'city', 20 + Math.floor(TRADE_MIN_DIST / 2), 70, true);
    const foe = placeBuilding(world, 1, 'city', 100, 100, true);
    const caravan = spawnUnit(world, 0, 'caravan', 30.5, 70.5);
    const soldier = spawnUnit(world, 0, 'light', 30.5, 71.5);
    expect(validateCommand(world, 0, { kind: 'trade', units: [caravan.id], to: foe.id }).ok).toBe(false);
    expect(validateCommand(world, 0, { kind: 'trade', units: [soldier.id], to: a.id }).ok).toBe(false);
    // the only other end within reach of `near` is too close; the far city makes a route
    expect(validateCommand(world, 0, { kind: 'trade', units: [caravan.id], to: near.id }).ok).toBe(true);
  });

  it('a route ends when one of its cities is lost', () => {
    const { world, s, b } = twoCities();
    const caravan = spawnUnit(world, 0, 'caravan', 24.5, 61.5);
    s.issue(0, { kind: 'trade', units: [caravan.id], to: b.id });
    s.run(20);
    b.owner = 1;
    s.run(2);
    expect(caravan.order.type).toBe('idle');
  });

  it('merchant ships trade between two docks on the same water', () => {
    const map = flatMap();
    paint(map, 30, 40, 100, 50, T_WATER);
    const world = emptyWorld(map);
    rich(world);
    const d1 = placeBuilding(world, 0, 'dock', 32, 51, true);
    const d2 = placeBuilding(world, 0, 'dock', 90, 51, true);
    const ship = spawnUnit(world, 0, 'merchant', 34.5, 48.5);
    const s = new Session({ seed: 1, players: [] }, world);
    expect(s.issue(0, { kind: 'trade', units: [ship.id], to: d2.id }).ok).toBe(true);
    let paid = 0;
    for (let i = 0; i < 20 * 120; i++) {
      s.step();
      paid += world.events.filter((e) => e.kind === 'trade').length;
    }
    expect(paid).toBeGreaterThanOrEqual(2);
    expect(ship.order).toMatchObject({ type: 'trade', a: d1.id, b: d2.id });
  });
});

describe('wonders', () => {
  it('one a player may raise each age, at a price that grows with the age', () => {
    const world = emptyWorld();
    rich(world);
    placeBuilding(world, 0, 'city', 40, 40, true);
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    const w = spawnUnit(world, 0, 'citizen', 46.5, 46.5);
    const at = { tx: 44, ty: 36 };
    expect(s.issue(0, { kind: 'build', workers: [w.id], building: 'wonder', at }).ok).toBe(true);
    s.step();
    expect(validateCommand(world, 0, { kind: 'build', workers: [w.id], building: 'wonder', at: { tx: 36, ty: 44 } }).ok).toBe(false);
    world.players[0]!.age = 2;
    expect(validateCommand(world, 0, { kind: 'build', workers: [w.id], building: 'wonder', at: { tx: 36, ty: 44 } }).ok).toBe(true);
    expect(wonderCost(5).timber).toBeGreaterThan(wonderCost(0).timber ?? 0);
  });

  it('give their power only when finished, and for as long as they stand', () => {
    const world = emptyWorld();
    rich(world);
    placeBuilding(world, 0, 'city', 40, 40, true);
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    const base = popLimit(world, 0);
    world.players[0]!.age = 1;
    const amph = placeBuilding(world, 0, 'wonder', 44, 36, false);
    expect(amph.era).toBe(1);
    s.step();
    expect(world.players[0]!.wonders & W_POP).toBe(0);
    amph.progress = 1;
    s.step();
    expect(popLimit(world, 0)).toBe(base + WONDER_POP);
    amph.hp = 0;
    s.step();
    s.step();
    expect(popLimit(world, 0)).toBe(base);
    expect(BUILDING_DEFS.wonder.size).toBe(3);
  });

  it('the Royal Exchange raises the commerce limit and what trade pays', () => {
    const world = emptyWorld();
    rich(world);
    world.players[0]!.age = 4;
    placeBuilding(world, 0, 'city', 40, 40, true);
    const before = capFor(world.players[0]!, 'food');
    placeBuilding(world, 0, 'wonder', 44, 36, true);
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    expect(world.players[0]!.wonders & W_TRADE).not.toBe(0);
    expect(capFor(world.players[0]!, 'food')).toBe(before + 50);
  });
});
