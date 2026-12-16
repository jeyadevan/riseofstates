import { describe, expect, it } from 'vitest';
import { newCampaign } from '../src/campaign/generate';
import { ageCost, armySize, capOf, fortCost, income, unitCost } from '../src/campaign/rules';
import { CAMPAIGN_UNITS, type Campaign } from '../src/campaign/types';
import { mapBadges, neighbourMarks, orderFor, provinceAt, provinceView, saveLine, topBar } from '../src/campaign/view';
import { applyCampaignCommand } from '../src/campaign/rules';
import { allyCampaign } from './helpers';
import { UNIT_DEFS } from '../src/sim/config';

const fresh = (): Campaign => newCampaign({ seed: 9, nation: 'builders', rivals: 4, difficulty: 'normal', startAge: 0 });

describe('campaign view', () => {
  it('the top bar shows the turn, Treasury, income and the next age', () => {
    const c = fresh();
    const bar = topBar(c, 0);
    const cost = ageCost(c, 0)!;
    expect(bar).toEqual({
      turn: 1,
      limit: null,
      treasury: c.powers[0]!.treasury,
      income: income(c, 0),
      ageName: 'Ancient',
      nextAge: { name: 'Classical', cost, ok: c.powers[0]!.treasury >= cost, rounds: Math.ceil(Math.max(0, cost - c.powers[0]!.treasury) / income(c, 0)) },
      attackUsed: false,
      skipBonus: 0,
      allies: [],
      regions: [],
      wonders: [],
      cards: null,
      trade: null,
    });
  });

  it("your capital lists its garrison by the age's names, and what you can recruit", () => {
    const c = fresh();
    const me = c.powers[0]!;
    const cap = c.provinces[me.capital]!;
    cap.garrison = { light: 5, ranged: 3 };
    cap.fresh = { light: 2 };
    me.treasury = 200;
    const v = provinceView(c, 0, cap.id);
    expect(v.level).toBe('Capital');
    expect(v.mine).toBe(true);
    expect(v.garrison).toEqual([
      { kind: 'light', name: UNIT_DEFS.light.names[0], count: 5, ready: 3, duty: 0 },
      { kind: 'ranged', name: UNIT_DEFS.ranged.names[0], count: 3, ready: 3, duty: 0 },
    ]);
    const allowed = CAMPAIGN_UNITS.filter((k) => UNIT_DEFS[k].minAge <= 0);
    expect(v.recruit.map((r) => r.kind)).toEqual(allowed);
    for (const r of v.recruit) {
      expect(r.cost).toBe(unitCost(c, 0, r.kind));
      expect(r.most).toBe(Math.min(Math.floor(200 / r.cost), capOf(c, cap) - armySize(cap.garrison)));
      expect(r.why).toBeNull();
    }
    expect(v.fortify).toEqual({ cost: fortCost(c, 0, cap.id), why: null });
    me.treasury = 0;
    for (const r of provinceView(c, 0, cap.id).recruit) expect(r).toMatchObject({ most: 0, why: 'Not enough Treasury' });
  });

  it("another power's province shows no actions", () => {
    const c = fresh();
    const theirs = c.provinces.find((p) => p.owner !== 0)!;
    const v = provinceView(c, 0, theirs.id);
    expect(v.mine).toBe(false);
    expect(v.recruit).toEqual([]);
    expect(v.fortify).toBeNull();
    expect(v.owner).toBe(c.powers[theirs.owner]!.name);
  });

  it('neighbours are marked to move into or attack, and the attack is gone once used', () => {
    const c = fresh();
    const border = c.provinces.find((p) => p.owner === 0 && p.land.some((j) => c.provinces[j]!.owner !== 0) && p.land.some((j) => c.provinces[j]!.owner === 0))!;
    const marks = neighbourMarks(c, 0, border.id);
    for (const j of [...border.land, ...border.sea]) expect(marks.get(j)).toBe(c.provinces[j]!.owner === 0 ? 'move' : 'attack');
    c.powers[0]!.attacked = true;
    expect([...neighbourMarks(c, 0, border.id).values()]).not.toContain('attack');
    const theirs = c.provinces.find((p) => p.owner !== 0)!;
    expect(neighbourMarks(c, 0, theirs.id).size).toBe(0);
  });

  it("orders are a move into your own land and an attack on another's", () => {
    const c = fresh();
    const border = c.provinces.find((p) => p.owner === 0 && p.land.some((j) => c.provinces[j]!.owner !== 0) && p.land.some((j) => c.provinces[j]!.owner === 0))!;
    const mine = border.land.find((j) => c.provinces[j]!.owner === 0)!;
    const theirs = border.land.find((j) => c.provinces[j]!.owner !== 0)!;
    const army = { light: 1 };
    expect(orderFor(c, 0, border.id, mine, army)).toEqual({ kind: 'move', from: border.id, to: mine, army });
    expect(orderFor(c, 0, border.id, theirs, army)).toEqual({ kind: 'attack', from: border.id, to: theirs, army });
    const far = c.provinces.find((p) => p.id !== border.id && !border.land.includes(p.id) && !border.sea.includes(p.id))!;
    expect(orderFor(c, 0, border.id, far.id, army)).toBeNull();
  });

  it('the save line names the turn, age and provinces held', () => {
    const c = fresh();
    const held = c.provinces.filter((p) => p.owner === 0).length;
    expect(saveLine(c)).toBe(`Turn 1, Ancient Age, ${held} provinces`);
  });

  it('a grid cell maps to its province', () => {
    const c = fresh();
    const { w, cells } = c.grid;
    const i = cells.findIndex((v) => v >= 0);
    expect(provinceAt(c, i % w, Math.floor(i / w))).toBe(cells[i]);
    const sea = cells.indexOf(-1);
    expect(provinceAt(c, sea % w, Math.floor(sea / w))).toBe(-1);
    expect(provinceAt(c, -1, 0)).toBe(-1);
    expect(provinceAt(c, w, 0)).toBe(-1);
  });
});

