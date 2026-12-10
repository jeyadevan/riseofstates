import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { devBattle } from '../src/game/scenarios';
import { hudBattle, hudSelection, hudVictory } from '../src/game/snapshot';
import { GameOver } from '../src/ui/VictoryUi';
import { aiState } from '../src/sim/ai/brain';
import { inSpyMission } from '../src/sim/battle';
import { captureCity } from '../src/sim/buildings/cities';
import { DT, EXPLORE_CELL, SPY_MISSION_SPIES, SPY_RAID_SPIES, TICK_RATE, UNIT_DEFS } from '../src/sim/config';
import { hashWorld, loadGame, saveGame } from '../src/sim/save';
import { suffersAttrition, updateAttrition } from '../src/sim/territory/attrition';
import { bribeBlocker, visibleTo } from '../src/sim/units/agents';
import { Session } from '../src/sim/session';
import { buildingCenter, createWorld, exploreCells, getBuilding, removeEntity, spawnUnit, type Building, type Unit, type World } from '../src/sim/world';
import { battleSetup, spySetup } from './helpers';

const buildings = (w: World, owner: number, kind?: string) =>
  [...w.entities.values()].filter((e): e is Building => e.type === 'building' && e.owner === owner && (!kind || e.kind === kind));
const units = (w: World, owner: number) => [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === owner);
const military = (w: World, owner: number) => {
  const out: Record<string, number> = {};
  for (const u of units(w, owner)) if (UNIT_DEFS[u.kind].military) out[u.kind] = (out[u.kind] ?? 0) + 1;
  return out;
};

describe('the spy-mission set-up', () => {
  it('a spy mission: their city, economy, forts and garrison; your hideout fort and eight spies, nothing else', () => {
    const w = createWorld(spySetup());
    expect(buildings(w, 1, 'city')).toHaveLength(1);
    expect(buildings(w, 1, 'farm').length).toBeGreaterThanOrEqual(2);
    expect(buildings(w, 1, 'fort')).toHaveLength(1);
    expect(military(w, 1)).toEqual({ light: 6, ranged: 4 });
    const mine = [...w.entities.values()].filter((e) => e.owner === 0);
    expect(mine.map((e) => e.kind).sort()).toEqual(['fort', ...Array<string>(SPY_MISSION_SPIES).fill('spy')]);
    expect(w.battle).toMatchObject({ goal: 'spy', attacker: 0, limit: 1200, camp: buildings(w, 0, 'fort')[0]!.id, spy: { turned: 0, bombs: 0, charges: [] } });
    expect(Object.values(w.players[0]!.stored).every((n) => n === 0)).toBe(true);
    expect(inSpyMission(w, 0)).toBe(true);
    expect(inSpyMission(w, 1)).toBe(false);
    expect(inSpyMission(createWorld(battleSetup()), 0)).toBe(false);
  });
});

const spyOf = (w: World, owner = 0) => units(w, owner).find((u) => u.kind === 'spy')!;
/** Removes every spy of player 0 but `keep` of them. */
const dropSpies = (w: World, keep = 0) => {
  for (const u of units(w, 0).filter((x) => x.kind === 'spy').slice(keep)) removeEntity(w, u.id);
};
/** Puts `spy` right beside `t` (a unit, or a building's edge). */
const beside = (spy: Unit, t: Unit | Building) => {
  if (t.type === 'unit') {
    spy.x = t.x + 0.8;
    spy.y = t.y;
  } else {
    spy.x = t.tx - 0.6;
    spy.y = t.ty + t.size / 2;
  }
};
/** Steps until `done` holds, at most `most` ticks. */
const until = (s: Session, done: () => boolean, most = 400) => {
  for (let k = 0; k < most && !done(); k++) s.step();
  expect(done()).toBe(true);
};
const FUSE = Math.round(8 / DT);

