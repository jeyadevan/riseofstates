/** Free land, the turn limit and the score (easy and normal). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { aiRefusals, aiTurn } from '../src/campaign/ai';
import { armySize } from '../src/campaign/army';
import { applyBattleResult, odds, resolvePending } from '../src/campaign/battle';
import { CAMPAIGN_TURNS, REALM_PROVINCES } from '../src/campaign/config';
import { isEnemyBorder } from '../src/campaign/convoy';
import { neighbourPowers } from '../src/campaign/diplomacy';
import { battleSetup } from '../src/campaign/fought';
import { currentStage, settleBattle } from '../src/campaign/flow';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand, mayRaidPlayer, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { endedByScore, scoreOf, standings } from '../src/campaign/score';
import type { Campaign, Province } from '../src/campaign/types';
import { neighbourMarks, provinceView, topBar } from '../src/campaign/view';
import { BattlePrompt, CampaignOver, CampaignTopBar, ProvincePanel } from '../src/ui/CampaignPanels';
import { campaignSetupFrom } from '../src/ui/CampaignStart';
import { createWorld } from '../src/sim/world';

const SEEDS = [1, 2, 3, 4, 5, 6];
const none = () => {};
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replaceAll('&#x27;', "'");
const start = (seed = 1, difficulty: 'easy' | 'normal' | 'hard' = 'normal', limit = true): Campaign => newCampaign(campaignSetupFrom('traders', 5, difficulty, 0, seed, limit));
const links = (p: Province) => [...p.land, ...p.sea];
const freeId = (c: Campaign) => c.powers.findIndex((p) => p.free);
/** A province of the player's and a free one beside it. */
function beside(c: Campaign): { from: Province; to: Province } {
  for (const from of c.provinces)
    if (from.owner === 0) for (const j of links(from)) if (c.provinces[j]!.owner === freeId(c)) return { from, to: c.provinces[j]! };
  throw new Error('no free land beside the player');
}

describe('the world with free land', () => {
  it('every power starts with three provinces in one piece, and the rest is free', () => {
    for (const rivals of [4, 5, 6] as const)
      for (const seed of SEEDS) {
        const c = newCampaign(campaignSetupFrom('traders', rivals, 'normal', 0, seed));
        const f = freeId(c);
        expect(f).toBe(rivals + 1);
        for (let k = 0; k <= rivals; k++) {
          const mine = c.provinces.filter((q) => q.owner === k);
          expect(mine.length, `seed ${seed} power ${k}`).toBe(REALM_PROVINCES);
          for (const q of mine) expect(links(q).some((j) => c.provinces[j]!.owner === k)).toBe(true);
        }
        expect(c.provinces.filter((q) => q.owner === f).length).toBe(c.provinces.length - REALM_PROVINCES * (rivals + 1));
      }
  });

  it('the player always has free land next door', () => {
    for (const seed of SEEDS) expect(() => beside(start(seed))).not.toThrow();
  });

  it('a militia guards each free province: fewer than a realm garrison, and no forts', () => {
    const c = start();
    for (const q of c.provinces.filter((q) => q.owner === freeId(c))) {
      expect(armySize(q.garrison)).toBeGreaterThan(0);
      expect(armySize(q.garrison)).toBeLessThan(10);
      expect(q.forts).toBe(0);
    }
  });

  it('hard has no free land and no turn limit', () => {
    const c = start(1, 'hard');
    expect(freeId(c)).toBe(-1);
    expect(c.setup.turns).toBeUndefined();
  });

  it('saves and loads as it was', () => {
    const c = start();
    expect(loadCampaign(saveCampaign(c))).toEqual(c);
  });
});

