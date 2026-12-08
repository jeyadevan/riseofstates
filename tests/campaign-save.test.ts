import { describe, expect, it } from 'vitest';
import { resolvePending } from '../src/campaign/battle';
import { newCampaign } from '../src/campaign/generate';
import { advance, playUntil } from '../src/campaign/play';
import { applyCampaignCommand } from '../src/campaign/rules';
import { loadCampaign, saveCampaign } from '../src/campaign/save';
import type { CampaignSetup } from '../src/campaign/types';
import { saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { emptyWorld } from './helpers';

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

  it('refuses text that is not a campaign save, or from a newer version', () => {
    expect(() => loadCampaign('not json')).toThrow('Not a campaign save');
    expect(() => loadCampaign('{}')).toThrow('Not a campaign save');
    const match = saveGame(new Session({ seed: 1, players: [] }, emptyWorld()));
    expect(() => loadCampaign(match)).toThrow('Not a campaign save');
    const newer = JSON.parse(saveCampaign(newCampaign(setup(1)))) as { version: number };
    newer.version = 2;
    expect(() => loadCampaign(JSON.stringify(newer))).toThrow('This campaign was saved by a newer version');
  });
});
