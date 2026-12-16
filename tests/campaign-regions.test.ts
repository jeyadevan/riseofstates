/** Regions: groups of provinces with a bonus for holding all of one (easy and normal). */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { regionPull } from '../src/campaign/ai';
import { defenceStrength } from '../src/campaign/battle';
import { battleSetup } from '../src/campaign/fought';
import { newCampaign } from '../src/campaign/generate';
import { bonusText, holderOf, regionOf } from '../src/campaign/regions';
import { ageCost, applyCampaignCommand, income, unitCost } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { scoreOf } from '../src/campaign/score';
import type { Campaign, Region, RegionKind } from '../src/campaign/types';
import { provinceView, topBar } from '../src/campaign/view';
import { CampaignTopBar } from '../src/ui/CampaignPanels';
import { campaignSetupFrom } from '../src/ui/CampaignStart';

const none = () => {};
const html = (c: Campaign) => renderToStaticMarkup(createElement(CampaignTopBar, { bar: topBar(c, 0), onResearch: none, onEndTurn: none, onMenu: none, onCard: none }));
const start = (difficulty: 'easy' | 'normal' | 'hard' = 'normal', seed = 1, rivals: 4 | 5 | 6 = 5): Campaign => newCampaign(campaignSetupFrom('builders', rivals, difficulty, 0, seed));
/** A region without a capital, made this kind, all but its last province the player's. */
function nearly(c: Campaign, kind: RegionKind): { r: Region; last: number } {
  const r = c.regions.find((x) => x.provinces.every((p) => c.provinces[p]!.level !== 3))!;
  for (const x of c.regions) x.kind = 'market';
  r.kind = kind;
  for (const p of r.provinces) c.provinces[p]!.owner = 0;
  const last = r.provinces.at(-1)!;
  c.provinces[last]!.owner = 1;
  return { r, last };
}

describe('how the world is grouped', () => {
  it('every province is in one region, in one piece, with at most one capital, and nobody starts with a whole one', () => {
    for (const rivals of [4, 5, 6] as const)
      for (let seed = 1; seed <= 60; seed++) {
        const c = start('normal', seed, rivals);
        expect(c.regions.flatMap((r) => r.provinces).sort((a, b) => a - b)).toEqual(c.provinces.map((q) => q.id));
        expect(new Set(c.regions.map((r) => r.name)).size).toBe(c.regions.length);
        for (const r of c.regions) {
          const label = `rivals ${rivals} seed ${seed} ${r.name}`;
          expect(r.provinces.length, label).toBeGreaterThanOrEqual(3);
          expect(holderOf(c, r), label).toBe(-1);
          expect(r.provinces.length, label).toBeLessThanOrEqual(7);
          expect(r.provinces.filter((p) => c.provinces[p]!.level === 3).length, label).toBeLessThanOrEqual(1);
          const seen = new Set([r.provinces[0]!]);
          for (const p of seen) for (const j of [...c.provinces[p]!.land, ...c.provinces[p]!.sea]) if (r.provinces.includes(j)) seen.add(j);
          expect(seen.size, label).toBe(r.provinces.length);
        }
      }
  }, 60000);

  it('the same seed gives the same regions, and the same world as without them', () => {
    expect(start().regions).toEqual(start().regions);
    const setup = campaignSetupFrom('builders', 5, 'normal', 0, 1);
    const plain = newCampaign({ ...setup, regions: undefined });
    expect(plain.regions).toEqual([]);
    expect(plain.provinces).toEqual(start().provinces);
    expect(plain.powers).toEqual(start().powers);
  });

  it('hard has none', () => {
    const c = start('hard');
    expect(c.regions).toEqual([]);
    expect(provinceView(c, 0, 0).region).toBeNull();
    expect(html(c)).not.toContain('Regions');
  });
});

