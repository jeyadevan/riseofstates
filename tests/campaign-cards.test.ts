/** Cards: one-off boosts only the player earns, by taking rare goods, capitals and whole regions (easy and normal). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { capOf } from '../src/campaign/army';
import { applyBattleResult } from '../src/campaign/battle';
import { cardTargets } from '../src/campaign/cardPlay';
import { CARD_KINDS } from '../src/campaign/cards';
import { convoyArrives } from '../src/campaign/convoy';
import { currentStage, playerOrder, savedAtOnce } from '../src/campaign/flow';
import { newCampaign } from '../src/campaign/generate';
import { ageCost, applyCampaignCommand, income, skipBonus, validateCampaignCommand, type CampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { BattleResult, Campaign, CardKind, PendingBattle, Province } from '../src/campaign/types';
import { provinceView, topBar } from '../src/campaign/view';
import { CampaignTopBar, CardChoice } from '../src/ui/CampaignPanels';
import { campaignSetupFrom } from '../src/ui/CampaignStart';

const none = () => {};
const start = (difficulty: 'easy' | 'normal' | 'hard' = 'normal', seed = 1): Campaign => newCampaign(campaignSetupFrom('builders', 5, difficulty, 0, seed));
const links = (q: Province) => [...q.land, ...q.sea];
const lands = (c: Campaign, power = 0) => c.provinces.filter((q) => q.owner === power && q.level !== 3);
/** The player has these cards in hand. */
const holding = (...hand: CardKind[]): Campaign => {
  const c = start();
  c.cards!.hand = hand;
  return c;
};
const play = (c: Campaign, card: CardKind, province?: number) => applyCampaignCommand(c, 0, { kind: 'playCard', card, province });
const why = (c: Campaign, cmd: CampaignCommand) => {
  const r = validateCampaignCommand(c, 0, cmd);
  return r.ok ? null : r.reason;
};
/** `attacker` fights for the province, and wins unless told otherwise. */
function fight(c: Campaign, to: Province, attacker = 0, r: Partial<BattleResult> = {}): void {
  const from = c.provinces.find((q) => q.owner === attacker)!;
  const b: PendingBattle = { from: from.id, to: to.id, attacker, defender: to.owner, army: { light: 5 }, kind: 'conquest' };
  c.pending = b;
  applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: { light: 4 }, defenderSurvivors: {}, fortsLeft: 0, ...r });
}
/** A rival's province next to one of the player's (made so). */
function enemyNextDoor(c: Campaign): Province {
  const mine = lands(c)[0]!;
  const q = c.provinces[links(mine).find((j) => c.provinces[j]!.owner !== 0)!]!;
  Object.assign(q, { owner: 1, level: 1, good: null, forts: 2 });
  return q;
}
/** A plain province that is not the player's, in a region the player is far from holding. */
const plain = (c: Campaign) => c.provinces.find((q) => q.owner !== 0 && q.level === 1 && !q.good)!;
const bar = (c: Campaign) => renderToStaticMarkup(createElement(CampaignTopBar, { bar: topBar(c, 0), onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));

describe('earning cards', () => {
  it('a rare good, a capital and a whole region each offer a choice of two different cards, once', () => {
    const c = start();
    const rare = c.provinces.find((q) => q.owner !== 0 && q.good)!;
    fight(c, rare);
    expect(c.cards!.offers).toHaveLength(1);
    expect(c.cards!.offers[0]!.why).toContain(rare.name);
    const [a, b] = c.cards!.offers[0]!.pick;
    expect(a).not.toBe(b);
    rare.owner = 1;
    fight(c, rare);
    expect(c.cards!.offers).toHaveLength(1);

    const d = start();
    const capital = d.provinces[d.powers[1]!.capital]!;
    for (const q of d.provinces) if (q.owner === 1 && q !== capital) q.owner = 2;
    fight(d, capital);
    expect(d.cards!.offers.map((o) => o.why)).toEqual([`You took the capital ${capital.name}.`]);

    const e = start();
    const r = e.regions.find((x) => x.provinces.every((p) => e.provinces[p]!.level !== 3))!;
    for (const p of r.provinces) Object.assign(e.provinces[p]!, { owner: 0, level: 1, good: null });
    const last = e.provinces[r.provinces.at(-1)!]!;
    last.owner = 1;
    fight(e, last);
    expect(e.cards!.offers.map((o) => o.why)).toEqual([`You hold all of ${r.name}.`]);
    last.owner = 1;
    fight(e, last);
    expect(e.cards!.offers).toHaveLength(1);
  });

  it('a plain province, a lost battle, land you started with and a rival’s conquest earn none', () => {
    const c = start();
    fight(c, plain(c));
    const rare = c.provinces.find((q) => q.owner !== 0 && q.good)!;
    fight(c, rare, 0, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 1 } });
    fight(c, rare, rare.owner === 1 ? 2 : 1);
    expect(c.cards!.offers).toEqual([]);
    for (let seed = 1; seed <= 20; seed++) {
      const d = start('normal', seed);
      const own = d.provinces.filter((q) => q.owner === 0 && q.good)[0];
      if (!own) continue;
      own.owner = 1;
      fight(d, own);
      expect(d.cards!.offers).toEqual([]);
      return;
    }
    throw new Error('no seed starts the player with a rare good');
  });

  it('hard has none', () => {
    const c = start('hard');
    expect(c.cards).toBeNull();
    expect(topBar(c, 0).cards).toBeNull();
    expect(bar(c)).not.toContain('Cards');
    expect(why(c, { kind: 'playCard', card: 'coffers' })).toBe('There are no cards in this campaign');
    fight(c, c.provinces.find((q) => q.owner !== 0 && q.good)!);
    expect(currentStage(c).kind).toBe('turn');
  });
});

