import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { applyBattleResult } from '../src/campaign/battle';
import { dealOf } from '../src/campaign/deals';
import { allianceAnswer, neighbourPowers } from '../src/campaign/diplomacy';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand, ransomFor, startTurn, validateCampaignCommand, type CampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { routePays } from '../src/campaign/trade';
import type { Campaign, Province } from '../src/campaign/types';
import { campaignSetupFrom } from '../src/ui/CampaignStart';
import { threatened, warned } from './campaignThreat';

const links = (p: Province) => [...p.land, ...p.sea];

/**
 * A normal campaign with every garrison emptied, the player's turn, and a
 * rival `a` bordering the player's province `p` at `q`, at peace with the
 * player. `b` is another rival beside `a`, if there is one.
 */
export function dealSetup(seed = 1, difficulty: 'easy' | 'normal' | 'hard' = 'normal') {
  const c = newCampaign(campaignSetupFrom('traders', 4, difficulty, 0, seed));
  for (const r of c.provinces) {
    r.garrison = {};
    r.fresh = {};
  }
  const rival = (j: number) => c.powers[c.provinces[j]!.owner]!.ai !== null && !c.powers[c.provinces[j]!.owner]!.free;
  const p = c.provinces.find((r) => r.owner === 0 && r.level !== 3 && links(r).some(rival))!;
  const q = c.provinces[links(p).find(rival)!]!;
  const a = c.powers[q.owner]!;
  a.nation = c.powers[0]!.nation;
  c.turn = 0;
  c.treaties.push({ power: a.id, payer: -1, since: 0, breaker: -1 });
  const b = neighbourPowers(c, a.id).find((n) => n !== 0 && n !== a.id && !c.powers[n]!.free);
  return { c, p, q, a, b };
}

const why = (c: Campaign, power: number, cmd: CampaignCommand) => {
  const r = validateCampaignCommand(c, power, cmd);
  return r.ok ? null : r.reason;
};
/** Runs `f` in `power`'s turn, then gives the turn back to the player. */
function inTurn<T>(c: Campaign, power: number, f: () => T): T {
  c.turn = power;
  const out = f();
  c.turn = 0;
  return out;
}
const offer = (c: Campaign, power: number, deal: 'trade' | 'alliance') => inTurn(c, power, () => applyCampaignCommand(c, power, { kind: 'offerDeal', deal }));
const whyOffer = (c: Campaign, power: number, deal: 'trade' | 'alliance') => inTurn(c, power, () => why(c, power, { kind: 'offerDeal', deal }));
const answer = (c: Campaign, power: number, accept: boolean) => applyCampaignCommand(c, 0, { kind: 'answerDeal', power, accept });

/** Makes `a` want an alliance: a stronger rival `b` beside it, and the player weak. */
function wantsAlliance(s: ReturnType<typeof dealSetup>) {
  const { c, a, b } = s;
  if (b === undefined) throw new Error('no rival beside a');
  const theirs = c.provinces.find((r) => r.owner === b)!;
  theirs.garrison = { light: 30 };
  s.q.garrison = { light: 4 };
  s.p.garrison = { light: 1 };
  expect(allianceAnswer(c, a.id).ok).toBe(true);
}