describe('the spy at work in a spy mission', () => {
  it('in a spy mission a bribe is free and the player\'s spy rests 15 seconds', () => {
    const s = new Session(spySetup());
    const spy = spyOf(s.world);
    const light = units(s.world, 1).find((u) => u.kind === 'light')!;
    beside(spy, light);
    expect(s.issue(0, { kind: 'bribe', units: [spy.id], target: light.id }).ok).toBe(true);
    until(s, () => light.owner === 0);
    expect(s.world.players[0]!.stored.metal).toBe(0);
    expect(s.world.battle!.spy!.turned).toBe(1);
    expect(spy.readyAt! - s.world.tick).toBeGreaterThan(Math.round(15 / DT) - 3);
    expect(spy.readyAt! - s.world.tick).toBeLessThanOrEqual(Math.round(15 / DT));
  });

  it('a spy on a side the AI plays rests 90 seconds, so the player has time to hunt it', () => {
    const s = new Session(spySetup());
    s.world.players[0]!.ai = 'normal';
    const spy = spyOf(s.world);
    const light = units(s.world, 1).find((u) => u.kind === 'light')!;
    beside(spy, light);
    expect(s.issue(0, { kind: 'bribe', units: [spy.id], target: light.id }).ok).toBe(true);
    until(s, () => light.owner === 0);
    expect(spy.readyAt! - s.world.tick).toBeGreaterThan(Math.round(90 / DT) - 3);
    expect(spy.readyAt! - s.world.tick).toBeLessThanOrEqual(Math.round(90 / DT));
  });

  it('a bomb explodes after its fuse: a fort loses 40%, a farm too', () => {
    const s = new Session(spySetup());
    const spy = spyOf(s.world);
    const fort = buildings(s.world, 1, 'fort')[0]!;
    beside(spy, fort);
    expect(s.issue(0, { kind: 'sabotage', units: [spy.id], target: fort.id }).ok).toBe(true);
    until(s, () => s.world.battle!.spy!.charges.length === 1);
    expect(fort.disabledUntil ?? -1).toBeLessThan(s.world.tick);
    const at = s.world.battle!.spy!.charges[0]!.at;
    expect(at - s.world.tick).toBeLessThanOrEqual(FUSE);
    while (s.world.tick < at) s.step();
    expect(fort.hp).toBe(fort.maxHp);
    s.step();
    expect(fort.hp).toBeCloseTo(fort.maxHp * 0.6, 0);
    expect(s.world.battle!.spy!).toMatchObject({ bombs: 1, charges: [] });

    const t = new Session(spySetup());
    const farm = buildings(t.world, 1, 'farm')[0]!;
    const agent = spyOf(t.world);
    beside(agent, farm);
    expect(t.issue(0, { kind: 'sabotage', units: [agent.id], target: farm.id }).ok).toBe(true);
    until(t, () => t.world.battle!.spy!.charges.length === 1);
    t.run(FUSE + 2);
    expect(farm.hp).toBeCloseTo(farm.maxHp * 0.6, 0);
    expect(t.world.battle!.spy!.bombs).toBe(1);
  });

  it("a bomb takes 40% of any building's full hit points; the third destroys it", () => {
    const s = new Session(spySetup());
    const w = s.world;
    const farm = buildings(w, 1, 'farm')[0]!;
    const left = [0.6, 0.2];
    for (let k = 0; k < 3; k++) {
      w.battle!.spy!.charges.push({ building: farm.id, owner: 0, at: w.tick + 1 });
      s.step();
      s.step();
      expect(w.battle!.spy!.bombs).toBe(k + 1);
      if (k < 2) expect(farm.hp).toBeCloseTo(farm.maxHp * left[k]!, 0);
    }
    expect(w.entities.has(farm.id) && farm.hp > 0).toBe(false);
  });

  it('a bomb on a building gone before the fuse does nothing', () => {
    const s = new Session(spySetup());
    const farm = buildings(s.world, 1, 'farm')[0]!;
    const spy = spyOf(s.world);
    beside(spy, farm);
    s.issue(0, { kind: 'sabotage', units: [spy.id], target: farm.id });
    until(s, () => s.world.battle!.spy!.charges.length === 1);
    removeEntity(s.world, farm.id);
    s.run(FUSE + 2);
    expect(s.world.battle!.spy!).toMatchObject({ bombs: 0, charges: [] });
  });

  it('a spy mission saved with a bomb mid-fuse explodes on the same tick after loading', () => {
    const s = new Session(spySetup());
    const fort = buildings(s.world, 1, 'fort')[0]!;
    const spy = spyOf(s.world);
    beside(spy, fort);
    s.issue(0, { kind: 'sabotage', units: [spy.id], target: fort.id });
    until(s, () => s.world.battle!.spy!.charges.length === 1);
    s.run(20);
    const back = loadGame(saveGame(s));
    expect(back.world.battle).toEqual(s.world.battle);
    s.run(FUSE + 40);
    back.run(FUSE + 40);
    expect(back.world.battle!.spy).toEqual(s.world.battle!.spy);
    expect(s.world.battle!.spy!.bombs).toBe(1);
    expect(hashWorld(back.world)).toBe(hashWorld(s.world));
  });

  it('outside a spy mission a bribe costs metal and sabotage only stops the building', () => {
    const s = new Session(battleSetup());
    s.world.players[0]!.stored.metal = 0;
    const light = units(s.world, 1).find((u) => UNIT_DEFS[u.kind].military)!;
    const spy = spawnUnit(s.world, 0, 'spy', light.x + 0.8, light.y);
    expect(s.issue(0, { kind: 'bribe', units: [spy.id], target: light.id }).ok).toBe(false);
    const farm = buildings(s.world, 1, 'farm')[0]!;
    beside(spy, farm);
    expect(s.issue(0, { kind: 'sabotage', units: [spy.id], target: farm.id }).ok).toBe(true);
    until(s, () => (farm.disabledUntil ?? -1) > s.world.tick);
    expect(s.world.battle!.spy).toBeUndefined();
    s.run(FUSE + 2);
    expect(s.world.entities.has(farm.id)).toBe(true);
  });
});

