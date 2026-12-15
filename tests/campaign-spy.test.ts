import { describe, expect, it } from 'vitest';
import { SPY_MISSION_SPIES } from '../src/sim/config';
import { capOf } from '../src/campaign/army';
import { applyBattleResult, autoResolve, odds } from '../src/campaign/battle';
import { playerOrder, settleBattle } from '../src/campaign/flow';
import { battleResult, battleSetup } from '../src/campaign/fought';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Army, Campaign, PendingBattle, Province } from '../src/campaign/types';
import { captureCity } from '../src/sim/buildings/cities';
import { Session } from '../src/sim/session';
import { getBuilding, type Unit } from '../src/sim/world';

function campaign(seed = 1): Campaign {
  return newCampaign({ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
}

const links = (p: Province) => [...p.land, ...p.sea];
/** A rival's province (its capital when `capital`) with one of the player's beside it, handing the player the near side if needed. */
function target(c: Campaign, capital = false): { from: Province; to: Province } {
  for (const to of c.provinces) {
    if (to.owner === 0 || (to.level === 3) !== capital) continue;
    for (const j of links(to)) {
      const from = c.provinces[j]!;
      if (from.level === 3) continue;
      from.owner = 0;
      from.fresh = {};
      return { from, to };
    }
  }
  throw new Error('no target');
}
/** The player's lowest-id province beside `to`. */
const lowestFrom = (c: Campaign, to: Province) => Math.min(...links(to).filter((j) => c.provinces[j]!.owner === 0));
const spyBattle = (c: Campaign, from: Province, to: Province): PendingBattle => ({ from: from.id, to: to.id, attacker: 0, defender: to.owner, army: {}, kind: 'spy' });
const refused = (c: Campaign, to: number) => {
  const r = validateCampaignCommand(c, 0, { kind: 'spy', to });
  return r.ok ? null : r.reason;
};

describe('sending a spy', () => {
  it("a spy can be sent into a neighbouring province: it costs 120 and the turn's attack", () => {
    const c = campaign();
    const { to } = target(c);
    c.powers[0]!.treasury = 200;
    expect(applyCampaignCommand(c, 0, { kind: 'spy', to: to.id })).toEqual({ ok: true });
    expect(c.powers[0]!.treasury).toBe(80);
    expect(c.powers[0]!.attacked).toBe(true);
    expect(c.pending).toEqual({ from: lowestFrom(c, to), to: to.id, attacker: 0, defender: to.owner, army: {}, kind: 'spy' });
    expect(c.log.at(-1)).toMatchObject({ kind: 'attack', province: to.id, text: `You sent a spy into ${to.name}.` });
  });

  it('a spy is refused for a capital, an alerted province, a second attack and a short treasury', () => {
    const c = campaign();
    const { to: capital } = target(c, true);
    const { to } = target(c);
    c.powers[0]!.treasury = 200;
    expect(refused(c, capital.id)).toBe('A capital cannot be overthrown');
    to.alertUntil = c.round + 2;
    expect(refused(c, to.id)).toBe(`${to.name} is on alert for 2 more turns`);
    to.alertUntil = c.round + 1;
    expect(refused(c, to.id)).toBe(`${to.name} is on alert for 1 more turn`);
    to.alertUntil = c.round;
    expect(refused(c, to.id)).toBeNull();
    c.powers[0]!.treasury = 119;
    expect(refused(c, to.id)).toBe('You need 120 in the treasury');
    c.powers[0]!.treasury = 200;
    c.powers[0]!.attacked = true;
    expect(refused(c, to.id)).toBe('You have already attacked this turn');
  });

  it("a spy goes only into a neighbouring province of another power, not an ally's", () => {
    const c = campaign();
    const { from, to } = target(c);
    c.powers[0]!.treasury = 200;
    expect(refused(c, from.id)).toBe("You can only send a spy into another power's province");
    c.allies = [to.owner];
    expect(refused(c, to.id)).toBe(`You are allied with ${c.powers[to.owner]!.name}`);
    c.allies = [];
    const far = c.provinces.find((q) => q.owner !== 0 && q.level !== 3 && !links(q).some((j) => c.provinces[j]!.owner === 0))!;
    expect(refused(c, far.id)).toBe('Not a neighbouring province');
  });
});

describe('the player sends a spy from the campaign screen', () => {
  it('Send a spy goes to the battle prompt, as an attack does', () => {
    const c = campaign();
    const { to } = target(c);
    c.powers[0]!.treasury = 200;
    const out = playerOrder(c, { kind: 'spy', to: to.id });
    expect(out).toMatchObject({ stage: { kind: 'prompt', battle: { kind: 'spy', to: to.id } } });
  });
});

describe('the spy mission resolved', () => {
  it('spy odds: 0.75 less 2.5% a soldier and 10% a fort, between 10% and 75%', () => {
    const c = campaign();
    const { from, to } = target(c);
    const b = spyBattle(c, from, to);
    to.garrison = { light: 8, ranged: 4 };
    to.forts = 2;
    expect(odds(c, b)).toBeCloseTo(0.25, 9);
    to.garrison = {};
    to.forts = 0;
    expect(odds(c, b)).toBeCloseTo(0.75, 9);
    to.garrison = { heavy: 40 };
    to.forts = 3;
    expect(odds(c, b)).toBeCloseTo(0.1, 9);
  });

  it('auto-resolved: a win turns ⌈40%⌉ of each kind and costs a fort, a loss keeps ⌊80%⌋', () => {
    const c = campaign();
    const { from, to } = target(c);
    const b = spyBattle(c, from, to);
    to.garrison = { light: 5, ranged: 3 };
    to.forts = 1;
    const seen = new Set<string>();
    for (let k = 0; k < 40; k++) {
      const r = autoResolve(c, b);
      seen.add(r.winner);
      if (r.winner === 'attacker') expect(r).toEqual({ winner: 'attacker', attackerSurvivors: { light: 2, ranged: 2 }, defenderSurvivors: {}, fortsLeft: 0 });
      else expect(r).toEqual({ winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 4, ranged: 2 }, fortsLeft: 1 });
    }
    expect([...seen].sort()).toEqual(['attacker', 'defender']);
  });

  it('an overthrow makes the province yours with the turned soldiers, trimmed to its cap', () => {
    const c = campaign();
    const { from, to } = target(c);
    const def = c.powers[to.owner]!.name;
    to.stores = 4;
    to.forts = 2;
    const before = JSON.stringify(from);
    const b = spyBattle(c, from, to);
    c.pending = b;
    const turned: Army = { light: 30, ranged: 25.7 };
    applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: turned, defenderSurvivors: { light: 3 }, fortsLeft: 1 });
    expect(c.pending).toBeNull();
    expect(to.owner).toBe(0);
    expect(Object.values(to.garrison).reduce((s, n) => s + n, 0)).toBe(capOf(c, to));
    expect(to.fresh).toEqual(to.garrison);
    expect(to.stores).toBe(0);
    expect(to.forts).toBe(1);
    expect(JSON.stringify(from)).toBe(before);
    expect(c.log.at(-1)).toMatchObject({ kind: 'overthrow', power: 0, province: to.id, text: `Your spy overthrew ${def}'s rule in ${to.name}.` });
  });

  it('a caught spy leaves the province on alert for the next 3 turns', () => {
    const c = campaign();
    const { from, to } = target(c);
    const b = spyBattle(c, from, to);
    c.pending = b;
    applyBattleResult(c, b, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 3 }, fortsLeft: 0 });
    const caught = c.round;
    const me = c.powers[0]!;
    for (const [later, left] of [
      [1, '3 more turns'],
      [2, '2 more turns'],
      [3, '1 more turn'],
    ] as const) {
      c.round = caught + later;
      me.attacked = false;
      me.treasury = 200;
      expect(refused(c, to.id)).toBe(`${to.name} is on alert for ${left}`);
    }
    c.round = caught + 4;
    expect(refused(c, to.id)).toBeNull();
  });

  it('a caught spy leaves the province to its owner, the garrison as it fought', () => {
    const c = campaign();
    const { from, to } = target(c);
    const def = c.powers[to.owner]!.name;
    const owner = to.owner;
    to.garrison = { light: 9 };
    to.fresh = { light: 9 };
    const before = JSON.stringify(from);
    const b = spyBattle(c, from, to);
    c.pending = b;
    applyBattleResult(c, b, { winner: 'defender', attackerSurvivors: { light: 2 }, defenderSurvivors: { light: 7 }, fortsLeft: 9 });
    expect(to.owner).toBe(owner);
    expect(to.garrison).toEqual({ light: 7 });
    expect(to.fresh).toEqual({ light: 7 });
    expect(to.forts).toBe(3);
    expect(JSON.stringify(from)).toBe(before);
    expect(c.log.at(-1)).toMatchObject({ kind: 'caught', power: owner, province: to.id, text: `${def} caught your spy in ${to.name}.` });
  });
});

