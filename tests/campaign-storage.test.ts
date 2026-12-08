import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newCampaign } from '../src/campaign/generate';
import { saveCampaign } from '../src/campaign/save';
import { autosaveCampaign, beginCampaign } from '../src/ui/campaignSession';
import { pendingCampaign } from './helpers';
import { campaignFileName, clearCampaignSave, readCampaignMeta, readCampaignSave, readSave, writeCampaignSave } from '../src/ui/storage';

/** A Map-backed stand-in for the browser's localStorage. */
function stubStorage(full = false): Map<string, string> {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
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