describe('alliances and help in the view', () => {
  it("another power's province offers an alliance, or to break one, with the reason it cannot", () => {
    const { c, enemy, ally } = allyCampaign();
    const theirs = c.provinces.find((q) => q.owner === enemy)!.id;
    let v = provinceView(c, 0, theirs);
    expect(v.relation).toBe('war');
    expect(v.diplomacy).toEqual({ action: 'propose', power: enemy, why: null });
    c.proposedRound = c.round;
    v = provinceView(c, 0, theirs);
    expect(v.diplomacy!.why).toBe('You have already made a proposal this turn');
    const allied = provinceView(c, 0, c.provinces.find((q) => q.owner === ally)!.id);
    expect(allied.relation).toBe('ally');
    expect(allied.diplomacy).toEqual({ action: 'break', power: ally, why: null });
    const mine = provinceView(c, 0, c.powers[0]!.capital);
    expect(mine.relation).toBe('yours');
    expect(mine.diplomacy).toBeNull();
  });

  it('your border province offers help from each ally; an inland one says why not', () => {
    const { c, p, ally } = allyCampaign();
    const v = provinceView(c, 0, p);
    expect(v.help).toEqual({ allies: [{ id: ally, name: c.powers[ally]!.name, why: null }], why: null, convoy: null });
    const cap = c.provinces[c.powers[0]!.capital]!;
    for (const j of [...cap.land, ...cap.sea]) c.provinces[j]!.owner = 0;
    expect(provinceView(c, 0, cap.id).help!.why).toBe('Only a province with an enemy next door can ask for help');
    c.allies = [];
    expect(provinceView(c, 0, p).help!.why).toBe('You have no allies');
  });

  it('the escort shows as on duty and not ready, and the convoy is announced', () => {
    const { c, p, ally } = allyCampaign();
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 4 } });
    c.provinces[p]!.stores = 3;
    const v = provinceView(c, 0, p);
    const light = v.garrison.find((u) => u.kind === 'light')!;
    expect(light).toMatchObject({ count: 10, ready: 6, duty: 4 });
    expect(v.help!.convoy).toBe(`${c.powers[ally]!.name}'s convoy arrives next turn.`);
    expect(v.stores).toBe(3);
  });

  it('the top bar lists your allies and the map marks their provinces and the convoy', () => {
    const { c, p, ally } = allyCampaign();
    expect(topBar(c, 0).allies).toEqual([{ id: ally, name: c.powers[ally]!.name }]);
    applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: {} });
    const badges = mapBadges(c, 0);
    for (const q of c.provinces) if (q.owner === ally) expect(badges).toContainEqual({ province: q.id, kind: 'ally' });
    expect(badges).toContainEqual({ province: p, kind: 'convoy' });
    expect(badges.filter((b) => b.kind === 'ally').length).toBe(c.provinces.filter((q) => q.owner === ally).length);
  });

  it("an ally's province is not an attack target", () => {
    const { c, p, enemy } = allyCampaign();
    const q = c.provinces[p]!.land.find((j) => c.provinces[j]!.owner === enemy)!;
    expect(neighbourMarks(c, 0, p).get(q)).toBe('attack');
    c.allies = [enemy];
    expect(neighbourMarks(c, 0, p).has(q)).toBe(false);
  });
});