describe('alert in saves', () => {
  it('a new campaign has no province on alert, alertUntil just before the report', () => {
    for (const q of campaign().provinces) {
      expect(q.alertUntil).toBe(0);
      expect(Object.keys(q).slice(-4, -2)).toEqual(['alertUntil', 'seen']);
    }
  });

  it('a v3 campaign save loads with no province on alert', () => {
    const file = JSON.parse(saveCampaign(campaign())) as { version: number; campaign: Campaign };
    expect(file.version).toBe(12);
    for (const q of file.campaign.provinces) delete (q as Partial<Province>).alertUntil;
    file.version = 3;
    const c = loadCampaign(JSON.stringify(file));
    expect(c.provinces.every((q) => q.alertUntil === 0)).toBe(true);
  });
});

describe('a fought spy mission', () => {
  /** A campaign with a spy sent into a neighbouring province of five lights and two ranged. */
  function sent() {
    const c = campaign();
    const { to } = target(c);
    to.garrison = { light: 5, ranged: 2 };
    to.fresh = {};
    to.forts = 1;
    c.powers[0]!.treasury = 200;
    expect(applyCampaignCommand(c, 0, { kind: 'spy', to: to.id })).toEqual({ ok: true });
    return { c, to, def: c.powers[to.owner]!.name };
  }

  it('a spy mission is set up from the campaign: their province, your hideout', () => {
    const { c, to } = sent();
    const setup = battleSetup(c, c.pending!);
    expect(setup.battle).toMatchObject({ goal: 'spy', attacker: 0, limit: 1200, forts: 1, place: to.name, level: to.level });
    expect(setup.battle!.sides[0]).toEqual({ age: c.powers[0]!.age, army: {} });
    expect(setup.battle!.sides[1]!.army).toEqual({ light: 5, ranged: 2 });
    const s = new Session(setup);
    const mine = [...s.world.entities.values()].filter((e) => e.owner === 0).map((e) => e.kind);
    expect(mine.sort()).toEqual(['fort', ...Array<string>(SPY_MISSION_SPIES).fill('spy')]);
  });

  it("a fought spy mission's result: the turned soldiers take the province", () => {
    const { c, to, def } = sent();
    const s = new Session(battleSetup(c, c.pending!));
    const w = s.world;
    const lights = [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === 1 && e.kind === 'light').slice(0, 3);
    for (const u of lights) u.owner = 0;
    captureCity(w, getBuilding(w, w.battle!.city)!, 0);
    s.step();
    expect(w.victory).toMatchObject({ winner: 0, reason: 'taken' });
    const r = battleResult(c, c.pending!, w);
    expect(r).toMatchObject({ winner: 'attacker', attackerSurvivors: { light: 3 } });
    const report = settleBattle(c, r, true);
    expect(report.headline).toBe(`Your spy overthrew ${def}'s rule in ${to.name}.`);
    expect(report.youAttacked).toBe(true);
    expect(report.youWon).toBe(true);
    expect(report.sides[0]!.before).toEqual({});
    expect(report.spy).toEqual({ turned: { light: 3 } });
    expect(to.owner).toBe(0);
    expect(to.garrison).toEqual({ light: 3 });
  });

  it('the report names only the turned soldiers the province kept, and none when there are none', () => {
    const big = sent();
    const report = settleBattle(big.c, { winner: 'attacker', attackerSurvivors: { light: 70 }, defenderSurvivors: {}, fortsLeft: 0 }, true);
    expect(report.spy).toEqual({ turned: { light: capOf(big.c, big.to) } });
    const empty = sent();
    expect(settleBattle(empty.c, { winner: 'attacker', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0 }, false).spy).toBeUndefined();
  });

  it('a caught spy: the headline says so, and no soldiers were turned', () => {
    const { c, to, def } = sent();
    const report = settleBattle(c, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 5, ranged: 2 }, fortsLeft: 1 }, true);
    expect(report.headline).toBe(`${def} caught your spy in ${to.name}.`);
    expect(report.youWon).toBe(false);
    expect(report.spy).toBeUndefined();
    expect(to.alertUntil).toBe(c.round + 4); // this turn, then 3 more
  });
});
