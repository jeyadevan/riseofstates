import { describe, expect, it } from 'vitest';
import { applyBattleResult } from '../src/campaign/battle';
import { battleResult, battleSetup } from '../src/campaign/fought';
import { newCampaign } from '../src/campaign/generate';
import { convoyArrives } from '../src/campaign/convoy';
import { settleBattle } from '../src/campaign/flow';
import { applyCampaignCommand } from '../src/campaign/rules';
import type { Army, Campaign, PendingBattle, Province } from '../src/campaign/types';
import { allyCampaign, pendingCampaign } from './helpers';
import { captureCity } from '../src/sim/buildings/cities';
import { UNIT_DEFS } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { buildingCenter, getBuilding, placeBuilding, removeEntity, spawnUnit, type Building, type Unit } from '../src/sim/world';

/** A campaign with the player's attack waiting: 10 light and 5 ranged against 8 light and 4 ranged (2 forts). */
function waiting(): { c: Campaign; b: PendingBattle; p: Province; q: Province } {
  const c = newCampaign({ seed: 1, nation: 'traders', rivals: 4, difficulty: 'hard', startAge: 0 });
  for (const p of c.provinces) {
    if (p.owner !== 0) continue;
    const q = [...p.land, ...p.sea].map((j) => c.provinces[j]!).find((r) => r.owner !== 0 && r.level !== 3);
    if (!q) continue;
    p.garrison = { light: 12, ranged: 5 };
    p.fresh = {};
    q.garrison = { light: 8, ranged: 4 };
    q.forts = 2;
    expect(applyCampaignCommand(c, 0, { kind: 'attack', from: p.id, to: q.id, army: { light: 10, ranged: 5 } })).toEqual({ ok: true });
    expect(c.pending).not.toBeNull();
    return { c, b: c.pending!, p, q };
  }
  throw new Error('no border');
}

const soldiers = (s: Session, owner: number) =>
  [...s.world.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === owner && UNIT_DEFS[e.kind].military);
const takeCity = (s: Session) => {
  captureCity(s.world, getBuilding(s.world, s.world.battle!.city)!, s.world.battle!.attacker);
  s.step();
};

