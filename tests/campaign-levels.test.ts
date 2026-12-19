/** The skip-turn bonus and province levels (easy and normal). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { aiRefusals, aiTurn } from '../src/campaign/ai';
import { applyBattleResult, defenceStrength, resolvePending } from '../src/campaign/battle';
import { battleSetup } from '../src/campaign/fought';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand, income, skipBonus, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { scoreOf } from '../src/campaign/score';
import type { Campaign, PendingBattle } from '../src/campaign/types';
import { provinceView, topBar } from '../src/campaign/view';
import { createWorld } from '../src/sim/world';
import { CampaignTopBar, ProvincePanel } from '../src/ui/CampaignPanels';
import { campaignSetupFrom } from '../src/ui/CampaignStart';

const none = () => {};
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replaceAll('&#x27;', "'");
const start = (difficulty: 'normal' | 'hard' = 'normal', seed = 1): Campaign => newCampaign(campaignSetupFrom('legion', 5, difficulty, 0, seed));
const mine = (c: Campaign) => c.provinces.find((q) => q.owner === 0 && q.level === 1)!;
const build = (c: Campaign, province: number) => applyCampaignCommand(c, 0, { kind: 'build', province });
/** Ends the player's turn and hands it straight back, so only the player's own Treasury moves. */
const endTurn = (c: Campaign) => {
  applyCampaignCommand(c, 0, { kind: 'endTurn' });
  c.turn = 0;
  c.powers[0]!.attacked = false;
};

