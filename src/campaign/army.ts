/** Counting and moving units in campaign armies. Armies never keep zero or negative counts. */
import { CAPITAL_CAP, GARRISON_CAP, WONDER_BONUS } from './config';
import { CAMPAIGN_UNITS, type Army, type Campaign, type Province } from './types';
import { AMPHITHEATRE, hasWonder } from './wonders';

export function armySize(a: Army): number {
  let n = 0;
  for (const k of CAMPAIGN_UNITS) n += a[k] ?? 0;
  return n;
}

/** Most units the province may hold. One that held more when its owner lost the Grand Amphitheatre keeps them, but takes in no others. */
export function capOf(c: Campaign, p: Province): number {
  return (p.level === 3 ? CAPITAL_CAP : GARRISON_CAP) + (hasWonder(c, p.owner, AMPHITHEATRE) ? WONDER_BONUS.room : 0);
}

/** Adds `b` into `a`. */
export function addArmy(a: Army, b: Army): void {
  for (const k of CAMPAIGN_UNITS) {
    const n = b[k] ?? 0;
    if (n > 0) a[k] = (a[k] ?? 0) + n;
  }
}

/** Takes `b` out of `a` (never below zero), dropping kinds that reach zero. */
export function subtractArmy(a: Army, b: Army): void {
  for (const k of CAMPAIGN_UNITS) {
    const left = (a[k] ?? 0) - (b[k] ?? 0);
    if (left > 0) a[k] = left;
    else delete a[k];
  }
}

/** Kinds in the order they find room: the general first (he is worth most), then CAMPAIGN_UNITS order. */
const ROOM_ORDER = ['general', ...CAMPAIGN_UNITS.filter((k) => k !== 'general')] as const;

/** The part of `a` that fits in `room` units, kinds in ROOM_ORDER. */
export function trimArmy(a: Army, room: number): Army {
  const out: Army = {};
  let left = Math.max(0, room);
  for (const k of ROOM_ORDER) {
    const n = Math.min(a[k] ?? 0, left);
    if (n > 0) out[k] = n;
    left -= n;
  }
  return out;
}

/** Whether every count is a whole number, none negative, and there is at least one unit. */
export function validArmy(a: Army): boolean {
  let total = 0;
  for (const [k, n] of Object.entries(a)) {
    if (!(CAMPAIGN_UNITS as readonly string[]).includes(k) || typeof n !== 'number' || !Number.isInteger(n) || n < 0) return false;
    total += n;
  }
  return total > 0;
}

/** Keeps a province's fresh units within its garrison (after units leave or fall). */
export function clampFresh(p: Province): void {
  for (const k of CAMPAIGN_UNITS) {
    const n = Math.min(p.fresh[k] ?? 0, p.garrison[k] ?? 0);
    if (n > 0) p.fresh[k] = n;
    else delete p.fresh[k];
  }
}
