/** One save slot in the browser's local storage, plus a small summary for the start screen. */
const SAVE_KEY = 'rise-of-states/save';
const META_KEY = 'rise-of-states/save-meta';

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
    throw new Error('The browser has no room to store this save. Download it as a file instead.');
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
