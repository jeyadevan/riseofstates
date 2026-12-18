import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { devBattle } from '../src/game/scenarios';
import { hudBattle, hudVictory } from '../src/game/snapshot';
import { aiState } from '../src/sim/ai/brain';
import { DT, TICK_RATE } from '../src/sim/config';
import { hashWorld, loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { buildingCenter, createWorld, landRegionAt, removeEntity, type Building, type Unit, type World } from '../src/sim/world';
import { GameOver } from '../src/ui/VictoryUi';
import { battleResult, battleSetup } from '../src/campaign/fought';
import { warned } from './campaignThreat';
import { rescueSetup } from './helpers';

const buildings = (w: World, owner: number, kind?: string) =>
  [...w.entities.values()].filter((e): e is Building => e.type === 'building' && e.owner === owner && (!kind || e.kind === kind));
const units = (w: World, owner: number) => [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === owner);

describe('the rescue set-up', () => {
  it('a rescue: your city at your start, the convoy and escort about 80 tiles away, two ambush groups between', () => {
    const w = createWorld(rescueSetup());
    const city = buildings(w, 0, 'city');
    expect(city).toHaveLength(1);
    expect(buildings(w, 1)).toHaveLength(0);
    expect(buildings(w, 0)).toHaveLength(1); // no economy, no forts
    expect(units(w, 0).filter((u) => u.kind === 'citizen')).toHaveLength(0);
    const cc = buildingCenter(city[0]!);
    const wagons = units(w, 0).filter((u) => u.kind === 'supply');
    expect(wagons).toHaveLength(6);
    for (const u of wagons) expect(Math.hypot(u.x - cc.x, u.y - cc.y)).toBeGreaterThan(70);
    const ambush = units(w, 1);
    expect(ambush).toHaveLength(8);
    for (const u of ambush) {
      const d = Math.hypot(u.x - cc.x, u.y - cc.y);
      expect(d).toBeGreaterThan(20);
      expect(d).toBeLessThan(60);
    }
    expect(w.battle!.rescue).toMatchObject({ cargo: 'supplies', need: 4, wagons: 6, arrived: [] });
    expect(w.battle!.rescue!.convoy.map((v) => v.kind)).toEqual(Array(6).fill('supply'));
    expect(w.battle!.camp).toBe(-1);
  });

  it('a troop convoy: the general and the ally soldiers are the convoy, the escort are veterans', () => {
    const w = createWorld(rescueSetup({ rescue: { cargo: 'troops', wagons: 0, generals: 1, troops: { light: 3 }, need: 1 } }));
    expect(w.battle!.rescue!.convoy.map((v) => v.kind).sort()).toEqual(['general', 'light', 'light', 'light']);
    expect(w.battle!.veterans.filter((v) => v.owner === 0).length).toBe(4); // the escort of rescueSetup
  });
});

/** Puts units 3 tiles from the city's centre, inside ARRIVE_RADIUS. */
const bringIn = (w: World, list: Unit[]) => {
  const cc = buildingCenter(buildings(w, 0, 'city')[0]!);
  for (const u of list) {
    u.x = cc.x + 3;
    u.y = cc.y;
  }
};
const wagonsOf = (w: World) => units(w, 0).filter((u) => u.kind === 'supply');
const troops = () => rescueSetup({ rescue: { cargo: 'troops', wagons: 0, generals: 1, troops: { light: 3 }, need: 1 } });

describe("the rescue's end", () => {
  it('wagons that reach the city enter it; enough of them win the rescue', () => {
    const s = new Session(rescueSetup());
    const wagons = wagonsOf(s.world);
    bringIn(s.world, wagons.slice(0, 4));
    s.run(1);
    expect(s.world.battle!.rescue!.arrived).toHaveLength(6); // the 4 in, and the 2 still on the road come in with them
    for (const u of wagons.slice(0, 4)) expect(s.world.entities.has(u.id)).toBe(false);
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
  });

  it('too few wagons left to make the share loses; arrived ones still count', () => {
    const s = new Session(rescueSetup());
    const wagons = wagonsOf(s.world);
    bringIn(s.world, wagons.slice(0, 2));
    s.run(1);
    expect(s.world.victory.winner).toBe(-1);
    removeEntity(s.world, wagons[2]!.id); // 2 in + 3 alive = 5 >= 4
    s.run(1);
    expect(s.world.victory.winner).toBe(-1);
    removeEntity(s.world, wagons[3]!.id); // 2 in + 2 alive = 4 >= 4
    removeEntity(s.world, wagons[4]!.id); // 2 in + 1 alive = 3 < 4
    s.run(1);
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'ambushed' });
  });

  it('every wagon left on the field killed after enough arrived is still a win', () => {
    const s = new Session(rescueSetup());
    const wagons = wagonsOf(s.world);
    bringIn(s.world, wagons.slice(0, 4));
    for (const u of wagons.slice(4)) removeEntity(s.world, u.id);
    s.run(1);
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
  });

  it('the last needed wagon arriving as the others die, or as the clock ends, still wins', () => {
    const s = new Session(rescueSetup());
    const wagons = wagonsOf(s.world);
    bringIn(s.world, wagons.slice(0, 3));
    s.run(1);
    expect(s.world.battle!.rescue!.arrived).toHaveLength(3);
    bringIn(s.world, [wagons[3]!]);
    removeEntity(s.world, wagons[4]!.id);
    removeEntity(s.world, wagons[5]!.id);
    s.world.tick = 1200 * TICK_RATE - 1;
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
  });

  it('a troop convoy is won when the general arrives, lost when he dies', () => {
    const won = new Session(troops());
    bringIn(won.world, units(won.world, 0).filter((u) => u.kind === 'general'));
    won.run(1);
    expect(won.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
    const lost = new Session(troops());
    bringIn(
      lost.world,
      units(lost.world, 0).filter((u) => u.kind === 'light' && lost.world.battle!.rescue!.convoy.some((v) => v.id === u.id)),
    );
    for (const u of units(lost.world, 0)) if (u.kind === 'general') removeEntity(lost.world, u.id);
    lost.run(1);
    expect(lost.world.battle!.rescue!.arrived).toHaveLength(3);
    expect(lost.world.victory).toMatchObject({ winner: 1, reason: 'ambushed' });
  });

  it('the clock running out loses the rescue; wiping out the ambush does not end it', () => {
    const s = new Session(rescueSetup());
    for (const u of units(s.world, 1)) removeEntity(s.world, u.id);
    s.run(1);
    expect(s.world.victory.winner).toBe(-1);
    s.world.tick = 1200 * TICK_RATE - 1;
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'late' });
  });

  it('your city taken loses the rescue', () => {
    const s = new Session(rescueSetup());
    removeEntity(s.world, s.world.battle!.city);
    s.run(1);
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'taken' });
  });

  it('a rescue saved mid-way resumes with what has arrived, and plays on the same', () => {
    const s = new Session(rescueSetup());
    bringIn(s.world, wagonsOf(s.world).slice(0, 2));
    s.run(30);
    expect(s.world.battle!.rescue!.arrived).toHaveLength(2);
    const back = loadGame(saveGame(s));
    expect(back.world.battle).toEqual(s.world.battle);
    s.run(300);
    back.run(300);
    expect(hashWorld(back.world)).toBe(hashWorld(s.world));
  });
});

