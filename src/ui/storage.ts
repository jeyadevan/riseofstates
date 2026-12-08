/**
 * Save slots in the browser's local storage, each with a small summary for
 * the start screen: one for a match, one for the World Campaign.
 */
import type { Campaign } from '../campaign/types';

const SAVE_KEY = 'rise-of-states/save';
const META_KEY = 'rise-of-states/save-meta';
const CAMPAIGN_KEY = 'rise-of-states/campaign';
const CAMPAIGN_META_KEY = 'rise-of-states/campaign-meta';
const NO_ROOM = 'The browser has no room to store this save. Download it as a file instead.';

export interface SaveMeta {
  /** Match time in seconds. */
  clock: number;
  ageName: string;
  nation: string;
  /** Wall-clock time of the save, ISO 8601. */
  savedAt: string;
}

export function writeSave(text: string, meta: SaveMeta): void {
  try {
    localStorage.setItem(SAVE_KEY, text);
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    throw new Error(NO_ROOM);
  }
}

export function readSave(): string | null {
  try {
    return localStorage.getItem(SAVE_KEY);
  } catch {
    return null;
  }
}

export function readSaveMeta(): SaveMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw && localStorage.getItem(SAVE_KEY) ? (JSON.parse(raw) as SaveMeta) : null;
  } catch {
    return null;
  }
}

export function matchClock(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function describeSave(meta: SaveMeta): string {
  return `${meta.nation}, ${meta.ageName} Age, ${matchClock(meta.clock)} into the match`;
}

/** Offer text as a file download. */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface CampaignMeta {
  /** "Turn 12, Medieval Age, 8 provinces". */
  line: string;
  /** Wall-clock time of the save, ISO 8601. */
  savedAt: string;
}

export function writeCampaignSave(text: string, line: string): void {
  const meta: CampaignMeta = { line, savedAt: new Date().toISOString() };
  try {
    localStorage.setItem(CAMPAIGN_KEY, text);
    localStorage.setItem(CAMPAIGN_META_KEY, JSON.stringify(meta));
  } catch {
    throw new Error(NO_ROOM);
  }
}

export function readCampaignSave(): string | null {
  try {
    return localStorage.getItem(CAMPAIGN_KEY);
  } catch {
    return null;
  }
}

export function readCampaignMeta(): CampaignMeta | null {
  try {
    const raw = localStorage.getItem(CAMPAIGN_META_KEY);
    return raw && localStorage.getItem(CAMPAIGN_KEY) ? (JSON.parse(raw) as CampaignMeta) : null;
  } catch {
    return null;
  }
}

export function clearCampaignSave(): void {
  try {
    localStorage.removeItem(CAMPAIGN_KEY);
    localStorage.removeItem(CAMPAIGN_META_KEY);
  } catch {
    // no storage: nothing to clear
  }
}

export function campaignFileName(c: Campaign): string {
  return `rise-of-states-campaign-turn-${c.round}.json`;
}
