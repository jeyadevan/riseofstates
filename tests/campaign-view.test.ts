import { describe, expect, it } from 'vitest';
import { newCampaign } from '../src/campaign/generate';
import { ageCost, armySize, capOf, fortCost, income, unitCost } from '../src/campaign/rules';
import { CAMPAIGN_UNITS, type Campaign } from '../src/campaign/types';
import { neighbourMarks, orderFor, provinceAt, provinceView, saveLine, topBar } from '../src/campaign/view';
import { UNIT_DEFS } from '../src/sim/config';

const fresh = (): Campaign => newCampaign({ seed: 9, nation: 'builders', rivals: 4, difficulty: 'normal', startAge: 0 });

describe('campaign view', () => {
  it('the top bar shows the turn, Treasury, income and the next age', () => {
    const c = fresh();
    const bar = topBar(c, 0);
    const cost = ageCost(c, 0)!;
    expect(bar).toEqual({
      turn: 1,
      treasury: c.powers[0]!.treasury,
      income: income(c, 0),
      ageName: 'Ancient',
      nextAge: { name: 'Classical', cost, ok: c.powers[0]!.treasury >= cost },
      attackUsed: false,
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
      { kind: 'light', name: UNIT_DEFS.light.names[0], count: 5, ready: 3 },
      { kind: 'ranged', name: UNIT_DEFS.ranged.names[0], count: 3, ready: 3 },
    ]);
    const allowed = CAMPAIGN_UNITS.filter((k) => UNIT_DEFS[k].minAge <= 0);
    expect(v.recruit.map((r) => r.kind)).toEqual(allowed);
    for (const r of v.recruit) {
      expect(r.cost).toBe(unitCost(c, 0, r.kind));
      expect(r.most).toBe(Math.min(Math.floor(200 / r.cost), capOf(cap) - armySize(cap.garrison)));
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
