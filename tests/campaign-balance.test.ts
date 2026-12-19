/**
 * Campaign balance: whole campaigns played out by the AI powers, the player
 * either doing nothing ('passive'), never attacking but buying ages, wonders,
 * province levels, forts and troops ('builder'), or playing its turns by the normal
 * AI's rules ('ai-like'), also with its cards ('cards'), and with peace and trade
 * too ('diplomat'); a 'rescuer' plays like the AI and answers each warning of
 * attack with a relief column; a 'dealer' plays like a diplomat and takes every
 * offer a rival makes it, and pays every demand it can; a 'trader' is a builder that makes peace and trades. Hard is pinned to how it played before easy and normal
 * were made gentler; easy and normal are held to their targets.
 */
import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { armySize } from '../src/campaign/army';
import { resolvePending } from '../src/campaign/battle';
import { onDuty } from '../src/campaign/convoy';
import { newCampaign } from '../src/campaign/generate';
import { callOffReason } from '../src/campaign/muster';
import { acceptWhy, applyCampaignCommand } from '../src/campaign/rules';
import { CAMPAIGN_UNITS, RECRUITABLE, type Army, type Campaign, type CampaignSetup } from '../src/campaign/types';
import type { Age, AiDifficulty } from '../src/sim/types';
import { campaignSetupFrom } from '../src/ui/CampaignStart';
import { useCards } from './campaignCardPlayer';
import { useDiplomacy } from './campaignTradePlayer';

type Policy = 'passive' | 'builder' | 'trader' | 'ai-like' | 'cards' | 'diplomat' | 'rescuer' | 'dealer';

/** The player takes every rival's offer, and pays every demand, that it can. */
function takeDeals(c: Campaign): void {
  for (const d of [...c.deals]) if (acceptWhy(c, d) === null) applyCampaignCommand(c, 0, { kind: 'answerDeal', power: d.power, accept: true });
}

/** The player answers the first warning of attack it can with every ready unit of its strongest neighbouring province, auto-resolved. */
function answerWarnings(c: Campaign): void {
  for (const m of c.musters) {
    if (callOffReason(c, m)) continue;
    const to = c.provinces[m.to]!;
    let best = -1;
    let army: Army = {};
    for (const j of [...to.land, ...to.sea]) {
      const q = c.provinces[j]!;
      if (q.owner !== 0) continue;
      const duty = onDuty(c, q.id);
      const ready: Army = {};
      for (const k of CAMPAIGN_UNITS) {
        const n = (q.garrison[k] ?? 0) - (q.fresh[k] ?? 0) - (duty[k] ?? 0);
        if (n > 0) ready[k] = n;
      }
      if (armySize(ready) > armySize(army)) {
        best = q.id;
        army = ready;
      }
    }
    if (best >= 0 && applyCampaignCommand(c, 0, { kind: 'relief', to: m.to, from: best, army }).ok) {
      resolvePending(c);
      return;
    }
  }
}
const SEEDS = [1, 2, 3, 4, 5, 6];

