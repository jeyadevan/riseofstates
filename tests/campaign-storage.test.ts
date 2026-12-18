import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newCampaign } from '../src/campaign/generate';
import { validateCampaignCommand, type CampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { Campaign } from '../src/campaign/types';
import { campaignSetupFrom } from '../src/ui/CampaignStart';
import { autosaveCampaign, beginCampaign, clearsPick, giveOrder } from '../src/ui/campaignSession';
import { resumeOpening } from '../src/ui/resume';
import { pendingCampaign } from './helpers';
import { campaignFileName, clearCampaignSave, readCampaignMeta, readCampaignSave, readSave, writeCampaignSave } from '../src/ui/storage';

/** A Map-backed stand-in for the browser's localStorage (or the tab's sessionStorage). */
function stubStorage(full = false, name: 'localStorage' | 'sessionStorage' = 'localStorage'): Map<string, string> {
  const m = new Map<string, string>();
  (globalThis as Record<string, unknown>)[name] = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
  };
  return m;
}

describe('the campaign save slot', () => {
  beforeEach(() => stubStorage());
  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('the campaign slot is apart from the match slot', () => {
    writeCampaignSave('{"campaign":1}', 'Turn 3, Ancient Age, 6 provinces');
    expect(readSave()).toBeNull();
    expect(readCampaignSave()).toBe('{"campaign":1}');
    expect(readCampaignMeta()?.line).toBe('Turn 3, Ancient Age, 6 provinces');
  });

  it('clearing the campaign slot removes the save and its line', () => {
    writeCampaignSave('{"campaign":1}', 'Turn 3, Ancient Age, 6 provinces');
    clearCampaignSave();
    expect(readCampaignSave()).toBeNull();
    expect(readCampaignMeta()).toBeNull();
  });

  it('a full browser storage says what to do instead', () => {
    stubStorage(true);
    expect(() => writeCampaignSave('{}', 'Turn 1')).toThrow('The browser has no room to store this save. Download it as a file instead.');
  });

  it('with no storage at all the slot reads as empty', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(readCampaignSave()).toBeNull();
    expect(readCampaignMeta()).toBeNull();
    expect(() => clearCampaignSave()).not.toThrow();
  });

  it('a campaign is saved as soon as it opens', () => {
    const c = newCampaign({ seed: 2, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    expect(beginCampaign(c, false)).toEqual({ stage: { kind: 'turn', notice: null }, warning: null });
    expect(readCampaignSave()).toBe(saveCampaign(c));
    expect(readCampaignMeta()?.line).toBe('Turn 1, Ancient Age, 6 provinces');
  });

  it('a campaign reopened in a battle keeps the battle in the slot', () => {
    const { c } = pendingCampaign('attack');
    writeCampaignSave('with the battle', 'Turn 1');
    expect(beginCampaign(c, true).stage.kind).toBe('prompt');
    expect(readCampaignSave()).toBe('with the battle');
  });

  it('a finished campaign is never kept in the slot', () => {
    const { c } = pendingCampaign('defence', { capital: true });
    writeCampaignSave('older', 'Turn 1');
    c.outcome = 'lost';
    expect(autosaveCampaign(c)).toBeNull();
    expect(readCampaignSave()).toBeNull();
    writeCampaignSave('older', 'Turn 1');
    expect(beginCampaign(c, false)).toEqual({ stage: { kind: 'over', outcome: 'lost' }, warning: null });
    expect(readCampaignSave()).toBeNull();
  });

  it('a save that fails says why and the campaign goes on', () => {
    stubStorage(true);
    const c = newCampaign({ seed: 2, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    expect(autosaveCampaign(c)).toBe('The browser has no room to store this save. Download it as a file instead.');
    expect(beginCampaign(c, false).stage).toEqual({ kind: 'turn', notice: null });
  });

  it('a campaign file is named by its turn', () => {
    const c = newCampaign({ seed: 2, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    c.round = 12;
    expect(campaignFileName(c)).toBe('rise-of-states-campaign-turn-12.json');
  });
});

describe("the player's orders are kept", () => {
  beforeEach(() => {
    stubStorage();
    stubStorage(false, 'sessionStorage');
  });
  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  /** A new campaign, open, whose player can afford anything. */
  const opened = (): Campaign => {
    const c = newCampaign(campaignSetupFrom('traders', 5, 'normal', 0, 1));
    const me = c.powers[0]!;
    me.treasury = 100_000;
    me.age = 1;
    c.cards!.hand = ['coffers'];
    c.cards!.offers = [{ why: 'You took it.', pick: ['march', 'arms'] }];
    c.provinces[me.capital]!.garrison = { light: 6 };
    beginCampaign(c, false);
    return c;
  };
  const capital = (c: Campaign) => c.powers[0]!.capital;
  const inland = (c: Campaign) => c.provinces.find((q) => q.owner === 0 && q.level === 1)!.id;
  const beside = (c: Campaign) => c.provinces[capital(c)]!.land.find((j) => c.provinces[j]!.owner === 0)!;

  const rival = (c: Campaign) => c.provinces.find((q) => validateCampaignCommand(c, 0, { kind: 'look', to: q.id }).ok)!.id;

  const orders: [string, (c: Campaign) => CampaignCommand][] = [
    ['recruiting', (c) => ({ kind: 'recruit', province: inland(c), unit: 'light', count: 1 })],
    ['moving an army', (c) => ({ kind: 'move', from: capital(c), to: beside(c), army: { light: 2 } })],
    ['a fort', (c) => ({ kind: 'fortify', province: inland(c) })],
    ['a province level', (c) => ({ kind: 'build', province: inland(c) })],
    ['a wonder', (c) => ({ kind: 'wonder', province: inland(c), age: 0 })],
    ['research', () => ({ kind: 'research' })],
    ['a look at a rival', (c) => ({ kind: 'look', to: rival(c) })],
    ['a card taken', () => ({ kind: 'takeCard', choice: 1 })],
    ['a card played', () => ({ kind: 'playCard', card: 'coffers' })],
  ];

  it.each(orders)('%s survives a refresh, and quitting and continuing', (_, order) => {
    const c = opened();
    const before = saveCampaign(c);
    expect(giveOrder(c, order(c))).toMatchObject({ stage: { kind: 'turn' }, warning: null });
    const after = saveCampaign(c);
    expect(after).not.toBe(before);

    const back = resumeOpening('');
    if (back?.kind !== 'campaign') throw new Error('no campaign');
    expect(saveCampaign(back.c)).toBe(after);
    expect(saveCampaign(loadCampaign(readCampaignSave()!))).toBe(after);
  });

  it('a refused order says why and leaves the save as it was', () => {
    const c = opened();
    const before = readCampaignSave();
    expect(giveOrder(c, { kind: 'recruit', province: -1, unit: 'light', count: 1 })).toHaveProperty('refused');
    expect(readCampaignSave()).toBe(before);
  });

  it('an order whose save fails still stands, with the warning', () => {
    const c = opened();
    stubStorage(true);
    const out = giveOrder(c, { kind: 'research' });
    expect(out).toMatchObject({ stage: { kind: 'turn' }, warning: 'The browser has no room to store this save. Download it as a file instead.' });
    expect(c.powers[0]!.age).toBe(2);
  });
});

describe('the units picked on the map', () => {
  const army = { light: 2 };
  it('are cleared once an order sends them or the turn ends', () => {
    expect(clearsPick({ kind: 'attack', from: 1, to: 2, army }, true)).toBe(true);
    expect(clearsPick({ kind: 'move', from: 1, to: 2, army }, true)).toBe(true);
    expect(clearsPick({ kind: 'askHelp', province: 1, ally: 2, help: 'supplies', escort: army }, true)).toBe(true);
    expect(clearsPick({ kind: 'endTurn' }, true)).toBe(true);
  });

  it('stay picked when the order is refused, or does not use them', () => {
    expect(clearsPick({ kind: 'attack', from: 1, to: 2, army }, false)).toBe(false);
    expect(clearsPick({ kind: 'move', from: 1, to: 2, army }, false)).toBe(false);
    expect(clearsPick({ kind: 'endTurn' }, false)).toBe(false);
    expect(clearsPick({ kind: 'recruit', province: 1, unit: 'light', count: 1 }, true)).toBe(false);
    expect(clearsPick({ kind: 'research' }, true)).toBe(false);
  });
});
