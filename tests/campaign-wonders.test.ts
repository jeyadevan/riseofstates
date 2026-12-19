/** Wonders: eight great works, one of each in the world, each with a bonus for its owner (easy and normal). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { aiTurn } from '../src/campaign/ai';
import { armySize, capOf } from '../src/campaign/army';
import { applyBattleResult, defenceStrength } from '../src/campaign/battle';
import { battleSetup } from '../src/campaign/fought';
import { newCampaign } from '../src/campaign/generate';
import { ageCost, applyCampaignCommand, buildCost, fortCost, income, unitCost, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { scoreOf } from '../src/campaign/score';
import type { BattleResult, Campaign, PendingBattle, Province } from '../src/campaign/types';
import { mapBadges, provinceView, topBar } from '../src/campaign/view';
import { createWorld } from '../src/sim/world';
import type { Age } from '../src/sim/types';
import { CampaignTopBar, ProvincePanel } from '../src/ui/CampaignPanels';
import { campaignSetupFrom } from '../src/ui/CampaignStart';

const none = () => {};
const start = (difficulty: 'easy' | 'normal' | 'hard' = 'normal', seed = 1): Campaign => {
  const c = newCampaign(campaignSetupFrom('builders', 5, difficulty, 0, seed));
  c.powers[0]!.treasury = 10000;
  return c;
};
/** The power's provinces that are not a capital. */
const lands = (c: Campaign, power = 0): Province[] => c.provinces.filter((q) => q.owner === power && q.level !== 3);
const raise = (c: Campaign, province: number, age: number, power = 0) => applyCampaignCommand(c, power, { kind: 'wonder', province, age: age as Age });
const why = (c: Campaign, province: number, age: number) => {
  const r = validateCampaignCommand(c, 0, { kind: 'wonder', province, age: age as Age });
  return r.ok ? null : r.reason;
};
/** Gives the province a finished wonder. */
const built = (c: Campaign, province: number, age: number) => c.wonders.push({ age: age as Age, province, left: 0 });
/** The rest of the round goes by; the player's next turn starts. */
function nextTurn(c: Campaign): void {
  c.turn = c.powers.length - 2; // the last rival hands the turn back to the player
  c.log = [];
  applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
}
/** The attacker takes (or fails to take) the province. */
function fight(c: Campaign, to: Province, attacker: number, r: Partial<BattleResult>): void {
  const from = c.provinces.find((q) => q.owner === attacker)!;
  const b: PendingBattle = { from: from.id, to: to.id, attacker, defender: to.owner, army: { light: 5 }, kind: 'conquest' };
  c.pending = b;
  applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: { light: 4 }, defenderSurvivors: {}, fortsLeft: 0, ...r });
}
const bar = (c: Campaign) => renderToStaticMarkup(createElement(CampaignTopBar, { bar: topBar(c, 0), onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));
const panel = (c: Campaign, id: number) =>
  renderToStaticMarkup(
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

describe('raising a wonder', () => {
  it('costs its price and stands after three turns', () => {
    const c = start();
    const q = lands(c)[0]!;
    const score = scoreOf(c, 0);
    expect(raise(c, q.id, 0).ok).toBe(true);
    expect(c.powers[0]!.treasury).toBe(9500);
    expect(c.wonders).toEqual([{ age: 0, province: q.id, left: 3 }]);
    nextTurn(c);
    nextTurn(c);
    expect(c.wonders[0]!.left).toBe(1);
    expect(unitCost(c, 0, 'light')).toBe(30);
    expect(scoreOf(c, 0)).toBe(score);
    nextTurn(c);
    expect(c.wonders[0]!.left).toBe(0);
    expect(c.log.filter((e) => e.kind === 'wonder').map((e) => e.text)).toEqual([`You finished the Megalith Ring in ${q.name}: soldiers cost 10% less.`]);
    expect(unitCost(c, 0, 'light')).toBe(27);
    expect(scoreOf(c, 0)).toBe(score + 15);
    nextTurn(c);
    expect(c.log.filter((e) => e.kind === 'wonder')).toEqual([]);
  });

  it('is refused with the reason', () => {
    const c = start();
    const [a, b] = lands(c) as [Province, Province];
    expect(why(c, c.powers[0]!.capital, 0)).toBe('A wonder cannot stand in a capital');
    expect(why(c, lands(c, 1)[0]!.id, 0)).toBe('Not your province');
    expect(why(c, a.id, 1)).toBe('The Grand Amphitheatre needs the Classical Age');
    expect(why(c, a.id, 8)).toBe('No such wonder');
    expect(why(c, a.id, 0.5)).toBe('No such wonder');
    c.powers[0]!.treasury = 499;
    expect(why(c, a.id, 0)).toBe('Not enough Treasury');
    c.powers[0]!.treasury = 10000;
    c.powers[0]!.age = 2;
    expect(raise(c, a.id, 0).ok).toBe(true);
    expect(why(c, b.id, 1)).toBe(`You are still building the Megalith Ring in ${a.name}`);
    c.wonders[0]!.left = 0;
    expect(why(c, a.id, 1)).toBe(`${a.name} already has a wonder`);
    expect(why(c, b.id, 0)).toBe('The Megalith Ring has been claimed');
    expect(why(c, b.id, 1)).toBeNull();
  });

  it('is claimed by whoever starts it first', () => {
    const c = start();
    c.turn = 1;
    c.powers[1]!.treasury = 600;
    const q = lands(c, 1)[0]!;
    expect(raise(c, q.id, 0, 1).ok).toBe(true);
    expect(c.log.at(-1)!.text).toBe(`${c.powers[1]!.name} began the Megalith Ring in ${q.name}.`);
    c.turn = 0;
    expect(why(c, lands(c)[0]!.id, 0)).toBe('The Megalith Ring has been claimed');
  });

  it('hard has none', () => {
    const c = start('hard');
    expect(c.wonders).toEqual([]);
    expect(why(c, lands(c)[0]!.id, 0)).toBe('There are no wonders in this campaign');
    expect(bar(c)).not.toContain('Wonders');
    expect(panel(c, lands(c)[0]!.id)).not.toContain('onder');
  });
});

describe('what each wonder gives', () => {
  /** A measure for the player, without and with the finished wonder of `age`. */
  const both = (age: number, measure: (c: Campaign) => number) => {
    const c = start();
    c.provinces.forEach((q) => Object.assign(q, { built: 0 }));
    const before = measure(c);
    built(c, lands(c)[0]!.id, age);
    return [before, measure(c)] as [number, number];
  };

  it('the Megalith Ring: soldiers cost 10% less', () => expect(both(0, (c) => unitCost(c, 0, 'light'))).toEqual([30, 27]));
  it('the Grand Amphitheatre: every province holds 10 more', () => {
    expect(both(1, (c) => capOf(c, lands(c)[0]!))).toEqual([40, 50]);
    expect(both(1, (c) => capOf(c, c.provinces[c.powers[0]!.capital]!))).toEqual([60, 70]);
    expect(both(1, (c) => capOf(c, lands(c, 1)[0]!))).toEqual([40, 40]);
  });
  it('the Great Cathedral: the next age costs 20% less', () => expect(both(2, (c) => ageCost(c, 0)!)).toEqual([300, 240]));
  it('the Star Fortress: every province defends 15% better, and stands a level higher in a fought battle', () => {
    const [a, b] = both(3, (c) => defenceStrength(c, c.powers[0]!.capital));
    expect(b / a).toBeCloseTo(1.15);
    const [x, y] = both(3, (c) => battleSetup(c, { from: lands(c, 1)[0]!.id, to: c.powers[0]!.capital, attacker: 1, defender: 0, army: { light: 4 }, kind: 'defence' }).battle!.built ?? 0);
    expect([x, y]).toEqual([0, 1]);
  });
  it('the Royal Exchange: income is 20% higher', () => {
    const [a, b] = both(4, (c) => income(c, 0));
    expect(b / a).toBeCloseTo(1.2);
  });
  it('the Exhibition Palace: forts and levels cost 25% less', () => {
    expect(both(5, (c) => fortCost(c, 0, lands(c)[0]!.id))).toEqual([40, 30]);
    expect(both(5, (c) => buildCost(c, lands(c)[0]!.id)!)).toEqual([80, 60]);
  });
  it("the Space Centre: every province's troops are seen", () => {
    const c = start();
    const far = c.provinces.find((q) => provinceView(c, 0, q.id).sight === 'far')!;
    far.seen = { round: 1, garrison: {}, forts: 0 };
    expect(mapBadges(c, 0)).toContainEqual({ province: far.id, kind: 'seen' });
    built(c, lands(c)[0]!.id, 6);
    const v = provinceView(c, 0, far.id);
    expect(v.sight).toBe('full');
    expect(v.garrison.reduce((s, u) => s + u.count, 0)).toBe(armySize(far.garrison));
    expect(v.forts).toBe(far.forts);
    expect(v.look).toBeNull();
    expect(mapBadges(c, 0)).not.toContainEqual({ province: far.id, kind: 'seen' });
  });
  it('the Orbital Elevator: 40 score, where the others give 15', () => {
    expect(both(7, (c) => scoreOf(c, 0)).reduce((a, b) => b - a)).toBe(40);
    for (let age = 0; age < 7; age++) expect(both(age, (c) => scoreOf(c, 0)).reduce((a, b) => b - a)).toBe(15);
  });
});

describe('when its province falls', () => {
  it('a finished wonder goes to the captor, and an unfinished one is lost and may be started again', () => {
    const c = start();
    const [a, b] = lands(c) as [Province, Province];
    built(c, a.id, 0);
    c.wonders.push({ age: 1, province: b.id, left: 2 });
    const them = c.powers[1]!.name;
    fight(c, a, 1, {});
    expect(c.log.at(-1)!.text).toBe(`The Megalith Ring now belongs to ${them}.`);
    expect(unitCost(c, 0, 'light')).toBe(30);
    expect(scoreOf(c, 1)).toBeGreaterThan(15);
    expect(c.wonders).toHaveLength(2);
    fight(c, b, 1, {});
    expect(c.log.at(-1)!.text).toBe(`The unfinished Grand Amphitheatre in ${b.name} was destroyed.`);
    expect(c.wonders).toEqual([{ age: 0, province: a.id, left: 0 }]);
  });

  it('the land of a power that falls with its capital brings its wonders with it', () => {
    const c = start();
    const [a, b] = lands(c, 1) as [Province, Province];
    built(c, a.id, 0);
    c.wonders.push({ age: 1, province: b.id, left: 1 });
    fight(c, c.provinces[c.powers[1]!.capital]!, 0, {});
    expect(a.owner).toBe(0);
    expect(c.wonders).toEqual([{ age: 0, province: a.id, left: 0 }]);
    expect(c.log.map((e) => e.text)).toContain('The Megalith Ring is now yours.');
  });

  it('losing the Grand Amphitheatre costs no soldiers already standing over the limit', () => {
    const c = start();
    const [a, b] = lands(c) as [Province, Province];
    built(c, a.id, 1);
    b.garrison = { light: 50 };
    fight(c, a, 1, {});
    fight(c, b, 1, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 48 } });
    expect(b.garrison).toEqual({ light: 48 });
    expect(provinceView(c, 0, b.id).recruit[0]).toMatchObject({ most: 0, why: `${b.name} can hold no more than 40 units` });
    // an army beaten back returns in full to where it came from
    const to = c.provinces.find((q) => q.owner === 1)!;
    b.garrison = { light: 43 };
    const battle: PendingBattle = { from: b.id, to: to.id, attacker: 0, defender: 1, army: { light: 5 }, kind: 'conquest' };
    c.pending = battle;
    applyBattleResult(c, battle, { winner: 'defender', attackerSurvivors: { light: 3 }, defenderSurvivors: { light: 1 }, fortsLeft: 0 });
    expect(b.garrison).toEqual({ light: 46 });
  });
});