describe('rivals offer deals', () => {
  it('a new campaign has no deals; easy and normal setups have the switch, hard does not', () => {
    const c = newCampaign(campaignSetupFrom('traders', 4, 'normal', 0, 1));
    expect(c.deals).toEqual([]);
    expect(c.dealRound).toBe(-1);
    for (const w of c.powers) {
      expect(w.dealFrom).toBe(0);
      expect(w.quietUntil).toBe(0);
      expect(w.refusedDemand).toBe(false);
    }
    expect(campaignSetupFrom('traders', 4, 'easy', 0, 1).deals).toBe(true);
    expect(campaignSetupFrom('traders', 4, 'normal', 0, 1).deals).toBe(true);
    expect(campaignSetupFrom('traders', 4, 'hard', 0, 1).deals).toBeUndefined();
  });

  it('a rival at peace offers a trade route', () => {
    const { c, a } = dealSetup();
    expect(offer(c, a.id, 'trade')).toEqual({ ok: true });
    expect(dealOf(c, a.id)).toEqual({ power: a.id, kind: 'trade', price: 0 });
    const e = c.log[c.log.length - 1]!;
    expect(e.kind).toBe('deal');
    expect(e.deal).toBe('trade');
    expect(e.text).toBe(`${a.name} offers you a trade route: it would pay you ${routePays(c, 0, a.id)} a turn.`);
    expect(a.dealFrom).toBe(c.round + 4);
    expect(c.dealRound).toBe(c.round);
  });

  it('offers are refused when they cannot be taken', () => {
    const s = dealSetup();
    const { c, a } = s;
    expect(why(c, 0, { kind: 'offerDeal', deal: 'trade' })).toBe('Only an AI power makes offers');
    delete c.setup.deals;
    expect(whyOffer(c, a.id, 'trade')).toBe('There are no offers in this campaign');
    c.setup.deals = true;

    c.peaceOffers = [a.id];
    expect(whyOffer(c, a.id, 'trade')).toBe('An offer of its own already stands');
    c.peaceOffers = [];
    offer(c, a.id, 'trade');
    expect(whyOffer(c, a.id, 'alliance')).toBe('An offer of its own already stands');

    // another rival offered this round
    const t = dealSetup();
    t.c.dealRound = t.c.round;
    expect(whyOffer(t.c, t.a.id, 'trade')).toBe('Another power has made an offer this round');
    t.c.dealRound = -1;
    t.a.dealFrom = t.c.round + 1;
    expect(whyOffer(t.c, t.a.id, 'trade')).toBe('It made an offer lately');
    t.a.dealFrom = 0;

    // the player already has a trade route
    const other = t.c.powers.find((w) => w.alive && w.ai !== null && w.id !== t.a.id)!;
    t.c.treaties.push({ power: other.id, payer: -1, since: 0, breaker: -1 });
    t.c.routes = [other.id];
    const reason = why(t.c, 0, { kind: 'trade', power: t.a.id });
    expect(reason).not.toBeNull();
    expect(whyOffer(t.c, t.a.id, 'trade')).toBe(reason);
  });

  it('a rival offers an alliance when it would accept one', () => {
    const s = dealSetup();
    wantsAlliance(s);
    const { c, a } = s;
    expect(whyOffer(c, a.id, 'alliance')).toBeNull();
    c.allies = c.powers.filter((w) => w.alive && w.ai !== null && w.id !== a.id).slice(0, 2).map((w) => w.id);
    expect(whyOffer(c, a.id, 'alliance')).toBe('You already have 2 allies');
  });

  it('accepting a trade offer opens the route; declining waits 3 rounds', () => {
    const { c, a } = dealSetup();
    offer(c, a.id, 'trade');
    const proposed = c.proposedRound;
    expect(answer(c, a.id, true)).toEqual({ ok: true });
    expect(c.routes).toContain(a.id);
    expect(dealOf(c, a.id)).toBeUndefined();
    expect(c.proposedRound).toBe(proposed);

    const t = dealSetup();
    offer(t.c, t.a.id, 'trade');
    t.a.dealFrom = 0;
    expect(answer(t.c, t.a.id, false)).toEqual({ ok: true });
    expect(t.c.routes).not.toContain(t.a.id);
    expect(dealOf(t.c, t.a.id)).toBeUndefined();
    expect(t.a.dealFrom).toBeGreaterThanOrEqual(t.c.round + 3);
  });

  it('accepting an alliance makes it and replaces the peace', () => {
    const s = dealSetup();
    wantsAlliance(s);
    const { c, a } = s;
    offer(c, a.id, 'alliance');
    expect(answer(c, a.id, true)).toEqual({ ok: true });
    expect(c.allies).toContain(a.id);
    expect(c.treaties.some((t) => t.power === a.id)).toBe(false);
    expect(c.log[c.log.length - 1]!.text).toBe(`You made an alliance with ${a.name}.`);
  });

  it('an offer that can no longer be taken cannot be accepted', () => {
    const { c, a } = dealSetup();
    offer(c, a.id, 'trade');
    const other = c.powers.find((w) => w.alive && w.ai !== null && w.id !== a.id)!;
    c.treaties.push({ power: other.id, payer: -1, since: 0, breaker: -1 });
    c.routes = [other.id];
    const reason = why(c, 0, { kind: 'trade', power: a.id });
    expect(reason).not.toBeNull();
    expect(why(c, 0, { kind: 'answerDeal', power: a.id, accept: true })).toBe(reason);
    expect(why(c, 0, { kind: 'answerDeal', power: a.id, accept: false })).toBeNull();
    expect(why(c, 0, { kind: 'answerDeal', power: other.id, accept: false })).toBe('No offer standing');
  });

  it("unanswered offers lapse at the end of the player's turn", () => {
    const { c, a } = dealSetup();
    offer(c, a.id, 'trade');
    a.dealFrom = 0;
    const round = c.round;
    applyCampaignCommand(c, 0, { kind: 'endTurn' });
    expect(c.deals).toEqual([]);
    expect(a.dealFrom).toBeGreaterThanOrEqual(round + 3);
  });

  it("a fallen rival's offer goes", () => {
    const { c, p, a } = dealSetup();
    offer(c, a.id, 'trade');
    const b = { from: p.id, to: a.capital, attacker: 0, defender: a.id, army: { light: 10 }, kind: 'conquest' as const };
    c.pending = b;
    applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: { light: 10 }, defenderSurvivors: {}, fortsLeft: 0 });
    expect(a.alive).toBe(false);
    expect(dealOf(c, a.id)).toBeUndefined();
  });

  it('a deal survives a save, and a version-16 save loads with none', () => {
    const { c, a } = dealSetup();
    offer(c, a.id, 'trade');
    expect(loadCampaign(saveCampaign(c)).deals).toEqual(c.deals);

    const file = JSON.parse(saveCampaign(c)) as { version: number; campaign: Record<string, unknown> & { powers: Record<string, unknown>[] } };
    file.version = 16;
    delete file.campaign.deals;
    delete file.campaign.dealRound;
    for (const w of file.campaign.powers) {
      delete w.dealFrom;
      delete w.quietUntil;
      delete w.refusedDemand;
    }
    const old = loadCampaign(JSON.stringify(file));
    expect(old.deals).toEqual([]);
    expect(old.dealRound).toBe(-1);
    for (const w of old.powers) expect([w.dealFrom, w.quietUntil, w.refusedDemand]).toEqual([0, 0, false]);
  });

  it('the AI offers on its own, and not without the switch', () => {
    const s = dealSetup();
    s.c.turn = s.a.id;
    aiTurn(s.c, s.a.id);
    expect(dealOf(s.c, s.a.id)).toBeDefined();

    const t = dealSetup();
    delete t.c.setup.deals;
    t.c.turn = t.a.id;
    aiTurn(t.c, t.a.id);
    expect(t.c.deals).toEqual([]);
  });
});

