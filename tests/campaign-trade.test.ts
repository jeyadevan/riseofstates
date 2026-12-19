/** Trade routes with rivals at peace with the player, and pacts between rivals (easy and normal). */
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { aiRefusals, aiTurn, isBorder } from '../src/campaign/ai';
import { launchAttack, resolvePending } from '../src/campaign/battle';
import { neighbourPowers } from '../src/campaign/diplomacy';
import { playerOrder } from '../src/campaign/flow';
import { newCampaign } from '../src/campaign/generate';
import { inPact, pactOf, reviewPacts } from '../src/campaign/pacts';
import { applyCampaignCommand, income, incomeFrom, validateCampaignCommand, type CampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { scoreOf } from '../src/campaign/score';
import { routePays } from '../src/campaign/trade';
import type { Campaign, Province } from '../src/campaign/types';
import { provinceView, topBar } from '../src/campaign/view';
import type { AiDifficulty } from '../src/sim/types';
import { CampaignTopBar, ProvincePanel } from '../src/ui/CampaignPanels';
import { campaignSetupFrom } from '../src/ui/CampaignStart';

/** A world shared out among the powers (no free land between them), with trade and pacts. */
const start = (difficulty: AiDifficulty = 'normal', seed = 4) => newCampaign({ seed, nation: 'builders', rivals: 4, difficulty, startAge: 0, trade: true, pacts: true });
const no = (reason: string) => ({ ok: false, reason });
const order = (c: Campaign, cmd: CampaignCommand) => expect(applyCampaignCommand(c, 0, cmd)).toEqual({ ok: true });
const peace = (c: Campaign, power: number) => c.treaties.push({ power, payer: -1, since: c.round, breaker: -1 });
const landOf = (c: Campaign, power: number) => c.provinces.filter((q) => q.owner === power);
const nextTo = (c: Campaign, q: Province, power: number) => [...q.land, ...q.sea].some((j) => c.provinces[j]!.owner === power);

describe('trade routes', () => {
  it('opens only with a rival at peace or allied, one at a time, and pays both sides', () => {
    const c = start();
    c.provinces.forEach((q) => (q.good = null));
    const name = c.powers[1]!.name;
    expect(validateCampaignCommand(c, 0, { kind: 'trade', power: 1 })).toEqual(no('Only a power at peace with you trades'));
    peace(c, 1);
    const [mine, theirs] = [income(c, 0), income(c, 1)];
    order(c, { kind: 'trade', power: 1 });
    expect(c.log.at(-1)!.text).toBe(`You opened a trade route with ${name}: it pays you 10 a turn.`);
    expect([income(c, 0), income(c, 1)]).toEqual([mine + 10, theirs + 10]);
    expect(validateCampaignCommand(c, 0, { kind: 'trade', power: 1 })).toEqual(no(`You already trade with ${name}`));
    expect(validateCampaignCommand(c, 0, { kind: 'trade', power: 0 })).toEqual(no('Not a power you can trade with'));
    c.allies = [2];
    expect(validateCampaignCommand(c, 0, { kind: 'trade', power: 2 })).toEqual(no(`You already trade with ${name}: close that route first`));
    order(c, { kind: 'endTrade', power: 1 });
    expect(c.log.at(-1)!.text).toBe(`You closed your trade route with ${name}.`);
    expect(validateCampaignCommand(c, 0, { kind: 'endTrade', power: 1 })).toEqual(no('You do not trade with them'));
    order(c, { kind: 'trade', power: 2 });
    expect(c.distrustUntil).toBe(0);
  });

  it('pays more for each rare good only the other has, once its age can use it, and more in later ages', () => {
    const c = start();
    c.provinces.forEach((q) => (q.good = null));
    const [a, b, d] = landOf(c, 1).filter((q) => q.level !== 3);
    a!.good = 'spice';
    b!.good = 'spice';
    d!.good = 'tin';
    expect(routePays(c, 0, 1)).toBe(10);
    c.powers[1]!.age = 2;
    expect(routePays(c, 0, 1)).toBe(30);
    expect(routePays(c, 1, 0)).toBe(16);
    landOf(c, 0)[0]!.good = 'spice';
    expect(routePays(c, 0, 1)).toBe(30);
    c.powers[0]!.age = 1;
    expect(routePays(c, 0, 1)).toBe(26);
  });

  it('on normal a rival refuses a player far ahead on score; on easy it never does', () => {
    for (const d of ['normal', 'easy'] as const) {
      const c = start(d);
      peace(c, 1);
      c.powers[0]!.age = 7;
      for (const q of landOf(c, 2)) q.owner = 0;
      expect(scoreOf(c, 0)).toBeGreaterThanOrEqual(1.5 * scoreOf(c, 1));
      const r = validateCampaignCommand(c, 0, { kind: 'trade', power: 1 });
      expect(r).toEqual(d === 'easy' ? { ok: true } : no(`${c.powers[1]!.name} will not make you richer: your score is too far ahead of its own`));
    }
  });

  it('closes when the peace or the alliance ends', () => {
    const c = start();
    peace(c, 1);
    c.allies = [2];
    order(c, { kind: 'trade', power: 2 });
    order(c, { kind: 'breakAlliance', power: 2 });
    expect(c.routes).toEqual([]);
    order(c, { kind: 'trade', power: 1 });
    order(c, { kind: 'breakPeace', power: 1 });
    expect(c.routes).toEqual([1]); // until the peace is really over
    for (let i = 0; i < 100 && !(c.round === 2 && c.turn === 0); i++) {
      if (c.pending) resolvePending(c);
      else applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
    }
    expect(c.round).toBe(2);
    expect(c.routes).toEqual([]);
    expect(c.log.map((e) => e.text)).toContain(`Your trade route with ${c.powers[1]!.name} closed.`);
  });

  it('a rival that falls takes its route and its pact with it', () => {
    const c = start();
    const cap = c.provinces[c.powers[1]!.capital]!;
    peace(c, 1);
    order(c, { kind: 'trade', power: 1 });
    c.pacts = [{ members: [1, 3], against: 4, since: 1 }];
    const from = c.provinces[cap.land[0]!]!;
    from.owner = 2;
    from.garrison = { light: 60 };
    from.fresh = {};
    cap.garrison = {};
    cap.forts = 0;
    c.turn = 2;
    launchAttack(c, 2, { from: from.id, to: cap.id, army: { light: 60 } });
    expect(c.powers[1]!.alive).toBe(false);
    expect([c.routes, c.pacts]).toEqual([[], []]);
  });

  it('a peace about to end opens no route', () => {
    const c = start();
    peace(c, 1);
    order(c, { kind: 'breakPeace', power: 1 });
    expect(validateCampaignCommand(c, 0, { kind: 'trade', power: 1 })).toEqual(no('The peace is ending'));
  });

  it('hard, and a campaign without trade, has none', () => {
    const c = newCampaign(campaignSetupFrom('traders', 4, 'hard', 0, 3));
    peace(c, 1);
    expect(validateCampaignCommand(c, 0, { kind: 'trade', power: 1 })).toEqual(no('There is no trade in this campaign'));
    expect(topBar(c, 0).trade).toBeNull();
    expect(provinceView(c, 0, c.powers[1]!.capital).trade).toBeNull();
    expect(income(c, 0)).toBe(incomeFrom(c, 0, landOf(c, 0)));
  });
});

/** Three powers that all border each other: two rivals and a third (the player when `me`). */
function trio(c: Campaign, me: boolean): { a: number; b: number; t: number } {
  for (let a = 1; a < 5; a++)
    for (const b of neighbourPowers(c, a).filter((x) => x > a))
      for (const t of neighbourPowers(c, a)) if ((t === 0) === me && t !== b && neighbourPowers(c, b).includes(t)) return { a, b, t };
  throw new Error('no such three');
}

/** Everyone weak, one power strong. */
function arm(c: Campaign, strong: number, n = 30): void {
  for (const q of c.provinces) q.garrison = { light: q.owner === strong ? n : 2 };
}

describe('pacts between rivals', () => {
  it('two rivals beside a much stronger one make a pact against it, and say so', () => {
    const c = start();
    const { a, b, t } = trio(c, false);
    arm(c, t);
    reviewPacts(c);
    const p = c.pacts.find((x) => x.against === t)!;
    expect(p.since).toBe(1);
    expect(p.members.every((m) => neighbourPowers(c, m).includes(t))).toBe(true);
    const [x, y] = p.members;
    expect(c.log.map((e) => e.text)).toContain(`${c.powers[x]!.name} and ${c.powers[y]!.name} made a pact against ${c.powers[t]!.name}.`);
    expect(inPact(c, x, y)).toBe(true);
    expect(inPact(c, a, t) || inPact(c, b, t)).toBe(false);
    // no rival is in two
    const all = c.pacts.flatMap((q) => q.members);
    expect(new Set(all).size).toBe(all.length);
  });

  it('the player has to be 2.5 times as strong as either, a rival 1.5 times', () => {
    for (const [n, me, some] of [[14, false, false], [18, false, true], [18, true, false], [30, true, true]] as const) {
      const c = start();
      const { a, b, t } = trio(c, me);
      for (const q of c.provinces) q.garrison = {};
      for (const [p, k] of [[a, 10], [b, 10], [t, n]] as const) c.provinces[c.powers[p]!.capital]!.garrison = { light: k };
      c.round = 10;
      reviewPacts(c);
      expect(c.pacts.some((p) => p.against === t), `${n} ${me}`).toBe(some);
    }
  });

  it('a neighbour not strong enough brings none', () => {
    const c = start();
    for (const q of c.provinces) q.garrison = { light: 5 };
    const { t } = trio(c, false);
    for (const q of landOf(c, t)) q.garrison = { light: 6 };
    reviewPacts(c);
    expect(c.pacts.filter((p) => p.against === t)).toEqual([]);
  });

  it('against the player: on normal after the breathing period, on easy never', () => {
    for (const [d, round, some] of [['normal', 4, false], ['normal', 5, true], ['easy', 30, false]] as const) {
      const c = start(d);
      trio(c, true);
      arm(c, 0);
      c.round = round;
      reviewPacts(c);
      expect(c.pacts.some((p) => p.against === 0), `${d} ${round}`).toBe(some);
      if (some) expect(c.log.some((e) => e.text.endsWith('made a pact against you.'))).toBe(true);
    }
  });

  it('partners do not attack each other, nor fear each other', () => {
    const c = start();
    const { a, b, t } = trio(c, false);
    c.pacts = [{ members: [a, b], against: t, since: 1 }];
    const from = landOf(c, a).find((q) => nextTo(c, q, b))!;
    const to = [...from.land, ...from.sea].find((j) => c.provinces[j]!.owner === b)!;
    c.turn = a;
    expect(validateCampaignCommand(c, a, { kind: 'attack', from: from.id, to, army: { light: 1 } })).toEqual(no('Its pact holds'));
    for (const j of [...from.land, ...from.sea]) c.provinces[j]!.owner = b;
    expect(isBorder(c, from)).toBe(false);
    c.pacts = [];
    expect(isBorder(c, from)).toBe(true);
  });

  it('a member goes for the power its pact is against first', () => {
    const c = start();
    const { a, b, t } = trio(c, false);
    // one province of `a`, with an equal enemy on either side: the lower id would be chosen
    for (const q of c.provinces) q.garrison = { light: 1 };
    const from = landOf(c, a).find((q) => q.level !== 3 && [...q.land, ...q.sea].length > 1)!;
    from.garrison = { light: 30 };
    const [x, y] = [...from.land, ...from.sea].map((j) => c.provinces[j]!).filter((q) => q.level !== 3);
    const other = c.powers.find((p) => p.ai && ![a, b, t].includes(p.id))!.id;
    for (const j of [...from.land, ...from.sea]) if (c.provinces[j]!.level !== 3) c.provinces[j]!.owner = a;
    x!.owner = other;
    y!.owner = t;
    const target = (pacts: Campaign['pacts']) => {
      const d = structuredClone(c);
      d.pacts = pacts;
      d.turn = a;
      d.powers[a]!.treasury = 0;
      for (const q of d.provinces) q.built = 0;
      aiTurn(d, a, 'normal');
      return d.log.find((e) => e.kind === 'surrender' || e.kind === 'attack' || e.kind === 'captured')?.province;
    };
    const at = (against: number) => target([{ members: [a, b], against, since: 1 }]);
    expect(at(t)).toBe(y!.id);
    expect(at(other)).toBe(x!.id);
  });

  it('lasts five rounds at least, then until the threat has passed', () => {
    const c = start();
    const { a, b, t } = trio(c, false);
    for (const q of c.provinces) q.garrison = { light: 5 };
    for (const q of landOf(c, t)) q.garrison = {};
    c.pacts = [{ members: [a, b], against: t, since: 1 }];
    c.round = 5;
    reviewPacts(c);
    expect(pactOf(c, a)?.against).toBe(t);
    c.round = 6;
    reviewPacts(c);
    expect(c.pacts.some((p) => p.against === t)).toBe(false);
    expect(c.log.map((e) => e.text)).toContain(`The pact between ${c.powers[a]!.name} and ${c.powers[b]!.name} is over.`);
    // at once when the power it is against has fallen
    c.pacts = [{ members: [a, b], against: t, since: 6 }];
    c.powers[t]!.alive = false;
    reviewPacts(c);
    expect(c.pacts.some((p) => p.against === t)).toBe(false);
  });

  it('peace or an alliance with a member breaks it, and a friend of the player joins none', () => {
    for (const how of ['peace', 'alliance', 'offer'] as const) {
      const c = start();
      const { a, b, t } = trio(c, true);
      arm(c, how === 'alliance' ? b : 0, 10);
      c.pacts = [{ members: [a, b], against: t, since: 1 }];
      if (how === 'offer') c.peaceOffers = [a];
      const cmd: CampaignCommand = how === 'peace' ? { kind: 'makePeace', power: a, term: 'peace' } : how === 'alliance' ? { kind: 'propose', power: a } : { kind: 'answerOffer', power: a, accept: true };
      const out = playerOrder(c, cmd);
      expect(c.pacts, how).toEqual([]);
      const notice = 'stage' in out && out.stage.kind === 'turn' ? out.stage.notice! : '';
      expect(notice).toContain(`${c.powers[a]!.name} left its pact with ${c.powers[b]!.name}.`);
      arm(c, 0);
      c.round = 10;
      reviewPacts(c);
      expect(pactOf(c, a), how).toBeUndefined();
    }
  });

  it('rivals in pacts play whole campaigns without a refused order, and hard makes none', () => {
    const before = aiRefusals();
    let pacts = 0;
    for (const d of ['normal', 'easy', 'hard'] as const)
      for (let seed = 1; seed <= 3; seed++) {
        const c = newCampaign(campaignSetupFrom('legion', 5, d, 0, seed));
        while (c.outcome === 'playing' && c.round < 30) {
          if (c.pending) resolvePending(c);
          else if (c.turn === 0 || c.powers[c.turn]!.attacked) applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
          else aiTurn(c, c.turn);
          if (d === 'easy') expect(c.pacts.some((p) => p.against === 0)).toBe(false);
          if (d === 'hard') expect(c.pacts).toEqual([]);
          else pacts = Math.max(pacts, c.pacts.length);
        }
      }
    expect(pacts).toBeGreaterThan(0);
    expect(aiRefusals()).toBe(before);
  }, 60000);
});

describe('what the screen shows', () => {
  const html = (e: ReactElement) => renderToStaticMarkup(e);
  const none = () => {};
  const panel = (c: Campaign, id: number) =>
    html(
      createElement(ProvincePanel, {
        view: provinceView(c, 0, id), pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none,
        onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none,
      }),
    );
  const bar = (c: Campaign) => html(createElement(CampaignTopBar, { bar: topBar(c, 0), onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));

  it('the rival panel: trade after peace, what it pays, and closing it', () => {
    const c = start();
    c.provinces.forEach((q) => (q.good = null));
    const id = c.powers[1]!.capital;
    const name = c.powers[1]!.name;
    expect(panel(c, id)).toContain(`At peace, you can open a trade route with ${name}.`);
    expect(panel(c, id)).not.toContain('Open a trade route<');
    expect(bar(c)).not.toContain('Trade with');
    peace(c, 1);
    landOf(c, 1)[0]!.good = 'spice';
    c.powers[1]!.age = 1;
    expect(panel(c, id)).toContain(`A trade route would pay: you 20 a turn, ${name} 13. It has spice, which you lack.`);
    expect(panel(c, id)).toContain('Open a trade route');
    order(c, { kind: 'trade', power: 1 });
    expect(panel(c, id)).toContain(`You trade with ${name}: you 20 a turn, ${name} 13.`);
    expect(panel(c, id)).toContain('Close the trade route');
    expect(bar(c)).toContain(`Trade with ${name}: +20`);
    expect(panel(c, c.powers[0]!.capital)).not.toContain('trade route');
  });

  it('the rival panel names its pact', () => {
    const c = start();
    c.pacts = [{ members: [1, 2], against: 0, since: 1 }];
    const [one, two] = [c.powers[1]!.name, c.powers[2]!.name];
    expect(panel(c, c.powers[1]!.capital)).toContain(`In a pact with ${two} against you. Peace or an alliance with ${one} ends it.`);
    c.pacts[0]!.against = 3;
    expect(panel(c, c.powers[2]!.capital)).toContain(`In a pact with ${one} against ${c.powers[3]!.name}.`);
    expect(panel(c, c.powers[3]!.capital)).not.toContain('In a pact');
  });
});

it('routes and pacts are saved, and a version 13 save loads without them', () => {
  const c = start();
  peace(c, 1);
  order(c, { kind: 'trade', power: 1 });
  c.pacts = [{ members: [2, 3], against: 0, since: 1 }];
  expect(loadCampaign(saveCampaign(c))).toEqual(c);
  const file = JSON.parse(saveCampaign(start())) as { version: number; campaign: Partial<Campaign> };
  expect(file.version).toBe(17);
  delete file.campaign.routes;
  delete file.campaign.pacts;
  file.version = 13;
  const old = loadCampaign(JSON.stringify(file));
  expect([old.routes, old.pacts]).toEqual([[], []]);
});