describe('the rules of free land', () => {
  it('it can be attacked, but not spied on, overthrown or bargained with', () => {
    const c = start();
    const { from, to } = beside(c);
    c.powers[0]!.treasury = 9999;
    expect(validateCampaignCommand(c, 0, { kind: 'attack', from: from.id, to: to.id, army: { light: 1 } }).ok).toBe(true);
    for (const cmd of [{ kind: 'spy', to: to.id }, { kind: 'look', to: to.id }, { kind: 'propose', power: to.owner }, { kind: 'makePeace', power: to.owner, term: 'peace' }] as const)
      expect(validateCampaignCommand(c, 0, cmd).ok, cmd.kind).toBe(false);
    expect(neighbourMarks(c, 0, from.id).get(to.id)).toBe('attack');
  });

  it('it is no one\'s neighbour in diplomacy, and no enemy to ask help against', () => {
    const c = start();
    for (const p of c.powers) if (!p.free) expect(neighbourPowers(c, p.id)).not.toContain(freeId(c));
    const { from } = beside(c);
    for (const j of links(from)) if (c.provinces[j]!.owner !== 0) c.provinces[j]!.owner = freeId(c);
    expect(isEnemyBorder(c, from.id)).toBe(false);
  });

  it('a won attack makes it yours, and a lost one leaves it free, worded without a ruler', () => {
    for (const winner of ['attacker', 'defender'] as const) {
      const c = start();
      const { from, to } = beside(c);
      c.pending = { from: from.id, to: to.id, attacker: 0, defender: to.owner, army: { light: 3 }, kind: 'conquest' };
      const r = settleBattle(c, { winner, attackerSurvivors: { light: 1 }, defenderSurvivors: winner === 'defender' ? { light: 1 } : {}, fortsLeft: 0 }, false);
      expect(to.owner).toBe(winner === 'attacker' ? 0 : freeId(c));
      expect(r.headline).toBe(winner === 'attacker' ? `You took ${to.name}.` : `The militia held ${to.name}.`);
      expect(r.sides[1]!.power).toBe(-1);
      expect(c.log.at(-1)!.text).toBe(winner === 'attacker' ? `${c.powers[0]!.name} took ${to.name}.` : `The militia held ${to.name} against ${c.powers[0]!.name}.`);
    }
  });

  it('a retreating militia goes home: it does not join the free province next door', () => {
    const c = start();
    const { from, to } = beside(c);
    const before = c.provinces.filter((q) => q !== to).map((q) => ({ ...q.garrison }));
    const b = { from: from.id, to: to.id, attacker: 0, defender: to.owner, army: {}, kind: 'conquest' } as const;
    c.pending = b;
    applyBattleResult(c, b, { winner: 'attacker', attackerSurvivors: {}, defenderSurvivors: { light: 2 }, fortsLeft: 0, retreat: 'defender' });
    expect(c.provinces.filter((q) => q !== to).map((q) => q.garrison)).toEqual(before);
  });

  it('a battle for it can be fought', () => {
    const c = start();
    const { from, to } = beside(c);
    c.pending = { from: from.id, to: to.id, attacker: 0, defender: to.owner, army: { light: 5 }, kind: 'conquest' };
    const world = createWorld(battleSetup(c, c.pending));
    expect(world.players.map((p) => p.name)).toEqual([c.powers[0]!.name, 'Local militia']);
    expect(world.players[1]!.ai).toBe('easy');
  });

  it('a starting garrison has a good chance against a militia next door', () => {
    for (const seed of SEEDS) {
      const c = start(seed);
      const { from, to } = beside(c);
      expect(odds(c, { from: from.id, to: to.id, attacker: 0, defender: to.owner, army: { ...from.garrison }, kind: 'conquest' }), `seed ${seed}`).toBeGreaterThan(0.6);
    }
  });

  it('rivals leave the player alone for the first ten turns, while realms are small', () => {
    const c = start();
    for (const [round, ok] of [[5, false], [9, false], [10, true]] as const) {
      c.round = round;
      expect(mayRaidPlayer(c)).toBe(ok);
    }
  });

  it('rivals expand into it, by the rules, and the militia never takes a turn', () => {
    const c = start(2);
    const refused = aiRefusals();
    const f = freeId(c);
    const before = c.provinces.filter((q) => q.owner === f).length;
    while (c.round <= 8 && c.outcome === 'playing') {
      expect(c.turn).not.toBe(f);
      if (c.pending) resolvePending(c);
      else if (c.turn === 0 || c.powers[c.turn]!.attacked) applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
      else aiTurn(c, c.turn);
    }
    expect(c.provinces.filter((q) => q.owner === f).length).toBeLessThan(before - 5);
    expect(aiRefusals()).toBe(refused);
  });
});

