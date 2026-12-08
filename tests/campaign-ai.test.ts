import { beforeAll, describe, expect, it } from 'vitest';
import { aiRefusals } from '../src/campaign/ai';
import { resolvePending } from '../src/campaign/battle';
import { newCampaign } from '../src/campaign/generate';
import { advance, playUntil } from '../src/campaign/play';
import { applyCampaignCommand } from '../src/campaign/rules';
import type { Campaign, CampaignSetup } from '../src/campaign/types';

const allAi = (seed: number, rivals: 4 | 5 | 6 = 5, startAge: 0 | 2 | 5 = 0): CampaignSetup => ({ seed, nation: 'traders', rivals, difficulty: 'normal', startAge, allAi: true });

describe('AI-only campaigns', () => {
  const runs: Campaign[] = [];
  beforeAll(() => {
    for (let seed = 1; seed <= 6; seed++) runs.push(newCampaign(allAi(seed)));
    runs.push(newCampaign(allAi(7, 6, 2)));
    for (const c of runs) playUntil(c, 200);
  });

  // the spec: "should usually end with a winner within 60 to 150 rounds"
  it('always end with one power standing, usually within 60 to 150 rounds', () => {
    for (const c of runs) {
      expect(c.winner).toBeGreaterThanOrEqual(0);
      expect(c.outcome).toBe('won');
    }
    const rounds = runs.map((c) => c.round).sort((a, b) => a - b);
    const median = rounds[Math.floor(rounds.length / 2)]!;
    expect(median).toBeGreaterThanOrEqual(60);
    expect(median).toBeLessThanOrEqual(150);
    expect(rounds.filter((r) => r >= 60 && r <= 150).length).toBeGreaterThanOrEqual(rounds.length / 2);
  });

  it('AI powers never issue a refused command', () => {
    expect(aiRefusals()).toBe(0);
  });
});

describe('AI powers', () => {
  it('advance through the ages and fortify', () => {
    const c = newCampaign(allAi(1));
    playUntil(c, 40);
    const alive = c.powers.filter((p) => p.alive);
    const ages = alive.map((p) => p.age).sort((a, b) => a - b);
    expect(ages[Math.floor(ages.length / 2)]).toBeGreaterThanOrEqual(2);
    expect(alive.filter((p) => c.provinces[p.capital]!.forts >= 2).length).toBeGreaterThanOrEqual(alive.length / 2);
  });

  it('a full AI campaign of 150 rounds runs in under 2 seconds', () => {
    const c = newCampaign(allAi(11));
    const t = performance.now();
    playUntil(c, 150);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('advancing play', () => {
  it("stops at the human's turn, and at a battle that involves the human", () => {
    const c = newCampaign({ ...allAi(3), allAi: false });
    expect(applyCampaignCommand(c, 0, { kind: 'endTurn' }).ok).toBe(true);
    advance(c);
    if (c.pending) expect(c.pending.defender).toBe(0);
    else expect(c).toMatchObject({ turn: 0, round: 2 });
  });

  it('keeps a turn report of what the others did since the player last ended a turn', () => {
    const c = newCampaign({ ...allAi(3), allAi: false });
    applyCampaignCommand(c, 0, { kind: 'endTurn' });
    for (let i = 0; i < 30 && c.outcome === 'playing'; i++) {
      advance(c);
      if (c.pending) {
        resolvePending(c);
        continue;
      }
      if (c.turn === 0) {
        expect(c.log.every((e) => e.round >= c.round - 1)).toBe(true);
        applyCampaignCommand(c, 0, { kind: 'endTurn' });
      }
    }
    expect(c.round).toBeGreaterThan(5);
  });

  it('the player losing their capital during AI turns ends the campaign at once', () => {
    const c = newCampaign({ ...allAi(2), allAi: false });
    const me = c.powers[0]!;
    const capital = c.provinces[me.capital]!;
    for (const q of c.provinces) if (q.owner === 0 && q !== capital) q.owner = 1;
    capital.garrison = { light: 1 };
    capital.forts = 0;
    for (const j of [...capital.land, ...capital.sea]) {
      const q = c.provinces[j]!;
      q.owner = 1;
      q.garrison = { light: 40 };
      q.fresh = {};
    }
    c.powers[1]!.age = 3;
    applyCampaignCommand(c, 0, { kind: 'endTurn' });
    for (let i = 0; i < 20 && c.outcome === 'playing'; i++) {
      advance(c);
      if (c.pending) resolvePending(c);
      else if (c.turn === 0) applyCampaignCommand(c, 0, { kind: 'endTurn' });
    }
    expect(c.outcome).toBe('lost');
    const before = JSON.stringify(c);
    advance(c);
    expect(JSON.stringify(c)).toBe(before);
  });
});
