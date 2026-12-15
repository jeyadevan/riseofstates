import { describe, expect, it } from 'vitest';
import { armySize, capOf } from '../src/campaign/army';
import { applyBattleResult, armyStrength, autoResolve, odds, rescueSide } from '../src/campaign/battle';
import { convoyArrives } from '../src/campaign/convoy';
import { advance } from '../src/campaign/play';
import { nextFloat } from '../src/sim/rng';
import { applyCampaignCommand, validateCampaignCommand } from '../src/campaign/rules';
import type { Campaign } from '../src/campaign/types';
import { allyCampaign } from './helpers';

/** Sets every garrison of `power` to two light infantry, and its capital's to `capital`. */
function allyGarrisons(c: Campaign, power: number, capital: Campaign['provinces'][number]['garrison']): number {
  for (const q of c.provinces) if (q.owner === power) q.garrison = { light: 2 };
  const cap = c.provinces[c.powers[power]!.capital]!;
  cap.garrison = { ...capital };
  cap.fresh = {};
  return cap.id;
}

/** An enemy province next to `p`. */
const enemyNext = (c: Campaign, p: number, enemy: number) => c.provinces[p]!.land.find((j) => c.provinces[j]!.owner === enemy)!;

describe('asking an ally for help', () => {
  it('asking for supplies sets a convoy on the road for next turn, without using the attack', () => {
    const { c, p, ally } = allyCampaign();
    expect(applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 4 } })).toEqual({ ok: true });
    expect(c.convoy).toEqual({ ally, source: -1, province: p, help: 'supplies', wagons: 6, troops: {}, escort: { light: 4 }, arrives: c.round + 1 });
    expect(c.powers[0]!.attacked).toBe(false);
    expect(c.powers[ally]!.helpFrom).toBe(c.round + 3);
    expect(c.log.at(-1)!.text).toBe(`${c.powers[ally]!.name} sent 6 supply wagons towards ${c.provinces[p]!.name}.`);
  });

  it("troops come from the ally's largest garrison, only kinds your age fields, with a general", () => {
    const { c, p, ally } = allyCampaign();
    const src = allyGarrisons(c, ally, { light: 20, cavalry: 10 });
    expect(applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'troops', escort: {} })).toEqual({ ok: true });
    expect(c.convoy!.troops).toEqual({ light: 6, general: 1 });
    expect(c.convoy!.source).toBe(src);
    expect(c.provinces[src]!.garrison).toEqual({ light: 14, cavalry: 10 });
    expect(c.log.at(-1)!.text).toBe(`${c.powers[ally]!.name} sent a general and 6 soldiers towards ${c.provinces[p]!.name}.`);
  });

  it('an ally that would be left under a quarter of its cap cannot spare troops', () => {
    const { c, p, ally } = allyCampaign();
    allyGarrisons(c, ally, { light: 16 });
    expect(validateCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'troops', escort: {} })).toEqual({
      ok: false,
      reason: `${c.powers[ally]!.name} cannot spare troops`,
    });
  });

  it('help is refused away from the border, for a non-ally, with a convoy on the road, and within the cooldown', () => {
    const { c, p, enemy, ally } = allyCampaign();
    const name = c.powers[ally]!.name;
    expect(validateCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally: enemy, help: 'supplies', escort: {} })).toEqual({ ok: false, reason: 'Not your ally' });
    expect(validateCampaignCommand(c, 0, { kind: 'askHelp', province: enemyNext(c, p, enemy), ally, help: 'supplies', escort: {} })).toEqual({
      ok: false,
      reason: 'Not your province',
    });
    const cap = c.provinces[c.powers[0]!.capital]!;
    for (const j of [...cap.land, ...cap.sea]) c.provinces[j]!.owner = 0;
    expect(validateCampaignCommand(c, 0, { kind: 'askHelp', province: cap.id, ally, help: 'supplies', escort: {} })).toEqual({
      ok: false,
      reason: 'Only a province with an enemy next door can ask for help',
    });
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: {} });
    expect(validateCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: {} })).toEqual({ ok: false, reason: 'A convoy is already on the road' });
    c.convoy = null;
    expect(validateCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: {} })).toEqual({ ok: false, reason: `${name} can help again in 3 turns` });
  });

  it('the escort cannot move or attack while the convoy is on the road', () => {
    const { c, p, enemy, ally } = allyCampaign();
    const to = enemyNext(c, p, enemy);
    expect(validateCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 11 } })).toEqual({ ok: false, reason: 'Not that many units there' });
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 4 } });
    expect(validateCampaignCommand(c, 0, { kind: 'attack', from: p, to, army: { light: 7 } })).toEqual({ ok: false, reason: 'Those units have already moved this turn' });
    expect(validateCampaignCommand(c, 0, { kind: 'attack', from: p, to, army: { light: 6 } })).toEqual({ ok: true });
  });

  it('breaking the alliance cancels the convoy: the soldiers go back and the escort is free', () => {
    const { c, p, enemy, ally } = allyCampaign();
    const src = allyGarrisons(c, ally, { light: 20, cavalry: 10 });
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'troops', escort: { light: 4 } });
    expect(applyCampaignCommand(c, 0, { kind: 'breakAlliance', power: ally })).toEqual({ ok: true });
    expect(c.convoy).toBeNull();
    expect(c.provinces[src]!.garrison).toEqual({ light: 20, cavalry: 10 });
    expect(validateCampaignCommand(c, 0, { kind: 'attack', from: p, to: enemyNext(c, p, enemy), army: { light: 10 } })).toEqual({ ok: true });
    expect(c.log.at(-1)!.text).toBe(`${c.powers[ally]!.name}'s convoy to ${c.provinces[p]!.name} turned back.`);
  });
});

