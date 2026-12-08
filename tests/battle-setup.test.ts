import { describe, expect, it } from 'vitest';
import { battleStock } from '../src/sim/battle';
import { popLimit } from '../src/sim/buildings/production';
import { POP_BASE, POP_PER_MILITARY, TRACKS, UNIT_DEFS } from '../src/sim/config';
import { T_WATER } from '../src/sim/map/tiles';
import { hashWorld, loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { buildingCenter, createWorld, type Building, type Unit, type World } from '../src/sim/world';
import { battleSetup } from './helpers';

describe('normal matches', () => {
  it('a normal match plays exactly as before', () => {
    const s = new Session({ seed: 7, players: [{ name: 'A', nation: 'traders', ai: 'normal' }, { name: 'B', nation: 'legion', ai: 'hard' }] });
    s.run(6000);
    expect(hashWorld(s.world)).toBe('e4bd53c1');
  });
});

const buildings = (w: World, owner: number, kind?: string) =>
  [...w.entities.values()].filter((e): e is Building => e.type === 'building' && e.owner === owner && (!kind || e.kind === kind));
const units = (w: World, owner: number) => [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === owner);
const military = (w: World, owner: number) => {
  const out: Record<string, number> = {};
  for (const u of units(w, owner)) if (UNIT_DEFS[u.kind].military) out[u.kind] = (out[u.kind] ?? 0) + 1;
  return out;
};
const near = (b: Building, tx: number, ty: number, r: number) => {
  const c = buildingCenter(b);
  return Math.hypot(c.x - tx, c.y - ty) <= r;
};

describe('battle set-up', () => {
  it("each side stands at its own start: the defender's city and economy, the attacker's camp, both armies", () => {
    const w = createWorld(battleSetup());
    const [s0, s1] = w.starts as [{ tx: number; ty: number }, { tx: number; ty: number }];
    const city1 = buildings(w, 1, 'city');
    expect(city1).toHaveLength(1);
    expect(city1[0]!.progress).toBe(1);
    expect(near(city1[0]!, s1.tx, s1.ty, 3)).toBe(true);
    expect(buildings(w, 1, 'farm').length).toBeGreaterThanOrEqual(2);
    expect(buildings(w, 1, 'woodcutter')).toHaveLength(1);
    expect(buildings(w, 1, 'mine')).toHaveLength(1);
    expect(units(w, 1).filter((u) => u.kind === 'citizen')).toHaveLength(4);
    const city0 = buildings(w, 0, 'city');
    expect(city0).toHaveLength(1);
    expect(near(city0[0]!, s0.tx, s0.ty, 3)).toBe(true);
    expect(units(w, 0).filter((u) => u.kind === 'citizen')).toHaveLength(3);
    expect(military(w, 0)).toEqual({ light: 10, ranged: 5 });
    expect(military(w, 1)).toEqual({ heavy: 6, ranged: 4 });
    expect([...w.entities.values()].some((e) => e.type === 'unit' && e.kind === 'scout')).toBe(false);
    expect(w.battle).toMatchObject({ attacker: 0, defender: 1, place: 'Ostrava', limit: 2400, retreated: -1 });
    expect(w.battle!.veterans).toHaveLength(25);
  });

  it("ages and research start at each side's age; units at that tier; stockpiles from battleStock", () => {
    const w = createWorld(battleSetup({ sides: [{ age: 2, army: { light: 4 } }, { age: 5, army: { light: 4 } }] }));
    for (const [i, age] of [[0, 2], [1, 5]] as const) {
      const p = w.players[i]!;
      expect(p.age).toBe(age);
      for (const t of TRACKS) expect(p.research[t]).toBe(age);
      for (const u of units(w, i)) if (UNIT_DEFS[u.kind].military) expect(u.tier).toBe(age);
      expect(p.stored).toEqual(battleStock(age));
    }
    expect(battleStock(0).metal).toBe(0);
    expect(battleStock(4).oil).toBe(0);
    expect(battleStock(5).oil).toBeGreaterThan(0);
  });

  it('a capital is a Large city with more economy; forts stand between the city and the attacker', () => {
    const w = createWorld(battleSetup({ level: 3, forts: 3 }));
    const city = buildings(w, 1, 'city')[0]!;
    expect(city.tier).toBe(1);
    expect(buildings(w, 1, 'library')).toHaveLength(1);
    expect(units(w, 1).filter((u) => u.kind === 'citizen')).toHaveLength(8);
    const forts = buildings(w, 1, 'fort').filter((f) => f.progress >= 1);
    expect(forts).toHaveLength(3);
    const s0 = w.starts[0]!;
    const cc = buildingCenter(city);
    const toAttacker = (x: number, y: number) => Math.hypot(x - s0.tx, y - s0.ty);
    for (const f of forts) {
      const c = buildingCenter(f);
      expect(toAttacker(c.x, c.y)).toBeLessThan(toAttacker(cc.x, cc.y));
    }
  });

  it("the province's rare good: one site near the defender's city, with the defender's trading camp on it", () => {
    const w = createWorld(battleSetup({ good: 'horses' }));
    expect(w.sites).toHaveLength(1);
    expect(w.sites[0]!.good).toBe('horses');
    const camp = buildings(w, 1, 'tradingCamp')[0]!;
    expect(camp).toMatchObject({ good: 'horses', progress: 1, tx: w.sites[0]!.tx, ty: w.sites[0]!.ty });
    expect(createWorld(battleSetup()).sites).toEqual([]);
  });

  it('inland ground has no water; coastal ground has the sea', () => {
    expect(createWorld(battleSetup({ ground: 'inland' })).map.terrain.includes(T_WATER)).toBe(false);
    expect(createWorld(battleSetup({ ground: 'coastal' })).map.terrain.includes(T_WATER)).toBe(true);
  });

  it('a 60-unit army fits: every unit placed, and the normal limit is still free for levies', () => {
    const w = createWorld(battleSetup({ sides: [{ age: 0, army: { light: 60 } }, { age: 0, army: { light: 4 } }] }));
    expect(military(w, 0)).toEqual({ light: 60 });
    expect(w.battle!.extraPop[0]).toBe(63);
    expect(popLimit(w, 0)).toBe(POP_BASE + POP_PER_MILITARY * 0 + 63);
  });

  it('a side may bring generals and supply wagons, in any age; wagons are no veterans; supplied stock is half again', () => {
    const w = createWorld(battleSetup({ sides: [{ age: 0, army: { light: 4 }, generals: 1, wagons: 3, supplied: true }, { age: 0, army: { light: 4 } }] }));
    const mine = units(w, 0);
    expect(mine.filter((u) => u.kind === 'general')).toHaveLength(1);
    expect(mine.filter((u) => u.kind === 'supply')).toHaveLength(3);
    expect(
      w
        .battle!.veterans.filter((v) => v.owner === 0)
        .map((v) => v.kind)
        .sort(),
    ).toEqual(['general', 'light', 'light', 'light', 'light']);
    const stock = battleStock(0);
    expect(w.players[0]!.stored.food).toBe(Math.floor(stock.food * 1.5));
    expect(w.players[1]!.stored.food).toBe(stock.food);
    expect(w.battle!.extraPop[0]).toBeGreaterThanOrEqual(8);
  });

  it('a battle world saves and loads with its battle state', () => {
    const s = new Session(battleSetup());
    s.run(100);
    const back = loadGame(saveGame(s));
    expect(back.world.battle).toEqual(s.world.battle);
    s.run(200);
    back.run(200);
    expect(hashWorld(back.world)).toBe(hashWorld(s.world));
    const old = JSON.parse(saveGame(new Session({ seed: 3, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'legion' }] }))) as { world: { battle?: unknown } };
    delete old.world.battle;
    expect(loadGame(JSON.stringify(old)).world.battle).toBeNull();
  });
});