/** How a campaign went: its end and round, and every 10 rounds the player's age, the leading AI's age and the player's provinces. */
export function simulate(d: AiDifficulty, policy: Policy, seed: number, setup: CampaignSetup = { seed, nation: 'traders', rivals: 5, difficulty: d, startAge: 0 }): string {
  const c = newCampaign(setup);
  const marks: string[] = [];
  let lastRound = -1;
  while (c.outcome === 'playing' && c.round <= 60) {
    if (c.round !== lastRound && c.round % 10 === 0) {
      lastRound = c.round;
      const me = c.powers[0]!;
      const others = c.powers.filter((p) => p.id !== 0 && p.alive);
      const mine = c.provinces.filter((q) => q.owner === 0).length;
      marks.push(`r${c.round}: age ${me.age} vs maxAI ${Math.max(...others.map((p) => p.age))} prov ${mine}`);
    }
    if (c.pending) resolvePending(c);
    else if (c.powers[c.turn]!.ai === null) {
      if (policy === 'passive') applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
      else if (policy === 'builder' || policy === 'trader') {
        if (policy === 'trader') useDiplomacy(c);
        applyCampaignCommand(c, 0, { kind: 'research' });
        for (const q of c.provinces.filter((p) => p.owner === 0)) {
          for (let age = c.powers[0]!.age; age >= 0; age--) applyCampaignCommand(c, 0, { kind: 'wonder', province: q.id, age: age as Age });
          applyCampaignCommand(c, 0, { kind: 'build', province: q.id });
          if (c.round <= 8) continue;
          applyCampaignCommand(c, 0, { kind: 'fortify', province: q.id });
          for (const unit of [...RECRUITABLE].reverse()) applyCampaignCommand(c, 0, { kind: 'recruit', province: q.id, unit, count: 4 });
        }
        applyCampaignCommand(c, 0, { kind: 'endTurn' });
      } else {
        const t = c.turn;
        const r = c.round;
        if (policy === 'diplomat' || policy === 'dealer') useDiplomacy(c);
        if (policy === 'cards' || policy === 'diplomat' || policy === 'dealer') useCards(c);
        if (policy === 'rescuer') answerWarnings(c);
        if (policy === 'dealer') takeDeals(c);
        aiTurn(c, 0, 'normal');
        if (c.turn === t && c.round === r && !c.pending) applyCampaignCommand(c, 0, { kind: 'endTurn' });
      }
    } else {
      const p = c.powers[c.turn]!;
      if (p.attacked) applyCampaignCommand(c, p.id, { kind: 'endTurn' });
      else aiTurn(c, p.id);
    }
  }
  return `${c.outcome} at round ${c.round} | ${marks.join(' | ')}`;
}

/** Hard, as it played before the gentler easy and normal: it must not change. */
const HARD: Record<'passive' | 'ai-like', string[]> = {
  passive: [
    'lost at round 40 | r10: age 0 vs maxAI 4 prov 1 | r20: age 0 vs maxAI 7 prov 1 | r30: age 0 vs maxAI 7 prov 1 | r40: age 0 vs maxAI 7 prov 1',
    'lost at round 8 | ',
    'lost at round 22 | r10: age 0 vs maxAI 4 prov 5 | r20: age 0 vs maxAI 7 prov 3',
    'lost at round 13 | r10: age 0 vs maxAI 7 prov 1',
    'lost at round 26 | r10: age 0 vs maxAI 7 prov 4 | r20: age 0 vs maxAI 7 prov 1',
    'lost at round 30 | r10: age 0 vs maxAI 4 prov 7 | r20: age 0 vs maxAI 7 prov 7 | r30: age 0 vs maxAI 7 prov 4',
  ],
  'ai-like': [
    'lost at round 13 | r10: age 1 vs maxAI 5 prov 3',
    'lost at round 52 | r10: age 5 vs maxAI 5 prov 15 | r20: age 7 vs maxAI 7 prov 16 | r30: age 7 vs maxAI 7 prov 16 | r40: age 7 vs maxAI 7 prov 16 | r50: age 7 vs maxAI 7 prov 15',
    'won at round 52 | r10: age 4 vs maxAI 4 prov 12 | r20: age 7 vs maxAI 7 prov 13 | r30: age 7 vs maxAI 7 prov 18 | r40: age 7 vs maxAI 7 prov 21 | r50: age 7 vs maxAI 7 prov 28',
    'lost at round 15 | r10: age 2 vs maxAI 5 prov 6',
    'lost at round 18 | r10: age 3 vs maxAI 7 prov 7',
    'playing at round 61 | r10: age 5 vs maxAI 5 prov 13 | r20: age 7 vs maxAI 7 prov 16 | r30: age 7 vs maxAI 7 prov 20 | r40: age 7 vs maxAI 7 prov 25 | r50: age 7 vs maxAI 7 prov 26 | r60: age 7 vs maxAI 7 prov 30',
  ],
};

describe('campaign balance', () => {
  it('hard plays out exactly as before', () => {
    for (const policy of ['passive', 'ai-like'] as const) expect(SEEDS.map((s) => simulate('hard', policy, s))).toEqual(HARD[policy]);
  }, 120000);

  /** Seeds where the campaign was not lost by round `by`. */
  const heldTo = (d: AiDifficulty, policy: Policy, by: number) =>
    SEEDS.filter((s) => {
      const m = /^lost at round (\d+)/.exec(simulate(d, policy, s));
      return !m || Number(m[1]) > by;
    }).length;

  it('normal: a player who plays like the AI holds out to round 30 in at least 4 of 6', () => {
    expect(heldTo('normal', 'ai-like', 30)).toBeGreaterThanOrEqual(4);
  }, 120000);

  it('easy: a player who plays like the AI holds out to round 30 in at least 5 of 6', () => {
    expect(heldTo('easy', 'ai-like', 30)).toBeGreaterThanOrEqual(5);
  }, 120000);

  it('easy: a player who does nothing is not lost before round 15', () => {
    expect(heldTo('easy', 'passive', 14)).toBe(6);
  }, 120000);
});

