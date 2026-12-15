import { describe, expect, it } from 'vitest';
import { savedAtOnce, settleBattle } from '../src/campaign/flow';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand, validateCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign, Province } from '../src/campaign/types';
import { armySize } from '../src/campaign/army';
import { mapBadges, mapLabels, provinceView, strengthBand } from '../src/campaign/view';
import { allyCampaign, pendingCampaign } from './helpers';

function campaign(seed = 1): Campaign {
  return newCampaign({ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
}

const links = (p: Province) => [...p.land, ...p.sea];
/** A rival's non-capital province with one of the player's beside it, handing the player the near side if needed. */
function beside(c: Campaign): { from: Province; to: Province } {
  for (const to of c.provinces) {
    if (to.owner === 0 || to.level === 3) continue;
    for (const j of links(to)) {
      const from = c.provinces[j]!;
      if (from.level === 3) continue;
      from.owner = 0;
      from.fresh = {};
      return { from, to };
    }
  }
  throw new Error('no province beside');
}

describe('reports in the data', () => {
  it('a new campaign has no reports, seen just before the levels', () => {
    for (const q of campaign().provinces) {
      expect(q.seen).toBeNull();
      expect(Object.keys(q).slice(-3)).toEqual(['seen', 'built', 'builtRound']);
    }
  });

  it('a version 4 save loads with no reports', () => {
    const file = JSON.parse(saveCampaign(campaign())) as { version: number; campaign: Campaign };
    expect(file.version).toBe(11);
    for (const q of file.campaign.provinces) delete (q as Partial<Province>).seen;
    file.version = 4;
    const c = loadCampaign(JSON.stringify(file));
    expect(c.provinces.every((q) => q.seen === null)).toBe(true);
  });

  it('a report is cleared when its province changes hands', () => {
    const { c, q } = pendingCampaign('attack');
    c.provinces[q]!.seen = { round: 1, garrison: { light: 2 }, forts: 0 };
    settleBattle(c, { winner: 'attacker', attackerSurvivors: { heavy: 6 }, defenderSurvivors: {}, fortsLeft: 0 }, false);
    expect(c.provinces[q]!.owner).toBe(0);
    expect(c.provinces[q]!.seen).toBeNull();

    const s = campaign();
    const { to } = beside(s);
    s.powers[0]!.treasury = 500;
    to.seen = { round: 1, garrison: { light: 2 }, forts: 0 };
    expect(applyCampaignCommand(s, 0, { kind: 'spy', to: to.id })).toEqual({ ok: true });
    settleBattle(s, { winner: 'attacker', attackerSurvivors: { light: 2 }, defenderSurvivors: {}, fortsLeft: 0 }, false);
    expect(to.owner).toBe(0);
    expect(to.seen).toBeNull();
  });

  it("an eliminated power's provinces lose their reports", () => {
    const { c, q } = pendingCampaign('attack');
    const rival = c.provinces[q]!.owner;
    c.powers[rival]!.capital = q;
    const theirs = c.provinces.filter((r) => r.owner === rival);
    expect(theirs.length).toBeGreaterThan(1);
    for (const r of theirs) r.seen = { round: 1, garrison: { light: 1 }, forts: 1 };
    settleBattle(c, { winner: 'attacker', attackerSurvivors: { heavy: 6 }, defenderSurvivors: {}, fortsLeft: 0 }, false);
    expect(c.powers[rival]!.alive).toBe(false);
    for (const r of theirs) expect(r.seen).toBeNull();
  });
});

const refusal = (c: Campaign, to: number, power = 0) => {
  const r = validateCampaignCommand(c, power, { kind: 'look', to });
  return r.ok ? null : r.reason;
};

describe('spying on a province', () => {
  it('a look costs 40, uses no attack and reports the garrison now', () => {
    const c = campaign();
    const { to } = beside(c);
    to.garrison = { light: 3, ranged: 2 };
    to.forts = 1;
    c.powers[0]!.treasury = 100;
    const rng = JSON.stringify(c.rng);
    expect(applyCampaignCommand(c, 0, { kind: 'look', to: to.id })).toEqual({ ok: true });
    expect(c.powers[0]!.treasury).toBe(60);
    expect(c.powers[0]!.attacked).toBe(false);
    expect(to.seen).toEqual({ round: c.round, garrison: { light: 3, ranged: 2 }, forts: 1 });
    to.garrison.light = 9;
    expect(to.seen!.garrison).toEqual({ light: 3, ranged: 2 });
    expect(JSON.stringify(c.rng)).toBe(rng);
  });

  it('a look is refused, with the reason', () => {
    const c = campaign();
    const { from, to } = beside(c);
    c.powers[0]!.treasury = 100;
    const them = c.powers[to.owner]!;
    expect(refusal(c, from.id)).toBe("You can only spy on another power's province");
    const far = c.provinces.find((q) => q.owner !== 0 && !links(q).some((j) => c.provinces[j]!.owner === 0))!;
    expect(refusal(c, far.id)).toBe('Not a neighbouring province');
    c.turn = to.owner;
    expect(refusal(c, to.id, to.owner)).toBe('Only you send spies');
    c.turn = 0;
    c.allies = [to.owner];
    expect(refusal(c, to.id)).toBe(`You are allied with ${them.name}`);
    c.allies = [];
    to.alertUntil = c.round + 2;
    expect(refusal(c, to.id)).toBe(`${to.name} is on alert for 2 more turns`);
    to.alertUntil = 0;
    c.powers[0]!.treasury = 39;
    expect(refusal(c, to.id)).toBe('You need 40 in the treasury');
    c.powers[0]!.treasury = 100;
    expect(applyCampaignCommand(c, 0, { kind: 'look', to: to.id })).toEqual({ ok: true });
    expect(refusal(c, to.id)).toBe(`You have already spied on ${to.name} this turn`);
  });

  it('a capital may be spied on', () => {
    const c = campaign();
    const cap = c.provinces[c.powers[1]!.capital]!;
    const near = c.provinces[links(cap)[0]!]!;
    near.owner = 0;
    c.powers[0]!.treasury = 100;
    expect(refusal(c, cap.id)).toBeNull();
  });

  it('next turn the same province may be spied on again', () => {
    const c = campaign();
    const { to } = beside(c);
    c.powers[0]!.treasury = 100;
    applyCampaignCommand(c, 0, { kind: 'look', to: to.id });
    c.round++;
    expect(refusal(c, to.id)).toBeNull();
  });

  it('a battle the enemy province survives leaves a report of what is left', () => {
    const { c, q } = pendingCampaign('attack');
    c.provinces[q]!.forts = 2;
    settleBattle(c, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { heavy: 2 }, fortsLeft: 1 }, false);
    const to = c.provinces[q]!;
    expect(to.owner).not.toBe(0);
    expect(to.seen).toEqual({ round: c.round, garrison: { heavy: 2 }, forts: 1 });
    expect(to.seen!.garrison).not.toBe(to.garrison);
    c.powers[0]!.treasury = 100;
    expect(refusal(c, q)).toBe(`You have already spied on ${to.name} this turn`);

    const s = campaign();
    const near = beside(s).to;
    near.garrison = { light: 4 };
    s.powers[0]!.treasury = 500;
    applyCampaignCommand(s, 0, { kind: 'spy', to: near.id });
    settleBattle(s, { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: { light: 3 }, fortsLeft: 0 }, false);
    expect(near.seen).toEqual({ round: s.round, garrison: { light: 3 }, forts: 0 });

    const won = pendingCampaign('attack');
    settleBattle(won.c, { winner: 'attacker', attackerSurvivors: { heavy: 6 }, defenderSurvivors: {}, fortsLeft: 0 }, false);
    expect(won.c.provinces[won.q]!.seen).toBeNull();
  });
});

const yours = (c: Campaign, q: Province) => links(q).some((j) => c.provinces[j]!.owner === 0);

describe('what the player sees', () => {
  it('strengthBand: fixed bands from no troops to 46 to 60', () => {
    const bands: [number, string][] = [
      [0, 'No troops'],
      [1, '1 to 5 troops'],
      [5, '1 to 5 troops'],
      [6, '6 to 10 troops'],
      [20, '11 to 20 troops'],
      [21, '21 to 30 troops'],
      [45, '31 to 45 troops'],
      [46, '46 to 60 troops'],
      [60, '46 to 60 troops'],
    ];
    for (const [n, band] of bands) expect(strengthBand(n)).toBe(band);
  });

  it('a neighbouring enemy province shows a band and its forts, not its units', () => {
    const c = campaign();
    const { to } = beside(c);
    to.garrison = { light: 7, ranged: 5 };
    to.forts = 2;
    c.powers[0]!.treasury = 100;
    const v = provinceView(c, 0, to.id);
    expect(v.sight).toBe('border');
    expect(v.garrison).toEqual([]);
    expect(v.band).toBe(strengthBand(armySize(to.garrison)));
    expect(v.band).toBe('11 to 20 troops');
    expect(v.forts).toBe(2);
    expect(v.look).toEqual({ price: 40, ok: true, reason: '' });
    expect(v.report).toBeNull();
  });

  it('a far enemy province shows nothing', () => {
    const c = campaign();
    const far = c.provinces.find((q) => q.owner !== 0 && !yours(c, q))!;
    const v = provinceView(c, 0, far.id);
    expect(v.sight).toBe('far');
    expect(v.garrison).toEqual([]);
    expect(v.band).toBeNull();
    expect(v.forts).toBeNull();
    expect(v.look).toEqual({ price: 40, ok: false, reason: 'Not a neighbouring province' });
  });

  it('every province joined to yours by land or sea is a border', () => {
    const c = campaign();
    // make one enemy province joined to yours only by a sea lane
    const { from, to } = beside(c);
    for (const j of links(to)) if (j !== from.id && c.provinces[j]!.owner === 0) c.provinces[j]!.owner = to.owner;
    for (const [a, b] of [[to, from], [from, to]] as const) {
      a.land = a.land.filter((j) => j !== b.id);
      if (!a.sea.includes(b.id)) a.sea = [...a.sea, b.id].sort((x, y) => x - y);
    }
    expect(to.land.some((j) => c.provinces[j]!.owner === 0)).toBe(false);
    expect(provinceView(c, 0, to.id).sight).toBe('border');
    c.powers[0]!.treasury = 100;
    expect(refusal(c, to.id)).toBeNull();
    for (const q of c.provinces) {
      if (q.owner === 0) continue;
      expect(provinceView(c, 0, q.id).sight).toBe(yours(c, q) ? 'border' : 'far');
    }
  });

  it("your own and your ally's provinces show everything, and no report", () => {
    const { c, ally } = allyCampaign();
    const theirs = c.provinces.find((q) => q.owner === ally && q.level !== 3)!;
    theirs.garrison = { light: 4 };
    theirs.seen = { round: 1, garrison: { light: 1 }, forts: 0 };
    const v = provinceView(c, 0, theirs.id);
    expect(v.sight).toBe('full');
    expect(v.garrison.map((u) => [u.kind, u.count])).toEqual([['light', 4]]);
    expect(v.report).toBeNull();
    expect(v.look).toBeNull();
    expect(v.band).toBeNull();
    const mine = provinceView(c, 0, c.powers[0]!.capital);
    expect(mine.sight).toBe('full');
    expect(mine.look).toBeNull();
  });

  it('a report shows its units, forts and age, near or far', () => {
    const c = campaign();
    const { to } = beside(c);
    const far = c.provinces.find((q) => q.owner !== 0 && !yours(c, q))!;
    c.round = 5;
    for (const q of [to, far]) {
      q.seen = { round: 2, garrison: { light: 3, heavy: 1 }, forts: 1 };
      const v = provinceView(c, 0, q.id);
      expect(v.report).toMatchObject({ round: 2, ago: 3, forts: 1 });
      expect(v.report!.units.map((u) => [u.kind, u.count])).toEqual([
        ['light', 3],
        ['heavy', 1],
      ]);
      expect(v.garrison).toEqual([]);
    }
  });

  it('the map marks enemy provinces with a report', () => {
    const { c, enemy, ally } = allyCampaign();
    const theirs = c.provinces.find((q) => q.owner === enemy)!;
    const allied = c.provinces.find((q) => q.owner === ally)!;
    theirs.seen = { round: 1, garrison: {}, forts: 0 };
    allied.seen = { round: 1, garrison: {}, forts: 0 };
    const badges = mapBadges(c, 0);
    expect(badges).toContainEqual({ province: theirs.id, kind: 'seen' });
    expect(badges.filter((b) => b.kind === 'seen')).toEqual([{ province: theirs.id, kind: 'seen' }]);
  });
});

describe('the map labels', () => {
  it("show your and your allies' counts, a band beside you and nothing further away", () => {
    const { c, p, enemy, ally } = allyCampaign();
    const to = c.provinces[c.provinces[p]!.land.find((j) => c.provinces[j]!.owner === enemy)!]!;
    to.garrison = { light: 7, heavy: 5 };
    to.forts = 2;
    const far = c.provinces.find((q) => q.owner !== 0 && q.owner !== ally && !yours(c, q))!;
    far.forts = 1;
    far.seen = { round: 1, garrison: { light: 9 }, forts: 1 };
    const friend = c.provinces.find((q) => q.owner === ally)!;
    const labels = mapLabels(c, 0);
    expect(labels.get(p)).toEqual({ troops: String(armySize(c.provinces[p]!.garrison)), forts: c.provinces[p]!.forts });
    expect(labels.get(friend.id)).toEqual({ troops: String(armySize(friend.garrison)), forts: friend.forts });
    expect(labels.get(to.id)).toEqual({ troops: '11–20', forts: 2 });
    expect(labels.get(far.id)).toEqual({ troops: '?', forts: null });
    to.garrison = {};
    expect(mapLabels(c, 0).get(to.id)).toEqual({ troops: '0', forts: 2 });
    expect(labels.size).toBe(c.provinces.length);
  });
});

describe('a look is kept', () => {
  it('is saved at once, so quitting cannot undo it and keep what was seen', () => {
    expect(savedAtOnce({ kind: 'look', to: 3 })).toBe(true);
    for (const kind of ['endTurn', 'research'] as const) expect(savedAtOnce({ kind })).toBe(kind === 'endTurn');
    expect(savedAtOnce({ kind: 'spy', to: 3 })).toBe(true);
    expect(savedAtOnce({ kind: 'fortify', province: 3 })).toBe(false);
  });
});