describe('the hideout and the ground', () => {
  it('a spy mission starts with 8 spies for the player and 5 for an AI side, and nobody on the spy side trains', () => {
    const s = new Session(spySetup());
    expect(units(s.world, 0).filter((u) => u.kind === 'spy')).toHaveLength(SPY_MISSION_SPIES);
    expect(SPY_MISSION_SPIES).toBe(8);
    const no = { ok: false, reason: 'No spies can be trained during a spy mission' };
    expect(s.issue(0, { kind: 'train', building: s.world.battle!.camp, unit: 'spy' })).toEqual(no);
    expect(s.issue(0, { kind: 'train', building: s.world.battle!.camp, unit: 'general' })).toEqual(no);
    // the defender still trains at its city
    expect(s.issue(1, { kind: 'train', building: s.world.battle!.city, unit: 'citizen' }).ok).toBe(true);
    const ai = new Session(spySetup({ attacker: 1, sides: [{ age: 2, army: { light: 6, ranged: 4 } }, { age: 2, army: {} }] }));
    expect(units(ai.world, 1).filter((u) => u.kind === 'spy')).toHaveLength(SPY_RAID_SPIES);
    expect(SPY_RAID_SPIES).toBe(5);
  });

  it('in a spy mission your units are not worn down on enemy ground', () => {
    const w = createWorld(spySetup());
    const turned = units(w, 1).find((u) => u.kind === 'light')!;
    turned.owner = 0;
    expect(suffersAttrition(w, turned)).toBe(false);
    const hp = turned.hp;
    for (let k = 0; k < 600; k++) updateAttrition(w);
    expect(turned.hp).toBe(hp);
    // the same soldier in a conquest is worn down: the rule is the spy mission's only
    const c = createWorld(battleSetup());
    const raider = units(c, 1).find((u) => UNIT_DEFS[u.kind].military)!;
    raider.owner = 0;
    expect(suffersAttrition(c, raider)).toBe(true);
  });
});

