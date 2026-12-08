/**
 * The lasting bonuses of rare goods. A player holds a good while they have a
 * finished, standing trading camp on it (`player.goods`, a bit per good in
 * RARE_GOODS_LIST order, recounted each tick by `updateGoods` in rare.ts).
 * Each good counts once however many camps; different goods multiply.
 *
 * A leaf module (types only), so cost and limit code anywhere can use it.
 */
import { RARE_GOODS_LIST, type RareGood, type ResourceKind, type UnitKind } from '../types';

export function goodBit(g: RareGood): number {
  return 1 << RARE_GOODS_LIST.indexOf(g);
}

export function hasGood(p: { goods?: number }, g: RareGood): boolean {
  return ((p.goods ?? 0) & goodBit(g)) !== 0;
}

/** Spice: +10% food gathered. Tin: +10% metal gathered. */
export function goodFactor(p: { goods?: number }, r: ResourceKind): number {
  if (r === 'food' && hasGood(p, 'spice')) return 1.1;
  if (r === 'metal' && hasGood(p, 'tin')) return 1.1;
  return 1;
}

/** Ironwood: buildings cost 10% less timber. */
export function buildTimberFactor(p: { goods?: number }): number {
  return hasGood(p, 'ironwood') ? 0.9 : 1;
}

/** Papyrus: research 10% cheaper. */
export function researchFactor(p: { goods?: number }): number {
  return hasGood(p, 'papyrus') ? 0.9 : 1;
}

/** Jade (10%) and Rare Earths (15%): new ages cheaper. */
export function ageCostFactor(p: { goods?: number }): number {
  return (hasGood(p, 'jade') ? 0.9 : 1) * (hasGood(p, 'rareEarths') ? 0.85 : 1);
}

/** Wild Horses: cavalry 15% cheaper. Lithium: aircraft 10% cheaper. */
export function unitCostFactor(p: { goods?: number }, kind: UnitKind): number {
  if (kind === 'cavalry' && hasGood(p, 'horses')) return 0.85;
  if ((kind === 'fighter' || kind === 'bomber' || kind === 'helicopter') && hasGood(p, 'lithium')) return 0.9;
  return 1;
}

/** Gold: commerce limit +10%. */
export function capFactor(p: { goods?: number }): number {
  return hasGood(p, 'gold') ? 1.1 : 1;
}

/** Saltpetre: siege +10% damage. */
export function siegeFactor(p: { goods?: number } | undefined): number {
  return p && hasGood(p, 'saltpetre') ? 1.1 : 1;
}