describe('choosing', () => {
  const offered = (...hand: CardKind[]) => {
    const c = holding(...hand);
    c.cards!.offers = [{ why: 'You took it.', pick: ['march', 'arms'] }, { why: 'And it.', pick: ['coffers', 'truce'] }];
    return c;
  };

  it('keeps one of the two, or neither, one offer after the other', () => {
    const c = offered();
    expect(currentStage(c)).toMatchObject({ kind: 'card', offer: { pick: ['march', 'arms'] }, hand: [] });
    const out = playerOrder(c, { kind: 'takeCard', choice: 1 });
    expect(out).toMatchObject({ stage: { kind: 'card', offer: { pick: ['coffers', 'truce'] }, hand: ['arms'] } });
    expect(savedAtOnce({ kind: 'takeCard', choice: 1 })).toBe(true);
    expect(playerOrder(c, { kind: 'takeCard', choice: -1 })).toMatchObject({ stage: { kind: 'turn' } });
    expect(c.cards!.hand).toEqual(['arms']);
    expect(why(c, { kind: 'takeCard', choice: 0 })).toBe('No card to choose');
  });

  it('a full hand swaps one out', () => {
    const c = offered('march', 'arms', 'sappers', 'supply', 'builders');
    expect(why(c, { kind: 'takeCard', choice: 0 })).toBe('Your hand is full: choose a card to give up');
    expect(why(c, { kind: 'takeCard', choice: 0, drop: 5 })).toBe('Your hand is full: choose a card to give up');
    expect(why(c, { kind: 'takeCard', choice: 2 as 0 })).toBe('No such card');
    expect(applyCampaignCommand(c, 0, { kind: 'takeCard', choice: 0, drop: 2 }).ok).toBe(true);
    expect(c.cards!.hand).toEqual(['march', 'arms', 'supply', 'builders', 'march']);
    expect(why(c, { kind: 'takeCard', choice: -1 })).toBeNull();
  });

  it('an overpowering attack that earns a card still says what happened', () => {
    const c = start();
    const mine = lands(c)[0]!;
    const to = c.provinces[links(mine).find((j) => c.provinces[j]!.owner !== 0)!]!;
    Object.assign(to, { level: 2, good: 'tin', garrison: {}, owner: c.powers.length - 1 });
    const out = playerOrder(c, { kind: 'attack', from: mine.id, to: to.id, army: { ranged: 2 } });
    expect(out).toMatchObject({ stage: { kind: 'card' } });
    expect((out as { stage: { notice: string } }).stage.notice).toContain(to.name);
  });
});