/** As the start screen sets it up: free land, province levels, regions, wonders, cards, trade, pacts between rivals, the bonus for not attacking and a turn limit. */
describe('campaign balance with free land', () => {
  const play = (d: AiDifficulty, policy: Policy, seeds = SEEDS) => seeds.map((s) => simulate(d, policy, s, campaignSetupFrom('traders', 5, d, 0, s)));
  const lostAt = (line: string) => Number(/^lost at round (\d+)/.exec(line)?.[1] ?? Infinity);

  it('easy: a player who plays like the AI wins at least 4 of 6; one who does nothing wins none', () => {
    expect(play('easy', 'ai-like').filter((l) => l.startsWith('won')).length).toBeGreaterThanOrEqual(4);
    expect(play('easy', 'passive').filter((l) => l.startsWith('won'))).toEqual([]);
  }, 120000);

  // over 336 campaigns: about half won, 3 in 100 lost before round 25
  it('normal: a player who plays like the AI wins about half of 48, and seldom falls before round 25', () => {
    const out = play('normal', 'ai-like', [...Array(48).keys()].map((i) => i + 1));
    const won = out.filter((l) => l.startsWith('won')).length;
    expect(won).toBeGreaterThanOrEqual(17);
    expect(won).toBeLessThanOrEqual(33);
    expect(out.filter((l) => lostAt(l) < 25).length).toBeLessThanOrEqual(4);
  }, 120000);

  // over 960 campaigns: 62 in 100 won with cards, 51 without
  it('normal: playing cards as well wins about 6 in 10 of 48', () => {
    const won = play('normal', 'cards', [...Array(48).keys()].map((i) => i + 1)).filter((l) => l.startsWith('won')).length;
    expect(won).toBeGreaterThanOrEqual(21);
    expect(won).toBeLessThanOrEqual(39);
  }, 120000);

  // over 960 campaigns: 79 in 100 won with peace and trade, 77 with peace alone
  it('normal: making peace and trading as well wins most of 48, not all', () => {
    const won = play('normal', 'diplomat', [...Array(48).keys()].map((i) => i + 1)).filter((l) => l.startsWith('won')).length;
    expect(won).toBeGreaterThanOrEqual(29);
    expect(won).toBeLessThanOrEqual(46);
  }, 120000);

  // 48 campaigns: 41 won answering warnings, 30 without (auto-resolved here; in play the player fights each rescue)
  it('normal: answering warnings helps, not wildly', () => {
    const seeds = [...Array(48).keys()].map((i) => i + 1);
    const won = (p: Policy) => play('normal', p, seeds).filter((l) => l.startsWith('won')).length;
    const rescuer = won('rescuer');
    expect(rescuer).toBeGreaterThanOrEqual(won('ai-like'));
    expect(rescuer).toBeLessThanOrEqual(46);
  }, 240000);

  // 48 campaigns: 43 won taking every offer and paying every demand, 42 making peace and trading without them
  it("normal: taking rivals' offers helps, not wildly", () => {
    const seeds = [...Array(48).keys()].map((i) => i + 1);
    const won = (p: Policy) => play('normal', p, seeds).filter((l) => l.startsWith('won')).length;
    const dealer = won('dealer');
    const plain = won('diplomat');
    expect(dealer).toBeGreaterThanOrEqual(plain - 2);
    expect(dealer).toBeLessThanOrEqual(46);
  }, 240000);

  it('easy and normal: a player who builds up and raises wonders but never attacks wins none, trading or not', () => {
    for (const d of ['easy', 'normal'] as const) for (const p of ['builder', 'trader'] as const) expect(play(d, p).filter((l) => l.startsWith('won'))).toEqual([]);
  }, 120000);
});