describe("the spy mission's end", () => {
  it('capturing the city wins the spy mission', () => {
    const s = new Session(spySetup());
    captureCity(s.world, getBuilding(s.world, s.world.battle!.city)!, 0);
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'taken' });
  });

  it("a spy is never turned in a spy mission: the spy side's band stays fixed", () => {
    const w = createWorld(spySetup({ attacker: 1, sides: [{ age: 2, army: { light: 6, ranged: 4 } }, { age: 2, army: {} }] }));
    const city = getBuilding(w, w.battle!.city)!;
    const mine = spawnUnit(w, 0, 'spy', city.tx + 6, city.ty + 6);
    mine.seenBy = (mine.seenBy ?? 0) | (1 << 1);
    expect(bribeBlocker(w, 1, mine)).toBe('A spy cannot be turned');
  });

  it('the last spy dying loses the mission, whatever the hideout and the turned soldiers', () => {
    const s = new Session(spySetup());
    removeEntity(s.world, s.world.battle!.camp);
    s.step();
    expect(s.world.victory.winner).toBe(-1); // spies alive: the hideout decides nothing
    const turned = units(s.world, 1).find((u) => u.kind === 'light')!;
    turned.owner = 0;
    dropSpies(s.world);
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'exposed' }); // a turned soldier does not save it
    const t = new Session(spySetup());
    dropSpies(t.world);
    t.step();
    expect(t.world.victory).toMatchObject({ winner: 1, reason: 'exposed' }); // the hideout standing does not save it
  });

  it('the clock running out loses the spy mission; having no soldiers does not', () => {
    const s = new Session(spySetup());
    s.run(1);
    expect(s.world.victory.winner).toBe(-1);
    s.world.tick = 1200 * TICK_RATE - 1;
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'held' });
  });
});

describe("the defender's AI in a spy mission", () => {
  const soldiers = (w: World) => units(w, 1).filter((u) => UNIT_DEFS[u.kind].military);
  const striking = (w: World) => soldiers(w).filter((u) => u.order.type === 'attack' && u.order.target === w.battle!.camp);
  const seeHideout = (w: World) => {
    const c = buildingCenter(getBuilding(w, w.battle!.camp)!);
    w.explored[1]![Math.floor(c.y / EXPLORE_CELL) * exploreCells(w.map).w + Math.floor(c.x / EXPLORE_CELL)] = 1;
  };

  it('in a spy mission the defender trains no spies or generals', () => {
    const s = new Session(spySetup());
    s.run(180 * TICK_RATE);
    expect(units(s.world, 1).filter((u) => u.kind === 'spy' || u.kind === 'general')).toEqual([]);
  });

  it('once the defender has seen the hideout it sends a third of its soldiers at it, one strike at a time', () => {
    const s = new Session(spySetup());
    const w = s.world;
    seeHideout(w);
    until(s, () => (aiState(w, 1).strike?.length ?? 0) > 0);
    expect(aiState(w, 1).hideoutSeen).toBeGreaterThanOrEqual(0);
    expect(striking(w)).toHaveLength(4);
    expect(soldiers(w)).toHaveLength(10);
    const first = [...aiState(w, 1).strike!];
    s.run(3 * 20);
    expect(aiState(w, 1).strike).toEqual(first);
    expect(striking(w).map((u) => u.id).sort()).toEqual([...first].sort());
    for (const id of first) removeEntity(w, id);
    let n = 0;
    until(s, () => {
      const st = aiState(w, 1).strike!;
      if (st.some((id) => !first.includes(id))) return true;
      n = soldiers(w).length;
      return false;
    });
    expect(n).toBeGreaterThanOrEqual(6);
    expect(striking(w)).toHaveLength(Math.ceil(n / 3));
  });

  it('a spy mission plays 5 minutes without refused commands', () => {
    const s = new Session(spySetup());
    s.run(300 * TICK_RATE);
    expect(aiState(s.world, 1).refused).toBe(0);
  });
});

