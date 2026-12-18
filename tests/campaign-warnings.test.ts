/** Warnings of attack (easy and normal): a rival musters a turn before it attacks the player or an ally beside the player. */
import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { capOf } from '../src/campaign/army';
import { applyBattleResult, resolvePending } from '../src/campaign/battle';
import { AMBUSH_SHARE, RELIEF_REWARD } from '../src/campaign/config';
import { playerOrder, settleBattle } from '../src/campaign/flow';
import { callOffReason, warns } from '../src/campaign/muster';
import { applyCampaignCommand, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, loadCampaignFile, saveCampaign } from '../src/campaign/save';
import { CAMPAIGN_UNITS, type Army, type Campaign, type Province } from '../src/campaign/types';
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

/**
 * The player's turn after rival 1 mustered against `p` (or, with `ally`, against
 * `p` made an ally's), with four light infantry ready in `src`, the player's
 * province beside `p`.
 */
function warned(ally = false) {
  const s = threatened();
  const { c, p, q } = s;
  const src = c.provinces[links(p).find((j) => j !== q.id && c.provinces[j]!.owner === 0) ?? links(p).find((j) => j !== q.id)!]!;
  Object.assign(src, { owner: 0, garrison: { light: 4 }, fresh: {} });
  if (ally) {
    p.owner = 2;
    c.allies = [2];
    expect(applyCampaignCommand(c, 1, { kind: 'muster', from: q.id, to: p.id, army: { heavy: 20 } })).toEqual({ ok: true });
  } else aiTurn(c, 1);
  expect(c.musters).toHaveLength(1);
  p.garrison = { heavy: 2 };
  c.turn = 0;
  const m = c.musters[0]!;
  const van = Math.ceil(AMBUSH_SHARE * (m.army.heavy ?? 0));
  const send = () => applyCampaignCommand(c, 0, { kind: 'relief', to: p.id, from: src.id, army: { light: 4 } });
  return { ...s, src, m, van, send, held: q.garrison.heavy ?? 0 };
}

const lost = (van: number, left: number, home: number) => ({
  winner: 'attacker' as const,
  attackerSurvivors: { heavy: van - left },
  defenderSurvivors: { light: home },
  fortsLeft: 0,
  arrived: { wagons: 0, troops: {} },
});

