/**
 * Unit roles and their per-age stats. Each role upgrades in place: the same
 * entity gets a new name and better stats when its owner's tier rises. The
 * counter table never changes across tiers (spec §3.5).
 */
import { UNIT_DEFS, UNIT_TIER_SCALE } from '../config';
import type { MilitaryRole, UnitKind } from '../types';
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
  return names[Math.max(0, Math.min(3, tier))] ?? kind;
}

export function unitDamage(kind: UnitKind, tier: number): number {
  return UNIT_DEFS[kind].damage * Math.pow(UNIT_TIER_SCALE, tier);
}