describe('playing', () => {
  it('one card a turn, from the hand, and never by a rival', () => {
    const c = holding('coffers', 'coffers');
    expect(why(c, { kind: 'playCard', card: 'march' })).toBe('That card is not in your hand');
    expect(play(c, 'coffers').ok).toBe(true);
    expect(c.cards!.hand).toEqual(['coffers']);
    expect(why(c, { kind: 'playCard', card: 'coffers' })).toBe('You have already played a card this turn');
    c.round++;
    expect(play(c, 'coffers').ok).toBe(true);
    c.cards!.hand = ['coffers'];
    c.round++;
    c.turn = 1;
    expect(applyCampaignCommand(c, 1, { kind: 'playCard', card: 'coffers' }).ok).toBe(false);
  });

  it('Forced March: a second attack, after the first, with no pay for holding back', () => {
    const c = holding('march');
    expect(why(c, { kind: 'playCard', card: 'march' })).toBe('Use your first attack first');
    c.powers[0]!.attacked = true;
    expect(play(c, 'march').ok).toBe(true);
    expect(c.powers[0]!.attacked).toBe(false);
    expect(skipBonus(c)).toBe(0);
    c.skips = 2;
    applyCampaignCommand(c, 0, { kind: 'endTurn' });
    expect(c.skips).toBe(0);
    expect(c.log.filter((e) => e.kind === 'bonus')).toEqual([]);
  });

  it('Call to Arms: 4 soldiers ready at once, where there is room', () => {
    const c = holding('arms', 'arms');
    const q = lands(c)[0]!;
    q.garrison = { light: 2 };
    q.fresh = {};
    expect(play(c, 'arms', q.id).ok).toBe(true);
    expect(q.garrison).toEqual({ light: 6 });
    expect(q.fresh).toEqual({});
    c.round++;
    q.garrison = { light: capOf(c, q) - 3 };
    expect(why(c, { kind: 'playCard', card: 'arms', province: q.id })).toBe(`${q.name} has no room for 4 more`);
    expect(why(c, { kind: 'playCard', card: 'arms', province: plain(c).id })).toBe('Not your province');
    expect(why(c, { kind: 'playCard', card: 'arms' })).toBe('Not your province');
    c.powers[0]!.age = 2;
    q.garrison = {};
    play(c, 'arms', q.id);
    expect(q.garrison).toEqual({ heavy: 4 });
  });

  it('Sappers: an enemy province next door loses its forts', () => {
    const c = holding('sappers');
    const q = enemyNextDoor(c);
    const far = c.provinces.find((p) => p.owner === 2 && !links(p).some((j) => c.provinces[j]!.owner === 0))!;
    far.forts = 1;
    expect(why(c, { kind: 'playCard', card: 'sappers', province: far.id })).toBe('Not a neighbouring province');
    expect(why(c, { kind: 'playCard', card: 'sappers', province: lands(c)[0]!.id })).toBe("Not a rival's province");
    c.allies = [1];
    expect(why(c, { kind: 'playCard', card: 'sappers', province: q.id })).toBe(`You are allied with ${c.powers[1]!.name}`);
    c.allies = [];
    expect([...cardTargets(c, 'sappers')]).toContain(q.id);
    expect(play(c, 'sappers', q.id).ok).toBe(true);
    expect(q.forts).toBe(0);
  });

  it('Supply Train: 6 wagons, at most 12 in a province', () => {
    const c = holding('supply', 'supply');
    const q = lands(c)[0]!;
    q.stores = 8;
    expect(play(c, 'supply', q.id).ok).toBe(true);
    expect(q.stores).toBe(12);
    c.round++;
    expect(why(c, { kind: 'playCard', card: 'supply', province: q.id })).toBe(`${q.name} can store no more wagons`);
  });

  it('Master Builders: a level, even where you have built this turn', () => {
    const c = holding('builders', 'builders');
    const q = lands(c)[0]!;
    q.builtRound = c.round;
    expect(play(c, 'builders', q.id).ok).toBe(true);
    expect(q.built).toBe(1);
    c.round++;
    q.built = 3;
    expect(why(c, { kind: 'playCard', card: 'builders', province: q.id })).toBe(`${q.name} is at the highest level`);
  });

  it("Full Coffers: half a turn's income", () => {
    const c = holding('coffers');
    const before = c.powers[0]!.treasury;
    play(c, 'coffers');
    expect(c.powers[0]!.treasury - before).toBe(Math.round(income(c, 0) / 2));
  });

  it('Gathering of Scholars: 30% off one age, this turn only', () => {
    const c = holding('scholars');
    c.powers[0]!.treasury = 5000;
    play(c, 'scholars');
    expect(ageCost(c, 0)).toBe(210);
    applyCampaignCommand(c, 0, { kind: 'research' });
    expect(ageCost(c, 0)).toBe(450);
    const d = holding('scholars', 'scholars');
    play(d, 'scholars');
    d.round++;
    expect(ageCost(d, 0)).toBe(300);
    d.powers[0]!.age = 7;
    expect(why(d, { kind: 'playCard', card: 'scholars' })).toBe('Already in the last age');
  });
});

