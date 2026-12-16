/**
 * The gentler campaign on easy and normal: a breathing period with no AI
 * attacks or spies on the player, at most a few a round after it, and cheaper
 * ages for a player behind. Hard is held to its old play in campaign-balance.
 */
import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { resolvePending } from '../src/campaign/battle';
import { GRACE_ROUNDS, HUMAN_ATTACKS_PER_ROUND } from '../src/campaign/config';
import { newCampaign } from '../src/campaign/generate';
import { ageCost, applyCampaignCommand, income, mayRaidPlayer, validateCampaignCommand } from '../src/campaign/rules';
import { topBar } from '../src/campaign/view';
import { CampaignTopBar } from '../src/ui/CampaignPanels';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign, Province } from '../src/campaign/types';
import { LAST_AGE, type Age, type AiDifficulty } from '../src/sim/types';

const SEEDS = [1, 2, 3, 4, 5, 6];
const campaign = (d: AiDifficulty, seed = 1, allAi = false): Campaign => newCampaign({ seed, nation: 'traders', rivals: 5, difficulty: d, startAge: 0, allAi });
const links = (p: Province) => [...p.land, ...p.sea];

/**
 * Plays to `rounds` with the player only ending turns. Per round, the AI
 * attacks and spy missions on the player (a battle waiting against it, or a
 * province of its taken outright) and whether AI powers took provinces from
 * each other.
 */
function watch(c: Campaign, rounds: number): { raids: Map<number, number>; aiWars: number } {
  const raids = new Map<number, number>();
  let aiWars = 0;
  while (c.outcome === 'playing' && c.round <= rounds) {
    if (c.pending) {
      resolvePending(c);
      continue;
    }
    const p = c.powers[c.turn]!;
    if (p.ai === null) {
      applyCampaignCommand(c, p.id, { kind: 'endTurn' });
      continue;
    }
    const owners = c.provinces.map((q) => q.owner);
    const round = c.round;
    if (p.attacked) applyCampaignCommand(c, p.id, { kind: 'endTurn' });
    else aiTurn(c, p.id);
    const lost = c.provinces.some((q, i) => owners[i] === 0 && q.owner !== 0);
    const waiting = c.pending as Campaign['pending'];
    if (lost || (waiting && waiting.defender === 0)) raids.set(round, (raids.get(round) ?? 0) + 1);
    if (c.provinces.some((q, i) => owners[i] !== 0 && owners[i] !== q.owner && q.owner !== 0)) aiWars++;
  }
  return { raids, aiWars };
}

