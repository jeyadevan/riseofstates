/**
 * THE CAP (spec §3.2). Supply is infinite; the gather *rate* of each resource
 * is clamped by the player's commerce limit. Overflow is discarded, not banked.
 */
import {
  COMMERCE_BASE,
  COMMERCE_MAX,
  COMMERCE_PER_LEVEL,
  KNOWLEDGE_CAP_BASE,
  KNOWLEDGE_CAP_PER_AGE,
  START_STORED,
  TRADERS_MAX_OVER_CAP,
  TRADERS_STEP,
  WONDER_CAP,
} from '../config';
import type { ResourceKind } from '../types';
import { capFactor } from './goods';
import type { Player } from '../world';

export function effectiveRate(rawRate: number, cap: number): number {
  return Math.min(rawRate, cap);
}

/** Commerce limit for food/timber/metal: 100 + 100 per Commerce level, max 500. */
export function commerceCap(commerceLevel: number): number {
  return Math.min(COMMERCE_MAX, COMMERCE_BASE + COMMERCE_PER_LEVEL * commerceLevel);
}

/** Knowledge has its own cap, not governed by Commerce research. */
export function knowledgeCap(age: number): number {
  return KNOWLEDGE_CAP_BASE + KNOWLEDGE_CAP_PER_AGE * age;
}

export function capFor(player: Player, r: ResourceKind): number {
  if (r === 'knowledge') return knowledgeCap(player.age);
  // the Royal Exchange (a wonder of the Enlightenment) raises the limit
  // Gold (a rare good) raises it a tenth, rounded to a whole limit
  return Math.round((commerceCap(player.research.commerce) + (player.wonders & (1 << 4) ? WONDER_CAP : 0)) * capFactor(player));
}

/**
 * Traders (spec §3.9): +1 to the gather rate for each 20 of that resource
 * held above the starting amount, and that bonus may exceed the commerce
 * limit by up to +50. Applies only to commerce-capped resources being gathered.
 */
export function tradersBonus(player: Player, r: ResourceKind): number {
  if (player.nation !== 'traders' || r === 'knowledge') return 0;
  const above = player.stored[r] - START_STORED[r];
  if (above <= 0) return 0;
  return Math.min(TRADERS_MAX_OVER_CAP, Math.floor(above / TRADERS_STEP));
}

/** Rate actually banked per minute, after the cap and national powers. */
export function playerEffectiveRate(player: Player, r: ResourceKind, raw: number): number {
  const cap = capFor(player, r);
  const base = effectiveRate(raw, cap);
  if (raw <= 0) return base;
  const bonus = tradersBonus(player, r);
  if (bonus === 0) return base;
  return Math.min(raw + bonus, cap + bonus);
}
