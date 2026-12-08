import { describe, expect, it } from 'vitest';
import { applyBattleResult, armyStrength, attackStrength, autoResolve, defenceStrength, odds, unitStrength } from '../src/campaign/battle';
import { SIEGE_PER_FORT } from '../src/campaign/config';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand } from '../src/campaign/rules';
import { allyCampaign } from './helpers';
import type { Army, BattleResult, Campaign, PendingBattle, Province } from '../src/campaign/types';

function campaign(seed = 1): Campaign {
  const c = newCampaign({ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
  for (const p of c.powers) p.nation = 'traders';
  return c;
}

const links = (p: Province) => [...p.land, ...p.sea];
/** A province of `a` beside one of `b` (b's capital when `capital`), handing `a` the near side if needed. */
function border(c: Campaign, a: number, b: number, capital = false): [Province, Province] {
  const targets = capital ? [c.provinces[c.powers[b]!.capital]!] : c.provinces.filter((q) => q.owner === b && q.level !== 3);
  for (const q of targets)
    for (const j of links(q)) {
      const p = c.provinces[j]!;
      if (p.level === 3 || (p.owner === b && !capital)) continue;
      give(p, a);
      return [p, q];
    }
  throw new Error('no border');
}
/** Hands `q` to power `to`, with whatever else is needed for a clean fixture. */
function give(q: Province, to: number) {
  q.owner = to;
  q.fresh = {};
}
/** Applies a result to a battle made the waiting one first (applyBattleResult accepts only that). */
function settleWaiting(c: Campaign, b: PendingBattle, r: BattleResult): void {
  c.pending = b;
  applyBattleResult(c, b, r);
}
const pending = (from: Province, to: Province, army: Army = { light: 5 }): PendingBattle => ({ from: from.id, to: to.id, attacker: from.owner, defender: to.owner, army, kind: 'conquest' });

describe('strength', () => {
  it('unit strength grows with age; forts and capitals make defence stronger', () => {
    const c = campaign();
    expect(unitStrength('light', 3)).toBeGreaterThan(unitStrength('light', 0));
    expect(unitStrength('cavalry', 1)).toBeGreaterThan(unitStrength('light', 1));
    const [, q] = border(c, 0, 1);
    q.garrison = { light: 10 };
    q.forts = 0;
    const bare = defenceStrength(c, q.id);
    q.forts = 2;
    expect(defenceStrength(c, q.id)).toBeCloseTo(bare * 1.5, 6);
    q.forts = 0;
    q.level = 3;
    expect(defenceStrength(c, q.id)).toBeCloseTo(bare * 1.2, 6);
  });

  it('every SIEGE_PER_FORT siege engines in an attack cancel one fort', () => {
    const c = campaign();
    const [p, q] = border(c, 0, 1);
    q.garrison = { light: 10 };
    q.level = 1;
    q.forts = 0;
    const bare = defenceStrength(c, q.id);
    q.forts = 2;
    expect(defenceStrength(c, q.id, { light: 5, siege: SIEGE_PER_FORT - 1 })).toBeCloseTo(bare * 1.5, 6);
    expect(defenceStrength(c, q.id, { siege: SIEGE_PER_FORT })).toBeCloseTo(bare * 1.25, 6);
    expect(defenceStrength(c, q.id, { siege: 3 * SIEGE_PER_FORT - 1 })).toBeCloseTo(bare, 6);
    expect(odds(c, pending(p, q, { light: 10, siege: 2 * SIEGE_PER_FORT }))).toBeGreaterThan(odds(c, pending(p, q, { light: 10, siege: SIEGE_PER_FORT - 1 })));
  });
});

describe('attacks', () => {
  it('an attack three times stronger takes the province without a battle, at the cost of one fort', () => {
    const c = campaign();
    const [a, q] = border(c, 0, 1);
    a.garrison = { light: 30 };
    q.garrison = { light: 2 };
    q.forts = 1;
    expect(applyCampaignCommand(c, 0, { kind: 'attack', from: a.id, to: q.id, army: { light: 30 } })).toEqual({ ok: true });
    expect(c.pending).toBeNull();
    expect(q).toMatchObject({ owner: 0, garrison: { light: 30 }, fresh: { light: 30 }, forts: 0 });
    expect(a.garrison).toEqual({});
    expect(c.powers[0]!.attacked).toBe(true);
    expect(c.log.map((e) => e.kind)).toContain('surrender');
  });

  it('an attack involving the player waits as a pending battle; one between AI powers resolves at once', () => {
    const c = campaign();
    const [a, q] = border(c, 0, 1);
    a.garrison = { light: 10 };
    q.garrison = { light: 8 };
    applyCampaignCommand(c, 0, { kind: 'attack', from: a.id, to: q.id, army: { light: 10 } });
    expect(c.pending).toEqual({ from: a.id, to: q.id, attacker: 0, defender: 1, army: { light: 10 }, kind: 'conquest' });
    expect(a.garrison).toEqual({});

    const d = campaign();
    const [x, y] = border(d, 1, 2);
    x.garrison = { light: 10 };
    y.garrison = { light: 8 };
    d.turn = 1;
    applyCampaignCommand(d, 1, { kind: 'attack', from: x.id, to: y.id, army: { light: 10 } });
    expect(d.pending).toBeNull();
    expect(d.log.some((e) => e.kind === 'captured' || e.kind === 'held')).toBe(true);

    const e = campaign();
    const [mine, theirs] = border(e, 0, 1);
    theirs.garrison = { light: 10 };
    mine.garrison = { light: 8 };
    e.turn = 1;
    applyCampaignCommand(e, 1, { kind: 'attack', from: theirs.id, to: mine.id, army: { light: 10 } });
    expect(e.pending?.kind).toBe('defence');
  });
});

describe('auto-resolve', () => {
  it('the stronger side usually wins, a close fight costs more, and the same RNG state gives the same result', () => {
    const c = campaign();
    const [a, q] = border(c, 1, 2);
    q.forts = 0;
    const wins = (att: number, def: number) => {
      let n = 0;
      for (let i = 0; i < 200; i++) {
        q.garrison = { light: def };
        if (autoResolve(c, pending(a, q, { light: att })).winner === 'attacker') n++;
      }
      return n;
    };
    expect(wins(20, 10)).toBeGreaterThan(160);
    expect(wins(10, 20)).toBeLessThan(40);
    const lost = (att: number) => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < 200; i++) {
        q.garrison = { light: 10 };
        const r = autoResolve(c, pending(a, q, { light: att }));
        if (r.winner !== 'attacker') continue;
        sum += (att - (r.attackerSurvivors.light ?? 0)) / att;
        n++;
      }
      return sum / n;
    };
    expect(lost(12)).toBeGreaterThan(lost(25));
    q.garrison = { light: 10 };
    const twin = structuredClone(c);
    expect(autoResolve(twin, pending(a, q, { light: 11 }))).toEqual(autoResolve(c, pending(a, q, { light: 11 })));
  });

  it('the odds shown are the chance auto-resolve gives the attacker', () => {
    const c = campaign();
    const [a, q] = border(c, 1, 2);
    q.forts = 0;
    q.level = 1;
    for (const att of [8, 12, 15]) {
      q.garrison = { light: 10 };
      const b = pending(a, q, { light: att });
      const shown = odds(c, b);
      let won = 0;
      for (let i = 0; i < 2000; i++) if (autoResolve(c, b).winner === 'attacker') won++;
      expect(Math.abs(won / 2000 - shown)).toBeLessThan(0.04);
    }
  });

  it('a hopeless attack costs the attacker more units than the defender', () => {
    const c = campaign();
    const [a, q] = border(c, 1, 2);
    q.forts = 0;
    q.level = 1;
    q.garrison = { light: 40 };
    for (let att = 2; att <= 10; att++)
      for (let i = 0; i < 100; i++) {
        const r = autoResolve(c, pending(a, q, { light: att }));
        if (r.winner === 'attacker') continue;
        expect(40 - (r.defenderSurvivors.light ?? 0)).toBeLessThanOrEqual(att - (r.attackerSurvivors.light ?? 0));
      }
  });
});