describe('rivals', () => {
  it('raise one when they are rich, away from any enemy where they can, and never a second at once', () => {
    const c = start();
    c.turn = 1;
    const p = c.powers[1]!;
    p.treasury = 5000;
    aiTurn(c, 1);
    const mine = c.wonders.filter((w) => c.provinces[w.province]!.owner === 1);
    expect(mine).toHaveLength(1);
    expect(c.provinces[mine[0]!.province]!.level).not.toBe(3);
    c.pending = null;
    c.turn = 1;
    p.treasury = 5000;
    p.attacked = true;
    aiTurn(c, 1);
    expect(c.wonders.filter((w) => c.provinces[w.province]!.owner === 1)).toHaveLength(1);
  });
});

describe('what the player is shown', () => {
  it('a province of yours offers the wonders your age allows that nobody has claimed', () => {
    const c = start();
    const [a, b] = lands(c) as [Province, Province];
    c.powers[0]!.age = 1;
    expect(provinceView(c, 0, a.id).raise).toEqual([
      { age: 0, name: 'Megalith Ring', effect: 'soldiers cost 10% less', cost: 500, score: 15, why: null },
      { age: 1, name: 'Grand Amphitheatre', effect: 'each province holds 10 more soldiers', cost: 700, score: 15, why: null },
    ]);
    expect(provinceView(c, 0, c.powers[0]!.capital).raise).toEqual([]);
    expect(panel(c, a.id)).toContain('Megalith Ring');
    raise(c, a.id, 0);
    expect(provinceView(c, 0, a.id)).toMatchObject({ wonder: { name: 'Megalith Ring', left: 3 }, raise: [] });
    expect(panel(c, a.id)).toContain('done in 3 turns');
    expect(provinceView(c, 0, b.id).raise.map((r) => r.name)).toEqual(['Grand Amphitheatre']);
    expect(provinceView(c, 0, b.id).raise[0]!.why).toBe(`You are still building the Megalith Ring in ${a.name}`);
  });

  it("the top bar lists all eight with who has them, a rival's province shows its own, and the map marks them", () => {
    const c = start();
    const theirs = lands(c, 1)[0]!;
    built(c, theirs.id, 1);
    c.wonders.push({ age: 0, province: lands(c)[0]!.id, left: 2 });
    const rows = topBar(c, 0).wonders;
    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatchObject({ name: 'Megalith Ring', holder: { id: 0, you: true }, place: lands(c)[0]!.name, left: 2 });
    expect(rows[1]).toMatchObject({ name: 'Grand Amphitheatre', holder: { id: 1, you: false }, left: 0 });
    expect(rows[2]).toMatchObject({ holder: null, needs: 'Medieval' });
    expect(bar(c)).toContain('Wonders 0 of 8');
    expect(panel(c, theirs.id)).toContain('Grand Amphitheatre');
    c.wonders[1]!.left = 0;
    expect(bar(c)).toContain('Wonders 1 of 8');
    expect(bar(c)).toContain('each wonder 15');
  });
});

