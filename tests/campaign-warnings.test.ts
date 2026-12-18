/** Warnings of attack (easy and normal): a rival musters a turn before it attacks the player or an ally beside the player. */
import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { callOffReason, warns } from '../src/campaign/muster';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign, Province } from '../src/campaign/types';
import { threatened } from './campaignThreat';

const links = (q: Province) => [...q.land, ...q.sea];

/** The rival's next turn, a round later. */
function nextTurn(c: Campaign): void {
  c.round++;
  c.turn = 1;
  c.powers[1]!.attacked = false;
  c.raidsOnPlayer = { round: 0, count: 0 };
  for (const x of c.provinces) if (x.owner === 1) x.fresh = {};
  aiTurn(c, 1);
}

describe('musters', () => {
  it('a rival musters against the player instead of attacking, and attacks on its next turn', () => {
    const { c, p, q, att } = threatened();
    aiTurn(c, 1);
    expect(c.pending).toBeNull();
    expect(c.musters).toHaveLength(1);
    expect(c.musters[0]).toMatchObject({ attacker: 1, from: q.id, to: p.id, defender: 0, round: c.round });
    expect(c.log.find((e) => e.kind === 'muster')?.text).toBe(`${att} is massing troops at ${q.name} to attack ${p.name} next turn.`);
    expect(c.powers[1]!.attacked).toBe(false);
    nextTurn(c);
    expect(c.pending).toMatchObject({ kind: 'defence', from: q.id, to: p.id, attacker: 1 });
    expect(c.musters).toEqual([]);
  });

  it('hard, and attacks between rivals, are never warned', () => {
    const hard = threatened('hard');
    expect(warns(hard.c, 1, hard.p.id)).toBe(false);
    aiTurn(hard.c, 1);
    expect(hard.c.pending).toMatchObject({ kind: 'defence', to: hard.p.id });
    const { c, q } = threatened();
    const rivalOwn = c.provinces.find((x) => x.owner === 2)!;
    expect(warns(c, 1, rivalOwn.id)).toBe(false);
    expect(warns(c, 0, q.id)).toBe(false);
    delete c.setup.warnings;
    expect(warns(c, 1, threatened().p.id)).toBe(false);
  });

  it("an ally's province next to the player is warned; one far from the player is not", () => {
    const { c, p } = threatened();
    const near = c.provinces[links(p).find((j) => c.provinces[j]!.owner !== 0 && c.provinces[j]!.owner !== 1) ?? -1];
    const far = c.provinces.find((x) => x.owner !== 0 && !links(x).some((j) => c.provinces[j]!.owner === 0))!;
    const ally = 2;
    c.allies = [ally];
    if (near) near.owner = ally;
    far.owner = ally;
    if (near) expect(warns(c, 1, near.id)).toBe(true);
    expect(warns(c, 1, far.id)).toBe(false);
  });

  it('a muster is called off when its target changes hands, peace or a truce comes, its province is lost, or its army is gone', () => {
    const cases: [string, (s: ReturnType<typeof threatened>) => void, string][] = [
      ['target', (s) => (s.p.owner = 3), 'changed hands'],
      ['peace', (s) => (s.c.treaties = [{ power: 1, payer: -1, since: s.c.round, breaker: -1 }]), 'it is at peace with you'],
      ['truce', (s) => (s.c.cards!.truces = [{ power: 1, until: s.c.round + 5 }]), 'your truce holds'],
      ['province', (s) => (s.q.owner = 3), 'was lost'],
      ['army', (s) => (s.q.garrison = {}), 'it has no army left'],
    ];
    for (const [name, change, reason] of cases) {
      const s = threatened();
      aiTurn(s.c, 1);
      change(s);
      expect(callOffReason(s.c, s.c.musters[0]!), name).toContain(reason);
      const logged = s.c.log.length;
      nextTurn(s.c);
      expect(s.c.musters, name).toEqual([]);
      expect(s.c.pending?.to === s.p.id && s.c.pending.attacker === 1, name).toBe(false);
      expect(s.c.log.slice(logged).some((e) => e.text.startsWith(`${s.att} called off its attack on ${s.p.name}: `)), name).toBe(true);
    }
  });

  it('a muster goes ahead with what is left of its army', () => {
    const { c, p, q } = threatened();
    aiTurn(c, 1);
    const mustered = c.musters[0]!.army.heavy ?? 0;
    q.garrison = { heavy: Math.floor(mustered / 2) + 1 };
    nextTurn(c);
    expect(c.pending).toMatchObject({ kind: 'defence', to: p.id });
    expect(c.pending!.army.heavy).toBeLessThanOrEqual(Math.floor(mustered / 2) + 1);
  });
});

describe('saves', () => {
  it('keep musters; a version 15 save loads with none', () => {
    const { c } = threatened();
    aiTurn(c, 1);
    const back = loadCampaign(saveCampaign(c));
    expect(back.musters).toEqual(c.musters);
    expect(back.rescuedRound).toBe(-1);
    const old = JSON.parse(saveCampaign(c)) as { version: number; campaign: Partial<Campaign> };
    old.version = 15;
    delete old.campaign.musters;
    delete old.campaign.rescuedRound;
    const loaded = loadCampaign(JSON.stringify(old));
    expect(loaded.musters).toEqual([]);
    expect(loaded.rescuedRound).toBe(-1);
  });
});
