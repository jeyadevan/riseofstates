import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { battleSetup as campaignBattle } from '../src/campaign/fought';
import { newCampaign } from '../src/campaign/generate';
import { saveCampaign } from '../src/campaign/save';
import { hashWorld, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { clearResume, devLink, readResume, resumeOpening, resumeStep, writeResume } from '../src/ui/resume';
import { battleSetup, pendingCampaign } from './helpers';

const KEY = 'rise-of-states/resume';

/** A Map-backed stand-in for the tab's sessionStorage (or one that throws on every call). */
function stubStorage(broken = false): Map<string, string> {
  const m = new Map<string, string>();
  const fail = () => {
    throw new Error('SecurityError');
  };
  (globalThis as { sessionStorage?: unknown }).sessionStorage = broken
    ? { getItem: fail, setItem: fail, removeItem: fail }
    : {
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => void m.set(k, v),
        removeItem: (k: string) => void m.delete(k),
      };
  return m;
}

describe('resume on refresh', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = stubStorage();
  });
  afterEach(() => {
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  it('a match comes back from its record', () => {
    const s = new Session(battleSetup());
    s.run(40);
    writeResume({ kind: 'match', save: saveGame(s) });
    const back = resumeOpening('');
    expect(back?.kind).toBe('match');
    if (back?.kind !== 'match') throw new Error('not a match');
    expect(hashWorld(back.session.world)).toBe(hashWorld(s.world));
  });

  it('a campaign comes back, with its battle if one was being fought', () => {
    const c = newCampaign({ seed: 2, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
    writeResume({ kind: 'campaign', save: saveCampaign(c) });
    const map = resumeOpening('');
    expect(map).toMatchObject({ kind: 'campaign', battle: null });
    if (map?.kind !== 'campaign') throw new Error('not a campaign');
    expect(map.c.round).toBe(c.round);

    const { c: fighting } = pendingCampaign('attack');
    const battle = new Session(campaignBattle(fighting, fighting.pending!));
    battle.run(60);
    writeResume({ kind: 'campaign', save: saveCampaign(fighting, saveGame(battle)) });
    const mid = resumeOpening('');
    if (mid?.kind !== 'campaign' || !mid.battle) throw new Error('no battle');
    expect(hashWorld(mid.battle.world)).toBe(hashWorld(battle.world));
  });

  it('dev links ignore the record', () => {
    writeResume({ kind: 'match', save: saveGame(new Session(battleSetup())) });
    for (const q of ['?demo=air', '?battle=3', '?campaign=2', '?battle=3&defend']) expect(resumeOpening(q)).toBeNull();
    expect(readResume()).not.toBeNull();
  });

  it('a broken record opens the start screen and is cleared', () => {
    writeResume({ kind: 'match', save: 'nonsense' });
    expect(resumeOpening('')).toBeNull();
    expect(readResume()).toBeNull();
    store.set(KEY, '{not json');
    expect(resumeOpening('')).toBeNull();
    expect(store.has(KEY)).toBe(false);
    store.set(KEY, JSON.stringify({ kind: 'campaign', save: '{"format":"rise-of-states-campaign","version":99,"campaign":{}}' }));
    expect(resumeOpening('')).toBeNull();
    expect(store.has(KEY)).toBe(false);
  });

  it('quitting clears the record', () => {
    writeResume({ kind: 'campaign', save: 'x' });
    expect(readResume()).toEqual({ kind: 'campaign', save: 'x' });
    clearResume();
    expect(readResume()).toBeNull();
  });

  it('storage that throws is no error', () => {
    stubStorage(true);
    expect(() => writeResume({ kind: 'match', save: 'x' })).not.toThrow();
    expect(() => clearResume()).not.toThrow();
    expect(readResume()).toBeNull();
    expect(resumeOpening('')).toBeNull();
  });

  it('a decided match keeps no record; a decided campaign battle is kept, decided, for the campaign to take back', () => {
    expect(resumeStep(-1, false)).toBe('write');
    expect(resumeStep(0, false)).toBe('clear');
    expect(resumeStep(1, false)).toBe('clear');
    expect(resumeStep(-1, true)).toBe('write');
    expect(resumeStep(0, true)).toBe('write');
    expect(resumeStep(1, true)).toBe('write');
  });

  it('dev links are known, so they neither read nor write a record', () => {
    for (const q of ['?demo=air', '?battle=3', '?battle=3&spy', '?campaign=2']) expect(devLink(q)).toBe(true);
    for (const q of ['', '?', '?lang=en']) expect(devLink(q)).toBe(false);
  });
});