/** `dealSetup` with a peace old enough to break and the rival twice the player's strength. */
function restless(difficulty: 'normal' | 'hard' = 'normal') {
  const s = dealSetup(1, difficulty);
  s.c.treaties[0]!.since = s.c.round - 5;
  s.p.garrison = { light: 2 };
  s.q.garrison = { light: 20 };
  const rivalTurn = () => inTurn(s.c, s.a.id, () => aiTurn(s.c, s.a.id));
  const treaty = () => s.c.treaties.find((t) => t.power === s.a.id);
  return { ...s, rivalTurn, treaty };
}

describe('a demand before a break', () => {
  it('a rival strong enough to break the peace demands a payment first', () => {
    const { c, a, rivalTurn, treaty } = restless();
    rivalTurn();
    expect(treaty()!.breaker).toBe(-1);
    const d = dealOf(c, a.id)!;
    expect(d).toEqual({ power: a.id, kind: 'demand', price: ransomFor(c) });
    expect(d.price).toBeGreaterThan(0);
    const e = c.log.find((x) => x.kind === 'deal')!;
    expect(e.deal).toBe('demand');
    expect(e.text).toBe(`${a.name} grows restless. Pay ${d.price} and it keeps the peace; otherwise it ends the peace at the start of its next turn.`);
    expect(c.dealRound).toBe(-1);
  });

  it('paying keeps the peace for 5 rounds', () => {
    const { c, a, rivalTurn, treaty } = restless();
    rivalTurn();
    const price = dealOf(c, a.id)!.price;
    c.powers[0]!.treasury = price;
    const theirs = a.treasury;
    expect(answer(c, a.id, true)).toEqual({ ok: true });
    expect(c.powers[0]!.treasury).toBe(0);
    expect(a.treasury).toBe(theirs + price);
    expect(a.quietUntil).toBe(c.round + 5);
    expect(c.log[c.log.length - 1]!.text).toBe(`You paid ${a.name} ${price}. It keeps the peace.`);
    expect(dealOf(c, a.id)).toBeUndefined();
    while (c.round + 1 < a.quietUntil) {
      c.round++;
      rivalTurn();
      expect(treaty()!.breaker).toBe(-1);
      expect(dealOf(c, a.id)).toBeUndefined();
    }
  });

  it('pay is refused when the Treasury is short', () => {
    const { c, a, rivalTurn } = restless();
    rivalTurn();
    const price = dealOf(c, a.id)!.price;
    c.powers[0]!.treasury = price - 1;
    expect(why(c, 0, { kind: 'answerDeal', power: a.id, accept: true })).toBe(`You have only ${price - 1} in the Treasury`);
  });

  it('refused or unanswered, the rival breaks the peace in its next turn', () => {
    const s = restless();
    s.rivalTurn();
    expect(answer(s.c, s.a.id, false)).toEqual({ ok: true });
    expect(s.a.refusedDemand).toBe(true);
    expect(s.c.log[s.c.log.length - 1]!.text).toBe(`You refused ${s.a.name}'s demand.`);
    s.c.round++;
    s.rivalTurn();
    expect(s.treaty()!.breaker).toBe(s.a.id);
    expect(s.a.refusedDemand).toBe(false);

    const t = restless();
    t.rivalTurn();
    applyCampaignCommand(t.c, 0, { kind: 'endTurn' });
    expect(t.a.refusedDemand).toBe(true);
    t.c.round++;
    t.rivalTurn();
    expect(t.treaty()!.breaker).toBe(t.a.id);
  });

  it('a demand goes when the peace ends', () => {
    const { c, a, rivalTurn, treaty } = restless();
    rivalTurn();
    expect(dealOf(c, a.id)).toBeDefined();
    treaty()!.breaker = a.id;
    startTurn(c, a.id);
    expect(treaty()).toBeUndefined();
    expect(dealOf(c, a.id)).toBeUndefined();
  });

  it('no demand on hard: the rival breaks the peace at once', () => {
    const { c, a, rivalTurn, treaty } = restless('hard');
    expect(c.setup.deals).toBeUndefined();
    rivalTurn();
    expect(treaty()!.breaker).toBe(a.id);
    expect(c.deals).toEqual([]);
  });

  it('a rival that wants to break makes no trade or alliance offer', () => {
    const { c, a, rivalTurn, treaty } = restless();
    a.quietUntil = c.round + 3;
    rivalTurn();
    expect(treaty()!.breaker).toBe(-1);
    expect(c.deals).toEqual([]);
  });
});