/** The enemy provinces next to `p` (neither the player's nor an ally's). */
const enemiesNext = (c: Campaign, p: number) =>
  [...c.provinces[p]!.land, ...c.provinces[p]!.sea].map((j) => c.provinces[j]!).filter((q) => q.owner !== 0 && !c.allies.includes(q.owner));

/** A convoy asked for at `p`, arriving now. */
function arriving(help: 'supplies' | 'troops', escort = { light: 4 }) {
  const t = allyCampaign();
  const { c, p, ally } = t;
  if (help === 'troops') allyGarrisons(c, ally, { light: 30 });
  const r = applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help, escort });
  if (!r.ok) throw new Error(r.reason);
  c.round = c.convoy!.arrives;
  return t;
}

describe('a convoy arriving', () => {
  it('with no enemy troops next door the convoy arrives safely: wagons become stores', () => {
    const { c, p, ally } = arriving('supplies');
    for (const q of enemiesNext(c, p)) q.garrison = {};
    convoyArrives(c);
    expect(c.pending).toBeNull();
    expect(c.convoy).toBeNull();
    expect(c.provinces[p]!.stores).toBe(6);
    expect(c.log.at(-1)!.text).toBe(`${c.powers[ally]!.name}'s supplies reached ${c.provinces[p]!.name}.`);
  });

  it('the strongest enemy neighbour ambushes with 40% of its garrison, rounded up by kind', () => {
    const { c, p, enemy, ally } = arriving('supplies');
    for (const q of enemiesNext(c, p)) q.garrison = { light: 1 };
    const q = c.provinces[enemyNext(c, p, enemy)]!;
    q.garrison = { light: 9, ranged: 5 };
    convoyArrives(c);
    expect(c.convoy).toBeNull();
    expect(c.pending).toEqual({
      from: q.id,
      to: p,
      attacker: enemy,
      defender: 0,
      army: { light: 4, ranged: 2 },
      kind: 'rescue',
      rescue: { ally, help: 'supplies', wagons: 6, troops: {}, escort: { light: 4 } },
    });
    expect(q.garrison).toEqual({ light: 5, ranged: 3 });
    expect(c.provinces[p]!.garrison).toEqual({ light: 6, ranged: 6 });
    expect(c.log.at(-1)!.text).toBe(`${c.powers[enemy]!.name} ambushed ${c.powers[ally]!.name}'s convoy near ${c.provinces[p]!.name}.`);
  });

  it('an escort cut down before arrival takes only what is left', () => {
    const { c, p } = arriving('supplies');
    for (const q of enemiesNext(c, p)) q.garrison = { light: 3 };
    c.provinces[p]!.garrison = { light: 2 };
    convoyArrives(c);
    expect(c.pending!.rescue!.escort).toEqual({ light: 2 });
    expect(c.provinces[p]!.garrison).toEqual({});
  });

  it('a convoy to a fallen province, or from a former ally, turns back', () => {
    for (const how of ['fallen', 'former'] as const) {
      const { c, p, enemy, ally } = arriving('supplies');
      if (how === 'fallen') c.provinces[p]!.owner = enemy;
      else c.allies = [];
      convoyArrives(c);
      expect(c.convoy).toBeNull();
      expect(c.pending).toBeNull();
      expect(c.log.at(-1)!.text).toBe(`${c.powers[ally]!.name}'s convoy to ${c.provinces[p]!.name} turned back.`);
    }
  });

  it('rescue odds: the ambush against escort and troops, with no forts', () => {
    const { c, p, enemy } = arriving('troops');
    for (const q of enemiesNext(c, p)) q.garrison = { light: 10 };
    c.provinces[p]!.forts = 3;
    convoyArrives(c);
    const b = c.pending!;
    expect(rescueSide(b)).toEqual({ light: 10, general: 1 });
    const a = armyStrength(c, enemy, b.army);
    const d = armyStrength(c, 0, rescueSide(b));
    expect(odds(c, b)).toBeCloseTo(a ** 2.5 / (a ** 2.5 + d ** 2.5));
  });

  it('auto-resolve: a win delivers the whole convoy, a loss delivers nothing', () => {
    for (const help of ['supplies', 'troops'] as const) {
      const seen = new Set<string>();
      for (let k = 0; k < 60 && seen.size < 2; k++) {
        const { c, p } = arriving(help);
        for (const q of enemiesNext(c, p)) q.garrison = { light: 10 };
        convoyArrives(c);
        for (let i = 0; i < k; i++) nextFloat(c.rng);
        const b = c.pending!;
        const r = autoResolve(c, b);
        applyBattleResult(c, b, r);
        const q = c.provinces[p]!;
        if (r.winner === 'defender') {
          expect(r.arrived).toEqual({ wagons: b.rescue!.wagons, troops: b.rescue!.troops });
          expect(help === 'supplies' ? q.stores : (q.garrison.general ?? 0)).toBe(help === 'supplies' ? 6 : 1);
        } else {
          expect(r.arrived).toEqual({ wagons: 0, troops: {} });
          expect(q.stores).toBe(0);
          expect(q.garrison.general).toBeUndefined();
        }
        seen.add(r.winner);
      }
      expect(seen.size).toBe(2);
    }
  });

  it('survivors coming home never overfill the province', () => {
    const { c, p } = arriving('troops');
    for (const q of enemiesNext(c, p)) q.garrison = { light: 10 };
    const q = c.provinces[p]!;
    q.garrison = { light: capOf(c, q) - 1 };
    convoyArrives(c);
    const b = c.pending!;
    applyBattleResult(c, b, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 4 }, fortsLeft: 0, arrived: { wagons: 0, troops: b.rescue!.troops } });
    expect(armySize(q.garrison)).toBe(capOf(c, q));
  });

  it("the convoy arrives at the start of the player's next turn", () => {
    const { c, p, ally } = allyCampaign();
    // no enemy spies stopping the round before the convoy arrives
    for (const w of c.powers) w.spyFrom = 99;
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: {} });
    applyCampaignCommand(c, 0, { kind: 'endTurn' });
    advance(c);
    expect(c.turn === 0 || c.pending !== null).toBe(true);
    expect(c.convoy).toBeNull();
    expect(c.log.some((e) => e.kind === 'convoy')).toBe(true);
  });

  it('troops arriving at a full province: nothing joins, and the log says so', () => {
    const { c, p, ally } = arriving('troops');
    for (const q of enemiesNext(c, p)) q.garrison = {};
    const q = c.provinces[p]!;
    q.garrison = { light: capOf(c, q) };
    convoyArrives(c);
    expect(q.garrison.general).toBeUndefined();
    expect(c.log.at(-1)!.text).toBe(`${c.powers[ally]!.name}'s general and soldiers reached ${q.name}, but ${q.name} had no room for them.`);
  });

  it('with little room, the general joins before his soldiers', () => {
    const { c, p } = arriving('troops');
    for (const q of enemiesNext(c, p)) q.garrison = { light: 10 };
    const q = c.provinces[p]!;
    q.garrison = { light: capOf(c, q) - 1 };
    convoyArrives(c);
    const b = c.pending!;
    applyBattleResult(c, b, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 3 }, fortsLeft: 0, arrived: { wagons: 0, troops: b.rescue!.troops } });
    expect(q.garrison.general).toBe(1);
    expect(armySize(q.garrison)).toBe(capOf(c, q));
  });
});
