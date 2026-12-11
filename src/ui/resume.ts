/**
 * Resume on refresh: the tab keeps the game it is in (a match, or the World
 * Campaign with the battle being fought, if any) in its sessionStorage, so a
 * refresh opens it again. A new visit has no record and opens the start
 * screen. Quitting, or a game that is over, clears it. Storage that fails is
 * no error: the record is a convenience.
 */
import { loadCampaignFile } from '../campaign/save';
import type { Campaign } from '../campaign/types';
import { loadGame } from '../sim/save';
import type { Session } from '../sim/session';

const KEY = 'rise-of-states/resume';

export type ResumeRecord = { kind: 'match'; save: string } | { kind: 'campaign'; save: string };

/** What the app opens at start-up from a resume record. */
export type Opening = { kind: 'match'; session: Session } | { kind: 'campaign'; c: Campaign; battle: Session | null };

export function writeResume(r: ResumeRecord): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    // no room, or no storage: the tab simply opens the start screen next time
  }
}

export function readResume(): ResumeRecord | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<ResumeRecord> | null;
    return r && (r.kind === 'match' || r.kind === 'campaign') && typeof r.save === 'string' ? (r as ResumeRecord) : null;
  } catch {
    return null;
  }
}

export function clearResume(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/** Dev links (`?demo`, `?battle`, `?campaign`) open what they name: they neither read the record nor write one. */
export function devLink(search: string): boolean {
  const params = new URLSearchParams(search);
  return ['demo', 'battle', 'campaign'].some((k) => params.has(k));
}

/**
 * The game to open at start-up from the tab's record, or null for the start
 * screen (a dev link, no record, or one that no longer loads, which is cleared).
 */
export function resumeOpening(search: string): Opening | null {
  if (devLink(search)) return null;
  const r = readResume();
  if (!r) {
    clearResume();
    return null;
  }
  try {
    if (r.kind === 'match') return { kind: 'match', session: loadGame(r.save) };
    const { campaign, battle } = loadCampaignFile(r.save);
    return { kind: 'campaign', c: campaign, battle: battle === null ? null : loadGame(battle) };
  } catch {
    clearResume();
    return null;
  }
}

/**
 * What a battle in play does with the tab's record (`winner` of the world's
 * victory): a match is kept until it is decided, then cleared; a campaign
 * battle is kept decided too, so a refresh shows its end and the campaign
 * takes it back from there (never an earlier moment to fight again).
 */
export function resumeStep(winner: number, inCampaign: boolean): 'write' | 'clear' {
  return inCampaign || winner < 0 ? 'write' : 'clear';
}
