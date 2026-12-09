import { describe, expect, it } from 'vitest';
import { checkPlacement } from '../src/sim/buildings/placement';
import { TICK_RATE } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { buildingCenter, getBuilding, placeBuilding, type Building, type Unit, type World } from '../src/sim/world';
import { spySetup } from './helpers';

/** A spy mission against the player: the AI (player 1) is the spy, the passive player 0 holds the province. */
const enemySpies = () => spySetup({ attacker: 1, sides: [{ age: 2, army: { light: 6, ranged: 4 } }, { age: 2, army: {} }] });

const units = (w: World, owner: number) => [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === owner && e.hp > 0);
const spies = (w: World) => units(w, 1).filter((u) => u.kind === 'spy');
const soldiers = (w: World, owner = 0) => units(w, owner).filter((u) => u.kind === 'light' || u.kind === 'ranged');
const busy = (u: Unit) => u.order.type === 'sabotage' || u.order.type === 'bribe';
const until = (s: Session, done: () => boolean, seconds: number) => {
  for (let i = 0; i < seconds * TICK_RATE && !done(); i++) s.step();
  return done();
};

describe('the battle AI plays the spy side', () => {
  it("the AI's spies set out at once", () => {
    const s = new Session(enemySpies());
    expect(until(s, () => spies(s.world).some(busy) || s.world.battle!.spy!.charges.length > 0, 30)).toBe(true);
  });

  it('it bombs a building that trains soldiers before the city', () => {
    const s = new Session(enemySpies());
    const w = s.world;
    const city = getBuilding(w, w.battle!.city)!;
    const c = buildingCenter(city);
    let barracks: Building | null = null;
    for (let r = 5; r < 16 && !barracks; r++)
      for (const [dx, dy] of [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ] as const) {
        const tx = Math.floor(c.x + dx);
        const ty = Math.floor(c.y + dy);
        if (!checkPlacement(w, 0, 'barracks', tx, ty).ok) continue;
        barracks = placeBuilding(w, 0, 'barracks', tx, ty, true);
        break;
      }
    expect(barracks).not.toBeNull();
    expect(until(s, () => w.battle!.spy!.charges.length > 0, 90)).toBe(true);
    expect(w.battle!.spy!.charges[0]!.building).toBe(barracks!.id);
  });

  it('it turns a soldier standing apart', () => {
    const s = new Session(enemySpies());
    const w = s.world;
    const camp = buildingCenter(getBuilding(w, w.battle!.camp)!);
    const city = buildingCenter(getBuilding(w, w.battle!.city)!);
    const lone = soldiers(w)[0]!;
    const len = Math.hypot(camp.x - city.x, camp.y - city.y);
    lone.x = city.x + ((camp.x - city.x) / len) * 20;
    lone.y = city.y + ((camp.y - city.y) / len) * 20;
    expect(until(s, () => lone.owner === 1, 60)).toBe(true);
  });

  it('a spy that is seen slips away', () => {
    const s = new Session(enemySpies());
    const w = s.world;
    s.run(TICK_RATE); // the first decision: spies set out
    const spy = spies(w)[0]!;
    const guard = soldiers(w)[0]!;
    guard.x = spy.x + 3;
    guard.y = spy.y;
    guard.order = { type: 'idle' } as Unit['order'];
    const before = Math.hypot(spy.x - guard.x, spy.y - guard.y);
    s.run(3 * TICK_RATE);
    expect(spy.hp <= 0 || Math.hypot(spy.x - guard.x, spy.y - guard.y) > before).toBe(true);
  });

  it('a careless defender keeps its defences for 8 minutes, then loses the city within 20:00', () => {
    const s = new Session(enemySpies());
    const w = s.world;
    let reduced = -1;
    for (let i = 0; i < 1200 * TICK_RATE && w.victory.winner < 0; i++) {
      s.step();
      if (reduced < 0 && getBuilding(w, w.battle!.city)?.reduced) reduced = i / TICK_RATE;
    }
    expect(reduced).toBeGreaterThanOrEqual(480);
    expect(w.victory).toMatchObject({ winner: 1, reason: 'taken' });
  });
});
