/**
 * Unit roles and their per-age stats. Each role upgrades in place: the same
 * entity gets a new name and better stats when its owner's tier rises. The
 * counter table never changes across tiers (spec §3.5).
 */
import { UNIT_DEFS, UNIT_TIER_SCALE, UNIT_TIER_SCALE_LATE } from '../config';
import { AIR_UNITS, LAST_AGE, NAVAL_UNITS, type MilitaryRole, type UnitKind } from '../types';
import type { Player } from '../world';

export function roleOf(kind: UnitKind): MilitaryRole | null {
  switch (kind) {
    case 'light':
    case 'heavy':
    case 'ranged':
    case 'cavalry':
    case 'siege':
      return kind;
    default:
      return null;
  }
}

/**
 * Military units upgrade to the age's tier once Military research has caught
 * up ("Military: unlocks the age's units"): tier = min(age, military level).
 * Civilian units do not tier up.
 */
export function trainTier(player: Player, kind: UnitKind): number {
  if (!UNIT_DEFS[kind].military) return 0;
  return Math.min(player.age, player.research.military);
}

export function unitName(kind: UnitKind, tier: number): string {
  const names = UNIT_DEFS[kind].names;
  return names[Math.max(0, Math.min(LAST_AGE, tier))] ?? kind;
}

/** Stat multiplier for a tier: ×1.25 per tier up to Gunpowder, ×1.15 per tier after. */
export function tierScale(tier: number): number {
  const early = Math.min(tier, 3);
  const late = Math.max(0, tier - 3);
  return Math.pow(UNIT_TIER_SCALE, early) * Math.pow(UNIT_TIER_SCALE_LATE, late);
}

export function unitDamage(kind: UnitKind, tier: number): number {
  return UNIT_DEFS[kind].damage * tierScale(tier);
}

export function isAir(kind: UnitKind): boolean {
  return AIR_UNITS.has(kind);
}

export function isNaval(kind: UnitKind): boolean {
  return NAVAL_UNITS.has(kind);
}

/** Which layer a unit moves in: 0 land, 1 air, 2 water. Units only jostle their own layer. */
export function layerOf(kind: UnitKind): 0 | 1 | 2 {
  return AIR_UNITS.has(kind) ? 1 : NAVAL_UNITS.has(kind) ? 2 : 0;
}