describe('what holding a region does', () => {
  it('only the whole of it counts, and the militia holds none', () => {
    const c = start();
    const { r, last } = nearly(c, 'market');
    expect(holderOf(c, r)).toBe(-1);
    c.provinces[last]!.owner = 0;
    expect(holderOf(c, r)).toBe(0);
    for (const p of r.provinces) c.provinces[p]!.owner = c.powers.length - 1;
    expect(holderOf(c, r)).toBe(-1);
  });

  it('a market region earns 50% more, and any scores 10', () => {
    const c = start();
    const { r, last } = nearly(c, 'market');
    const q = c.provinces[last]!;
    for (const p of r.provinces) Object.assign(c.provinces[p]!, { level: 1, good: null });
    const before = income(c, 0);
    const score = scoreOf(c, 0);
    q.owner = 0;
    expect(scoreOf(c, 0) - score).toBe(10 + 10);
    expect(income(c, 0) - before).toBe(20 * r.provinces.length * 1.5 - 20 * (r.provinces.length - 1));
  });

  it('a recruiting region makes soldiers 10% cheaper', () => {
    const c = start();
    const { last } = nearly(c, 'recruiting');
    expect(unitCost(c, 0, 'light')).toBe(30);
    c.provinces[last]!.owner = 0;
    expect(unitCost(c, 0, 'light')).toBe(27);
    expect(unitCost(c, 1, 'light')).toBe(30 * (c.powers[1]!.nation === 'legion' ? 0.9 : 1));
  });

  it('a highland region defends 20% better, and a level higher in a fought battle', () => {
    const c = start();
    const { r, last } = nearly(c, 'highland');
    const at = r.provinces[0]!;
    const set = () => battleSetup(c, { from: last, to: at, attacker: 1, defender: 0, army: { light: 4 }, kind: 'defence' }).battle!.built;
    const before = defenceStrength(c, at);
    expect(set()).toBeUndefined();
    c.provinces[last]!.owner = 0;
    expect(defenceStrength(c, at) / before).toBeCloseTo(1.2);
    expect(set()).toBe(1);
  });

  it('a learned region makes the next age 10% cheaper, for a rival too', () => {
    const c = start();
    c.powers[1]!.nation = 'builders'; // not Sages, whose ages are cheaper
    const { r, last } = nearly(c, 'learned');
    expect(ageCost(c, 0)).toBe(300);
    c.provinces[last]!.owner = 0;
    expect(ageCost(c, 0)).toBe(270);
    for (const p of r.provinces) c.provinces[p]!.owner = 1;
    expect(ageCost(c, 1)).toBe(270);
    expect(ageCost(c, 0)).toBe(300);
  });
});

describe('rivals', () => {
  it('want a province more the more of its region they hold, but not the player for it', () => {
    const c = start();
    const { r, last } = nearly(c, 'market');
    const n = r.provinces.length;
    for (const p of r.provinces) c.provinces[p]!.owner = 2;
    c.provinces[last]!.owner = 1;
    expect(regionPull(c, 2, last)).toBeCloseTo(1 + (0.2 * (n - 1)) / n);
    expect(regionPull(c, 3, last)).toBe(1);
    c.provinces[last]!.owner = 0;
    expect(regionPull(c, 2, last)).toBe(1);
    expect(regionPull(start('hard'), 2, last)).toBe(1);
  });
});

describe('what the player is shown', () => {
  it('the panel and the top bar count your provinces and name the holder', () => {
    const c = start();
    const { r, last } = nearly(c, 'learned');
    const n = r.provinces.length;
    const bonus = bonusText('learned');
    expect(provinceView(c, 0, last).region).toEqual({ name: r.name, bonus, held: n - 1, of: n, holder: null });
    expect(html(c)).toContain(`Regions 0 of ${c.regions.length}`);
    c.provinces[last]!.owner = 0;
    expect(provinceView(c, 0, last).region).toEqual({ name: r.name, bonus, held: n, of: n, holder: { id: 0, name: c.powers[0]!.name, you: true } });
    expect(html(c)).toContain(`Regions 1 of ${c.regions.length}`);
    expect(html(c)).toContain('holding a whole region 10');
    expect(regionOf(c, last)).toBe(r);
  });

  it('the turn report says when a region is won and lost, once', () => {
    const c = start();
    const { r, last } = nearly(c, 'market');
    const news = () => {
      c.turn = c.powers.length - 2; // the last rival hands the turn back to the player
      c.log = [];
      applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
      return c.log.filter((e) => e.kind === 'region').map((e) => e.text);
    };
    news();
    c.provinces[last]!.owner = 0;
    expect(news()).toEqual([`You hold all of ${r.name}: its provinces earn 50% more.`]);
    expect(news()).toEqual([]);
    c.provinces[last]!.owner = 1;
    expect(news()).toEqual([`You no longer hold all of ${r.name}.`]);
  });

  it('a version 10 save loads without regions', () => {
    const file = JSON.parse(saveCampaign(start())) as { version: number; campaign: Partial<Campaign> };
    delete file.campaign.regions;
    delete file.campaign.setup!.regions;
    file.version = 10;
    const c = loadCampaign(JSON.stringify(file));
    expect(c.regions).toEqual([]);
    expect(income(c, 0)).toBe(income(start(), 0));
  });
});