describe('the spy mission on screen', () => {
  it("the spy mission's HUD reads for each side", () => {
    const s = new Session(spySetup({ attacker: 1, sides: [{ age: 2, army: { light: 6, ranged: 4 } }, { age: 2, army: {} }] }));
    const w = s.world;
    expect(hudBattle(w, 0)).toMatchObject({ goal: 'Hold Ostrava for 20:00: find the spies', progress: '0 of your soldiers turned, 0 bombs went off', youAttack: false });
    w.battle!.spy!.turned = 2;
    w.battle!.spy!.bombs = 1;
    expect(hudBattle(w, 0)?.progress).toBe('2 of your soldiers turned, 1 bomb went off');
    expect(hudBattle(w, 1)).toMatchObject({ goal: 'Capture Ostrava within 20:00', progress: '2 soldiers turned, 1 bomb set off' });
    w.battle!.spy!.turned = 1;
    w.battle!.spy!.bombs = 2;
    expect(hudBattle(w, 0)?.progress).toBe('1 of your soldiers turned, 2 bombs went off');
    expect(hudBattle(w, 1)?.progress).toBe('1 soldier turned, 2 bombs set off');
    getBuilding(w, w.battle!.city)!.reduced = true;
    expect(hudBattle(w, 0)?.progress).toBe("Ostrava's defences are down: hold the city");
    const dev = devBattle(3, true, undefined, true);
    expect(dev.battle).toMatchObject({ goal: 'spy', attacker: 1 });
    expect(dev.battle!.sides[1]!.army).toEqual({});
  });

  const ending = (s: Session) => renderToStaticMarkup(createElement(GameOver, { v: hudVictory(s.world, 0), onRestart: () => {} })).replaceAll('&#x27;', "'");

  it('the end of an enemy spy mission reads from the defender, and the spy side still reads its own', () => {
    const s = new Session(spySetup({ attacker: 1, sides: [{ age: 2, army: { light: 6, ranged: 4 } }, { age: 2, army: {} }] }));
    const w = s.world;
    w.victory.winner = 0;
    w.victory.reason = 'exposed';
    expect(ending(s)).toContain('Every spy is caught.');
    expect(renderToStaticMarkup(createElement(GameOver, { v: hudVictory(w, 1), onRestart: () => {} }))).toContain('Every spy is lost.');
    w.victory.reason = 'held';
    expect(ending(s)).toContain('Ostrava still stands. The spies ran out of time.');
  });

  it('the HUD states the spy goal and progress, and the end reads from your side', () => {
    const s = new Session(spySetup());
    const w = s.world;
    expect(hudBattle(w, 0)).toMatchObject({ goal: 'Capture Ostrava within 20:00', progress: '0 soldiers turned, 0 bombs set off', youAttack: true });
    w.battle!.spy!.turned = 2;
    w.battle!.spy!.bombs = 1;
    expect(hudBattle(w, 0)?.progress).toBe('2 soldiers turned, 1 bomb set off');
    getBuilding(w, w.battle!.city)!.reduced = true;
    expect(hudBattle(w, 0)?.progress).toBe("Ostrava's defences are down: hold the city");
    expect(hudVictory(w, 0).spy).toBe(true);
    expect(hudVictory(createWorld(battleSetup()), 0).spy).toBe(false);

    const taken = new Session(spySetup());
    captureCity(taken.world, getBuilding(taken.world, taken.world.battle!.city)!, 0);
    taken.step();
    expect(ending(taken)).toContain("You overthrew Them's rule in Ostrava.");
    const exposed = new Session(spySetup());
    dropSpies(exposed.world);
    exposed.step();
    expect(ending(exposed)).toContain('Every spy is lost.');
    const held = new Session(spySetup());
    held.world.tick = 1200 * TICK_RATE - 1;
    held.step();
    expect(ending(held)).toContain('Ostrava still stands. Time ran out.');
  });

  it("in a spy mission the spy's orders read Turn unit and Plant a bomb, with no cost", () => {
    const s = new Session(spySetup());
    const abilities = (w: World, id: number) => {
      const sel = hudSelection(w, 0, [id]);
      return sel.type === 'none' ? [] : 'abilities' in sel ? sel.abilities : [];
    };
    const acts = abilities(s.world, spyOf(s.world).id);
    expect(acts.map((a) => [a.label, a.cost])).toEqual([
      ['Plant a bomb', {}],
      ['Turn unit', {}],
    ]);
    const plain = createWorld(battleSetup({ sides: [{ age: 2, army: { light: 2 } }, { age: 2, army: { light: 2 } }] }));
    const spy = spawnUnit(plain, 0, 'spy', 10, 10);
    expect(abilities(plain, spy.id).map((a) => a.label)).toEqual(['Sabotage', 'Bribe']);
  });

  it("in a spy mission the help tells the mission's rules: bomb, free turn, nothing trained at the hideout", () => {
    const s = new Session(spySetup());
    const w = s.world;
    const sel = (ids: number[]) => hudSelection(w, 0, ids);
    const spy = sel([spyOf(w).id]);
    if (spy.type !== 'units') throw new Error('not units');
    const [bomb, turn] = spy.abilities;
    expect(bomb!.note).toBe('Then click an enemy building: 8 s later the bomb takes 40% of its full strength; a city brought to nothing loses its defences. Free.');
    expect(turn!.note).toContain('free');
    expect(turn!.note).toContain('6 tiles');
    expect(turn!.note).toContain('4 tiles');
    const hideout = sel([w.battle!.camp]);
    if (hideout.type !== 'building') throw new Error('not a building');
    expect(hideout.trains).toEqual([]);
    const city = getBuilding(w, w.battle!.city)!;
    s.issue(0, { kind: 'sabotage', units: [spyOf(w).id], target: city.id });
    s.step();
    const going = sel([spyOf(w).id]);
    expect(going.type === 'units' && going.single?.order).toBe('Going to plant a bomb');
    const plain = createWorld(battleSetup());
    const other = spawnUnit(plain, 0, 'spy', 10, 10);
    const normal = hudSelection(plain, 0, [other.id]);
    expect(normal.type === 'units' && normal.abilities.every((a) => a.note === undefined)).toBe(true);
  });

  it('devBattle builds a spy mission', () => {
    const w = createWorld(devBattle(3, false, undefined, true));
    expect(w.battle).toMatchObject({ goal: 'spy', attacker: 0 });
    expect([...w.entities.values()].filter((e) => e.owner === 0).map((e) => e.kind).sort()).toEqual(['fort', ...Array<string>(SPY_MISSION_SPIES).fill('spy')]);
  });
});

