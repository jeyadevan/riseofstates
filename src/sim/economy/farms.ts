/**
 * Farm kinds. A farm is drawn as crops, poultry or cattle (3:1:1) from the
 * world's seeded generator when it is placed, so replays and saves agree;
 * the animals yield more food per worker. A farm from a save made before
 * kinds existed carries none, and counts as crops.
 */
import { FARM_WEIGHTS, FARM_YIELD } from '../config';
import { nextInt, type Rng } from '../rng';
import { FARM_KINDS, type FarmKind } from '../types';
import type { Building } from '../world';

const TOTAL = FARM_KINDS.reduce((n, k) => n + FARM_WEIGHTS[k], 0);

export function rollFarmKind(rng: Rng): FarmKind {
  let r = nextInt(rng, TOTAL);
  for (const k of FARM_KINDS) {
    r -= FARM_WEIGHTS[k];
    if (r < 0) return k;
  }
  return 'crops';
}

export function farmKindOf(b: Building): FarmKind {
  return b.farm ?? 'crops';
}

/** What a site's gathering is multiplied by: a farm's kind, 1 for anything else. */
export function farmYield(b: Building): number {
  return b.kind === 'farm' ? FARM_YIELD[farmKindOf(b)] : 1;
}
