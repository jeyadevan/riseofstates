/** Building kind helpers over the stat table in config.ts. */
import { BUILDING_DEFS, wonderCost, type BuildingDef } from '../config';
import type { BuildingKind, Cost, UnitKind } from '../types';
import type { Player, World } from '../world';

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
  'farm', 'woodcutter', 'mine', 'library', 'university', 'barracks', 'stable', 'siegeWorks', 'fort', 'city', 'dock', 'market', 'oilWell', 'airfield', 'missileSilo', 'wonder',
];

/**
 * What a building costs this player now. A wonder costs more in later ages.
 * A woodcutter's camp is free to a player who has none and too little timber
 * to pay for one: everything else is built of timber, so without this a
 * player who lost their camps (to war, say) could never build again.
 */
export function buildCost(world: World, player: Player, kind: BuildingKind): Cost {
  if (kind === 'wonder') return wonderCost(player.age);
  const cost = BUILDING_DEFS[kind].cost;
  if (kind === 'woodcutter' && player.stored.timber < (cost.timber ?? 0) && !owns(world, player.id, 'woodcutter')) return {};
  return cost;
}

function owns(world: World, owner: number, kind: BuildingKind): boolean {
  for (const e of world.entities.values()) if (e.type === 'building' && e.owner === owner && e.kind === kind) return true;
  return false;
}