describe('the spy unseen in a spy mission', () => {
  /** A spy mission with the defender's soldiers all gone, and one light infantry of theirs at (x, y). */
  function alone(x: number, y: number) {
    const s = new Session(spySetup());
    const w = s.world;
    for (const u of units(w, 1)) if (UNIT_DEFS[u.kind].military) removeEntity(w, u.id);
    const light = spawnUnit(w, 1, 'light', x, y);
    return { s, w, light, spy: spyOf(w) };
  }

  it('a spy turns a soldier from up to 6 tiles away, where it stands, and is not revealed', () => {
    const s = new Session(spySetup());
    const w = s.world;
    const spy = spyOf(w);
    const light = units(w, 1).find((u) => u.kind === 'light')!;
    spy.x = light.x + 5.5;
    spy.y = light.y;
    const at = { x: spy.x, y: spy.y };
    expect(s.issue(0, { kind: 'bribe', units: [spy.id], target: light.id }).ok).toBe(true);
    until(s, () => light.owner === 0);
    expect(Math.hypot(spy.x - at.x, spy.y - at.y)).toBeLessThan(0.5);
    expect(spy.revealedUntil ?? -1).toBeLessThanOrEqual(w.tick);
  });

  it('outside a spy mission a spy still walks up to its target and is revealed', () => {
    const s = new Session(battleSetup({ sides: [{ age: 2, army: { light: 2 } }, { age: 2, army: { light: 2 } }] }));
    const w = s.world;
    w.players[0]!.stored.metal = 1000;
    const light = units(w, 1).find((u) => u.kind === 'light')!;
    const spy = spawnUnit(w, 0, 'spy', light.x + 5.5, light.y);
    expect(s.issue(0, { kind: 'bribe', units: [spy.id], target: light.id }).ok).toBe(true);
    until(s, () => light.owner === 0);
    expect(Math.hypot(spy.x - light.x, spy.y - light.y)).toBeLessThan(3.5);
    expect(spy.revealedUntil!).toBeGreaterThan(w.tick);
  });

  it('the city does not see a spy planting a bomb at it, nor shoot it', () => {
    const { s, w, spy } = alone(5, 5);
    const city = getBuilding(w, w.battle!.city)!;
    beside(spy, city);
    s.step();
    expect(visibleTo(spy, 1)).toBe(false);
    expect(s.issue(0, { kind: 'sabotage', units: [spy.id], target: city.id }).ok).toBe(true);
    until(s, () => w.battle!.spy!.charges.length === 1);
    expect(spy.revealedUntil ?? -1).toBeLessThanOrEqual(w.tick);
    s.run(5 * TICK_RATE);
    expect(visibleTo(spy, 1)).toBe(false);
    expect(spy.hp).toBe(spy.maxHp);
  });

  it('an enemy soldier sees a spy within 4 tiles, and not farther', () => {
    const { s, spy, light } = alone(0, 0);
    spy.x = 30;
    spy.y = 30;
    light.x = 33;
    light.y = 30;
    s.step();
    expect(visibleTo(spy, 1)).toBe(true);
    light.x = 35.5;
    s.step();
    expect(visibleTo(spy, 1)).toBe(false);
  });
});

