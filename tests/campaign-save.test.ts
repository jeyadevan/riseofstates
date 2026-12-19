import { describe, expect, it } from 'vitest';
import { resolvePending } from '../src/campaign/battle';
import { newCampaign } from '../src/campaign/generate';
import { advance, playUntil } from '../src/campaign/play';
import { applyCampaignCommand } from '../src/campaign/rules';
import { battleSetup } from '../src/campaign/fought';
import { loadCampaign, loadCampaignFile, saveCampaign } from '../src/campaign/save';
import type { CampaignSetup } from '../src/campaign/types';
import { hashWorld, loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { emptyWorld, pendingCampaign } from './helpers';

const setup = (seed: number, allAi = true): CampaignSetup => ({ seed, nation: 'builders', rivals: 4, difficulty: 'normal', startAge: 0, allAi });

describe('campaign saves', () => {
  it('round-trips a campaign exactly', () => {
    const c = newCampaign(setup(5));
    expect(JSON.stringify(loadCampaign(saveCampaign(c)))).toBe(JSON.stringify(c));
    playUntil(c, 20);
    expect(JSON.stringify(loadCampaign(saveCampaign(c)))).toBe(JSON.stringify(c));
  });

  it('a campaign continued from a save plays out exactly as one never saved', () => {
    const a = newCampaign(setup(6));
    playUntil(a, 30);
    expect(a.outcome).toBe('playing');
    const b = loadCampaign(saveCampaign(a));
    playUntil(a, 60);
    playUntil(b, 60);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('a save with a battle pending loads with it, and resolving it gives the same result', () => {
    const c = newCampaign(setup(3, false));
    for (let i = 0; i < 500 && !c.pending && c.outcome === 'playing'; i++) {
      if (c.turn === 0) applyCampaignCommand(c, 0, { kind: 'endTurn' });
      advance(c);
    }
    expect(c.pending).not.toBeNull();
    const back = loadCampaign(saveCampaign(c));
    expect(back.pending).toEqual(c.pending);
    resolvePending(c);
    resolvePending(back);
    expect(JSON.stringify(back)).toBe(JSON.stringify(c));
  });

  it('a save made in a battle loads the campaign and the same battle', () => {
    const { c } = pendingCampaign('attack');
    const s = new Session(battleSetup(c, c.pending!));
    s.run(300);
    const back = loadCampaignFile(saveCampaign(c, saveGame(s)));
    expect(JSON.stringify(back.campaign)).toBe(JSON.stringify(c));
    expect(back.battle).not.toBeNull();
    expect(hashWorld(loadGame(back.battle!).world)).toBe(hashWorld(s.world));
  });

  it('a version 1 save still loads, with no battle', () => {
    const c = newCampaign(setup(4));
    const back = loadCampaignFile(JSON.stringify({ format: 'rise-of-states-campaign', version: 1, campaign: c }));
    expect(JSON.stringify(back.campaign)).toBe(JSON.stringify(c));
    expect(back.battle).toBeNull();
  });

  it('a battle with no battle waiting is refused', () => {
    const c = newCampaign(setup(4));
    expect(c.pending).toBeNull();
    const text = JSON.stringify({ format: 'rise-of-states-campaign', version: 2, campaign: c, battle: '{}' });
    expect(() => loadCampaignFile(text)).toThrow('This campaign save is damaged');
  });

  it('refuses text that is not a campaign save, or from a newer version', () => {
    expect(() => loadCampaign('not json')).toThrow('Not a campaign save');
    expect(() => loadCampaign('{}')).toThrow('Not a campaign save');
    const match = saveGame(new Session({ seed: 1, players: [] }, emptyWorld()));
    expect(() => loadCampaign(match)).toThrow('Not a campaign save');
    const newer = JSON.parse(saveCampaign(newCampaign(setup(1)))) as { version: number };
    newer.version = 18;
    expect(() => loadCampaign(JSON.stringify(newer))).toThrow('This campaign was saved by a newer version');
  });
  it('a new campaign starts with no allies, convoy, stores or cooldowns', () => {
    const c = newCampaign(setup(5));
    expect(c.allies).toEqual([]);
    expect(c.convoy).toBeNull();
    expect(c.distrustUntil).toBe(0);
    expect(c.proposedRound).toBe(-1);
    expect(c.provinces.every((p) => p.stores === 0)).toBe(true);
    expect(c.powers.every((p) => p.refusedUntil === 0 && p.helpFrom === 0)).toBe(true);
  });

  it('a version 2 save with a battle in progress loads with the new fields at their defaults', () => {
    const { c } = pendingCampaign('attack');
    const s = new Session(battleSetup(c, c.pending!));
    s.run(120);
    const old = JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
    for (const k of ['allies', 'distrustUntil', 'proposedRound', 'convoy', 'treaties', 'peaceOffers', 'raidsOnPlayer', 'skips', 'regions', 'wonders', 'cards', 'routes', 'pacts', 'musters', 'rescuedRound', 'deals', 'dealRound']) delete old[k];
    for (const p of old.provinces as Record<string, unknown>[]) {
      delete p.stores;
      delete p.alertUntil;
      delete p.seen;
      delete p.built;
      delete p.builtRound;
    }
    for (const p of old.powers as Record<string, unknown>[]) {
      delete p.refusedUntil;
      delete p.helpFrom;
      delete p.spyFrom;
      delete p.peaceFrom;
      delete p.offerFrom;
      delete p.dealFrom;
      delete p.quietUntil;
      delete p.refusedDemand;
    }
    const back = loadCampaignFile(JSON.stringify({ format: 'rise-of-states-campaign', version: 2, campaign: old, battle: saveGame(s) }));
    expect(JSON.stringify(back.campaign)).toBe(JSON.stringify(c));
    expect(back.battle).not.toBeNull();
    resolvePending(back.campaign);
    expect(back.campaign.pending).toBeNull();
  });
});
