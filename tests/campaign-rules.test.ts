import { describe, expect, it } from 'vitest';
import { newCampaign } from '../src/campaign/generate';
import { ageCost, applyCampaignCommand, fortCost, income, unitCost, validateCampaignCommand, type CampaignCommand } from '../src/campaign/rules';
import type { Campaign, Province } from '../src/campaign/types';
import { RARE_GOODS } from '../src/sim/config';

function campaign(seed = 1): Campaign {
  return newCampaign({ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
}

const mine = (c: Campaign, power = 0): Province[] => c.provinces.filter((p) => p.owner === power);
const links = (p: Province) => [...p.land, ...p.sea];
/** Two neighbouring ordinary provinces of `power`. */
function ownPair(c: Campaign, power = 0): [Province, Province] {
  for (const a of mine(c, power))
    for (const j of links(a)) {
      const b = c.provinces[j]!;
      if (b.owner === power && a.level !== 3 && b.level !== 3) return [a, b];
    }
  throw new Error('no pair');
}
/** A province of `power` and a neighbouring province of another power. */
function frontier(c: Campaign, power = 0): [Province, Province] {
  for (const a of mine(c, power))
    for (const j of links(a)) {
      const b = c.provinces[j]!;
      if (b.owner !== power) return [a, b];
    }
  throw new Error('no frontier');
}
const refused = (c: Campaign, cmd: CampaignCommand, power = 0) => {
  const r = validateCampaignCommand(c, power, cmd);
  return r.ok ? null : r.reason;
};

describe('Treasury', () => {
  it('income counts provinces by level, age, nation and difficulty', () => {
    const c = campaign();
    const me = c.powers[0]!;
    const [a, b] = ownPair(c);
    for (const p of c.provinces) if (p.id !== me.capital && p !== a && p !== b) p.owner = 1;
    for (const p of [a, b]) {
      p.level = 1;
      p.good = null;
    }
    expect(income(c, 0)).toBe(Math.round((60 + 20 + 20) * 1.15));
    a.level = 2;
    a.good = 'tin'; // opens in the Medieval Age (2)
    expect(income(c, 0)).toBe(Math.round((60 + 20 + 20) * 1.15));
    me.age = 2;
    expect(income(c, 0)).toBe(Math.round((60 + 35 + 20) * 1.2 * 1.15));
    const rival = c.powers[1]!;
    rival.nation = 'builders';
    rival.ai = 'hard';
    rival.age = 1;
    const levels = mine(c, 1).reduce((s, p) => s + (p.level === 3 ? 60 : p.good && rival.age >= RARE_GOODS[p.good].age ? 35 : 20), 0);
    expect(income(c, 1)).toBe(Math.round(levels * 1.1 * 1.2));
  });
});

describe('commands', () => {
  it('recruit pays the price and adds fresh units, refused past the cap, the treasury or the age', () => {
    const c = campaign();
    const me = c.powers[0]!;
    me.treasury = 1000;
    const [p] = ownPair(c);
    const before = p.garrison.light ?? 0;
    expect(unitCost(c, 0, 'light')).toBe(30);
    expect(applyCampaignCommand(c, 0, { kind: 'recruit', province: p.id, unit: 'light', count: 3 })).toEqual({ ok: true });
    expect(me.treasury).toBe(910);
    expect(p.garrison.light).toBe(before + 3);
    expect(p.fresh.light).toBe(3);
    expect(refused(c, { kind: 'recruit', province: p.id, unit: 'heavy', count: 1 })).toBe('Hoplites need the Classical Age');
    expect(refused(c, { kind: 'recruit', province: p.id, unit: 'light', count: 0 })).toBe('Choose how many to recruit');
    p.garrison = { light: 39 };
    expect(refused(c, { kind: 'recruit', province: p.id, unit: 'light', count: 2 })).toBe(`${p.name} can hold no more than 40 units`);
    p.garrison = { light: 1 };
    me.treasury = 20;
    expect(refused(c, { kind: 'recruit', province: p.id, unit: 'light', count: 1 })).toBe('Not enough Treasury');
    expect(applyCampaignCommand(c, 0, { kind: 'recruit', province: p.id, unit: 'light', count: 1 }).ok).toBe(false);
    expect(me.treasury).toBe(20);
    const [, theirs] = frontier(c);
    me.treasury = 1000;
    expect(refused(c, { kind: 'recruit', province: theirs.id, unit: 'light', count: 1 })).toBe('Not your province');
  });

  it('fortify costs 60, 120, 180 and stops at 3; Builders pay two thirds', () => {
    const c = campaign();
    const me = c.powers[0]!;
    me.treasury = 1000;
    const [p] = ownPair(c);
    for (const cost of [60, 120, 180]) {
      expect(fortCost(c, 0, p.id)).toBe(cost);
      expect(applyCampaignCommand(c, 0, { kind: 'fortify', province: p.id }).ok).toBe(true);
    }
    expect(p.forts).toBe(3);
    expect(me.treasury).toBe(1000 - 360);
    expect(refused(c, { kind: 'fortify', province: p.id })).toBe(`${p.name} has all the forts it can hold`);
    me.nation = 'builders';
    const [, q] = ownPair(c);
    expect(fortCost(c, 0, q.id)).toBe(40);
  });

  it('research raises the age at once and costs 300 + 150 per age; Legion units cost a tenth less', () => {
    const c = campaign();
    const me = c.powers[0]!;
    me.treasury = 1000;
    expect(ageCost(c, 0)).toBe(300);
    expect(applyCampaignCommand(c, 0, { kind: 'research' }).ok).toBe(true);
    expect(me.age).toBe(1);
    expect(me.treasury).toBe(700);
    expect(ageCost(c, 0)).toBe(450);
    me.treasury = 100;
    expect(refused(c, { kind: 'research' })).toBe('Not enough Treasury');
    me.age = 7;
    expect(ageCost(c, 0)).toBeNull();
    expect(refused(c, { kind: 'research' })).toBe('Already in the last age');
    me.age = 0;
    me.nation = 'legion';
    expect(unitCost(c, 0, 'light')).toBe(27);
    me.age = 2;
    expect(unitCost(c, 0, 'cavalry')).toBe(Math.round(54 * 1.3 * 0.9));
  });

  it('move shifts units between own neighbours; moved units are fresh and cannot move again', () => {
    const c = campaign();
    const [a, b] = ownPair(c);
    a.garrison = { light: 4, ranged: 2 };
    b.garrison = { light: 1 };
    expect(applyCampaignCommand(c, 0, { kind: 'move', from: a.id, to: b.id, army: { light: 3 } })).toEqual({ ok: true });
    expect(a.garrison).toEqual({ light: 1, ranged: 2 });
    expect(b.garrison).toEqual({ light: 4 });
    expect(b.fresh).toEqual({ light: 3 });
    expect(refused(c, { kind: 'move', from: b.id, to: a.id, army: { light: 2 } })).toBe('Those units have already moved this turn');
    expect(refused(c, { kind: 'move', from: b.id, to: a.id, army: { light: 1 } })).toBeNull();
    expect(refused(c, { kind: 'move', from: a.id, to: b.id, army: { ranged: 3 } })).toBe('Not that many units there');
    expect(refused(c, { kind: 'move', from: a.id, to: b.id, army: {} })).toBe('Choose some units');
    expect(refused(c, { kind: 'move', from: a.id, to: b.id, army: { light: -1, ranged: 1 } })).toBe('Choose some units');
    b.garrison = { light: 40 };
    expect(refused(c, { kind: 'move', from: a.id, to: b.id, army: { ranged: 1 } })).toBe(`${b.name} can hold no more than 40 units`);
    const [edge, foe] = frontier(c);
    edge.garrison = { light: 5 };
    edge.fresh = {};
    expect(refused(c, { kind: 'move', from: edge.id, to: foe.id, army: { light: 1 } })).toBe('You can only move into your own provinces');
    const far = mine(c).find((p) => p !== a && !links(a).includes(p.id))!;
    expect(refused(c, { kind: 'move', from: a.id, to: far.id, army: { ranged: 1 } })).toBe('Not a neighbouring province');
  });

  it('attack is refused on your own province, a non-neighbour, a second time in a turn, with fresh or no units', () => {
    const c = campaign();
    const [edge, foe] = frontier(c);
    edge.garrison = { light: 6 };
    edge.fresh = { light: 2 };
    const [a, b] = ownPair(c);
    a.garrison = { light: 3 };
    a.fresh = {};
    expect(refused(c, { kind: 'attack', from: a.id, to: b.id, army: { light: 1 } })).toBe("You can only attack another power's province");
    const distant = c.provinces.find((p) => p.owner !== 0 && !links(edge).includes(p.id))!;
    expect(refused(c, { kind: 'attack', from: edge.id, to: distant.id, army: { light: 1 } })).toBe('Not a neighbouring province');
    expect(refused(c, { kind: 'attack', from: edge.id, to: foe.id, army: { light: 5 } })).toBe('Those units have already moved this turn');
    expect(refused(c, { kind: 'attack', from: edge.id, to: foe.id, army: {} })).toBe('Choose some units');
    expect(refused(c, { kind: 'attack', from: edge.id, to: foe.id, army: { light: 4 } })).toBeNull();
    c.powers[0]!.attacked = true;
    expect(refused(c, { kind: 'attack', from: edge.id, to: foe.id, army: { light: 4 } })).toBe('You have already attacked this turn');
  });

  it('only the power whose turn it is may act, and nothing while a battle waits or after the end', () => {
    const c = campaign();
    expect(refused(c, { kind: 'endTurn' }, 1)).toBe('Not your turn');
    expect(refused(c, { kind: 'research' }, 2)).toBe('Not your turn');
    c.pending = { from: 0, to: 1, attacker: 0, defender: 1, army: { light: 1 }, kind: 'conquest' };
    expect(refused(c, { kind: 'endTurn' })).toBe('A battle is waiting to be fought');
    c.pending = null;
    c.outcome = 'lost';
    expect(refused(c, { kind: 'endTurn' })).toBe('The campaign is over');
  });

  it('endTurn passes to the next living power and starts its turn; a new round begins after the last', () => {
    const c = campaign();
    const one = c.powers[1]!;
    const theirs = mine(c, 1)[0]!;
    theirs.fresh = { light: 1 };
    one.attacked = true;
    const expected = one.treasury + income(c, 1);
    expect(applyCampaignCommand(c, 0, { kind: 'endTurn' })).toEqual({ ok: true });
    expect(c.turn).toBe(1);
    expect(one.treasury).toBe(expected);
    expect(theirs.fresh).toEqual({});
    expect(one.attacked).toBe(false);
    c.powers[2]!.alive = false;
    applyCampaignCommand(c, 1, { kind: 'endTurn' });
    expect(c.turn).toBe(3);
    applyCampaignCommand(c, 3, { kind: 'endTurn' });
    expect(c.round).toBe(1);
    const t0 = c.powers[0]!.treasury;
    applyCampaignCommand(c, 4, { kind: 'endTurn' });
    expect(c.turn).toBe(0);
    expect(c.round).toBe(2);
    expect(c.powers[0]!.treasury).toBe(t0 + income(c, 0));
  });
  it('a general cannot be recruited', () => {
    const c = newCampaign({ seed: 9, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 2 });
    const r = validateCampaignCommand(c, 0, { kind: 'recruit', province: c.powers[0]!.capital, unit: 'general', count: 1 });
    expect(r).toEqual({ ok: false, reason: 'Not a unit you can recruit' });
  });
});