describe('the skip-turn bonus', () => {
  it('pays 15%, 30%, then 45% of income for turns in a row without an attack', () => {
    const c = start();
    const inc = income(c, 0);
    for (const share of [0.15, 0.3, 0.45, 0.45]) {
      const before = c.powers[0]!.treasury;
      expect(skipBonus(c)).toBe(Math.round(inc * share));
      endTurn(c);
      expect(c.powers[0]!.treasury - before).toBe(Math.round(inc * share));
      expect(c.log.some((e) => e.kind === 'bonus')).toBe(true);
    }
  });

  it('an attack or a spy mission pays nothing and starts it over', () => {
    const c = start();
    endTurn(c);
    endTurn(c);
    c.powers[0]!.attacked = true;
    expect(skipBonus(c)).toBe(0);
    const before = c.powers[0]!.treasury;
    applyCampaignCommand(c, 0, { kind: 'endTurn' });
    expect(c.powers[0]!.treasury).toBe(before);
    c.turn = 0;
    c.powers[0]!.attacked = false;
    expect(skipBonus(c)).toBe(Math.round(income(c, 0) * 0.15));
  });

  it('rivals earn none, and hard has none', () => {
    const c = start();
    c.turn = 1;
    const before = c.powers[1]!.treasury;
    applyCampaignCommand(c, 1, { kind: 'endTurn' });
    expect(c.powers[1]!.treasury).toBe(before);
    const h = start('hard');
    const had = h.powers[0]!.treasury;
    expect(skipBonus(h)).toBe(0);
    applyCampaignCommand(h, 0, { kind: 'endTurn' });
    expect(h.powers[0]!.treasury).toBe(had);
  });

  it('the top bar shows it until the attack is used', () => {
    const bar = (c: Campaign) => html(createElement(CampaignTopBar, { bar: topBar(c, 0), onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));
    const c = start();
    expect(bar(c)).toContain(`No attack: +${skipBonus(c)}`);
    c.powers[0]!.attacked = true;
    expect(bar(c)).not.toContain('No attack');
    expect(bar(start('hard'))).not.toContain('No attack');
  });
});

describe('province levels', () => {
  it('cost 120, 240 and 360, once a turn, to level 4', () => {
    const c = start();
    const q = mine(c);
    c.powers[0]!.treasury = 2000;
    for (const [n, cost] of [[1, 120], [2, 240], [3, 360]] as const) {
      const before = c.powers[0]!.treasury;
      expect(build(c, q.id)).toEqual({ ok: true });
      expect([q.built, before - c.powers[0]!.treasury]).toEqual([n, cost]);
      if (n < 3) expect(build(c, q.id)).toEqual({ ok: false, reason: `${q.name} has already been built up this turn` });
      c.round++;
    }
    expect(build(c, q.id)).toEqual({ ok: false, reason: `${q.name} is at the highest level` });
  });

  it('are refused without the Treasury, in another power\'s province, and on hard', () => {
    const c = start();
    c.powers[0]!.treasury = 119;
    expect(build(c, mine(c).id)).toEqual({ ok: false, reason: 'Not enough Treasury' });
    expect(validateCampaignCommand(c, 0, { kind: 'build', province: c.powers[1]!.capital }).ok).toBe(false);
    const h = start('hard');
    h.powers[0]!.treasury = 999;
    expect(build(h, mine(h).id).ok).toBe(false);
  });

  it('add half the province\'s income, 15% defence and 3 score each', () => {
    const c = start();
    const q = mine(c);
    const [i, d, s] = [income(c, 0), defenceStrength(c, q.id), scoreOf(c, 0)];
    q.built = 2;
    expect(income(c, 0) - i).toBe(20);
    expect(defenceStrength(c, q.id) / d).toBeCloseTo(1.3);
    expect(scoreOf(c, 0) - s).toBe(6);
  });

  it('drop by one when the province changes hands', () => {
    for (const [built, left] of [[3, 2], [0, 0]] as const) {
      const c = start();
      const to = c.provinces.find((q) => q.owner === 1 && q.level === 1)!;
      to.built = built;
      const b: PendingBattle = { from: mine(c).id, to: to.id, attacker: 0, defender: 1, army: { light: 3 }, kind: 'conquest' };
      c.pending = b;
      applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: { light: 2 }, defenderSurvivors: {}, fortsLeft: 0 });
      expect([to.owner, to.built]).toEqual([0, left]);
    }
  });

  it('a fallen power\'s other provinces drop one too, and a held province keeps its level', () => {
    const c = start();
    const cap = c.provinces[c.powers[1]!.capital]!;
    const other = c.provinces.find((q) => q.owner === 1 && q !== cap)!;
    cap.built = other.built = 2;
    const b: PendingBattle = { from: mine(c).id, to: cap.id, attacker: 0, defender: 1, army: { light: 3 }, kind: 'conquest' };
    c.pending = b;
    applyBattleResult(c, b, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 1 }, fortsLeft: 0 });
    expect(cap.built).toBe(2);
    c.pending = b;
    applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: { light: 2 }, defenderSurvivors: {}, fortsLeft: 0 });
    expect([cap.owner, cap.built, other.owner, other.built]).toEqual([0, 1, 0, 1]);
  });

  it('give the defender of a fought battle more farms, workers and supplies', () => {
    const c = start();
    const to = c.provinces.find((q) => q.owner === 1 && q.level === 1)!;
    c.pending = { from: mine(c).id, to: to.id, attacker: 0, defender: 1, army: { light: 5 }, kind: 'conquest' };
    const field = () => {
      const w = createWorld(battleSetup(c, c.pending!));
      const all = [...w.entities.values()];
      return {
        farms: all.filter((e) => e.type === 'building' && e.owner === 1 && e.kind === 'farm').length,
        workers: all.filter((e) => e.type === 'unit' && e.owner === 1 && e.kind === 'citizen').length,
        food: w.players[1]!.stored.food,
        attacker: w.players[0]!.stored.food,
      };
    };
    const low = field();
    to.built = 3;
    const high = field();
    expect(high.farms).toBeGreaterThan(low.farms);
    expect(high.workers).toBeGreaterThan(low.workers);
    expect(high.food).toBe(Math.floor(low.food * 1.45));
    expect(high.attacker).toBe(low.attacker);
  });

  it('rivals build up, by the rules', () => {
    const c = start('normal', 2);
    const refused = aiRefusals();
    while (c.round <= 20 && c.outcome === 'playing') {
      if (c.pending) resolvePending(c);
      else if (c.turn === 0 || c.powers[c.turn]!.attacked) applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
      else aiTurn(c, c.turn);
    }
    expect(c.provinces.some((q) => q.owner !== 0 && q.built > 0)).toBe(true);
    expect(aiRefusals()).toBe(refused);
  });

  it('the panel shows the level, and offers the next on your own', () => {
    const c = start();
    const q = mine(c);
    q.built = 1;
    c.powers[0]!.treasury = 1000;
    const panel = (id: number) =>
      html(createElement(ProvincePanel, { view: provinceView(c, 0, id), pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));
    const own = panel(q.id);
    expect(own).toContain('Level 2 of 4');
    expect(own).toContain('earns 30 a turn');
    expect(own).toContain('Build up (240)');
    expect(own).toContain('+10 a turn, +15% defence, +3 score');
    q.built = 3;
    expect(panel(q.id)).not.toContain('Build up');
    const theirs = panel(c.powers[1]!.capital);
    expect(theirs).toContain('Level 1 of 4');
    expect(theirs).not.toContain('Build up');
    expect(html(createElement(ProvincePanel, { view: provinceView(start('hard'), 0, 0), pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }))).not.toContain('Level 1');
  });

  it('a campaign saved before them loads, and plays without them', () => {
    const file = JSON.parse(saveCampaign(start())) as { version: number; campaign: Record<string, unknown> & { setup: { growth?: true }; provinces: Record<string, unknown>[] } };
    expect(file.version).toBe(17);
    file.version = 9;
    delete file.campaign.setup.growth;
    delete file.campaign.skips;
    for (const q of file.campaign.provinces) {
      delete q.built;
      delete q.builtRound;
    }
    const c = loadCampaign(JSON.stringify(file));
    expect(c.provinces.every((q) => q.built === 0)).toBe(true);
    expect(Number.isFinite(income(c, 0))).toBe(true);
    expect(skipBonus(c)).toBe(0);
    expect(validateCampaignCommand(c, 0, { kind: 'build', province: mine(c).id }).ok).toBe(false);
  });
});