describe('the breathing period and the cap on attacks', () => {
  it('no AI attacks or spies on the player during the breathing period', () => {
    for (const d of ['easy', 'normal'] as const)
      for (const seed of SEEDS) {
        const { raids } = watch(campaign(d, seed), GRACE_ROUNDS[d] - 1);
        expect([...raids.keys()], `${d} seed ${seed}`).toEqual([]);
      }
  });

  it('AI powers still fight each other in the breathing period', () => {
    let wars = 0;
    for (const seed of SEEDS) wars += watch(campaign('easy', seed), GRACE_ROUNDS.easy - 1).aiWars;
    expect(wars).toBeGreaterThan(0);
  });

  it('at most N attacks on the player a round', () => {
    for (const d of ['easy', 'normal'] as const)
      for (const seed of SEEDS) {
        const { raids } = watch(campaign(d, seed), 30);
        for (const [round, n] of raids) expect(n, `${d} seed ${seed} round ${round}`).toBeLessThanOrEqual(HUMAN_ATTACKS_PER_ROUND[d]);
      }
  });

  it('the cap resets with the round', () => {
    const c = campaign('easy');
    c.round = GRACE_ROUNDS.easy + 2;
    c.raidsOnPlayer = { round: c.round, count: 99 };
    expect(mayRaidPlayer(c)).toBe(false);
    c.raidsOnPlayer = { round: c.round - 1, count: 99 };
    expect(mayRaidPlayer(c)).toBe(true);
  });

  it('the player may attack in the breathing period', () => {
    const c = campaign('easy');
    const edge = c.provinces.find((p) => p.owner === 0 && links(p).some((j) => c.provinces[j]!.owner !== 0))!;
    const foe = c.provinces[links(edge).find((j) => c.provinces[j]!.owner !== 0)!]!;
    edge.garrison = { light: 6 };
    edge.fresh = {};
    expect(validateCampaignCommand(c, 0, { kind: 'attack', from: edge.id, to: foe.id, army: { light: 4 } }).ok).toBe(true);
  });

  it('an all-AI campaign has no player to spare', () => {
    const c = campaign('easy', 1, true);
    expect(mayRaidPlayer(c)).toBe(true);
    for (let k = 0; k < 200 && c.outcome === 'playing' && c.round <= 10; k++) {
      if (c.pending) resolvePending(c);
      else aiTurn(c, c.turn);
    }
    expect(c.round).toBeGreaterThan(1);
  });

  it('a version 7 save loads with no raids counted', () => {
    const c = campaign('normal');
    const file = JSON.parse(saveCampaign(c)) as { version: number; campaign: Partial<Campaign> };
    file.version = 7;
    delete file.campaign.raidsOnPlayer;
    expect(loadCampaign(JSON.stringify(file)).raidsOnPlayer).toEqual({ round: 0, count: 0 });
  });
});

describe('catch-up ages', () => {
  const behind = (d: AiDifficulty, aiAge: number, mine = 0): Campaign => {
    const c = campaign(d);
    c.powers[0]!.age = mine as Age;
    c.powers[1]!.age = aiAge as Age;
    return c;
  };

  it("the player's next age is cheaper for each age behind", () => {
    expect(ageCost(behind('easy', 3), 0)).toBe(Math.round(300 * (1 - 0.6)));
    expect(ageCost(behind('easy', 1), 0)).toBe(Math.round(300 * 0.7));
    expect(ageCost(behind('normal', 1), 0)).toBe(Math.round(300 * 0.8));
    expect(ageCost(behind('hard', 3), 0)).toBe(300);
    // an AI power's price is its own
    expect(ageCost(behind('easy', 3), 2)).toBe(300);
  });

  it('no discount when the player leads or is in the last age', () => {
    const c = behind('easy', 1, 2);
    for (const p of c.powers) if (p.id !== 0) p.age = Math.min(p.age, 1) as Age;
    expect(ageCost(c, 0)).toBe(300 + 150 * 2);
    expect(ageCost(behind('easy', 3, LAST_AGE), 0)).toBeNull();
  });

  it('a power out of the game does not count as the leader', () => {
    const c = behind('easy', 3);
    c.powers[1]!.alive = false;
    expect(ageCost(c, 0)).toBe(300);
  });

  it('the top bar says how many rounds to the next age', () => {
    const c = campaign('hard');
    const me = c.powers[0]!;
    const inc = income(c, 0);
    me.treasury = 300 - 2 * inc + 1;
    const bar = topBar(c, 0);
    expect(bar.nextAge).toMatchObject({ cost: 300, ok: false, rounds: 2 });
    expect(renderToStaticMarkup(createElement(CampaignTopBar, { bar, onResearch: () => {}, onEndTurn: () => {}, onMenu: () => {}, onCard: () => {} }))).toContain('Next age in 2 rounds');
    me.treasury = 300 - inc;
    const one = topBar(c, 0);
    expect(one.nextAge?.rounds).toBe(1);
    expect(renderToStaticMarkup(createElement(CampaignTopBar, { bar: one, onResearch: () => {}, onEndTurn: () => {}, onMenu: () => {}, onCard: () => {} }))).toContain('Next age in 1 round');
    me.treasury = 300;
    expect(topBar(c, 0).nextAge?.rounds).toBe(0);
  });
});