describe('results', () => {
  it('a won attack fills the province to its cap; the rest go back home as far as there is room', () => {
    const c = campaign();
    const [a, q] = border(c, 0, 1);
    a.garrison = { light: 32 };
    a.fresh = {};
    settleWaiting(c, pending(a, q, { light: 45, ranged: 5 }), { winner: 'attacker', attackerSurvivors: { light: 45, ranged: 5 }, defenderSurvivors: {}, fortsLeft: 0 });
    expect(q.owner).toBe(0);
    expect(q.garrison).toEqual({ light: 40 });
    expect(q.fresh).toEqual({ light: 40 });
    expect(a.garrison).toEqual({ light: 37, ranged: 3 });
    expect(a.fresh).toEqual({ light: 5, ranged: 3 });
    expect(c.pending).toBeNull();
    expect(c.log.map((e) => e.kind)).toContain('captured');
  });

  it('a lost attack returns survivors home; forts left are what the result says', () => {
    const c = campaign();
    const [a, q] = border(c, 0, 1);
    a.garrison = { light: 2 };
    q.forts = 3;
    q.garrison = { light: 6, ranged: 5 };
    settleWaiting(c, pending(a, q, { light: 10 }), { winner: 'defender', attackerSurvivors: { light: 4 }, defenderSurvivors: { ranged: 3 }, fortsLeft: 1 });
    expect(a.garrison).toEqual({ light: 6 });
    expect(q).toMatchObject({ owner: 1, garrison: { ranged: 3 }, forts: 1 });
    expect(c.log.map((e) => e.kind)).toContain('held');
  });

  it('a retreating defender falls back to the neighbour with most room, losing what does not fit', () => {
    const c = campaign();
    const q = c.provinces.find((p) => p.owner === 1 && p.level !== 3 && links(p).filter((j) => c.provinces[j]!.owner === 1).length >= 2)!;
    const [n1, n2] = links(q)
      .map((j) => c.provinces[j]!)
      .filter((p) => p.owner === 1);
    for (const p of c.provinces) if (p.owner === 1 && p !== q && p !== n1 && p !== n2) p.garrison = { light: 40 };
    n1!.level = 1;
    n2!.level = 1;
    n1!.garrison = { light: 35 };
    n2!.garrison = { light: 30 };
    const a = c.provinces.find((p) => p.owner !== 1)!;
    q.garrison = { light: 20 };
    settleWaiting(c, { from: a.id, to: q.id, attacker: a.owner, defender: 1, army: { light: 5 }, kind: 'conquest' }, { winner: 'attacker', attackerSurvivors: { light: 5 }, defenderSurvivors: { light: 15 }, fortsLeft: 0, retreat: 'defender' });
    expect(q.owner).toBe(a.owner);
    expect(n2!.garrison).toEqual({ light: 40 });
    expect(n1!.garrison).toEqual({ light: 35 });
  });

  it('taking a capital eliminates the power and annexes its land with garrisons disbanded', () => {
    const c = campaign();
    const [a, cap] = border(c, 0, 1, true);
    const theirs = c.provinces.filter((p) => p.owner === 1 && p !== cap);
    theirs[0]!.forts = 2;
    settleWaiting(c, pending(a, cap), { winner: 'attacker', attackerSurvivors: { light: 5 }, defenderSurvivors: {}, fortsLeft: 0 });
    expect(c.powers[1]!.alive).toBe(false);
    for (const p of theirs) {
      expect(p.owner).toBe(0);
      expect(p.garrison).toEqual({});
      expect(p.fresh).toEqual({});
    }
    expect(theirs[0]!.forts).toBe(2);
    expect(cap.garrison).toEqual({ light: 5 });
    expect(c.log.map((e) => e.kind)).toContain('eliminated');
    expect(c.outcome).toBe('playing');
  });

  it('the last power standing wins; the player losing their capital ends the campaign as lost', () => {
    const c = campaign();
    for (const p of c.powers.slice(2)) p.alive = false;
    for (const q of c.provinces) if (q.owner >= 2) give(q, 1);
    const [a, cap] = border(c, 0, 1, true);
    settleWaiting(c, pending(a, cap), { winner: 'attacker', attackerSurvivors: { light: 5 }, defenderSurvivors: {}, fortsLeft: 0 });
    expect(c).toMatchObject({ winner: 0, outcome: 'won' });

    const d = campaign();
    const [x, home] = border(d, 1, 0, true);
    settleWaiting(d, pending(x, home), { winner: 'attacker', attackerSurvivors: { light: 5 }, defenderSurvivors: {}, fortsLeft: 0 });
    expect(d.powers[0]!.alive).toBe(false);
    expect(d.outcome).toBe('lost');
  });
});

