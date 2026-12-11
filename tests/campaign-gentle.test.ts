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
import { applyCampaignCommand, mayRaidPlayer, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign, Province } from '../src/campaign/types';
import type { AiDifficulty } from '../src/sim/types';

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
