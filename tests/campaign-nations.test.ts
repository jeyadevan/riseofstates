/** The World Campaign's six nations: three on hard, all on easy and normal. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { defenceStrength } from '../src/campaign/battle';
import { battleSetup } from '../src/campaign/fought';
import { newCampaign } from '../src/campaign/generate';
import { NATIONS, nationsFor, OLD_NATIONS } from '../src/campaign/nations';
import { ageCost, buildCost, fortCost, unitCost } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import { RECRUITABLE } from '../src/campaign/types';
import { provinceView } from '../src/campaign/view';
import { Session } from '../src/sim/session';
import type { NationKind } from '../src/sim/types';
import { CampaignStart, campaignSetupFrom } from '../src/ui/CampaignStart';
import { nationName } from '../src/ui/ResourceBar';

const start = (nation: NationKind = 'traders', difficulty: 'easy' | 'normal' | 'hard' = 'normal', seed = 1) => newCampaign(campaignSetupFrom(nation, 5, difficulty, 0, seed));

describe('the six nations', () => {
  it('rivals are drawn from all six on easy and normal, from the first three on hard', () => {
    for (const d of ['easy', 'normal', 'hard'] as const) {
      const seen = new Set<NationKind>();
      for (let seed = 1; seed <= 20; seed++) for (const p of start('traders', d, seed).powers) if (p.ai && !p.free) seen.add(p.nation);
      expect([...seen].sort(), d).toEqual((d === 'hard' ? [...OLD_NATIONS] : NATIONS.map((n) => n.kind)).sort());
    }
  });

  it('the world itself is the same either way', () => {
    const setup = campaignSetupFrom('traders', 5, 'normal', 0, 9);
    const c = newCampaign(setup);
    delete setup.nations;
    const old = newCampaign(setup);
    expect(old.provinces).toEqual(c.provinces);
    expect(old.regions).toEqual(c.regions);
    expect(old.powers.map((p) => p.name)).toEqual(c.powers.map((p) => p.name));
  });

  it('Sages: the next age costs 15% less', () => {
    expect(ageCost(start('builders'), 0)).toBe(300);
    expect(ageCost(start('sages'), 0)).toBe(255);
  });

  it('Riders: only cavalry costs a quarter less', () => {
    const [plain, riders] = [start('builders'), start('riders')];
    expect(unitCost(plain, 0, 'cavalry')).toBe(54);
    expect(unitCost(riders, 0, 'cavalry')).toBe(41);
    for (const k of RECRUITABLE.filter((u) => u !== 'cavalry')) expect(unitCost(riders, 0, k)).toBe(unitCost(plain, 0, k));
  });

  it('Builders: province levels cost a third less as well as forts, but not in a campaign from before', () => {
    const [plain, builders] = [start('legion'), start('builders')];
    const at = plain.powers[0]!.capital;
    expect([fortCost(plain, 0, at), buildCost(plain, at)]).toEqual([120, 120]);
    expect([fortCost(builders, 0, at), buildCost(builders, at)]).toEqual([80, 80]);
    delete builders.setup.nations;
    expect(buildCost(builders, at)).toBe(120);
    expect(nationsFor(false)[1]!.power).toBe('Forts cost a third less.');
  });

  it('Wardens: their provinces defend 15% better, and only theirs', () => {
    const c = start('builders');
    const [mine, theirs] = [0, 1].map((p) => c.powers[p]!.capital);
    const before = [defenceStrength(c, mine!), defenceStrength(c, theirs!)];
    c.powers[0]!.nation = 'wardens';
    expect(defenceStrength(c, mine!)).toBeCloseTo(before[0]! * 1.15, 9);
    expect(defenceStrength(c, theirs!)).toBe(before[1]);
  });

  it('a fought battle is played with them', () => {
    const c = start('wardens');
    const to = c.provinces[c.powers[0]!.capital]!;
    const from = c.provinces[c.powers[1]!.capital]!;
    c.powers[1]!.nation = 'riders';
    const setup = battleSetup(c, { from: from.id, to: to.id, attacker: 1, defender: 0, army: { light: 4 }, kind: 'defence' });
    expect(setup.players.map((p) => p.nation)).toEqual(['wardens', 'riders']);
    const s = new Session(setup);
    s.run(200);
    const city = s.world.entities.get(s.world.battle!.city)!;
    expect(city.type === 'building' && [1725, 2875].includes(city.maxHp)).toBe(true);
  });

  it('each has a name in battle too, and a campaign with them is saved', () => {
    for (const n of NATIONS) expect(nationName(n.kind)).toBe(n.name);
    const c = start('sages');
    expect(loadCampaign(saveCampaign(c))).toEqual(c);
    expect(nationsFor(false).map((n) => n.kind)).toEqual(OLD_NATIONS);
  });
});

describe('what the screen shows', () => {
  it("the form offers six, and a rival's panel names its nation; hard shows neither", () => {
    const none = () => {};
    const out = renderToStaticMarkup(createElement(CampaignStart, { onStart: none, onContinue: none, onOpen: none, meta: null }));
    for (const t of ['Sages', 'The next age costs 15% less.', 'Riders', 'Cavalry costs a quarter less.', 'Wardens', 'Provinces defend 15% better.']) expect(out).toContain(t);
    const c = start();
    c.powers[1]!.nation = 'wardens';
    expect(provinceView(c, 0, c.powers[1]!.capital).nation).toMatchObject({ name: 'Wardens', power: 'Provinces defend 15% better.' });
    expect(provinceView(c, 0, c.powers[0]!.capital).nation).toBeNull();
    expect(provinceView(c, 0, c.provinces.find((q) => c.powers[q.owner]!.free)!.id).nation).toBeNull();
    const hard = start('traders', 'hard');
    expect(provinceView(hard, 0, hard.powers[1]!.capital).nation).toBeNull();
  });
});
