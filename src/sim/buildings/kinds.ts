/** Building kind helpers over the stat table in config.ts. */
import { BUILDING_DEFS, type BuildingDef } from '../config';
import type { BuildingKind, UnitKind } from '../types';

export function buildingDef(kind: BuildingKind): BuildingDef {
  return BUILDING_DEFS[kind];
}

export function isGatherSite(kind: BuildingKind): boolean {
  return BUILDING_DEFS[kind].resource !== null;
}

export function trains(kind: BuildingKind, unit: UnitKind): boolean {
  return BUILDING_DEFS[kind].trains.includes(unit);
}

/** Buildings a citizen can construct, in menu order. */
export const BUILD_MENU: readonly BuildingKind[] = [
  'farm', 'woodcutter', 'mine', 'library', 'university', 'barracks', 'stable', 'siegeWorks', 'fort', 'city',
];
