import { describe, expect, it } from 'vitest';
import { aiRefusals, isBorder } from '../src/campaign/ai';
import { launchAttack, resolvePending } from '../src/campaign/battle';
import { allianceAnswer } from '../src/campaign/diplomacy';
import { advance } from '../src/campaign/play';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand, validateCampaignCommand } from '../src/campaign/rules';
import type { Army, Campaign } from '../src/campaign/types';
import { allyCampaign } from './helpers';

const fresh = () => newCampaign({ seed: 3, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });

/** The powers whose provinces touch `power`'s. */
function neighbours(c: Campaign, power: number): number[] {
  const out = new Set<number>();
  for (const p of c.provinces) {
    if (p.owner !== power) continue;
    for (const j of [...p.land, ...p.sea]) if (c.provinces[j]!.owner !== power) out.add(c.provinces[j]!.owner);
  }
  return [...out].sort((a, b) => a - b);
}

/** An AI power that borders the player and another AI power `o`. */
function borderTrio(c: Campaign): { t: number; o: number } {
  for (const w of c.powers) {
    if (w.id === 0) continue;
    const ns = neighbours(c, w.id);
    const o = ns.find((n) => n !== 0);
    if (ns.includes(0) && o !== undefined) return { t: w.id, o };
  }
  throw new Error('no power borders both the player and another');
}

/** Sets every garrison of `power` (or every power, when null) to `army`. */
function garrisons(c: Campaign, power: number | null, army: Army): void {
  for (const p of c.provinces) if (power === null || p.owner === power) p.garrison = { ...army };
}

describe('alliances', () => {
  it('a power accepts when a stronger neighbour threatens it and you are not its greatest threat', () => {
    const c = fresh();
    const { t, o } = borderTrio(c);
    garrisons(c, null, { light: 1 });
    garrisons(c, o, { light: 30 });
    expect(allianceAnswer(c, t)).toEqual({ ok: true });
    expect(applyCampaignCommand(c, 0, { kind: 'propose', power: t })).toEqual({ ok: true });
    expect(c.allies).toEqual([t]);
    expect(c.log.at(-1)!.text).toBe(`${c.powers[t]!.name} agreed to an alliance with you.`);
  });

  it('a power that sees you as its greatest threat refuses, and is not asked again for 3 turns', () => {
    const c = fresh();
    const { t } = borderTrio(c);
    const name = c.powers[t]!.name;
    garrisons(c, null, { light: 1 });
    garrisons(c, 0, { light: 40 });
    expect(applyCampaignCommand(c, 0, { kind: 'propose', power: t })).toEqual({ ok: true });
    expect(c.allies).toEqual([]);
    expect(c.log.at(-1)!.text).toBe(`${name} refused an alliance. ${name} sees you as its greatest threat.`);
    expect(c.powers[t]!.refusedUntil).toBe(c.round + 3);
    c.proposedRound = -1;
    expect(validateCampaignCommand(c, 0, { kind: 'propose', power: t })).toEqual({ ok: false, reason: `${name} refused you lately: ask again in 3 turns` });
  });

  it('a power with no stronger neighbour than itself refuses', () => {
    const c = fresh();
    const { t, o } = borderTrio(c);
    const name = c.powers[t]!.name;
    garrisons(c, null, { light: 1 });
    garrisons(c, o, { light: 5 });
    garrisons(c, t, { light: 40 });
    expect(allianceAnswer(c, t)).toEqual({ ok: false, reason: `${name} fears no one enough to need allies.` });
  });

  it('one proposal per turn, at most two allies, never yourself, an ally or a fallen power', () => {
    const c = fresh();
    const [a, b, d] = [1, 2, 3].map((i) => c.powers[i]!);
    expect(validateCampaignCommand(c, 0, { kind: 'propose', power: 0 })).toEqual({ ok: false, reason: 'Not a power you can ally with' });
    d!.alive = false;
    expect(validateCampaignCommand(c, 0, { kind: 'propose', power: d!.id })).toEqual({ ok: false, reason: 'Not a power you can ally with' });
    c.allies = [a!.id];
    expect(validateCampaignCommand(c, 0, { kind: 'propose', power: a!.id })).toEqual({ ok: false, reason: `${a!.name} is already your ally` });
    c.allies = [a!.id, b!.id];
    expect(validateCampaignCommand(c, 0, { kind: 'propose', power: 4 })).toEqual({ ok: false, reason: 'You already have 2 allies' });
    c.allies = [];
    c.proposedRound = c.round;
    expect(validateCampaignCommand(c, 0, { kind: 'propose', power: a!.id })).toEqual({ ok: false, reason: 'You have already made a proposal this turn' });
  });

  it('breaking an alliance ends it, and no power accepts another for 10 turns', () => {
    const { c, ally } = allyCampaign();
    expect(applyCampaignCommand(c, 0, { kind: 'breakAlliance', power: ally })).toEqual({ ok: true });
    expect(c.allies).toEqual([]);
    expect(c.distrustUntil).toBe(c.round + 10);
    expect(c.log.at(-1)!.text).toBe(`You broke your alliance with ${c.powers[ally]!.name}.`);
    const other = c.powers.find((p) => p.alive && p.ai && p.id !== ally)!.id;
    expect(validateCampaignCommand(c, 0, { kind: 'propose', power: other })).toEqual({ ok: false, reason: 'No power will ally with you for 10 more turns: you broke your word' });
    expect(validateCampaignCommand(c, 0, { kind: 'breakAlliance', power: ally })).toEqual({ ok: false, reason: 'Not your ally' });
  });

  it('allies cannot attack each other', () => {
    const { c, p, enemy } = allyCampaign();
    c.allies = [enemy];
    const to = c.provinces[p]!.land.find((j) => c.provinces[j]!.owner === enemy)!;
    expect(validateCampaignCommand(c, 0, { kind: 'attack', from: p, to, army: { light: 1 } })).toEqual({ ok: false, reason: `You are allied with ${c.powers[enemy]!.name}` });
  });
});