describe('relief', () => {
  it('relief opens a rescue against the vanguard, once a turn, and is not an attack', () => {
    const { c, p, q, src, van, send, held } = warned();
    expect(send()).toEqual({ ok: true });
    expect(c.pending).toEqual({
      from: q.id,
      to: p.id,
      attacker: 1,
      defender: 0,
      army: { heavy: van },
      kind: 'rescue',
      rescue: { ally: 0, help: 'relief', wagons: 0, troops: { light: 4 }, escort: {}, source: src.id },
    });
    expect(q.garrison.heavy).toBe(held - van);
    expect(src.garrison.light ?? 0).toBe(0);
    expect(c.powers[0]!.attacked).toBe(false);
    expect(c.rescuedRound).toBe(c.round);
    c.pending = null;
    src.garrison = { light: 4 };
    const cmd = { kind: 'relief' as const, to: p.id, from: src.id, army: { light: 4 } };
    expect(validateCampaignCommand(c, 0, cmd)).toEqual({ ok: false, reason: 'You have already sent relief this turn' });
    c.rescuedRound = -1;
    expect(validateCampaignCommand(c, 0, { ...cmd, to: src.id, from: p.id, army: { heavy: 1 } })).toEqual({ ok: false, reason: 'No warning of attack here' });
    expect(validateCampaignCommand(c, 0, { ...cmd, from: q.id })).toEqual({ ok: false, reason: 'Not your province' });
    expect(validateCampaignCommand(c, 0, { ...cmd, army: { light: 5 } })).toEqual({ ok: false, reason: 'Not that many units there' });
    c.turn = 1;
    expect(validateCampaignCommand(c, 1, cmd)).toEqual({ ok: false, reason: 'Only you can send relief' });
  });

  it('a won relief: soldiers join the province, the muster is broken', () => {
    const { c, p, q, src, van, send, held, att } = warned();
    send();
    applyBattleResult(c, c.pending!, { winner: 'defender', attackerSurvivors: { heavy: 1 }, defenderSurvivors: { light: 1 }, fortsLeft: 0, arrived: { wagons: 0, troops: { light: 3 } } });
    expect(c.pending).toBeNull();
    expect(p.garrison).toEqual({ heavy: 2, light: 3 });
    expect(src.garrison.light).toBe(1);
    expect(q.garrison.heavy).toBe(held - van + 1);
    expect(c.musters).toEqual([]);
    expect(c.log.at(-1)?.text).toBe(`Your relief reached ${p.name}. ${att}'s attack is broken.`);
  });

  it('a won relief with no room: what does not fit goes back home', () => {
    const { c, p, src, send } = warned();
    send();
    const room = 1;
    p.garrison = { heavy: capOf(c, p) - room };
    applyBattleResult(c, c.pending!, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0, arrived: { wagons: 0, troops: { light: 4 } } });
    expect(p.garrison.light).toBe(room);
    expect(src.garrison.light).toBe(4 - room);
  });

  it('a won relief for an ally: soldiers join the ally and it pays', () => {
    const { c, p, send, att } = warned(true);
    const before = c.powers[0]!.treasury;
    expect(send()).toEqual({ ok: true });
    expect(c.pending!.rescue!.ally).toBe(2);
    applyBattleResult(c, c.pending!, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0, arrived: { wagons: 0, troops: { light: 3 } } });
    expect(p.owner).toBe(2);
    expect(p.garrison).toEqual({ heavy: 2, light: 3 });
    expect(c.powers[0]!.treasury).toBe(before + RELIEF_REWARD * 3);
    expect(c.musters).toEqual([]);
    expect(c.log.some((e) => e.text.startsWith(`Your relief reached ${p.name}. ${att}'s attack is broken.`))).toBe(true);
  });

  it('a lost relief: survivors go home, the attack comes weaker', () => {
    const { c, p, q, src, m, van, send, held, att } = warned();
    const n = m.army.heavy!;
    send();
    applyBattleResult(c, c.pending!, lost(van, 2, 2));
    expect(c.musters).toHaveLength(1);
    expect(c.musters[0]!.army.heavy).toBe(n - 2);
    expect(q.garrison.heavy).toBe(held - 2);
    expect(src.garrison.light).toBe(2);
    expect(p.garrison).toEqual({ heavy: 2 });
    expect(c.log.at(-1)?.text).toBe(`${att} turned back your relief column near ${p.name}.`);
    // held well enough to need a battle again
    p.garrison = { heavy: 14 };
    nextTurn(c);
    expect(c.pending).toMatchObject({ kind: 'defence', to: p.id, attacker: 1 });
    expect(c.pending!.army.heavy).toBeLessThanOrEqual(n - 2);
  });

  it('the order leads to the battle prompt, and the report tells the relief', () => {
    const { c, p, src, van } = warned();
    const r = playerOrder(c, { kind: 'relief', to: p.id, from: src.id, army: { light: 4 } });
    expect(r).toMatchObject({ stage: { kind: 'prompt', battle: { kind: 'rescue', rescue: { help: 'relief' } } } });
    const report = settleBattle(c, lost(van, 0, 1), false);
    expect(report.headline).toBe(`Your relief column was turned back near ${p.name}.`);
    expect(report.youWon).toBe(false);
    expect(report.rescue).toBeUndefined();
    const won = warned();
    playerOrder(won.c, { kind: 'relief', to: won.p.id, from: won.src.id, army: { light: 4 } });
    const ok = settleBattle(won.c, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0, arrived: { wagons: 0, troops: { light: 3 } } }, true);
    expect(ok.headline).toBe(`Your relief reached ${won.p.name}.`);
    expect(ok.sides[1]!.after).toEqual({ light: 3 });
  });

  it("the column's survivors are lost if their province fell meanwhile", () => {
    const { c, src, van, send } = warned();
    send();
    src.owner = 3;
    applyBattleResult(c, c.pending!, lost(van, 0, 3));
    expect(src.garrison.light ?? 0).toBe(0);
  });

  it('a waiting relief saves and loads with its battle', () => {
    const { c, send } = warned();
    send();
    const back = loadCampaignFile(saveCampaign(c, 'battle'));
    expect(back.battle).toBe('battle');
    expect(back.campaign.pending).toEqual(c.pending);
    expect(back.campaign.rescuedRound).toBe(c.round);
  });

  it('auto-resolve settles a relief (simulations only)', () => {
    const { c, p, q, src, send } = warned();
    const total = (a: Army) => CAMPAIGN_UNITS.reduce((n, k) => n + (a[k] ?? 0), 0);
    const before = total(p.garrison) + total(q.garrison) + total(src.garrison);
    send();
    resolvePending(c);
    expect(c.pending).toBeNull();
    const after = total(p.garrison) + total(q.garrison) + total(src.garrison);
    expect(after).toBeLessThanOrEqual(before);
    for (const x of [p, q, src]) for (const k of CAMPAIGN_UNITS) expect(x.garrison[k] ?? 0).toBeGreaterThanOrEqual(0);
    expect(c.musters.length).toBeLessThanOrEqual(1);
  });
});