describe('the ambush', () => {
  it('once sprung, the ambush goes for the wagons, not the escort', () => {
    const s = new Session(rescueSetup());
    s.run(Math.round(70 / DT)); // past AMBUSH_WAIT, the player idle
    const convoy = new Set(s.world.battle!.rescue!.convoy.map((v) => v.id));
    const orders = units(s.world, 1).map((u) => u.order);
    expect(orders.some((o) => o.type === 'attack')).toBe(true);
    for (const o of orders) if (o.type === 'attack') expect(convoy.has(o.target)).toBe(true);
  });

  it('before it springs, the ambush waits where it stands', () => {
    const s = new Session(rescueSetup());
    const at = units(s.world, 1).map((u) => ({ id: u.id, x: u.x, y: u.y }));
    s.run(Math.round(20 / DT));
    for (const a of at) {
      const u = s.world.entities.get(a.id) as Unit;
      expect(u.order.type).toBe('idle');
      expect(Math.hypot(u.x - a.x, u.y - a.y)).toBeLessThan(1);
    }
  });

  it('an ambush with no buildings plays on without refused commands', () => {
    const s = new Session(rescueSetup());
    s.run(Math.round(120 / DT));
    expect(aiState(s.world, 1).refused).toBe(0);
    expect(units(s.world, 1).length).toBeGreaterThan(0);
  });
});

describe('the rescue on screen', () => {
  const ending = (s: Session, local: number) => renderToStaticMarkup(createElement(GameOver, { v: hudVictory(s.world, local), onRestart: () => {} }));

  it('the HUD states the rescue goal and how many wagons are in', () => {
    const s = new Session(rescueSetup());
    expect(hudBattle(s.world, 0)).toMatchObject({ goal: 'Bring 4 of 6 wagons to Ostrava within 20:00', progress: '0 of 4 wagons in', youAttack: false });
    bringIn(s.world, wagonsOf(s.world).slice(0, 2));
    s.run(1);
    expect(hudBattle(s.world, 0)?.progress).toBe('2 of 4 wagons in');
    const t = new Session(troops());
    expect(hudBattle(t.world, 0)).toMatchObject({ goal: 'Bring the general to Ostrava within 20:00', progress: 'The general is on the road' });
    expect(hudBattle(t.world, 1)?.youAttack).toBe(true);
  });

  it('the end of a rescue reads from the convoy side', () => {
    const won = new Session(rescueSetup());
    bringIn(won.world, wagonsOf(won.world).slice(0, 4));
    won.run(1);
    expect(ending(won, 0)).toContain('The convoy reached Ostrava.');
    expect(ending(won, 0)).toContain('Victory');
    const fallen = new Session(troops());
    for (const u of units(fallen.world, 0)) if (u.kind === 'general') removeEntity(fallen.world, u.id);
    fallen.run(1);
    expect(ending(fallen, 0)).toContain('The general has fallen.');
    expect(ending(fallen, 1)).toContain('The convoy is destroyed.');
    const few = new Session(rescueSetup());
    for (const u of wagonsOf(few.world).slice(0, 3)) removeEntity(few.world, u.id);
    few.run(1);
    expect(ending(few, 0)).toContain('Too few wagons are left to reach Ostrava.');
    const late = new Session(rescueSetup());
    late.world.tick = 1200 * TICK_RATE - 1;
    late.step();
    expect(ending(late, 0)).toContain('The convoy did not reach Ostrava in time.');
    expect(ending(late, 1)).toContain('The convoy never arrived.');
  });

  it('devBattle builds a rescue of either kind', () => {
    expect(devBattle(3, false, 'supplies').battle).toMatchObject({ goal: 'rescue', attacker: 1, rescue: { cargo: 'supplies' } });
    const t = devBattle(3, false, 'troops');
    expect(t.battle).toMatchObject({ goal: 'rescue', rescue: { cargo: 'troops', generals: 1, need: 1 } });
    expect(new Session(t).world.battle!.rescue!.convoy.length).toBeGreaterThan(1);
  });
});