describe('allies in play', () => {
  it('an allied AI never attacks the player, and issues no refused command', () => {
    const { c, p, enemy } = allyCampaign();
    c.allies = [enemy];
    // a weak border, a strong ally next to it: without the alliance it would attack
    c.provinces[p]!.garrison = { light: 1 };
    for (const j of c.provinces[p]!.land) if (c.provinces[j]!.owner === enemy) c.provinces[j]!.garrison = { light: 30 };
    const before = aiRefusals();
    for (let i = 0; i < 400 && c.outcome === 'playing' && c.round < 30; i++) {
      if (c.pending) {
        // (until the final war ends the alliance)
        if (c.allies.includes(enemy)) expect(c.pending.attacker === enemy && c.pending.defender === 0).toBe(false);
        resolvePending(c);
      } else if (c.turn === 0) applyCampaignCommand(c, 0, { kind: 'endTurn' });
      else advance(c);
    }
    expect(aiRefusals()).toBe(before);
  });

  it('an ally does not count your border as a threat', () => {
    const { c, p, enemy } = allyCampaign();
    const q = c.provinces[c.provinces[p]!.land.find((j) => c.provinces[j]!.owner === enemy)!]!;
    for (const j of [...q.land, ...q.sea]) if (c.provinces[j]!.owner !== enemy) c.provinces[j]!.owner = 0;
    c.allies = [];
    expect(isBorder(c, q)).toBe(true);
    c.allies = [enemy];
    expect(isBorder(c, q)).toBe(false);
  });

  it('when only you and your allies remain, the alliances end and the final war is logged', () => {
    const { c, ally } = allyCampaign();
    for (const w of c.powers) if (w.id !== 0 && w.id !== ally) w.alive = false;
    applyCampaignCommand(c, 0, { kind: 'endTurn' });
    expect(c.allies).toEqual([]);
    expect(c.log.some((e) => e.kind === 'finalWar' && e.text === 'The last alliances and treaties end. The final war begins.')).toBe(true);
  });

  it('a fallen ally leaves the alliance', () => {
    const { c, ally } = allyCampaign();
    const cap = c.provinces[c.powers[ally]!.capital]!;
    const x = c.powers.find((w) => w.id !== 0 && w.id !== ally)!.id;
    const j = c.provinces[cap.land[0]!]!;
    j.owner = x;
    j.garrison = { light: 60 };
    j.fresh = {};
    cap.garrison = {};
    cap.forts = 0;
    c.turn = x;
    launchAttack(c, x, { from: j.id, to: cap.id, army: { light: 60 } });
    expect(c.powers[ally]!.alive).toBe(false);
    expect(c.allies).toEqual([]);
  });
});