describe('a fairer spy mission', () => {
  it('a spy turns any enemy unit on land: a citizen, a supply wagon; only soldiers count as turned', () => {
    const s = new Session(spySetup());
    const w = s.world;
    const spy = spyOf(w);
    const citizen = units(w, 1).find((u) => u.kind === 'citizen')!;
    beside(spy, citizen);
    expect(s.issue(0, { kind: 'bribe', units: [spy.id], target: citizen.id }).ok).toBe(true);
    until(s, () => citizen.owner === 0);
    expect(w.battle!.spy!.turned).toBe(0);
    const wagon = spawnUnit(w, 1, 'supply', citizen.x + 1, citizen.y + 1);
    const other = units(w, 0).filter((u) => u.kind === 'spy')[1]!;
    beside(other, wagon);
    expect(s.issue(0, { kind: 'bribe', units: [other.id], target: wagon.id }).ok).toBe(true);
    until(s, () => wagon.owner === 0);
    // outside a spy mission only soldiers can be bribed
    const plain = new Session(battleSetup());
    const agent = spawnUnit(plain.world, 0, 'spy', 10, 10);
    const theirs = spawnUnit(plain.world, 1, 'citizen', 10.8, 10);
    expect(plain.issue(0, { kind: 'bribe', units: [agent.id], target: theirs.id })).toEqual({ ok: false, reason: 'Only soldiers on land can be bribed' });
  });

  it('a turned soldier goes unnoticed by its old side for 20 s and walks back to the hideout', () => {
    const s = new Session(spySetup());
    const w = s.world;
    const spy = spyOf(w);
    const light = units(w, 1).find((u) => u.kind === 'light')!;
    beside(spy, light);
    s.issue(0, { kind: 'bribe', units: [spy.id], target: light.id });
    until(s, () => light.owner === 0);
    expect(visibleTo(light, 1)).toBe(false);
    expect(light.order.type).toBe('move');
    const hp = light.hp;
    const camp = buildingCenter(getBuilding(w, w.battle!.camp)!);
    const far = Math.hypot(light.x - camp.x, light.y - camp.y);
    s.run(15 * TICK_RATE);
    expect(light.hp).toBeGreaterThanOrEqual(hp);
    expect(Math.hypot(light.x - camp.x, light.y - camp.y)).toBeLessThan(far);
    expect(visibleTo(light, 1)).toBe(false);
    s.run(6 * TICK_RATE);
    expect(visibleTo(light, 1)).toBe(true);
  });

  it('an unnoticed turned soldier that strikes is seen at once', () => {
    const s = new Session(spySetup());
    const w = s.world;
    const spy = spyOf(w);
    const [light, foe] = units(w, 1).filter((u) => u.kind === 'light');
    beside(spy, light!);
    s.issue(0, { kind: 'bribe', units: [spy.id], target: light!.id });
    until(s, () => light!.owner === 0);
    expect(s.issue(0, { kind: 'attack', units: [light!.id], target: foe!.id }).ok).toBe(true);
    until(s, () => visibleTo(light!, 1));
    expect(foe!.hp).toBeLessThan(foe!.maxHp);
    expect(light!.unnoticedUntil ?? -1).toBeLessThanOrEqual(w.tick + 1);
  });

  it('in a spy mission the defender never puts up a new building', () => {
    const s = new Session(spySetup());
    const w = s.world;
    const before = new Set(buildings(w, 1).map((b) => b.id));
    const lost = buildings(w, 1).find((b) => b.kind !== 'city' && b.kind !== 'fort')!;
    removeEntity(w, lost.id);
    s.run(180 * TICK_RATE);
    expect(buildings(w, 1).filter((b) => !before.has(b.id))).toEqual([]);
  });
});
