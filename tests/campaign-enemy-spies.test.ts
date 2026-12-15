import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { odds } from '../src/campaign/battle';
import { battleResult, battleSetup } from '../src/campaign/fought';
import { captureCity } from '../src/sim/buildings/cities';
import { Session } from '../src/sim/session';
import { getBuilding, type Unit } from '../src/sim/world';
import { BattlePrompt } from '../src/ui/CampaignPanels';
import { aiTurn } from '../src/campaign/ai';
import { settleBattle } from '../src/campaign/flow';
import { newCampaign } from '../src/campaign/generate';
import { playUntil } from '../src/campaign/play';
import { GRACE_ROUNDS } from '../src/campaign/config';
import { applyCampaignCommand, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign, Power, Province } from '../src/campaign/types';

function campaign(seed = 1): Campaign {
  return newCampaign({ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
}

const links = (p: Province) => [...p.land, ...p.sea];
/** A non-capital province of the player beside an AI power's province, and that power (given the turn and a full treasury). */
function enemyBeside(c: Campaign): { p: Province; a: Power } {
  for (const p of c.provinces) {
    if (p.owner !== 0 || p.level === 3) continue;
    const j = links(p).find((k) => c.provinces[k]!.owner !== 0);
    if (j === undefined) continue;
    const a = c.powers[c.provinces[j]!.owner]!;
    a.treasury = 500;
    c.turn = a.id;
    return { p, a };
  }
  throw new Error('no border');
}
const lowestFrom = (c: Campaign, a: Power, p: Province) => Math.min(...links(p).filter((j) => c.provinces[j]!.owner === a.id));
const refusal = (c: Campaign, power: number, to: number) => {
  const r = validateCampaignCommand(c, power, { kind: 'spy', to });
  return r.ok ? null : r.reason;
};

describe('AI powers send spies', () => {
  it('a new campaign has spyFrom 0 on every power, after helpFrom; a v5 save loads with it', () => {
    for (const w of campaign().powers) {
      expect(w.spyFrom).toBe(0);
      expect(Object.keys(w).indexOf('spyFrom')).toBe(Object.keys(w).indexOf('helpFrom') + 1);
    }
    const file = JSON.parse(saveCampaign(campaign())) as { version: number; campaign: Campaign };
    expect(file.version).toBe(12);
    for (const w of file.campaign.powers) delete (w as Partial<Power>).spyFrom;
    file.version = 5;
    expect(loadCampaign(JSON.stringify(file)).powers.every((w) => w.spyFrom === 0)).toBe(true);
  });

  it("an AI power may send spies into the player's neighbouring province", () => {
    const c = campaign();
    const { p, a } = enemyBeside(c);
    expect(applyCampaignCommand(c, a.id, { kind: 'spy', to: p.id })).toEqual({ ok: true });
    expect(a.treasury).toBe(380);
    expect(a.attacked).toBe(true);
    expect(a.spyFrom).toBe(c.round + 4);
    expect(c.pending).toEqual({ from: lowestFrom(c, a, p), to: p.id, attacker: a.id, defender: 0, army: {}, kind: 'spy' });
    expect(c.log.at(-1)).toMatchObject({ kind: 'attack', province: p.id, text: `${a.name} sent spies into ${p.name}.` });
  });

  it("an AI power's spies are refused, with the reason", () => {
    const c = campaign();
    const { p, a } = enemyBeside(c);
    const other = c.provinces.find((q) => q.owner !== 0 && q.owner !== a.id && links(q).some((j) => c.provinces[j]!.owner === a.id))!;
    expect(refusal(c, a.id, other.id)).toBe('Only you send spies');
    c.allies = [a.id];
    expect(refusal(c, a.id, p.id)).toBe(`You are allied with ${c.powers[0]!.name}`);
    c.allies = [];
    a.spyFrom = c.round + 2;
    expect(refusal(c, a.id, p.id)).toBe('Its spies are not ready for 2 more turns');
    a.spyFrom = 0;
    const cap = c.provinces[c.powers[0]!.capital]!;
    const near = c.provinces[links(cap)[0]!]!;
    near.owner = a.id;
    expect(refusal(c, a.id, cap.id)).toBe('A capital cannot be overthrown');
  });

  it('aiTurn sends spies at the weakest neighbouring province when no attack is worth making', () => {
    const c = campaign();
    c.round = GRACE_ROUNDS[c.setup.difficulty]; // past the player's breathing period
    const { p, a } = enemyBeside(c);
    a.treasury = 100000;
    // so weak a power would offer peace instead (and then send no spies)
    a.offerFrom = 99;
    for (const q of c.provinces) if (q.owner === a.id) q.garrison = {};
    p.garrison = { light: 3 };
    p.fresh = {};
    p.forts = 0;
    aiTurn(c, a.id);
    expect(c.pending).toMatchObject({ kind: 'spy', attacker: a.id, defender: 0, to: p.id });

    const d = campaign();
    const e = enemyBeside(d).a;
    e.treasury = 100000;
    for (const q of d.provinces) if (q.owner === e.id) q.garrison = {};
    for (const q of d.provinces)
      if (q.owner === 0 && links(q).some((j) => d.provinces[j]!.owner === e.id)) {
        q.garrison = { light: 30 };
        q.forts = 3;
      }
    aiTurn(d, e.id);
    expect(d.pending).toBeNull();
    expect(e.spyFrom).toBe(0);
  });

  it('no spies into a province of fewer than 3 soldiers: there are none to turn and take it with', () => {
    const c = campaign();
    const { p, a } = enemyBeside(c);
    a.treasury = 100000;
    // so weak a power would offer peace instead (and then send no spies)
    a.offerFrom = 99;
    for (const q of c.provinces) if (q.owner === a.id) q.garrison = {};
    for (const q of c.provinces)
      if (q.owner === 0 && links(q).some((j) => c.provinces[j]!.owner === a.id)) {
        q.garrison = { light: 30 };
        q.forts = 3;
      }
    p.garrison = { light: 2, general: 1 };
    p.fresh = {};
    p.forts = 0;
    aiTurn(c, a.id);
    expect(c.pending).toBeNull();
    expect(a.spyFrom).toBe(0);
  });

  it('a province whose odds land exactly on the threshold is a target (10 soldiers at normal: 0.5)', () => {
    const c = campaign();
    c.round = GRACE_ROUNDS[c.setup.difficulty]; // past the player's breathing period
    const { p, a } = enemyBeside(c);
    a.treasury = 100000;
    // so weak a power would offer peace instead (and then send no spies)
    a.offerFrom = 99;
    for (const q of c.provinces) if (q.owner === a.id) q.garrison = {};
    for (const q of c.provinces)
      if (q.owner === 0 && links(q).some((j) => c.provinces[j]!.owner === a.id)) {
        q.garrison = { light: 30 };
        q.forts = 3;
      }
    p.garrison = { light: 6, ranged: 4 };
    p.fresh = {};
    p.forts = 0;
    aiTurn(c, a.id);
    expect(c.pending).toMatchObject({ kind: 'spy', attacker: a.id, to: p.id });
  });

  it('AI powers send spies in a real campaign: the price is set aside before recruits', () => {
    let sent = 0;
    for (const seed of [1, 2, 3]) {
      const c = campaign(seed);
      playUntil(c, 40);
      // spyFrom is set by every mission an AI power sends, and outlasts the turn report
      sent += c.powers.filter((w) => w.spyFrom > 0).length;
    }
    expect(sent).toBeGreaterThan(0);
  });

  it('no spies in an all-AI campaign', () => {
    const c = newCampaign({ seed: 4, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0, allAi: true });
    playUntil(c, 40);
    expect(c.powers.every((w) => w.spyFrom === 0)).toBe(true);
  });

  it("the outcome reads from the defender's side", () => {
    const c = campaign();
    const { p, a } = enemyBeside(c);
    applyCampaignCommand(c, a.id, { kind: 'spy', to: p.id });
    const lost = settleBattle(c, { winner: 'attacker', attackerSurvivors: { light: 2 }, defenderSurvivors: {}, fortsLeft: 0 }, false);
    expect(lost.headline).toBe(`${a.name}'s spies overthrew your rule in ${p.name}.`);
    expect(lost.youWon).toBe(false);
    expect(lost.spy).toBeUndefined();
    expect(p.owner).toBe(a.id);
    expect(p.garrison).toEqual({ light: 2 });
    expect(p.seen).not.toBeNull();
    expect(c.log.map((e) => e.text)).toContain(`${a.name}'s spies overthrew your rule in ${p.name}.`);

    const d = campaign();
    const b = enemyBeside(d);
    applyCampaignCommand(d, b.a.id, { kind: 'spy', to: b.p.id });
    const held = settleBattle(d, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { ...b.p.garrison }, fortsLeft: b.p.forts }, false);
    expect(held.headline).toBe(`You caught ${b.a.name}'s spies in ${b.p.name}.`);
    expect(held.youWon).toBe(true);
    expect(b.p.owner).toBe(0);
    expect(b.p.alertUntil).toBe(d.round + 4);
    expect(d.log.map((e) => e.text)).toContain(`You caught ${b.a.name}'s spies in ${b.p.name}.`);
  });
});

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replaceAll('&#x27;', "'");
const none = () => {};

describe('an enemy spy mission on screen and in battle', () => {
  /** An AI power's spies sent into a province of five lights and two ranged. */
  function sent() {
    const c = campaign();
    const { p, a } = enemyBeside(c);
    p.garrison = { light: 5, ranged: 2 };
    p.fresh = {};
    p.forts = 1;
    expect(applyCampaignCommand(c, a.id, { kind: 'spy', to: p.id })).toEqual({ ok: true });
    return { c, p, a };
  }

  it('the enemy spy prompt states the defence', () => {
    const { c, p, a } = sent();
    const b = c.pending!;
    const o = odds(c, b);
    const out = html(createElement(BattlePrompt, { c, battle: b, odds: o, onFight: none, onAuto: none }));
    for (const t of [
      `Enemy spies in ${p.name}`,
      `${a.name}'s spies are hiding in ${p.name}. Only your soldiers within 4 tiles can see them; your city and forts cannot. Hold out for 20:00, or catch every spy.`,
      'Five spies and a hideout',
      'Soldiers they turn become theirs',
      `Your chance by auto-resolve: ${Math.round(100 * (1 - o))}%`,
      '>Fight<',
      'Auto-resolve',
    ])
      expect(out).toContain(t);
    expect(out).not.toContain('Spy mission in');
  });

  it('retreating from an enemy spy mission withdraws the survivors next door', () => {
    const { c, p } = sent();
    const total = () => c.provinces.filter((q) => q.owner === 0).reduce((n, q) => n + Object.values(q.garrison).reduce((m, k) => m + (k ?? 0), 0), 0);
    const before = total();
    settleBattle(c, { winner: 'attacker', attackerSurvivors: {}, defenderSurvivors: { light: 5, ranged: 2 }, fortsLeft: 1, retreat: 'defender' }, true);
    expect(p.owner).not.toBe(0);
    expect(total()).toBe(before);
  });

  it("a fought enemy spy mission counts the AI's turned soldiers and the player's survivors", () => {
    const { c } = sent();
    const setup = battleSetup(c, c.pending!);
    expect(setup.battle).toMatchObject({ goal: 'spy', attacker: 1 });
    expect(setup.players[0]!.ai).toBeUndefined();
    const s = new Session(setup);
    const w = s.world;
    const lights = [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === 0 && e.kind === 'light').slice(0, 2);
    for (const u of lights) u.owner = 1;
    captureCity(w, getBuilding(w, w.battle!.city)!, 1);
    s.step();
    expect(w.victory).toMatchObject({ winner: 1, reason: 'taken' });
    const r = battleResult(c, c.pending!, w);
    expect(r).toMatchObject({ winner: 'attacker', attackerSurvivors: { light: 2 }, defenderSurvivors: { light: 3, ranged: 2 } });
  });
});