describe('an ally asks for help', () => {
  const musterLine = (c: Campaign) => c.log.filter((e) => e.kind === 'muster').at(-1)!.text;

  it("a warning for an ally's province says the ally asks for help", () => {
    const { c, p, q, att } = warned(true);
    expect(musterLine(c)).toBe(`${att} is massing troops at ${q.name} to attack ${p.name} next turn. ${c.powers[2]!.name} asks for your help.`);

    const own = warned();
    expect(musterLine(own.c)).toBe(`${own.att} is massing troops at ${own.q.name} to attack ${own.p.name} next turn.`);

    const off = threatened();
    delete off.c.setup.deals;
    off.p.owner = 2;
    off.c.allies = [2];
    applyCampaignCommand(off.c, 1, { kind: 'muster', from: off.q.id, to: off.p.id, army: { heavy: 20 } });
    expect(musterLine(off.c)).toBe(`${off.att} is massing troops at ${off.q.name} to attack ${off.p.name} next turn.`);
  });

  it("a relief that reaches an ally's city lets the ally help again at once", () => {
    const { c, send } = warned(true);
    const ally = c.powers[2]!;
    ally.helpFrom = c.round + 3;
    expect(send()).toEqual({ ok: true });
    applyBattleResult(c, c.pending!, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0, arrived: { wagons: 0, troops: { light: 3 } } });
    expect(ally.helpFrom).toBeLessThanOrEqual(c.round);

    const lost = warned(true);
    lost.c.powers[2]!.helpFrom = lost.c.round + 3;
    lost.send();
    applyBattleResult(lost.c, lost.c.pending!, { winner: 'attacker', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0, arrived: { wagons: 0, troops: {} } });
    expect(lost.c.powers[2]!.helpFrom).toBe(lost.c.round + 3);
  });
});
