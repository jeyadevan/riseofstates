import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { odds } from '../src/campaign/battle';
import { autoBattle, playerOrder, settleBattle } from '../src/campaign/flow';
import { convoyArrives } from '../src/campaign/convoy';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand, income } from '../src/campaign/rules';
import { armySize } from '../src/campaign/army';
import { musterArmy } from '../src/campaign/muster';
import { mapBadges, provinceView, strengthBand, topBar } from '../src/campaign/view';
import { UNIT_DEFS } from '../src/sim/config';
import { BattlePrompt, BattleResultCard, CampaignOver, CampaignTopBar, ProvincePanel, TurnReport, unitCount } from '../src/ui/CampaignPanels';
import { CampaignScreen } from '../src/ui/CampaignScreen';
import type { Campaign } from '../src/campaign/types';
import { clearsPick } from '../src/ui/campaignSession';
import { warned } from './campaignThreat';
import { dealSetup, inTurn } from './campaignDeals';
import { dealText } from '../src/campaign/deals';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { allyCampaign, pendingCampaign } from './helpers';

/** Rendered markup with React's escaped apostrophes put back. */
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replaceAll('&#x27;', "'");
const none = () => {};

describe('campaign screen panels', () => {
  it('the top bar shows the turn, Treasury with income, age, research cost and End Turn', () => {
    const c = newCampaign({ seed: 9, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    const bar = topBar(c, 0);
    const out = html(createElement(CampaignTopBar, { bar, onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));
    for (const t of ['Turn 1', String(bar.treasury), `+${income(c, 0)}`, 'Ancient Age', 'Research', String(bar.nextAge!.cost), 'End Turn']) expect(out).toContain(t);
  });

  it('the province panel offers recruits at their cost and says why one is out of reach', () => {
    const c = newCampaign({ seed: 9, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    const cap = c.provinces[c.powers[0]!.capital]!;
    cap.garrison = { light: 5 };
    cap.fresh = { light: 2 };
    let v = provinceView(c, 0, cap.id);
    let out = html(createElement(ProvincePanel, { view: v, pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));
    for (const r of v.recruit) expect(out).toContain(String(r.cost));
    expect(out).toContain('Choose units, then click a neighbour: one of yours to move there, a marked one to attack, or select an enemy province to attack it from its panel.');
    expect(out).toContain('of 3'); // ready light infantry: 3 of 5
    c.powers[0]!.treasury = 0;
    v = provinceView(c, 0, cap.id);
    out = html(createElement(ProvincePanel, { view: v, pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));
    expect(out).toContain('Not enough Treasury');
    const recruitButtons = out.match(/<button[^>]*>Recruit<\/button>/g) ?? [];
    expect(recruitButtons.length).toBe(v.recruit.length);
    for (const b of recruitButtons) expect(b).toContain('disabled');
  });

  /** A campaign with an enemy province bordering one of the player's that has ready units. */
  const attackable = () => {
    const c = newCampaign({ seed: 5, nation: 'traders', rivals: 5, difficulty: 'normal', startAge: 0 });
    const t = c.provinces.find((p) => p.owner !== 0 && provinceView(c, 0, p.id).attack?.from.length)!;
    return { c, t, v: provinceView(c, 0, t.id) };
  };
  const panel = (v: ReturnType<typeof provinceView>, pick: Record<string, number>, attackFrom: number) =>
    html(createElement(ProvincePanel, { view: v, pick, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));

  it("an enemy province's panel offers the attack", () => {
    const { t, v } = attackable();
    const from = v.attack!.from[0]!;
    let out = panel(v, {}, from.id);
    expect(out).toContain('>Attack</h3>');
    expect(out).toContain(from.name);
    expect(out).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>Attack ${t.name}</button>`));
    out = panel(v, { [from.units[0]!.kind]: 1 }, from.id);
    const button = out.match(new RegExp(`<button[^>]*>Attack ${t.name}</button>`))![0];
    expect(button).not.toContain('disabled');
  });

  it('the attack section says when stored supply wagons go with the attack', () => {
    const { c, t } = attackable();
    const from = provinceView(c, 0, t.id).attack!.from[0]!;
    expect(from.stores).toBe(0);
    expect(panel(provinceView(c, 0, t.id), {}, from.id)).not.toContain('supply wagon');
    c.provinces[from.id]!.stores = 3;
    const v = provinceView(c, 0, t.id);
    expect(v.attack!.from.find((f) => f.id === from.id)!.stores).toBe(3);
    expect(panel(v, {}, from.id)).toContain(`The 3 supply wagons stored in ${from.name} go with this attack.`);
  });

  it('the attack section says why not', () => {
    const { c, t } = attackable();
    c.powers[0]!.attacked = true;
    const out = panel(provinceView(c, 0, t.id), {}, -1);
    expect(out).toContain('You have already attacked this turn');
    expect(out).not.toContain(`>Attack ${t.name}</button>`);
  });

  it('the battle prompt shows both armies, ages, forts and your odds', () => {
    for (const kind of ['attack', 'defence'] as const) {
      const { c } = pendingCampaign(kind);
      const b = c.pending!;
      c.provinces[b.to]!.forts = 2;
      const o = odds(c, b);
      const out = html(createElement(BattlePrompt, { c, battle: b, odds: o, onFight: none, onAuto: none }));
      const att = c.powers[b.attacker]!;
      const def = c.powers[b.defender]!;
      expect(out).toContain(att.name);
      expect(out).toContain(def.name);
      // Ancient heavy infantry are Spearmen: counts read as plurals
      expect(att.age).toBe(0);
      expect(UNIT_DEFS.heavy.names[0]).toBe('Spearman');
      expect(out).toContain('8 Spearmen');
      expect(out).toContain('10 Spearmen');
      expect(out).toContain('4 Archers');
      expect(out).toContain('2 forts');
      const yours = kind === 'attack' ? o : 1 - o;
      expect(out).toContain(`Your chance by auto-resolve: ${Math.round(100 * yours)}%`);
      expect(out).toContain('>Fight<');
      expect(out).toContain('>Auto-resolve<');
    }
  });

  it('unit counts read as plurals, and mass nouns stay as they are', () => {
    expect(unitCount(1, 'Spearman')).toBe('1 Spearman');
    expect(unitCount(3, 'Spearman')).toBe('3 Spearmen');
    expect(unitCount(2, 'Archer')).toBe('2 Archers');
    expect(unitCount(5, 'Light Infantry')).toBe('5 Light Infantry');
    expect(unitCount(2, 'Field Artillery')).toBe('2 Field Artillery');
    expect(unitCount(4, 'Battle Tank')).toBe('4 Battle Tanks');
  });

  it("the result card shows the headline, each side's losses and what changed hands", () => {
    const { c } = pendingCampaign('attack');
    const report = settleBattle(c, { winner: 'attacker', attackerSurvivors: { heavy: 5, ranged: 4 }, defenderSurvivors: {}, fortsLeft: 0 }, true);
    const out = html(createElement(BattleResultCard, { report, onContinue: none }));
    expect(out).toContain(report.headline);
    // heavy: 8 sent, 3 lost; the defender's 10 heavy all lost
    expect(out).toMatch(/8<\/td><td[^>]*>3</);
    expect(out).toMatch(/10<\/td><td[^>]*>10</);
    for (const t of report.changes) expect(out).toContain(t);
    expect(out).toContain('>Continue<');
  });

  it('the turn report lists what each power did', () => {
    const c = newCampaign({ seed: 9, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    const events = [
      { round: 1, power: 1, kind: 'age' as const, province: 0, text: 'Varn reached the Classical Age' },
      { round: 1, power: 2, kind: 'captured' as const, province: 3, text: 'Osk took Lima from Varn' },
    ];
    const out = html(createElement(TurnReport, { c, events, onClose: none, onAnswer: none, onDeal: none }));
    for (const e of events) expect(out).toContain(e.text);
    expect(out).toContain('>Your turn<');
  });

  it('victory and defeat close the campaign', () => {
    const won = html(createElement(CampaignOver, { outcome: 'won', onNew: none, onQuit: none }));
    expect(won).toContain('Every rival power has fallen. The world is yours.');
    const lost = html(createElement(CampaignOver, { outcome: 'lost', onNew: none, onQuit: none }));
    expect(lost).toContain('Your capital has fallen. The campaign is lost.');
    for (const out of [won, lost]) {
      expect(out).toContain('>New campaign<');
      expect(out).toContain('>Back to the start<');
    }
  });

  it('while a dialog is open, the map and its controls cannot be reached behind it', () => {
    const { c } = pendingCampaign('attack');
    const screen = (opening: Parameters<typeof CampaignScreen>[0]['opening']) =>
      html(createElement(CampaignScreen, { start: c, battle: null, opening, warning: null, onQuit: none, onNew: none }));
    const prompt = screen({ kind: 'prompt', battle: c.pending!, odds: odds(c, c.pending!) });
    expect(prompt).toMatch(/<header class="campaign-bar" inert=""/);
    expect(prompt).toMatch(/<div class="campaign-body" inert=""/);
    const turn = screen({ kind: 'turn', notice: null });
    expect(turn).not.toContain('inert');
  });
});

/** An ambush on a supply convoy to `p`, waiting. */
function ambushed() {
  const t = allyCampaign();
  const { c, p, ally } = t;
  applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 4 } });
  for (const j of [...c.provinces[p]!.land, ...c.provinces[p]!.sea]) if (c.provinces[j]!.owner !== 0 && c.provinces[j]!.owner !== ally) c.provinces[j]!.garrison = { light: 10 };
  c.round = c.convoy!.arrives;
  convoyArrives(c);
  if (c.pending?.kind !== 'rescue') throw new Error('no ambush');
  return t;
}

describe('alliances and rescues on screen', () => {
  const panel = (v: ReturnType<typeof provinceView>) =>
    html(createElement(ProvincePanel, { view: v, pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));

  it('the province panel offers an alliance, and help with ally, kind and escort', () => {
    const { c, p, enemy, ally } = allyCampaign();
    expect(panel(provinceView(c, 0, c.provinces.find((q) => q.owner === enemy)!.id))).toContain('Propose an alliance');
    const allied = panel(provinceView(c, 0, c.provinces.find((q) => q.owner === ally)!.id));
    expect(allied).toContain('your ally');
    expect(allied).toContain('Break the alliance');
    expect(allied).toContain('If you break it, no power will make peace or ally with you for 10 turns.');
    const out = panel(provinceView(c, 0, p));
    for (const t of ['Ask an ally for help', c.powers[ally]!.name, 'Supplies', 'Troops', 'Escort: the units chosen above (0).', 'Send for help']) expect(out).toContain(t);
    expect(out).toContain('If an enemy next door ambushes it, you fight a rescue battle to bring it through.');
  });

  it('with no ally yet, the panel says how to get one and what help brings', () => {
    const { c, p } = allyCampaign();
    c.allies = [];
    const out = panel(provinceView(c, 0, p));
    expect(out).toContain("You have no allies yet. Select a rival's province and propose an alliance.");
    expect(out).toContain('An ally can send supplies or troops, and you fight a rescue battle if they are ambushed on the way.');
    expect(out).not.toContain('Send for help');
  });

  it('the top bar names your allies', () => {
    const { c, ally } = allyCampaign();
    const out = html(createElement(CampaignTopBar, { bar: topBar(c, 0), onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));
    expect(out).toContain('Allies:');
    expect(out).toContain(c.powers[ally]!.name);
  });

  it('the rescue prompt states the goal and offers Fight and auto-resolve', () => {
    const { c, p } = ambushed();
    const out = html(createElement(BattlePrompt, { c, battle: c.pending!, odds: odds(c, c.pending!), onFight: none, onAuto: none }));
    const name = c.provinces[p]!.name;
    for (const t of [`Ambush near ${name}`, `Bring 4 of 6 wagons to ${name} within 20:00.`, 'Ambushing', 'Escorting', '>Fight<', 'Auto-resolve']) expect(out).toContain(t);
  });

  it('the rescue result shows the stores', () => {
    const { c, p } = ambushed();
    const stage = autoBattle(c);
    if (stage.kind !== 'result') throw new Error('no result');
    const out = html(createElement(BattleResultCard, { report: stage.report, onContinue: none }));
    expect(out).toContain(`Stores in ${c.provinces[p]!.name}: `);
  });
});

describe('spy missions on the campaign screen', () => {
  /** A campaign whose player has 200 in the treasury, with a rival's province (its capital when `capital`) beside one of the player's. */
  function beside(capital = false) {
    const c = newCampaign({ seed: 9, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    c.powers[0]!.treasury = 200;
    for (const to of c.provinces) {
      if (to.owner === 0 || (to.level === 3) !== capital) continue;
      const j = [...to.land, ...to.sea].find((k) => c.provinces[k]!.level !== 3);
      if (j === undefined) continue;
      c.provinces[j]!.owner = 0;
      return { c, to };
    }
    throw new Error('no province');
  }
  const panel = (c: Campaign, id: number) =>
    html(createElement(ProvincePanel, { view: provinceView(c, 0, id), pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));

  it('an enemy province offers Send a spy with its price, or the reason it cannot', () => {
    const { c, to } = beside();
    expect(provinceView(c, 0, to.id).spy).toEqual({ price: 120, ok: true, reason: '' });
    expect(provinceView(c, 0, c.powers[0]!.capital).spy).toBeNull();
    const out = panel(c, to.id);
    expect(out).toMatch(/<button[^>]*>Send a spy to overthrow \(120\)<\/button>/);
    expect(out).not.toMatch(/<button[^>]*disabled[^>]*>Send a spy/);
    expect(out).toContain(`Your one attack this turn. A won mission makes ${to.name} yours.`);
    const { c: c2, to: capital } = beside(true);
    const refused = panel(c2, capital.id);
    expect(refused).toMatch(/<button[^>]*disabled[^>]*>Send a spy to overthrow \(120\)<\/button>/);
    expect(refused).toContain('A capital cannot be overthrown');
  });

  it('the spy prompt states the mission and offers Fight and Auto-resolve', () => {
    const { c, to } = beside();
    expect(applyCampaignCommand(c, 0, { kind: 'spy', to: to.id })).toEqual({ ok: true });
    const b = c.pending!;
    const out = html(createElement(BattlePrompt, { c, battle: b, odds: odds(c, b), onFight: none, onAuto: none }));
    for (const t of [`Spy mission in ${to.name}`, `Sabotage ${to.name} and capture it within 20:00.`, 'Eight spies and a hideout', 'Turned soldiers become yours', '>Fight<', 'Auto-resolve', `${Math.round(100 * odds(c, b))}%`])
      expect(out).toContain(t);
  });

  it("a won spy mission's result card lists the turned soldiers now holding the province", () => {
    const { c, to } = beside();
    applyCampaignCommand(c, 0, { kind: 'spy', to: to.id });
    const report = settleBattle(c, { winner: 'attacker', attackerSurvivors: { light: 3, ranged: 1 }, defenderSurvivors: {}, fortsLeft: 0 }, true);
    const out = html(createElement(BattleResultCard, { report, onContinue: none }));
    expect(out).toContain(report.headline);
    expect(out).toContain(`Turned soldiers now holding ${to.name}: 3 ${UNIT_DEFS.light.names[0]}`);
  });
});

describe('hidden strength on screen', () => {
  const fresh = () => {
    const c = newCampaign({ seed: 9, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    c.powers[0]!.treasury = 200;
    return c;
  };
  const near = (c: Campaign, q: Campaign['provinces'][number]) => [...q.land, ...q.sea].some((j) => c.provinces[j]!.owner === 0);
  /** A rival's non-capital province beside one of the player's. */
  function border(c: Campaign) {
    for (const to of c.provinces) {
      if (to.owner === 0 || to.level === 3) continue;
      const j = [...to.land, ...to.sea].find((k) => c.provinces[k]!.level !== 3);
      if (j === undefined) continue;
      c.provinces[j]!.owner = 0;
      return to;
    }
    throw new Error('no province');
  }
  const panel = (c: Campaign, id: number) =>
    html(createElement(ProvincePanel, { view: provinceView(c, 0, id), pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));

  it('a neighbouring enemy province shows the band, its forts and both spy buttons', () => {
    const c = fresh();
    const to = border(c);
    to.garrison = { heavy: 7, cavalry: 2 };
    to.forts = 2;
    const out = panel(c, to.id);
    expect(out).toContain(`${strengthBand(9)} (kinds unknown)`);
    expect(out).toContain('2 forts');
    expect(out).toMatch(/<button[^>]*>Spy on it \(40\)<\/button>/);
    expect(out).not.toMatch(/<button[^>]*disabled[^>]*>Spy on it/);
    expect(out).toContain('Shows its garrison now. Does not use your attack.');
    expect(out).toContain('Send a spy to overthrow (120)');
    for (const k of ['heavy', 'cavalry'] as const) expect(out).not.toContain(UNIT_DEFS[k].names[0]);
    expect(out).not.toMatch(/\b9\b/); // the true total, 9, appears nowhere
    to.garrison = {};
    expect(panel(c, to.id)).toContain('No troops');
  });

  it('a far enemy province shows troops and forts unknown', () => {
    const c = fresh();
    const far = c.provinces.find((q) => q.owner !== 0 && !near(c, q))!;
    const out = panel(c, far.id);
    expect(out).toContain('Troops unknown: too far to see');
    expect(out).toContain('Forts unknown');
    expect(out).toMatch(/<button[^>]*disabled[^>]*>Spy on it \(40\)<\/button>/);
    expect(out).toContain('Not a neighbouring province');
  });

  it('a report reads as seen on its turn', () => {
    const c = fresh();
    const to = border(c);
    c.round = 5;
    to.seen = { round: 2, garrison: { light: 3 }, forts: 0 };
    let out = panel(c, to.id);
    expect(out).toContain('As seen on turn 2 (3 turns ago)');
    expect(out).toContain(UNIT_DEFS.light.names[0]);
    expect(out).toContain('No forts then');
    to.seen = { round: 4, garrison: {}, forts: 2 };
    out = panel(c, to.id);
    expect(out).toContain('As seen on turn 4 (1 turn ago)');
    expect(out).toContain('No troops then');
    expect(out).toContain('2 forts then');
    to.seen = { round: 5, garrison: {}, forts: 0 };
    expect(panel(c, to.id)).toContain('As seen on turn 5 (this turn)');
  });

  it('Spy on it is issued as an order and the panel then shows the report', () => {
    const c = fresh();
    const to = border(c);
    to.garrison = { light: 4 };
    expect(playerOrder(c, { kind: 'look', to: to.id })).toEqual({ stage: { kind: 'turn', notice: null } });
    const out = panel(c, to.id);
    expect(out).toContain(`As seen on turn ${c.round} (this turn)`);
    expect(out).toContain(UNIT_DEFS.light.names[0]);
    expect(out).toMatch(/<button[^>]*disabled[^>]*>Spy on it/);
    expect(out).toContain(`You have already spied on ${to.name} this turn`);
  });
});

describe('warnings on screen', () => {
  const panel = (v: ReturnType<typeof provinceView>) =>
    html(createElement(ProvincePanel, { view: v, pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));

  it('a warned province shows the threat and a Rescue section, and the map marks it', () => {
    const { c, p, q, src, m, att } = warned();
    const v = provinceView(c, 0, p.id);
    expect(v.threat).toBe(`${att} attacks from ${q.name} next turn with ${strengthBand(armySize(musterArmy(c, m)))}.`);
    expect(v.relief).toMatchObject({ why: null, attacker: att });
    expect(v.relief!.from.map((f) => f.id)).toContain(src.id);
    const out = panel(v);
    expect(out).toContain(v.threat!);
    expect(out).toContain('>Rescue<');
    expect(out).toContain('Start the rescue');
    expect(out).toContain(`Fight it yourself: bring half of the soldiers you send into ${p.name} within 20:00. Win, and ${att}'s attack is broken.`);
    expect(mapBadges(c, 0)).toContainEqual({ province: p.id, kind: 'threat' });
    expect(provinceView(c, 0, src.id)).toMatchObject({ threat: null, relief: null });
  });

  it('the Rescue section says why when relief cannot be sent', () => {
    const { c, p } = warned();
    c.rescuedRound = c.round;
    const v = provinceView(c, 0, p.id);
    expect(v.relief!.why).toBe('You have already sent relief this turn');
    const out = panel(v);
    expect(out).toContain('You have already sent relief this turn');
    expect(out).not.toContain('Start the rescue');
  });

  it('a called-off warning shows nothing', () => {
    const { c, p, q } = warned();
    q.owner = 3;
    expect(provinceView(c, 0, p.id)).toMatchObject({ threat: null, relief: null });
    expect(mapBadges(c, 0).some((b) => b.kind === 'threat')).toBe(false);
  });

  it('the relief prompt offers Fight only, and the picks clear after it', () => {
    const { c, p, send } = warned();
    send();
    const out = html(createElement(BattlePrompt, { c, battle: c.pending!, odds: odds(c, c.pending!), onFight: none, onAuto: none }));
    expect(out).toContain(`Relief of ${p.name}`);
    expect(out).toContain(`Bring 2 of 4 soldiers into ${p.name} within 20:00.`);
    expect(out).toContain('>Fight<');
    expect(out).not.toContain('Auto-resolve');
    expect(out).not.toContain('auto-resolve');
    expect(clearsPick({ kind: 'relief', to: p.id, from: 0, army: { light: 1 } }, true)).toBe(true);
    expect(clearsPick({ kind: 'relief', to: p.id, from: 0, army: { light: 1 } }, false)).toBe(false);
  });

  it("the relief's result counts the soldiers sent", () => {
    const { c, p, send } = warned();
    send();
    const report = settleBattle(c, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: {}, fortsLeft: 0, arrived: { wagons: 0, troops: { light: 3 } } }, true);
    const out = html(createElement(BattleResultCard, { report, onContinue: none }));
    expect(out).toContain(`Your relief reached ${p.name}.`);
    expect(out.match(/>Sent</g)).toHaveLength(2);
    expect(out).not.toContain('Stores in');
  });
});

describe('deals on screen', () => {
  const panel = (v: ReturnType<typeof provinceView>) =>
    html(createElement(ProvincePanel, { view: v, pick: {}, setPick: none, onRecruit: none, onFortify: none, onBuild: none, onWonder: none, onPropose: none, onBreak: none, onAskHelp: none, onSpy: none, onLook: none, onPeace: none, onBreakPeace: none, onTrade: none, onAnswer: none, attackFrom: -1, setAttackFrom: none, onAttack: none, onRelief: none, onDeal: none }));
  const report = (c: Campaign, events = c.log) => html(createElement(TurnReport, { c, events, onClose: none, onAnswer: none, onDeal: none }));
  const offer = (c: Campaign, power: number, deal: 'trade' | 'alliance' | 'demand') => inTurn(c, power, () => applyCampaignCommand(c, power, { kind: 'offerDeal', deal }));
  const answer = (c: Campaign, power: number, accept: boolean) => applyCampaignCommand(c, 0, { kind: 'answerDeal', power, accept });

  it("a rival's offer shows in its panel with Accept and Decline, Accept disabled with the reason when refused", () => {
    const { c, q, a } = dealSetup();
    expect(offer(c, a.id, 'trade')).toEqual({ ok: true });
    const d = c.deals[0]!;
    const v = provinceView(c, 0, q.id);
    expect(v.deal).toEqual({ power: a.id, kind: 'trade', text: dealText(c, d), why: null });
    let out = panel(v);
    expect(out).toContain(dealText(c, d));
    expect(out).toContain('>Accept<');
    expect(out).toContain('>Decline<');
    expect(out).not.toContain('disabled="">Accept<');

    const other = c.powers.find((w) => w.alive && w.ai !== null && !w.free && w.id !== a.id)!;
    c.treaties.push({ power: other.id, payer: -1, since: 0, breaker: -1 });
    c.routes = [other.id];
    const w = provinceView(c, 0, q.id);
    expect(w.deal!.why).not.toBeNull();
    out = panel(w);
    expect(out).toContain('disabled="">Accept<');
    expect(out).toContain(w.deal!.why!);
  });

  it('a demand shows Pay and Refuse', () => {
    const { c, q, a } = dealSetup();
    expect(offer(c, a.id, 'demand')).toEqual({ ok: true });
    const out = panel(provinceView(c, 0, q.id));
    expect(out).toContain('grows restless');
    expect(out).toContain('>Pay<');
    expect(out).toContain('>Refuse<');
  });

  it("the turn report shows a standing deal's buttons, and what came of an answered one", () => {
    const t = dealSetup();
    offer(t.c, t.a.id, 'trade');
    expect(report(t.c)).toContain('>Accept<');
    answer(t.c, t.a.id, true);
    expect(report(t.c)).toContain('Trade route opened.');

    const al = dealSetup();
    al.c.deals.push({ power: al.a.id, kind: 'alliance', price: 0 });
    al.c.log.push({ round: al.c.round, power: al.a.id, kind: 'deal', province: al.q.id, text: 'x', deal: 'alliance' });
    answer(al.c, al.a.id, false);
    expect(report(al.c)).toContain('Declined.');

    const paid = dealSetup();
    offer(paid.c, paid.a.id, 'demand');
    paid.c.powers[0]!.treasury = paid.c.deals[0]!.price;
    answer(paid.c, paid.a.id, true);
    expect(report(paid.c)).toContain('Paid.');

    const refused = dealSetup();
    offer(refused.c, refused.a.id, 'demand');
    answer(refused.c, refused.a.id, false);
    const out = report(refused.c);
    expect(out).toContain('Refused.');
    expect(out).not.toContain('>Pay<');
  });

  it('a deal saved mid-turn still shows after loading', () => {
    const { c, q, a } = dealSetup();
    offer(c, a.id, 'trade');
    const back = loadCampaign(saveCampaign(c));
    expect(provinceView(back, 0, q.id).deal).toEqual(provinceView(c, 0, q.id).deal);
    expect(panel(provinceView(back, 0, q.id))).toContain('>Accept<');
  });
});