describe('fought battles', () => {
  it('a battle is set up from the campaign', () => {
    const { c, b, q } = waiting();
    const setup = battleSetup(c, b);
    const them = c.powers[q.owner]!;
    expect(setup.seed).toBe(q.seed);
    expect(setup.players[0]).toMatchObject({ name: c.powers[0]!.name, nation: c.powers[0]!.nation });
    expect(setup.players[0]!.ai ?? null).toBeNull();
    expect(setup.players[1]).toMatchObject({ name: them.name, nation: them.nation, ai: 'hard' });
    expect(setup.battle).toEqual({
      goal: 'conquest',
      attacker: 0,
      place: q.name,
      limit: 2400,
      ground: q.coastal ? 'coastal' : 'inland',
      level: q.level,
      forts: 2,
      good: q.good,
      sides: [
        { age: c.powers[0]!.age, army: { light: 10, ranged: 5 } },
        { age: them.age, army: { light: 8, ranged: 4 } },
      ],
    });
    const against: PendingBattle = { from: q.id, to: b.from, attacker: q.owner, defender: 0, army: { light: 6 }, kind: 'defence' };
    expect(battleSetup(c, against).battle).toMatchObject({ goal: 'defence', attacker: 1, limit: 1800 });
    const other = c.powers.find((p) => p.id !== 0 && p.id !== q.owner)!;
    expect(() => battleSetup(c, { ...b, attacker: other.id })).toThrow('Only a battle with the player can be fought');
  });

  it('the survivors are the starting units still standing; levies disband', () => {
    const { c, b } = waiting();
    const s = new Session(battleSetup(c, b));
    const mine = s.world.battle!.veterans.filter((v) => v.owner === 0);
    const gone = [mine.find((v) => v.kind === 'light')!, mine.filter((v) => v.kind === 'ranged')[0]!, mine.filter((v) => v.kind === 'ranged')[1]!];
    for (const v of gone) removeEntity(s.world, v.id);
    const camp = getBuilding(s.world, s.world.battle!.camp)!;
    for (let k = 0; k < 5; k++) spawnUnit(s.world, 0, 'light', camp.tx + 4.5 + k, camp.ty + 5.5);
    takeCity(s);
    expect(battleResult(c, b, s.world)).toMatchObject({ winner: 'attacker', attackerSurvivors: { light: 9, ranged: 3 } });
    expect(() => battleResult(c, b, new Session(battleSetup(c, b)).world)).toThrow('The battle is not over');
  });

  it('a starting unit bribed by the enemy is lost to its side and joins nobody', () => {
    const { c, b } = waiting();
    const s = new Session(battleSetup(c, b));
    const turned = s.world.entities.get(s.world.battle!.veterans.find((v) => v.owner === 0)!.id) as Unit;
    turned.owner = 1;
    for (const u of soldiers(s, 0)) removeEntity(s.world, u.id);
    s.step();
    const r = battleResult(c, b, s.world);
    expect(r).toMatchObject({ winner: 'defender', attackerSurvivors: {} });
    expect(r.defenderSurvivors).toEqual({ light: 8, ranged: 4 });
  });

  it('forts left are the fort buildings still standing', () => {
    const { c, b } = waiting();
    const s = new Session(battleSetup(c, b));
    const forts = [...s.world.entities.values()].filter((e): e is Building => e.type === 'building' && e.kind === 'fort');
    expect(forts).toHaveLength(2);
    removeEntity(s.world, forts[0]!.id);
    takeCity(s);
    expect(battleResult(c, b, s.world).fortsLeft).toBe(1);
  });

  it('a fort the attacker builds at its own camp does not count for the province', () => {
    const { c, b, q } = waiting();
    q.forts = 0;
    const s = new Session(battleSetup(c, b));
    const camp = getBuilding(s.world, s.world.battle!.camp)!;
    placeBuilding(s.world, 0, 'fort', camp.tx + 5, camp.ty, true);
    for (const u of soldiers(s, 0)) removeEntity(s.world, u.id);
    s.step();
    expect(battleResult(c, b, s.world)).toMatchObject({ winner: 'defender', fortsLeft: 0 });
  });

  it("a retreating defender's survivors are marked to withdraw; a retreating attacker's go home", () => {
    const { c, b } = waiting();
    const s = new Session(battleSetup(c, b));
    expect(s.issue(1, { kind: 'retreat' }).ok).toBe(true);
    s.step();
    expect(battleResult(c, b, s.world)).toMatchObject({ winner: 'attacker', retreat: 'defender' });
    const t = new Session(battleSetup(c, b));
    t.issue(0, { kind: 'retreat' });
    t.step();
    const r = battleResult(c, b, t.world);
    expect(r.winner).toBe('defender');
    expect(r.retreat).toBeUndefined();
  });

  it("a fought battle's result changes the map like an auto-resolve", () => {
    const { c, b, q } = waiting();
    const s = new Session(battleSetup(c, b));
    takeCity(s);
    applyBattleResult(c, b, battleResult(c, b, s.world));
    expect(q.owner).toBe(0);
    expect(q.garrison).toEqual({ light: 10, ranged: 5 });
    expect(c.pending).toBeNull();

    const w = waiting();
    const t = new Session(battleSetup(w.c, w.b));
    for (const v of t.world.battle!.veterans) if (v.owner === 0) removeEntity(t.world, v.id);
    const camp = getBuilding(t.world, t.world.battle!.camp)!;
    spawnUnit(t.world, 0, 'light', camp.tx + 4.5, camp.ty + 5.5);
    takeCity(t);
    applyBattleResult(w.c, w.b, battleResult(w.c, w.b, t.world));
    expect(w.q.owner).toBe(0);
    expect(w.q.garrison).toEqual({});
  });

  it('a general fights in the battle and only comes back if he survives', () => {
    const { c } = pendingCampaign('attack');
    c.pending!.army.general = 1;
    const setup = battleSetup(c, c.pending!);
    expect(setup.battle!.sides[0]).toMatchObject({ generals: 1 });
    expect('general' in setup.battle!.sides[0]!.army).toBe(false);
    const s = new Session(setup);
    const general = [...s.world.entities.values()].find((e) => e.type === 'unit' && e.owner === 0 && e.kind === 'general')!;
    expect(general).toBeDefined();
    removeEntity(s.world, general.id); // killed
    s.world.victory.winner = 1;
    s.world.victory.reason = 'held';
    expect(battleResult(c, c.pending!, s.world).attackerSurvivors.general).toBeUndefined();
  });

  it('an attack with stores brings that many supply wagons and half again the stockpiles', () => {
    const { c } = pendingCampaign('attack');
    c.pending!.stores = 6;
    expect(battleSetup(c, c.pending!).battle!.sides[0]).toMatchObject({ wagons: 6, supplied: true });
  });

  it('applyBattleResult refuses a battle that is not waiting, and clamps what it is given', () => {
    const { c, b, q } = waiting();
    expect(() => applyBattleResult(c, { ...b, army: { light: 1 } }, { winner: 'attacker', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0 })).toThrow(
      'That battle is not the one waiting',
    );
    applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: { light: 99, siege: 4 }, defenderSurvivors: {}, fortsLeft: 9 });
    expect(q.garrison).toEqual({ light: 10 });
    expect(q.forts).toBe(3);
  });
});