describe('Sworn Truce', () => {
  const sworn = () => {
    const c = holding('truce');
    c.round = 20;
    const q = enemyNextDoor(c);
    expect(play(c, 'truce', q.id).ok).toBe(true);
    return { c, q, mine: c.provinces[links(q).find((j) => c.provinces[j]!.owner === 0)!]! };
  };
  const strike = (c: Campaign, q: Province, mine: Province) => {
    c.turn = 1;
    q.garrison = { light: 30 };
    q.fresh = {};
    const cmds: CampaignCommand[] = [{ kind: 'attack', from: q.id, to: mine.id, army: { light: 20 } }, { kind: 'spy', to: mine.id }];
    c.powers[1]!.treasury = 500;
    return cmds.map((cmd) => validateCampaignCommand(c, 1, cmd).ok);
  };

  it('stops its attacks and spies for 3 of its turns, and no one else’s', () => {
    const { c, q, mine } = sworn();
    for (const round of [20, 21, 22]) {
      c.round = round;
      expect(strike(c, q, mine)).toEqual([false, false]);
    }
    c.round = 23;
    expect(strike(c, q, mine)).toEqual([true, true]);
    c.round = 20;
    q.owner = 2;
    c.turn = 2;
    expect(validateCampaignCommand(c, 2, { kind: 'attack', from: q.id, to: mine.id, army: { light: 20 } }).ok).toBe(true);
  });

  it('the rival’s own turn makes no such move, and is never refused one', () => {
    const { c, q, mine } = sworn();
    strike(c, q, mine);
    q.garrison = { light: 40 };
    mine.garrison = { light: 1 };
    aiTurn(c, 1);
    expect(mine.owner).toBe(0);
    expect(c.pending?.defender).not.toBe(0);
  });

  it('ends when you attack it, spy on it to overthrow it, or send sappers', () => {
    for (const how of ['attack', 'spy', 'sappers'] as const) {
      const { c, q, mine } = sworn();
      mine.garrison = { light: 3 };
      mine.fresh = {};
      q.garrison = { light: 3 };
      c.powers[0]!.treasury = 500;
      c.cards!.hand = ['sappers'];
      c.cards!.played = -1;
      expect(provinceView(c, 0, q.id).truce).toBe(3);
      const cmd: CampaignCommand = how === 'attack' ? { kind: 'attack', from: mine.id, to: q.id, army: { light: 2 } } : how === 'spy' ? { kind: 'spy', to: q.id } : { kind: 'playCard', card: 'sappers', province: q.id };
      expect(applyCampaignCommand(c, 0, cmd).ok, how).toBe(true);
      expect(c.cards!.truces, how).toEqual([]);
    }
  });

  it('keeps it from ambushing a convoy', () => {
    const { c, q, mine } = sworn();
    for (const j of links(mine)) if (c.provinces[j]!.owner !== 0) c.provinces[j]!.owner = 1;
    q.garrison = { light: 10 };
    c.allies = [2];
    c.convoy = { ally: 2, source: -1, province: mine.id, help: 'supplies', wagons: 6, troops: {}, escort: {}, arrives: c.round };
    convoyArrives(c);
    expect(c.pending).toBeNull();
    expect(mine.stores).toBe(6);
  });

  it('is not sworn with an ally, a partner in peace, the militia, or twice', () => {
    const { c, q } = sworn();
    c.round++;
    c.cards!.hand = ['truce'];
    const cmd: CampaignCommand = { kind: 'playCard', card: 'truce', province: q.id };
    const name = c.powers[1]!.name;
    expect(why(c, cmd)).toBe(`You already have a truce with ${name}`);
    c.cards!.truces = [];
    c.allies = [1];
    expect(why(c, cmd)).toBe(`You are allied with ${name}`);
    c.allies = [];
    c.treaties = [{ power: 1, payer: -1, since: 1, breaker: -1 }];
    expect(why(c, cmd)).toBe(`You are at peace with ${name}`);
    q.owner = c.powers.length - 1;
    expect(why(c, cmd)).toBe("Not a rival's province");
  });
});