describe('the attack section', () => {
  const campaign = (): Campaign => newCampaign({ seed: 5, nation: 'traders', rivals: 5, difficulty: 'normal', startAge: 0 });
  const links = (id: number, c: Campaign) => [...c.provinces[id]!.land, ...c.provinces[id]!.sea];
  /** An enemy province next to one of the player's. */
  const target = (c: Campaign) => c.provinces.find((q) => q.owner !== 0 && links(q.id, c).some((j) => c.provinces[j]!.owner === 0))!;

  it('an enemy province next to yours offers its neighbours with ready units', () => {
    const c = campaign();
    const v = provinceView(c, 0, target(c).id);
    expect(v.attack?.why).toBeNull();
    expect(v.attack!.from.length).toBeGreaterThan(0);
    for (const f of v.attack!.from) {
      expect(c.provinces[f.id]!.owner).toBe(0);
      expect(links(f.id, c)).toContain(v.id);
      expect(f.units.some((u) => u.ready > 0)).toBe(true);
    }
  });

  it('your own province has none', () => {
    const c = campaign();
    expect(provinceView(c, 0, c.powers[0]!.capital).attack).toBeNull();
  });

  it("the reason when the turn's attack is used", () => {
    const c = campaign();
    c.powers[0]!.attacked = true;
    const v = provinceView(c, 0, target(c).id);
    expect(v.attack?.why).toBe('You have already attacked this turn');
  });

  it("an ally's province has no attack section", () => {
    const c = campaign();
    const t = target(c);
    c.allies = [t.owner];
    expect(provinceView(c, 0, t.id).attack).toBeNull();
  });

  it("a peace partner's province has no attack section", () => {
    const c = campaign();
    const t = target(c);
    c.treaties = [{ power: t.owner, payer: -1, since: c.round, breaker: -1 }];
    expect(provinceView(c, 0, t.id).attack).toBeNull();
  });

  it('the reason when a battle is waiting', () => {
    const c = campaign();
    const t = target(c);
    const from = links(t.id, c).find((j) => c.provinces[j]!.owner === 0)!;
    c.pending = { from, to: t.id, attacker: 0, defender: t.owner, army: { light: 1 }, kind: 'conquest' };
    expect(provinceView(c, 0, t.id).attack?.why).toBe('A battle is waiting to be fought');
  });

  it('units that moved this turn are not ready', () => {
    const c = campaign();
    const t = target(c);
    for (const j of links(t.id, c)) {
      const q = c.provinces[j]!;
      if (q.owner === 0) q.fresh = { ...q.garrison };
    }
    expect(provinceView(c, 0, t.id).attack?.why).toBe('No units are ready next to it');
  });

  it('a province with no border of yours', () => {
    const c = campaign();
    const far = c.provinces.find((q) => q.owner !== 0 && !links(q.id, c).some((j) => c.provinces[j]!.owner === 0))!;
    expect(provinceView(c, 0, far.id).attack).toEqual({ from: [], why: 'None of your provinces borders it' });
  });
});