describe('fought battles and saves', () => {
  it('the largest garrison on the most built-up ground still sets up, with every soldier placed', () => {
    const c = start();
    const to = c.provinces[c.powers[0]!.capital]!;
    to.garrison = { light: 70 };
    to.built = 3;
    to.forts = 3;
    built(c, lands(c)[0]!.id, 3);
    const region = c.regions.find((r) => r.provinces.includes(to.id))!;
    region.kind = 'highland';
    for (const p of region.provinces) c.provinces[p]!.owner = 0;
    const setup = battleSetup(c, { from: lands(c, 1)[0]!.id, to: to.id, attacker: 1, defender: 0, army: { light: 50 }, kind: 'defence' });
    expect(setup.battle!.built).toBe(5);
    const world = createWorld(setup);
    expect(world.battle!.veterans.filter((v) => v.owner === 0)).toHaveLength(70);
    expect(world.battle!.veterans.filter((v) => v.owner === 1)).toHaveLength(50);
  });

  it('a wonder half built is saved, and a version 11 save loads without wonders', () => {
    const c = start();
    raise(c, lands(c)[0]!.id, 0);
    expect(loadCampaign(saveCampaign(c))).toEqual(c);
    const file = JSON.parse(saveCampaign(start())) as { version: number; campaign: Partial<Campaign> };
    expect(file.version).toBe(17);
    delete file.campaign.wonders;
    delete file.campaign.setup!.wonders;
    file.version = 11;
    const old = loadCampaign(JSON.stringify(file));
    expect(old.wonders).toEqual([]);
    expect(provinceView(old, 0, lands(old)[0]!.id)).toMatchObject({ wonder: null, raise: [] });
  });
});