describe('what the player is shown', () => {
  it('the top bar holds the hand, each card with what it does and why it cannot be played', () => {
    const c = holding('march', 'arms', 'coffers');
    const v = topBar(c, 0).cards!;
    expect(v.most).toBe(5);
    expect(v.hand.map((h) => [h.name, h.aim, h.why])).toEqual([
      ['Forced March', false, 'Use your first attack first'],
      ['Call to Arms', true, null],
      ['Full Coffers', false, null],
    ]);
    expect(bar(c)).toContain('Cards 3 of 5');
    for (const q of lands(c)) q.garrison = { light: 40 };
    c.provinces[c.powers[0]!.capital]!.garrison = { light: 60 };
    expect(topBar(c, 0).cards!.hand[1]!.why).toBe('No province to play it on now');
    play(c, 'coffers');
    expect(new Set(topBar(c, 0).cards!.hand.map((h) => h.why))).toEqual(new Set(['You have already played a card this turn']));
  });

  it('the choice shows both cards, and a full hand to swap from', () => {
    const offer = { why: 'You took Khaeris.', pick: ['march', 'truce'] as [CardKind, CardKind] };
    const html = (hand: CardKind[]) => renderToStaticMarkup(createElement(CardChoice, { offer, hand, onTake: none }));
    expect(html([])).toContain('Sworn Truce');
    expect(html([])).toContain('You took Khaeris.');
    expect(html([])).not.toContain('give up');
    expect(html(['coffers', 'arms', 'arms', 'supply', 'builders'])).toContain('give up');
  });

  it('every card can be drawn', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const c = start('easy', seed);
      fight(c, c.provinces.find((q) => q.owner !== 0 && q.good)!);
      for (const o of c.cards!.offers) o.pick.forEach((k) => seen.add(k));
    }
    expect([...seen].sort()).toEqual([...CARD_KINDS].sort());
  });

  it('cards are saved, and a version 12 save loads without them', () => {
    const c = holding('march');
    c.cards!.offers = [{ why: 'x', pick: ['arms', 'truce'] }];
    expect(loadCampaign(saveCampaign(c))).toEqual(c);
    const file = JSON.parse(saveCampaign(start())) as { version: number; campaign: Partial<Campaign> };
    expect(file.version).toBe(14);
    delete file.campaign.cards;
    delete file.campaign.setup!.cards;
    file.version = 12;
    expect(loadCampaign(JSON.stringify(file)).cards).toBeNull();
  });
});
