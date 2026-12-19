import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { launchAttack, resolvePending } from '../src/campaign/battle';
import { checkFinalWar } from '../src/campaign/diplomacy';
import { convoyArrives } from '../src/campaign/convoy';
import { newCampaign } from '../src/campaign/generate';
import { advance, playUntil } from '../src/campaign/play';
import { endPlayerTurn, playerOrder } from '../src/campaign/flow';
import { neighbourMarks, provinceView } from '../src/campaign/view';
import { ProvincePanel, TurnReport } from '../src/ui/CampaignPanels';
import { applyCampaignCommand, income, startTurn, tributeFor, validateCampaignCommand, type CampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign, PeaceTerm, Power, Province } from '../src/campaign/types';
import { allyCampaign } from './helpers';

const links = (p: Province) => [...p.land, ...p.sea];

/**
 * A campaign with every garrison emptied, the player's turn, and a
 * non-capital province `p` of the player beside a province `q` of the AI
 * power `a` (of the player's nation, so strength is head count). Strengths
 * are then set with `strengths`.
 */
function peaceSetup(seed = 1) {
  const c = newCampaign({ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
  for (const r of c.provinces) {
    r.garrison = {};
    r.fresh = {};
  }
  const p = c.provinces.find((r) => r.owner === 0 && r.level !== 3 && links(r).some((j) => c.provinces[j]!.owner !== 0))!;
  const q = c.provinces[links(p).find((j) => c.provinces[j]!.owner !== 0)!]!;
  const a = c.powers[q.owner]!;
  a.nation = c.powers[0]!.nation;
  c.turn = 0;
  /** The player's strength in `p`, the power's in `q`, both in light infantry. */
  const strengths = (mine: number, theirs: number) => {
    p.garrison = { light: mine };
    q.garrison = { light: theirs };
  };
  return { c, p, q, a, name: a.name, strengths };
}

const peace = (c: Campaign, power: number, term: PeaceTerm) => applyCampaignCommand(c, 0, { kind: 'makePeace', power, term });
const why = (c: Campaign, power: number, cmd: CampaignCommand) => {
  const r = validateCampaignCommand(c, power, cmd);
  return r.ok ? null : r.reason;
};

describe('making peace', () => {
  it('a new campaign has no treaties or offers; a v6 save loads the same', () => {
    const c = newCampaign({ seed: 1, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    expect(c.treaties).toEqual([]);
    expect(c.peaceOffers).toEqual([]);
    expect(Object.keys(c).slice(-13)).toEqual(['treaties', 'peaceOffers', 'raidsOnPlayer', 'skips', 'regions', 'wonders', 'cards', 'routes', 'pacts', 'musters', 'rescuedRound', 'deals', 'dealRound']);
    for (const w of c.powers) {
      expect(w.peaceFrom).toEqual([0, 0, 0]);
      expect(w.offerFrom).toBe(0);
      expect(Object.keys(w).slice(-5)).toEqual(['peaceFrom', 'offerFrom', 'dealFrom', 'quietUntil', 'refusedDemand']);
    }
    const file = JSON.parse(saveCampaign(c)) as { version: number; campaign: Campaign };
    expect(file.version).toBe(17);
    delete (file.campaign as Partial<Campaign>).treaties;
    delete (file.campaign as Partial<Campaign>).peaceOffers;
    for (const w of file.campaign.powers) {
      delete (w as Partial<Power>).peaceFrom;
      delete (w as Partial<Power>).offerFrom;
    }
    file.version = 6;
    const back = loadCampaign(JSON.stringify(file));
    expect(back.treaties).toEqual([]);
    expect(back.peaceOffers).toEqual([]);
    expect(back.powers.every((w) => w.offerFrom === 0 && w.peaceFrom.join() === '0,0,0')).toBe(true);
  });

  it('offering peace: accepted when you are as strong, refused with the reason when not', () => {
    const s = peaceSetup();
    s.strengths(10, 5);
    expect(peace(s.c, s.a.id, 'peace')).toEqual({ ok: true });
    expect(s.c.treaties).toEqual([{ power: s.a.id, payer: -1, since: s.c.round, breaker: -1 }]);
    expect(s.c.log.at(-1)).toMatchObject({ kind: 'peace', text: `${s.name} agreed to peace with you.` });

    const t = peaceSetup();
    t.strengths(10, 13);
    expect(peace(t.c, t.a.id, 'peace')).toEqual({ ok: true });
    expect(t.c.treaties).toEqual([]);
    expect(t.c.log.at(-1)!.text).toBe(`${t.name} refused peace. ${t.name} expects to win this war.`);
  });

  it('demanding tribute needs twice its strength', () => {
    const s = peaceSetup();
    s.strengths(21, 10);
    const n = tributeFor(s.c, s.a.id);
    expect(n).toBeGreaterThan(0);
    peace(s.c, s.a.id, 'demand');
    expect(s.c.treaties).toEqual([{ power: s.a.id, payer: s.a.id, since: s.c.round, breaker: -1 }]);
    expect(s.c.log.at(-1)!.text).toBe(`${s.name} agreed to peace, and pays you ${n} a turn.`);

    const t = peaceSetup();
    t.strengths(15, 10);
    peace(t.c, t.a.id, 'demand');
    expect(t.c.treaties).toEqual([]);
    expect(t.c.log.at(-1)!.text).toBe(`${t.name} refused peace. ${t.name} will not pay you tribute.`);
  });

  it('offering tribute is accepted unless it is half again as strong', () => {
    const s = peaceSetup();
    s.strengths(10, 14);
    const n = tributeFor(s.c, 0);
    peace(s.c, s.a.id, 'offer');
    expect(s.c.treaties).toEqual([{ power: s.a.id, payer: 0, since: s.c.round, breaker: -1 }]);
    expect(s.c.log.at(-1)!.text).toBe(`${s.name} agreed to peace, for ${n} a turn from you.`);

    for (const term of ['demand', 'peace', 'offer'] as const) {
      const t = peaceSetup();
      t.strengths(10, 15);
      peace(t.c, t.a.id, term);
      expect(t.c.treaties).toEqual([]);
      expect(t.c.log.at(-1)!.text).toBe(`${t.name} refused peace. ${t.name} wants your land, not your gold.`);
    }
  });

  it('a refusal bars that term and harder ones for 3 turns, softer ones stay open', () => {
    const s = peaceSetup();
    s.strengths(10, 13);
    const r = s.c.round;
    peace(s.c, s.a.id, 'peace');
    expect(s.a.peaceFrom).toEqual([r + 3, r + 3, 0]);
    s.c.proposedRound = -1;
    expect(why(s.c, 0, { kind: 'makePeace', power: s.a.id, term: 'demand' })).toBe(`${s.name} refused that lately: ask again in 3 turns`);
    expect(why(s.c, 0, { kind: 'makePeace', power: s.a.id, term: 'peace' })).toBe(`${s.name} refused that lately: ask again in 3 turns`);
    expect(why(s.c, 0, { kind: 'makePeace', power: s.a.id, term: 'offer' })).toBeNull();
  });

  it('one proposal a turn, shared with alliances; none while distrusted; none that would end the war', () => {
    const s = peaceSetup();
    s.strengths(10, 5);
    applyCampaignCommand(s.c, 0, { kind: 'propose', power: s.a.id });
    s.c.allies = [];
    expect(why(s.c, 0, { kind: 'makePeace', power: s.a.id, term: 'peace' })).toBe('You have already made a proposal this turn');
    expect(why(s.c, 0, { kind: 'propose', power: s.a.id })).toBe('You have already made a proposal this turn');
    s.c.proposedRound = -1;
    s.c.distrustUntil = s.c.round + 2;
    expect(why(s.c, 0, { kind: 'makePeace', power: s.a.id, term: 'peace' })).toBe('No power will make peace with you for 2 more turns: you broke your word');
    expect(why(s.c, 0, { kind: 'propose', power: s.a.id })).toBe('No power will ally with you for 2 more turns: you broke your word');
    s.c.distrustUntil = 0;
    for (const w of s.c.powers) if (w.alive && w.id !== 0 && w.id !== s.a.id) s.c.treaties.push({ power: w.id, payer: -1, since: 0, breaker: -1 });
    expect(why(s.c, 0, { kind: 'makePeace', power: s.a.id, term: 'peace' })).toBe(`Peace with ${s.name} would end the war; only one conqueror can win.`);
    s.c.treaties[0]!.breaker = 0;
    expect(why(s.c, 0, { kind: 'makePeace', power: s.a.id, term: 'peace' })).toBeNull();
  });

  it('at peace: no attack or spies either way, and no ambush of your convoy', () => {
    const s = peaceSetup();
    s.strengths(10, 5);
    s.c.treaties = [{ power: s.a.id, payer: -1, since: s.c.round, breaker: 0 }];
    expect(why(s.c, 0, { kind: 'attack', from: s.p.id, to: s.q.id, army: { light: 10 } })).toBe(`You are at peace with ${s.name}`);
    expect(why(s.c, 0, { kind: 'spy', to: s.q.id })).toBe(`You are at peace with ${s.name}`);
    s.c.turn = s.a.id;
    expect(why(s.c, s.a.id, { kind: 'spy', to: s.p.id })).toBe(`You are at peace with ${s.c.powers[0]!.name}`);

    // a strong power beside an empty province of the player's does not attack it
    s.strengths(0, 30);
    s.a.treasury = 0;
    aiTurn(s.c, s.a.id);
    expect(s.c.pending?.defender === 0).toBe(false);

    const { c, p, enemy, ally } = allyCampaign();
    for (const j of links(c.provinces[p]!)) if (c.provinces[j]!.owner !== enemy) c.provinces[j]!.garrison = {};
    for (const j of links(c.provinces[p]!)) if (c.provinces[j]!.owner === enemy) c.provinces[j]!.garrison = { light: 10 };
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: {} });
    c.treaties = [{ power: enemy, payer: -1, since: c.round, breaker: -1 }];
    c.round = c.convoy!.arrives;
    convoyArrives(c);
    expect(c.pending).toBeNull();
  });
});

describe('keeping and breaking a peace', () => {
  it("tribute is paid at the start of the payer's turn, after its income", () => {
    const s = peaceSetup();
    s.c.treaties = [{ power: s.a.id, payer: s.a.id, since: 1, breaker: -1 }];
    const theirs = s.a.treasury;
    const mine = s.c.powers[0]!.treasury;
    const n = tributeFor(s.c, s.a.id);
    const pay = income(s.c, s.a.id);
    startTurn(s.c, s.a.id);
    expect(s.a.treasury).toBe(theirs + pay - n);
    expect(s.c.powers[0]!.treasury).toBe(mine + n);
    expect(s.c.log.at(-1)).toMatchObject({ kind: 'peace', text: `${s.name} paid you ${n} in tribute.` });

    s.c.treaties = [{ power: s.a.id, payer: 0, since: 1, breaker: -1 }];
    const m = tributeFor(s.c, 0);
    startTurn(s.c, 0);
    expect(s.c.log.at(-1)!.text).toBe(`You paid ${s.name} ${m} in tribute.`);
  });

  it("breaking a peace: war at the start of the breaker's next turn, and distrust", () => {
    const s = peaceSetup();
    s.strengths(5, 10);
    s.c.treaties = [{ power: s.a.id, payer: s.a.id, since: 1, breaker: -1 }];
    expect(applyCampaignCommand(s.c, 0, { kind: 'breakPeace', power: s.a.id })).toEqual({ ok: true });
    expect(s.c.treaties).toEqual([{ power: s.a.id, payer: s.a.id, since: 1, breaker: 0 }]);
    expect(s.c.distrustUntil).toBe(s.c.round + 10);
    expect(s.c.log.at(-1)).toMatchObject({ kind: 'peace', text: `You will end the peace with ${s.name} at the start of your next turn.` });
    expect(why(s.c, 0, { kind: 'breakPeace', power: s.a.id })).toBe('The peace is already ending');
    // still at peace meanwhile, and no tribute
    s.c.turn = s.a.id;
    expect(why(s.c, s.a.id, { kind: 'attack', from: s.q.id, to: s.p.id, army: { light: 10 } })).toBe(`You are at peace with ${s.c.powers[0]!.name}`);
    const mine = s.c.powers[0]!.treasury;
    startTurn(s.c, s.a.id);
    expect(s.c.powers[0]!.treasury).toBe(mine);
    s.c.turn = 0;
    startTurn(s.c, 0);
    expect(s.c.treaties).toEqual([]);
    expect(s.c.log.at(-1)!.text).toBe(`The peace between you and ${s.name} is over.`);
    expect(why(s.c, 0, { kind: 'breakPeace', power: s.a.id })).toBe('Not at peace with them');
  });

  it('an alliance replaces a peace', () => {
    const { c, enemy } = allyCampaign();
    c.allies = [];
    c.treaties = [{ power: enemy, payer: -1, since: 1, breaker: -1 }];
    // the enemy needs an ally: a neighbour of its stronger than it
    for (const r of c.provinces) if (r.owner === enemy) r.garrison = { light: 1 };
    const other = c.powers.find((w) => w.id !== 0 && w.id !== enemy && w.alive)!;
    const near = c.provinces.find((r) => r.owner === enemy)!;
    c.provinces[links(near)[0]!]!.owner = other.id;
    c.provinces[links(near)[0]!]!.garrison = { light: 60 };
    applyCampaignCommand(c, 0, { kind: 'propose', power: enemy });
    expect(c.allies).toEqual([enemy]);
    expect(c.treaties).toEqual([]);
  });

  it('the final war ends every treaty, but a peace being broken still counts as war', () => {
    const { c, enemy, ally } = allyCampaign();
    for (const w of c.powers) if (w.id !== 0 && w.id !== ally && w.id !== enemy) w.alive = false;
    c.treaties = [{ power: enemy, payer: enemy, since: 1, breaker: 0 }];
    checkFinalWar(c);
    expect(c.allies).toEqual([ally]);
    expect(c.treaties).toHaveLength(1);
    c.treaties[0]!.breaker = -1;
    checkFinalWar(c);
    expect(c.allies).toEqual([]);
    expect(c.treaties).toEqual([]);
    expect(c.log.at(-1)).toMatchObject({ kind: 'finalWar', text: 'The last alliances and treaties end. The final war begins.' });
  });

  it('a power eliminated while at peace leaves no treaty or offer', () => {
    const s = peaceSetup();
    const cap = s.c.provinces[s.a.capital]!;
    const j = s.c.provinces[cap.land[0]!]!;
    const x = s.c.powers.find((w) => w.id !== 0 && w.id !== s.a.id && w.alive)!.id;
    j.owner = x;
    j.garrison = { light: 60 };
    cap.garrison = {};
    cap.forts = 0;
    s.c.treaties = [{ power: s.a.id, payer: -1, since: 1, breaker: -1 }];
    s.c.peaceOffers = [s.a.id];
    s.c.turn = x;
    launchAttack(s.c, x, { from: j.id, to: cap.id, army: { light: 60 } });
    expect(s.a.alive).toBe(false);
    expect(s.c.treaties).toEqual([]);
    expect(s.c.peaceOffers).toEqual([]);
  });

  it('a save mid-peace loads the same', () => {
    const s = peaceSetup();
    const b = s.c.powers.find((w) => w.id !== 0 && w.id !== s.a.id && w.alive)!;
    s.c.treaties = [
      { power: s.a.id, payer: s.a.id, since: 2, breaker: -1 },
      { power: b.id, payer: -1, since: 3, breaker: b.id },
    ];
    s.c.peaceOffers = [b.id];
    s.a.peaceFrom = [5, 5, 0];
    b.offerFrom = 4;
    const back = loadCampaign(saveCampaign(s.c));
    expect(back.treaties).toEqual(s.c.treaties);
    expect(back.peaceOffers).toEqual([b.id]);
    expect(back.powers[s.a.id]!.peaceFrom).toEqual([5, 5, 0]);
    expect(back.powers[b.id]!.offerFrom).toBe(4);
  });
});

describe('the AI side of peace', () => {
  it('a power losing badly offers peace with tribute', () => {
    const s = peaceSetup();
    s.strengths(20, 10);
    s.a.treasury = 0;
    s.c.turn = s.a.id;
    const n = tributeFor(s.c, s.a.id);
    aiTurn(s.c, s.a.id);
    expect(s.c.peaceOffers).toEqual([s.a.id]);
    expect(s.c.log.find((e) => e.kind === 'peaceOffer')).toMatchObject({ power: s.a.id, text: `${s.name} offers peace, and ${n} a turn in tribute.` });

    const t = peaceSetup();
    t.strengths(19, 10);
    t.a.treasury = 0;
    t.c.turn = t.a.id;
    aiTurn(t.c, t.a.id);
    expect(t.c.peaceOffers).toEqual([]);
  });

  it('accepting an offer makes the peace; it is not a proposal', () => {
    const s = peaceSetup();
    s.strengths(20, 10);
    s.c.peaceOffers = [s.a.id];
    s.c.proposedRound = s.c.round;
    const n = tributeFor(s.c, s.a.id);
    expect(applyCampaignCommand(s.c, 0, { kind: 'answerOffer', power: s.a.id, accept: true })).toEqual({ ok: true });
    expect(s.c.treaties).toEqual([{ power: s.a.id, payer: s.a.id, since: s.c.round, breaker: -1 }]);
    expect(s.c.peaceOffers).toEqual([]);
    expect(s.c.log.at(-1)).toMatchObject({ kind: 'peace', text: `You made peace with ${s.name}; it pays you ${n} a turn.` });
    expect(why(s.c, 0, { kind: 'answerOffer', power: s.a.id, accept: true })).toBe(`${s.name} has no offer standing`);

    const t = peaceSetup();
    t.c.peaceOffers = [t.a.id];
    for (const w of t.c.powers) if (w.alive && w.id !== 0 && w.id !== t.a.id) t.c.treaties.push({ power: w.id, payer: -1, since: 0, breaker: -1 });
    expect(why(t.c, 0, { kind: 'answerOffer', power: t.a.id, accept: true })).toBe(`Peace with ${t.name} would end the war; only one conqueror can win.`);
    expect(why(t.c, 0, { kind: 'answerOffer', power: t.a.id, accept: false })).toBeNull();
  });

  it('declining, or ending the turn, drops the offer for 3 turns', () => {
    const s = peaceSetup();
    s.c.peaceOffers = [s.a.id];
    applyCampaignCommand(s.c, 0, { kind: 'answerOffer', power: s.a.id, accept: false });
    expect(s.c.peaceOffers).toEqual([]);
    expect(s.a.offerFrom).toBe(s.c.round + 3);
    expect(s.c.treaties).toEqual([]);

    const t = peaceSetup();
    t.c.peaceOffers = [t.a.id];
    const r = t.c.round;
    applyCampaignCommand(t.c, 0, { kind: 'endTurn' });
    expect(t.c.peaceOffers).toEqual([]);
    expect(t.a.offerFrom).toBe(r + 3);
    t.c.turn = t.a.id;
    t.c.round = r + 2;
    expect(why(t.c, t.a.id, { kind: 'offerPeace' })).toBe('Its offer was declined lately');
  });

  it('an AI power breaks a peace once twice as strong, after 5 rounds', () => {
    const s = peaceSetup();
    s.strengths(5, 10);
    s.a.treasury = 0;
    s.c.round = 8;
    s.c.treaties = [{ power: s.a.id, payer: -1, since: 3, breaker: -1 }];
    s.c.turn = s.a.id;
    aiTurn(s.c, s.a.id);
    expect(s.c.treaties[0]!.breaker).toBe(s.a.id);
    expect(s.c.log.some((e) => e.kind === 'peace' && e.text === `${s.name} will end the peace at the start of its next turn.`)).toBe(true);
    expect(s.c.distrustUntil).toBe(0);

    const t = peaceSetup();
    t.strengths(5, 10);
    t.a.treasury = 0;
    t.c.round = 8;
    t.c.treaties = [{ power: t.a.id, payer: -1, since: 4, breaker: -1 }];
    t.c.turn = t.a.id;
    aiTurn(t.c, t.a.id);
    expect(t.c.treaties[0]!.breaker).toBe(-1);
  });

  it('no offers or treaties in an all-AI campaign', () => {
    const c = newCampaign({ seed: 4, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0, allAi: true });
    playUntil(c, 40);
    expect(c.treaties).toEqual([]);
    expect(c.peaceOffers).toEqual([]);
    expect(c.powers.every((w) => w.offerFrom === 0)).toBe(true);
  });
});

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replaceAll('&#x27;', "'");
const none = () => {};
const panel = (c: Campaign, id: number) =>
  html(
    createElement(ProvincePanel, {
      view: provinceView(c, 0, id),
      pick: {},
      setPick: none,
      onRecruit: none,
      onFortify: none,
      onBuild: none,
      onWonder: none,
      onPropose: none,
      onBreak: none,
      onAskHelp: none,
      onSpy: none,
      onLook: none,
      onPeace: none,
      onBreakPeace: none,
      onTrade: none,
      onAnswer: none,
      attackFrom: -1,
      setAttackFrom: none,
      onAttack: none, onRelief: none, onDeal: none,
    }),
  );

describe('peace on screen', () => {
  it('the panel offers the three terms at war', () => {
    const s = peaceSetup();
    const out = panel(s.c, s.q.id);
    expect(provinceView(s.c, 0, s.q.id).relation).toBe('war');
    for (const t of ['>Offer peace<', '>Demand tribute<', `>Offer tribute (${tributeFor(s.c, 0)} a turn)<`]) expect(out).toContain(t);
  });

  it('the panel at peace states the tribute and offers a break', () => {
    const s = peaceSetup();
    s.c.treaties = [{ power: s.a.id, payer: s.a.id, since: 1, breaker: -1 }];
    expect(provinceView(s.c, 0, s.q.id).relation).toBe('peace');
    let out = panel(s.c, s.q.id);
    expect(out).toContain(', at peace with you');
    expect(out).toContain(`At peace. ${s.name} pays you ${tributeFor(s.c, s.a.id)} a turn.`);
    expect(out).toContain('>Break the peace<');
    expect(out).toContain('If you break it, no power will make peace or ally with you for 10 turns.');
    expect(out).not.toContain('>Offer peace<');
    s.c.treaties[0]!.payer = 0;
    expect(panel(s.c, s.q.id)).toContain(`At peace. You pay ${tributeFor(s.c, 0)} a turn.`);
    s.c.treaties[0]!.payer = -1;
    s.c.treaties[0]!.breaker = 0;
    out = panel(s.c, s.q.id);
    expect(out).toContain('At peace.');
    expect(out).toContain('The peace ends at the start of your next turn.');
    s.c.treaties[0]!.breaker = s.a.id;
    expect(panel(s.c, s.q.id)).toContain('The peace ends at the start of its next turn.');
  });

  it('an offer shows Accept and Decline in the report and on the panel', () => {
    const s = peaceSetup();
    s.c.turn = s.a.id;
    applyCampaignCommand(s.c, s.a.id, { kind: 'offerPeace' });
    const out = html(createElement(TurnReport, { c: s.c, events: s.c.log, onClose: none, onAnswer: none, onDeal: none }));
    expect(out).toContain(`${s.name} offers peace`);
    expect(out).toContain('>Accept<');
    expect(out).toContain('>Decline<');
    s.c.turn = 0;
    const side = panel(s.c, s.q.id);
    expect(side).toContain(`${s.name} offers peace, and ${tributeFor(s.c, s.a.id)} a turn in tribute.`);
    expect(side).toContain('>Accept<');
    s.c.peaceOffers = [];
    expect(html(createElement(TurnReport, { c: s.c, events: s.c.log, onClose: none, onAnswer: none, onDeal: none }))).not.toContain('>Accept<');
  });

  it('no attack mark on a peaceful neighbour', () => {
    const s = peaceSetup();
    s.strengths(5, 5);
    expect(neighbourMarks(s.c, 0, s.p.id).get(s.q.id)).toBe('attack');
    s.c.treaties = [{ power: s.a.id, payer: -1, since: 1, breaker: 0 }];
    expect(neighbourMarks(s.c, 0, s.p.id).has(s.q.id)).toBe(false);
  });

  it('the answer to a peace order is the notice', () => {
    const s = peaceSetup();
    s.strengths(10, 5);
    const out = playerOrder(s.c, { kind: 'makePeace', power: s.a.id, term: 'peace' });
    expect(out).toEqual({ stage: { kind: 'turn', notice: `${s.name} agreed to peace with you.` } });
  });
});

describe('review fixes', () => {
  it('a peace or alliance made another way drops the standing offer, and an offer cannot be accepted twice', () => {
    const s = peaceSetup();
    s.strengths(21, 10);
    s.c.peaceOffers = [s.a.id];
    peace(s.c, s.a.id, 'demand');
    expect(s.c.treaties).toHaveLength(1);
    expect(s.c.peaceOffers).toEqual([]);
    s.c.peaceOffers = [s.a.id];
    expect(why(s.c, 0, { kind: 'answerOffer', power: s.a.id, accept: true })).toBe(`You are already at peace with ${s.name}`);

    const { c, enemy } = allyCampaign();
    c.allies = [];
    c.peaceOffers = [enemy];
    for (const r of c.provinces) if (r.owner === enemy) r.garrison = { light: 1 };
    const other = c.powers.find((w) => w.id !== 0 && w.id !== enemy && w.alive)!;
    const near = c.provinces.find((r) => r.owner === enemy)!;
    c.provinces[links(near)[0]!]!.owner = other.id;
    c.provinces[links(near)[0]!]!.garrison = { light: 60 };
    applyCampaignCommand(c, 0, { kind: 'propose', power: enemy });
    expect(c.allies).toEqual([enemy]);
    expect(c.peaceOffers).toEqual([]);
    c.peaceOffers = [enemy];
    expect(why(c, 0, { kind: 'answerOffer', power: enemy, accept: true })).toBe(`${c.powers[enemy]!.name} is already your ally`);
  });

  it('a power that offers peace does not attack or spy on the player that turn', () => {
    const s = peaceSetup();
    // the player is strong overall, but the province beside the power is empty
    const far = s.c.provinces.find((r) => r.owner === 0 && r.id !== s.p.id)!;
    far.garrison = { light: 60 };
    for (const r of s.c.provinces) if (r.owner !== 0 && r.owner !== s.a.id) r.garrison = { light: 30 };
    s.p.garrison = {};
    s.q.garrison = { light: 20 };
    s.a.treasury = 1000;
    s.c.turn = s.a.id;
    aiTurn(s.c, s.a.id);
    expect(s.c.peaceOffers).toEqual([s.a.id]);
    expect(s.p.owner).toBe(0);
    expect(s.c.pending?.defender === 0).toBe(false);
  });

  it('Accept is disabled, with the reason, when accepting would be refused', () => {
    const s = peaceSetup();
    s.c.turn = s.a.id;
    applyCampaignCommand(s.c, s.a.id, { kind: 'offerPeace' });
    s.c.turn = 0;
    s.c.distrustUntil = s.c.round + 2;
    const reason = 'No power will make peace with you for 2 more turns: you broke your word';
    expect(provinceView(s.c, 0, s.q.id).offer!.why).toBe(reason);
    const side = panel(s.c, s.q.id);
    expect(side).toMatch(/<button[^>]*disabled=""[^>]*>Accept<\/button>/);
    expect(side).toContain(reason);
    const report = html(createElement(TurnReport, { c: s.c, events: s.c.log, onClose: none, onAnswer: none, onDeal: none }));
    expect(report).toMatch(/<button[^>]*disabled=""[^>]*>Accept<\/button>/);
    expect(report).toContain(reason);
  });
});

/** Ends the player's turn and plays on, auto-resolving any battle, until it is the player's turn again. */
function nextPlayerTurn(c: Campaign) {
  applyCampaignCommand(c, 0, { kind: 'endTurn' });
  for (let i = 0; i < 100 && c.outcome === 'playing'; i++) {
    advance(c);
    if (c.pending) resolvePending(c);
    else if (c.turn === 0) return;
  }
}

describe('peace through the turn order', () => {
  it('after an answer the report line says Peace made. or Declined.', () => {
    const s = peaceSetup();
    s.c.turn = s.a.id;
    applyCampaignCommand(s.c, s.a.id, { kind: 'offerPeace' });
    const events = [...s.c.log];
    s.c.turn = 0;
    applyCampaignCommand(s.c, 0, { kind: 'answerOffer', power: s.a.id, accept: true });
    let out = html(createElement(TurnReport, { c: s.c, events, onClose: none, onAnswer: none, onDeal: none }));
    expect(out).toContain('Peace made.');
    expect(out).not.toContain('>Accept<');

    const t = peaceSetup();
    t.c.turn = t.a.id;
    applyCampaignCommand(t.c, t.a.id, { kind: 'offerPeace' });
    const later = [...t.c.log];
    t.c.turn = 0;
    applyCampaignCommand(t.c, 0, { kind: 'answerOffer', power: t.a.id, accept: false });
    out = html(createElement(TurnReport, { c: t.c, events: later, onClose: none, onAnswer: none, onDeal: none }));
    expect(out).toContain('Declined.');
    // a power that fell meanwhile: no answer to show
    t.a.alive = false;
    out = html(createElement(TurnReport, { c: t.c, events: later, onClose: none, onAnswer: none, onDeal: none }));
    expect(out).not.toContain('Declined.');
  });

  it('a whole break cycle through the turn order', () => {
    const s = peaceSetup();
    for (const r of s.c.provinces) if (r.owner === 0) r.garrison = { light: 5 };
    s.q.garrison = { light: 80 };
    for (const w of s.c.powers) w.treasury = 0;
    s.c.round = 10;
    s.c.treaties = [{ power: s.a.id, payer: -1, since: 4, breaker: -1 }];
    const stage = endPlayerTurn(s.c);
    expect(s.c.log.some((e) => e.text === `${s.name} will end the peace at the start of its next turn.`)).toBe(true);
    if (stage.kind === 'report') expect(stage.events.some((e) => e.text.startsWith(`${s.name} will end the peace`))).toBe(true);
    while (s.c.pending) {
      resolvePending(s.c);
      advance(s.c);
    }
    expect(s.c.turn).toBe(0);
    expect(s.c.treaties).toEqual([{ power: s.a.id, payer: -1, since: 4, breaker: s.a.id }]);
    nextPlayerTurn(s.c);
    expect(s.c.treaties).toEqual([]);
    expect(s.c.log.some((e) => e.text === `The peace between you and ${s.name} is over.`)).toBe(true);
  });

  it('the final war ends treaties at the start of a turn', () => {
    const s = peaceSetup();
    for (const w of s.c.powers) if (w.alive && w.id !== 0) s.c.treaties.push({ power: w.id, payer: -1, since: 1, breaker: -1 });
    nextPlayerTurn(s.c);
    expect(s.c.treaties).toEqual([]);
    expect(s.c.log.some((e) => e.kind === 'finalWar' && e.text === 'The last alliances and treaties end. The final war begins.')).toBe(true);
  });
});