describe('the rescue after review', () => {
  it("on coastal ground every unit stands on the city's own land", () => {
    for (const seed of [56, 65, 144]) {
      const w = createWorld({ ...rescueSetup({ ground: 'coastal' }), seed });
      const cc = buildingCenter(buildings(w, 0, 'city')[0]!);
      const home = landRegionAt(w, cc.x, cc.y);
      expect(home).toBeGreaterThan(0);
      for (const u of [...units(w, 0), ...units(w, 1)]) expect(landRegionAt(w, u.x, u.y), `seed ${seed} ${u.kind}`).toBe(home);
    }
  });

  it('a won rescue brings in every convoy unit still alive on the road', () => {
    const s = new Session(rescueSetup());
    const wagons = wagonsOf(s.world);
    bringIn(s.world, wagons.slice(0, 4));
    removeEntity(s.world, wagons[4]!.id);
    s.run(1);
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
    expect(s.world.battle!.rescue!.arrived).toHaveLength(5);
    expect(s.world.battle!.rescue!.convoy).toHaveLength(0);
    const t = new Session(troops());
    bringIn(t.world, units(t.world, 0).filter((u) => u.kind === 'general'));
    t.run(1);
    expect(t.world.battle!.rescue!.arrived.map((a) => a.kind).sort()).toEqual(['general', 'light', 'light', 'light']);
  });

  it('a rescue has no stockpiles: nothing to train or build with', () => {
    const w = createWorld(rescueSetup());
    for (const p of w.players) expect(Object.values(p.stored).every((n) => n === 0)).toBe(true);
  });
});

describe('a relief column', () => {
  /** The player's relief column of four light infantry against the rival's vanguard, as the campaign sets it up. */
  const relief = () => {
    const w = warned();
    w.send();
    return { ...w, s: new Session(battleSetup(w.c, w.c.pending!)) };
  };
  const column = (s: Session) => units(s.world, 0).filter((u) => s.world.battle!.rescue!.convoy.some((v) => v.id === u.id));

  it('a relief column wins when half its soldiers enter the city', () => {
    const { c, s } = relief();
    expect(s.world.battle!.rescue).toMatchObject({ cargo: 'relief', need: 2 });
    const soldiers = column(s);
    expect(soldiers.map((u) => u.kind)).toEqual(['light', 'light', 'light', 'light']);
    bringIn(s.world, soldiers.slice(0, 1));
    s.run(1);
    expect(s.world.victory.winner).toBe(-1);
    bringIn(s.world, soldiers.slice(1, 2));
    s.run(1);
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
    // the rest of the column still on the road comes in with them
    expect(battleResult(c, c.pending!, s.world).arrived!.troops).toEqual({ light: 4 });
  });

  it('a relief column loses once too few are left', () => {
    const { s } = relief();
    const soldiers = column(s);
    removeEntity(s.world, soldiers[0]!.id);
    removeEntity(s.world, soldiers[1]!.id);
    s.run(1);
    expect(s.world.victory.winner).toBe(-1); // 2 alive, 2 needed
    removeEntity(s.world, soldiers[2]!.id);
    s.run(1);
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'ambushed' });
    const text = renderToStaticMarkup(createElement(GameOver, { v: hudVictory(s.world, 0), onRestart: () => {} }));
    expect(text).toContain('Too few soldiers are left to reach');
  });

  it('the relief goal names the soldiers', () => {
    const { p, s } = relief();
    const hud = hudBattle(s.world, 0)!;
    expect(hud.goal).toBe(`Bring 2 of 4 soldiers into ${p.name} within 20:00`);
    expect(hud.progress).toBe('0 of 2 soldiers in');
    expect(hudBattle(s.world, 1)!.goal).toBe(`Stop the relief of ${p.name} within 20:00`);
  });
});