/** An ally's convoy ambushed at the player's border province `p`, waiting to be fought. */
function waitingRescue(help: 'supplies' | 'troops', escort: Army) {
  const { c, p, ally } = allyCampaign();
  for (const q of c.provinces) if (q.owner === ally) q.garrison = { light: 2 };
  c.provinces[c.powers[ally]!.capital]!.garrison = { light: 30 };
  const q = c.provinces[p]!;
  q.garrison = { light: 10, ranged: 6, general: 1 };
  expect(applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help, escort })).toEqual({ ok: true });
  for (const j of [...q.land, ...q.sea]) {
    const r = c.provinces[j]!;
    if (r.owner !== 0 && !c.allies.includes(r.owner)) r.garrison = { light: 10 };
  }
  c.round = c.convoy!.arrives;
  convoyArrives(c);
  expect(c.pending?.kind).toBe('rescue');
  return { c, q, b: c.pending! };
}

describe('fought rescues', () => {
  it('a rescue is set up from the campaign: escort and convoy for the player, the ambush for the AI', () => {
    const { c, q, b } = waitingRescue('supplies', { light: 4 });
    const setup = battleSetup(c, b);
    expect(setup.players[0]!.ai ?? null).toBeNull();
    expect(setup.players[1]!.ai).toBeTruthy();
    expect(setup.battle).toMatchObject({
      goal: 'rescue',
      attacker: 1,
      place: q.name,
      limit: 1200,
      forts: 0,
      good: null,
      rescue: { cargo: 'supplies', wagons: 6, generals: 0, need: 4 },
    });
    expect(setup.battle!.sides[0]!.army).toEqual({ light: 4 });
    expect(setup.battle!.sides[1]!.army).toEqual(b.army);
    const s = new Session(setup);
    expect(s.world.battle!.rescue!.convoy).toHaveLength(6);
  });

  it("a fought rescue's result: arrivals, escort survivors and the player's own general", () => {
    const { c, q, b } = waitingRescue('troops', { light: 4, general: 1 });
    expect(b.rescue!.troops.general).toBe(1);
    const setup = battleSetup(c, b);
    expect(setup.battle!.sides[0]).toMatchObject({ army: { light: 4 }, generals: 1 });
    const s = new Session(setup);
    const r = s.world.battle!.rescue!;
    const cc = buildingCenter(getBuilding(s.world, s.world.battle!.city)!);
    const coming = r.convoy.filter((v) => v.kind === 'general').concat(r.convoy.filter((v) => v.kind === 'light').slice(0, 2));
    for (const v of coming) {
      const u = s.world.entities.get(v.id) as Unit;
      u.x = cc.x + 3;
      u.y = cc.y;
    }
    s.run(1);
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
    const result = battleResult(c, b, s.world);
    expect(result.winner).toBe('defender');
    expect(result.arrived).toEqual({ wagons: 0, troops: { general: 1, light: 6 } }); // the soldiers still on the road come in with him
    expect(result.defenderSurvivors).toEqual({ light: 4, general: 1 });
    expect(result.attackerSurvivors).toEqual(b.army);
    const before = { ...q.garrison };
    settleBattle(c, result, true);
    expect(c.pending).toBeNull();
    expect(q.garrison.light).toBe((before.light ?? 0) + 4 + 6);
    expect(q.garrison.general).toBe((before.general ?? 0) + 1 + 1);
  });
});