describe('the turn limit and the score', () => {
  /** In the last turn, with every power but the player done: the next End Turn chain closes the campaign. */
  const lastTurn = (): Campaign => {
    const c = start();
    c.round = CAMPAIGN_TURNS;
    for (const p of c.powers) if (p.id > 1) p.alive = false;
    c.turn = 1;
    return c;
  };

  it('counts provinces, rare goods, capitals and ages', () => {
    const c = start();
    for (const q of c.provinces) q.owner = freeId(c);
    expect(scoreOf(c, 0)).toBe(0);
    const of = (level: 1 | 2 | 3) => c.provinces.find((q) => q.level === level)!;
    of(1).owner = 0;
    expect(scoreOf(c, 0)).toBe(10);
    of(2).owner = 0;
    expect(scoreOf(c, 0)).toBe(25);
    of(3).owner = 0;
    expect(scoreOf(c, 0)).toBe(55);
    c.powers[0]!.age = 2;
    expect(scoreOf(c, 0)).toBe(65);
  });

  it('the highest score wins when the last turn ends, and the player wins a tie', () => {
    for (const [ages, outcome] of [[[3, 1], 'won'], [[1, 3], 'lost'], [[2, 2], 'won']] as const) {
      const c = lastTurn();
      for (const q of c.provinces) q.level = 1;
      c.powers[0]!.age = ages[0];
      c.powers[1]!.age = ages[1];
      applyCampaignCommand(c, 1, { kind: 'endTurn' });
      expect(c.outcome).toBe(outcome);
      expect(c.winner).toBe(outcome === 'won' ? 0 : 1);
      expect(c.round).toBe(CAMPAIGN_TURNS);
      expect(endedByScore(c)).toBe(true);
      expect(currentStage(c)).toEqual({ kind: 'over', outcome });
    }
  });

  it('the turn before the last goes on, and so does a campaign without a limit', () => {
    const c = lastTurn();
    c.round = CAMPAIGN_TURNS - 1;
    applyCampaignCommand(c, 1, { kind: 'endTurn' });
    expect([c.outcome, c.round]).toEqual(['playing', CAMPAIGN_TURNS]);
    const d = lastTurn();
    delete d.setup.turns;
    applyCampaignCommand(d, 1, { kind: 'endTurn' });
    expect([d.outcome, d.round]).toEqual(['playing', CAMPAIGN_TURNS + 1]);
  });

  it('a campaign lost with the capital is not one decided by score', () => {
    const c = lastTurn();
    c.outcome = 'lost';
    c.powers[0]!.alive = false;
    expect(endedByScore(c)).toBe(false);
  });

  it('the standings list living powers, best first, without the free land', () => {
    const c = start();
    c.powers[3]!.age = 4;
    const s = standings(c);
    expect(s).toHaveLength(6);
    expect(s[0]!.id).toBe(3);
    expect(s.map((r) => r.score)).toEqual([...s.map((r) => r.score)].sort((a, b) => b - a));
  });
});

describe('free land on screen', () => {
  const panel = (v: ReturnType<typeof provinceView>) =>
    html(createElement(ProvincePanel, { view: v, pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));

  it('its panel offers the attack and nothing else', () => {
    const c = start();
    const { to } = beside(c);
    const v = provinceView(c, 0, to.id);
    expect([v.ownerId, v.diplomacy, v.peace, v.offer, v.spy, v.look]).toEqual([-1, null, null, null, null, null]);
    expect(v.attack!.why).toBeNull();
    const out = panel(v);
    expect(out).toContain('Free land');
    expect(out).toContain('local militia');
    expect(out).toContain(`Attack ${to.name}`);
    expect(out).not.toContain('spy');
  });

  it('the prompt names the militia', () => {
    const c = start();
    const { from, to } = beside(c);
    const battle = { from: from.id, to: to.id, attacker: 0, defender: to.owner, army: { light: 5 }, kind: 'conquest' } as const;
    expect(html(createElement(BattlePrompt, { c, battle, odds: 0.8, onFight: none, onAuto: none }))).toContain('Local militia');
  });

  it('the top bar shows the turn limit, your score and the standings; with no limit, only the turn', () => {
    const bar = (c: Campaign) => html(createElement(CampaignTopBar, { bar: topBar(c, 0), onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));
    const c = start();
    expect(bar(c)).toContain(`Turn 1 of ${CAMPAIGN_TURNS}`);
    expect(bar(c)).toContain(`Score ${scoreOf(c, 0)}`);
    for (const p of c.powers) if (!p.free) expect(bar(c)).toContain(p.name);
    const open = bar(start(1, 'normal', false));
    expect(open).not.toContain(' of 40');
    expect(open).not.toContain('Score');
  });

  it('the end card gives the standings when the score decided it', () => {
    const c = start();
    const out = html(createElement(CampaignOver, { outcome: 'lost', standings: standings(c), onNew: none, onQuit: none }));
    expect(out).toContain('The last turn is over');
    expect(out).toContain(c.powers[4]!.name);
    expect(out).not.toContain('Your capital has fallen');
  });
});
