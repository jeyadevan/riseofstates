import { describe, expect, it } from 'vitest';
import { BATTLE_GUARD, BATTLE_REACT } from '../src/sim/ai/brain';
import { SUPPLY_RADIUS, UNIT_DEFS } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { buildingCenter, getBuilding, nearestPassableTile, spawnUnit, type Unit, type World } from '../src/sim/world';
import { battleSetup } from './helpers';

const soldiers = (w: World, owner: number) =>
  [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === owner && UNIT_DEFS[e.kind].military);

describe('the battle AI plays for the goal', () => {
  it('an attacking AI gathers its army and drives at the city, and takes an undefended one', () => {
    const s = new Session(
      battleSetup({
        attacker: 1,
        goal: 'defence',
        limit: 1800,
        sides: [
          { age: 2, army: {} },
          { age: 2, army: { light: 10, ranged: 5 } },
        ],
      }),
    );
    const w = s.world;
    const c = buildingCenter(getBuilding(w, w.battle!.city)!);
    const vets = () => w.battle!.veterans.map((v) => w.entities.get(v.id)).filter((u): u is Unit => !!u && u.type === 'unit');
    const mean = () => {
      const us = vets();
      return us.reduce((sum, u) => sum + Math.hypot(u.x - c.x, u.y - c.y), 0) / us.length;
    };
    const start = mean();
    s.run(3000);
    expect(mean()).toBeLessThan(start / 2);
    for (let i = 0; i < 11400 && w.victory.winner < 0; i++) s.step();
    expect(w.victory).toMatchObject({ winner: 1, reason: 'taken' });
  });

  it('an attacking AI keeps its supply wagons with its army', () => {
    const s = new Session(
      battleSetup({
        attacker: 1,
        goal: 'defence',
        limit: 1800,
        sides: [
          { age: 2, army: { heavy: 6 } },
          { age: 2, army: { heavy: 14 } },
        ],
      }),
    );
    const w = s.world;
    s.run(100); // the army has set off
    const camp = getBuilding(w, w.battle!.camp)!;
    const wagon = spawnUnit(w, 1, 'supply', camp.tx + 1.5, camp.ty + camp.size + 1.5);
    s.run(1700);
    const army = w.battle!.veterans.map((v) => w.entities.get(v.id)).filter((u): u is Unit => !!u && u.type === 'unit' && u.owner === 1);
    expect(army.length).toBeGreaterThan(0);
    const cx = army.reduce((t, u) => t + u.x, 0) / army.length;
    const cy = army.reduce((t, u) => t + u.y, 0) / army.length;
    expect(Math.hypot(wagon.x - cx, wagon.y - cy)).toBeLessThanOrEqual(SUPPLY_RADIUS);
  });

  it('a defending AI keeps its army by its city and fights what comes close', () => {
    const s = new Session(
      battleSetup({
        sides: [
          { age: 2, army: { light: 10 } },
          { age: 2, army: { heavy: 6, ranged: 4 } },
        ],
      }),
    );
    const w = s.world;
    const c = buildingCenter(getBuilding(w, w.battle!.city)!);
    // the defenders start out of place, 20 tiles from their city towards the middle of the map
    const mx = w.map.width / 2;
    const my = w.map.height / 2;
    const len = Math.hypot(mx - c.x, my - c.y);
    const taken = new Set<number>();
    for (const u of soldiers(w, 1)) {
      // each on its own walkable tile near the spot
      let i = -1;
      for (let r = 0; i < 0 || taken.has(i); r++) {
        const tx = Math.floor(c.x + ((mx - c.x) / len) * 20) + (r % 5) - 2;
        const ty = Math.floor(c.y + ((my - c.y) / len) * 20) + Math.floor(r / 5) - 2;
        i = nearestPassableTile(w, tx, ty, 6);
      }
      taken.add(i);
      u.x = u.px = u.homeX = (i % w.map.width) + 0.5;
      u.y = u.py = u.homeY = Math.floor(i / w.map.width) + 0.5;
    }
    s.run(2400);
    for (const u of soldiers(w, 1)) expect(Math.hypot(u.x - c.x, u.y - c.y)).toBeLessThanOrEqual(BATTLE_GUARD + 2);
    const attackers = soldiers(w, 0);
    const ax = c.x + ((mx - c.x) / len) * 10;
    const ay = c.y + ((my - c.y) / len) * 10;
    expect(s.issue(0, { kind: 'move', units: attackers.map((u) => u.id), to: { x: ax, y: ay } }).ok).toBe(true);
    // the attackers walk up (about a hundred tiles); then the defenders have 30 s to take them on
    const close = () => soldiers(w, 0).some((u) => Math.hypot(u.x - c.x, u.y - c.y) <= BATTLE_REACT);
    for (let i = 0; i < 6000 && !close(); i++) s.step();
    expect(close()).toBe(true);
    let engaged = 0;
    for (let i = 0; i < 600 && engaged < soldiers(w, 1).length / 2; i++) {
      s.step();
      engaged = soldiers(w, 1).filter((u) => u.order.type === 'attackMove' || u.order.type === 'attack' || u.target !== 0).length;
    }
    expect(engaged).toBeGreaterThanOrEqual(soldiers(w, 1).length / 2);
  });
});
