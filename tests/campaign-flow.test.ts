import { describe, expect, it } from 'vitest';
import { odds } from '../src/campaign/battle';
import { currentStage, endPlayerTurn, foughtBattle, autoBattle, openingStage, playerOrder, proceed, settleBattle } from '../src/campaign/flow';
import { convoyArrives } from '../src/campaign/convoy';
import { applyCampaignCommand } from '../src/campaign/rules';
import { validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign } from '../src/campaign/types';
import { newCampaign } from '../src/campaign/generate';
import { battleSetup } from '../src/campaign/fought';
import type { BattleResult } from '../src/campaign/types';
import { Session } from '../src/sim/session';
import { allyCampaign, pendingCampaign } from './helpers';

const HEADLINES = (province: string, attacker: string, defender: string) => [
  `You took ${province} from ${defender}.`,
  `${defender} held ${province}.`,
  `You held ${province} against ${attacker}.`,
  `${attacker} took ${province}.`,
];

describe('campaign flow', () => {
  it('a battle with the player waits at a prompt with the odds the auto-resolve uses', () => {
    for (const kind of ['attack', 'defence'] as const) {
      const { c } = pendingCampaign(kind);
      const b = c.pending!;
      expect(proceed(c)).toEqual({ kind: 'prompt', battle: b, odds: odds(c, b) });
    }
  });

  it('auto-resolve settles the battle and reports both sides', () => {
    for (const kind of ['attack', 'defence'] as const) {
      const { c, army } = pendingCampaign(kind);
      const b = c.pending!;
      const stage = autoBattle(c);
      expect(stage.kind).toBe('result');
      if (stage.kind !== 'result') return;
      const r = stage.report;
      expect(c.pending).toBeNull();
      expect(r.sides[0]!.before).toEqual(army);
      expect(r.sides[1]!.before).toEqual({ heavy: 10, ranged: 6 });
      for (const side of r.sides) for (const [k, n] of Object.entries(side.after)) expect(n).toBeLessThanOrEqual(side.before[k as 'heavy'] ?? 0);
      expect(r.fought).toBe(false);
      const att = c.powers[b.attacker]!.name;
      const def = c.powers[b.defender]!.name;
      expect(HEADLINES(c.provinces[b.to]!.name, att, def)).toContain(r.headline);
    }
  });

  it("the result headline reads from the player's side", () => {
    const cases = [
      ['attack', 'attacker', (pl: string, a: string, d: string) => `You took ${pl} from ${d}.`],
      ['attack', 'defender', (pl: string, _a: string, d: string) => `${d} held ${pl}.`],
      ['defence', 'defender', (pl: string, a: string) => `You held ${pl} against ${a}.`],
      ['defence', 'attacker', (pl: string, a: string) => `${a} took ${pl}.`],
    ] as const;
    for (const [kind, winner, text] of cases) {
      const { c } = pendingCampaign(kind);
      const b = c.pending!;
      const place = c.provinces[b.to]!.name;
      const att = c.powers[b.attacker]!.name;
      const def = c.powers[b.defender]!.name;
      const r: BattleResult = { winner, attackerSurvivors: { heavy: 2 }, defenderSurvivors: { heavy: 2 }, fortsLeft: 0 };
      const report = settleBattle(c, r, true);
      expect(report.headline).toBe(text(place, att, def));
      expect(report.youWon).toBe((winner === 'attacker') === (kind === 'attack'));
      expect(report.youAttacked).toBe(kind === 'attack');
    }
  });

  it('survivors beyond the army sent are clamped in the report', () => {
    const { c } = pendingCampaign('attack');
    const report = settleBattle(c, { winner: 'defender', attackerSurvivors: { heavy: 99 }, defenderSurvivors: {}, fortsLeft: 0 }, false);
    expect(report.sides[0]!.after.heavy).toBe(8);
  });

  it('after a battle in your own turn it stays your turn, with no turn report', () => {
    const { c } = pendingCampaign('attack');
    autoBattle(c);
    expect(proceed(c)).toEqual({ kind: 'turn', notice: null });
    expect(c.turn).toBe(0);
    expect(c.powers[0]!.attacked).toBe(true);
  });

  it('after a defence battle the AI turns go on, and the turn report closes them', () => {
    const { c, p } = pendingCampaign('defence');
    const place = c.provinces[p]!.name;
    autoBattle(c);
    const stage = proceed(c);
    // another AI power may attack the player before the round ends; settle those too
    let s = stage;
    for (let i = 0; i < 20 && s.kind === 'prompt'; i++) {
      autoBattle(c);
      s = proceed(c);
    }
    expect(s.kind).toBe('report');
    if (s.kind !== 'report') return;
    expect(c.turn).toBe(0);
    expect(s.events.some((e) => (e.kind === 'held' || e.kind === 'captured') && e.text.includes(place))).toBe(true);
  });

  it('a fought battle reports through the same path', () => {
    const { c } = pendingCampaign('attack');
    const s = new Session(battleSetup(c, c.pending!));
    s.issue(0, { kind: 'retreat' });
    s.step();
    const stage = foughtBattle(c, s.world);
    expect(stage.kind).toBe('result');
    if (stage.kind !== 'result') return;
    expect(stage.report.fought).toBe(true);
    expect(stage.report.youWon).toBe(false);
    expect(c.pending).toBeNull();
  });

  it('an overpowering attack takes the province at once and says so', () => {
    const { c, p, q } = pendingCampaign('attack');
    // settle the first attack, then start a fresh turn so a second one is allowed
    autoBattle(c);
    c.powers[0]!.attacked = false;
    c.provinces[p]!.garrison = { heavy: 20 };
    c.provinces[p]!.fresh = {};
    c.provinces[q]!.owner = 1;
    c.provinces[q]!.garrison = {};
    const out = playerOrder(c, { kind: 'attack', from: p, to: q, army: { heavy: 10 } });
    expect('stage' in out).toBe(true);
    if (!('stage' in out)) return;
    expect(out.stage.kind).toBe('turn');
    if (out.stage.kind !== 'turn') return;
    expect(out.stage.notice).toContain('surrendered');
    expect(c.provinces[q]!.owner).toBe(0);
  });

  it('a refused order says why', () => {
    const { c, p } = pendingCampaign('attack');
    autoBattle(c);
    c.powers[0]!.treasury = 0;
    expect(playerOrder(c, { kind: 'recruit', province: p, unit: 'light', count: 1 })).toEqual({ refused: 'Not enough Treasury' });
  });

  it('a campaign opens where it stopped, without playing on', () => {
    const c = newCampaign({ seed: 3, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    const before = JSON.stringify(c);
    expect(currentStage(c)).toEqual({ kind: 'turn', notice: null });
    expect(JSON.stringify(c)).toBe(before);
    const { c: waiting } = pendingCampaign('defence');
    expect(currentStage(waiting)).toEqual({ kind: 'prompt', battle: waiting.pending, odds: odds(waiting, waiting.pending!) });
    waiting.outcome = 'lost';
    expect(currentStage(waiting)).toEqual({ kind: 'over', outcome: 'lost' });
  });

  it('every autosaved stage reloads to a stage the player can act on', () => {
    // where the screen autosaves: a prompt (attack, defence), a result (after each), a turn report
    const saved: [string, Campaign][] = [];
    for (const kind of ['attack', 'defence'] as const) {
      const { c } = pendingCampaign(kind);
      saved.push([`prompt ${kind}`, loadCampaign(saveCampaign(c))]);
      autoBattle(c);
      saved.push([`result ${kind}`, loadCampaign(saveCampaign(c))]);
      let s = proceed(c);
      for (let i = 0; i < 20 && s.kind === 'prompt'; i++) {
        autoBattle(c);
        s = proceed(c);
      }
      saved.push([`after ${kind}`, loadCampaign(saveCampaign(c))]);
    }
    for (const [name, back] of saved) {
      const stage = openingStage(back);
      if (stage.kind === 'prompt') expect(back.pending, name).not.toBeNull();
      else if (stage.kind === 'turn' || stage.kind === 'report') {
        expect(back.turn, name).toBe(0);
        expect(validateCampaignCommand(back, 0, { kind: 'endTurn' }), name).toEqual({ ok: true });
      } else expect(stage.kind, name).toBe('over');
    }
  });

  it('losing your capital shows the result, then the defeat', () => {
    const { c } = pendingCampaign('defence', { capital: true });
    const report = settleBattle(c, { winner: 'attacker', attackerSurvivors: { heavy: 8 }, defenderSurvivors: {}, fortsLeft: 0 }, false);
    expect(report.changes.some((t) => t.includes('fell with its capital'))).toBe(true);
    expect(proceed(c)).toEqual({ kind: 'over', outcome: 'lost' });
  });
});

/** The enemy provinces next to `p`. */
const enemiesNext = (c: Campaign, p: number) =>
  [...c.provinces[p]!.land, ...c.provinces[p]!.sea].map((j) => c.provinces[j]!).filter((q) => q.owner !== 0 && !c.allies.includes(q.owner));

describe('alliances and convoys in the flow', () => {
  it('an ambush waits behind the turn report, then prompts', () => {
    const { c, p, ally } = allyCampaign();
    // no enemy spies prompting before the ambush
    for (const w of c.powers) w.spyFrom = 99;
    for (const q of enemiesNext(c, p)) q.garrison = { light: 3 };
    expect(applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 4 } })).toEqual({ ok: true });
    const stage = endPlayerTurn(c);
    expect(stage.kind).toBe('report');
    if (stage.kind !== 'report') return;
    expect(stage.events.some((e) => e.text.includes(' ambushed '))).toBe(true);
    const next = currentStage(c);
    expect(next.kind).toBe('prompt');
    if (next.kind === 'prompt') expect(next.battle.kind).toBe('rescue');
  });

  it('the final war opens the turn report', () => {
    const { c, ally } = allyCampaign();
    for (const w of c.powers) if (w.id !== 0 && w.id !== ally) w.alive = false;
    c.turn = ally;
    c.log = [{ round: c.round, power: ally, kind: 'age', province: c.powers[ally]!.capital, text: 'Something happened first' }];
    const stage = proceed(c);
    expect(stage.kind).toBe('report');
    if (stage.kind === 'report') {
      expect(stage.events[0]!.kind).toBe('finalWar');
      expect(stage.events.some((e) => e.text === 'Something happened first')).toBe(true);
    }
  });

  it('an auto-resolved rescue reports wagons and the province stores', () => {
    const { c, p, ally } = allyCampaign();
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 4 } });
    for (const q of enemiesNext(c, p)) q.garrison = { light: 10 };
    c.round = c.convoy!.arrives;
    convoyArrives(c);
    const stage = autoBattle(c);
    if (stage.kind !== 'result') throw new Error('no result');
    const r = stage.report;
    const name = c.provinces[p]!.name;
    expect(r.rescue).toEqual({ help: 'supplies', wagons: 6, arrived: r.youWon ? 6 : 0, stores: c.provinces[p]!.stores });
    expect(r.youAttacked).toBe(false);
    expect(r.headline).toBe(r.youWon ? `6 of 6 wagons reached ${name}.` : `The convoy to ${name} was lost.`);
  });

  it('a proposal comes back as a notice with the answer', () => {
    const { c, ally } = allyCampaign();
    const other = c.powers.find((w) => w.alive && w.ai !== null && w.id !== ally)!;
    const out = playerOrder(c, { kind: 'propose', power: other.id });
    expect(out).toEqual({ stage: { kind: 'turn', notice: c.log.at(-1)!.text } });
    expect(c.log.at(-1)!.text.startsWith(other.name)).toBe(true);
  });

  it('a rescue report shows what actually joined the garrison', () => {
    const { c, p, ally } = allyCampaign();
    for (const q of c.provinces) if (q.owner === ally) q.garrison = { light: 2 };
    c.provinces[c.powers[ally]!.capital]!.garrison = { light: 30 };
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'troops', escort: { light: 4 } });
    for (const q of enemiesNext(c, p)) q.garrison = { light: 10 };
    const q = c.provinces[p]!;
    q.garrison = { light: 40 };
    c.round = c.convoy!.arrives;
    convoyArrives(c);
    const b = c.pending!;
    const r = settleBattle(c, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 4 }, fortsLeft: 0, arrived: { wagons: 0, troops: b.rescue!.troops } }, false);
    expect(q.garrison).toEqual({ light: 40 });
    expect(r.sides[1]!.after).toEqual({ light: 4 });
    expect(r.headline).toBe(`The general reached ${q.name}, but ${q.name} had no room for him.`);
  });
});
