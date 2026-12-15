/**
 * The score, for a campaign with a turn limit: provinces by what they are
 * and how far they are built up, whole regions, finished wonders, and the ages reached. When the last turn ends the highest score wins.
 */
import { SCORE_PER_AGE, SCORE_PER_BUILT, SCORE_PER_REGION, SCORE_PROVINCE } from './config';
import { holderOf } from './regions';
import type { Campaign } from './types';
import { wonderOwner, wonderScore } from './wonders';

export interface Standing {
  id: number;
  name: string;
  score: number;
  provinces: number;
  you: boolean;
}

export function scoreOf(c: Campaign, power: number): number {
  let s = SCORE_PER_AGE * (c.powers[power]?.age ?? 0);
  for (const q of c.provinces) if (q.owner === power) s += SCORE_PROVINCE[q.level] + SCORE_PER_BUILT * q.built;
  for (const r of c.regions) if (holderOf(c, r) === power) s += SCORE_PER_REGION;
  for (const w of c.wonders) if (w.left === 0 && wonderOwner(c, w) === power) s += wonderScore(w.age);
  return s;
}

/** Every power still in the game, the highest score first; the player leads a tie. */
export function standings(c: Campaign): Standing[] {
  return c.powers
    .filter((p) => p.alive)
    .map((p) => ({ id: p.id, name: p.name, score: scoreOf(c, p.id), provinces: c.provinces.filter((q) => q.owner === p.id).length, you: p.ai === null }))
    .sort((a, b) => b.score - a.score || Number(b.you) - Number(a.you) || a.id - b.id);
}

/** The last turn is over: the highest score wins. */
export function decideByScore(c: Campaign): void {
  const best = standings(c)[0];
  if (!best) return;
  c.winner = best.id;
  c.outcome = best.you || c.setup.allAi ? 'won' : 'lost';
}

/** Whether the campaign ended on score: it is over, yet the player and a rival both still stand. */
export function endedByScore(c: Campaign): boolean {
  return c.outcome !== 'playing' && c.powers.filter((p) => p.alive).length > 1 && c.powers.every((p) => p.ai !== null || p.alive);
}