describe('generals and stores', () => {
  it('a general adds a tenth to his army, and a second adds nothing', () => {
    const c = campaign();
    const age = c.powers[0]!.age;
    const base = armyStrength(c, 0, { light: 10 });
    expect(armyStrength(c, 0, { light: 10, general: 1 })).toBeCloseTo((base + unitStrength('general', age)) * 1.1);
    expect(armyStrength(c, 0, { light: 10, general: 2 })).toBeCloseTo((base + 2 * unitStrength('general', age)) * 1.1);
  });

  it('an attack spends its province stores: +3% strength per wagon', () => {
    const { c, p, enemy } = allyCampaign();
    const q = c.provinces[p]!.land.find((j) => c.provinces[j]!.owner === enemy)!;
    c.provinces[q]!.garrison = { light: 10 };
    c.provinces[p]!.stores = 6;
    expect(applyCampaignCommand(c, 0, { kind: 'attack', from: p, to: q, army: { light: 8 } })).toEqual({ ok: true });
    expect(c.pending!.stores).toBe(6);
    expect(c.provinces[p]!.stores).toBe(0);
    expect(attackStrength(c, c.pending!)).toBeCloseTo(armyStrength(c, 0, c.pending!.army) * 1.18);
  });

  it('a province that falls loses its stores', () => {
    const { c, p, enemy } = allyCampaign();
    const q = c.provinces[p]!.land.find((j) => c.provinces[j]!.owner === enemy)!;
    c.provinces[q]!.garrison = { light: 10 };
    c.provinces[q]!.stores = 4;
    applyCampaignCommand(c, 0, { kind: 'attack', from: p, to: q, army: { light: 8 } });
    const b = c.pending!;
    applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: { light: 5 }, defenderSurvivors: {}, fortsLeft: 0 });
    expect(c.provinces[q]!.owner).toBe(0);
    expect(c.provinces[q]!.stores).toBe(0);
  });
});
