/** Building kind helpers over the stat table in config.ts. */
import { BUILDING_DEFS, UNIT_DEFS, wonderCost, type BuildingDef } from '../config';
import { buildTimberFactor, unitCostFactor } from '../economy/goods';
import { scaleCost } from '../economy/resources';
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
  'farm', 'woodcutter', 'mine', 'library', 'university', 'barracks', 'stable', 'siegeWorks', 'fort', 'city', 'dock', 'market', 'oilWell', 'airfield', 'missileSilo', 'samSite', 'wonder',
];

/**
 * What a building costs this player now. A wonder costs more in later ages.
 * A woodcutter's camp is free to a player who has none and too little timber
 * to pay for one: everything else is built of timber, so without this a
 * player who lost their camps (to war, say) could never build again.
 */
export function buildCost(world: World, player: Player, kind: BuildingKind): Cost {
  const cost = kind === 'wonder' ? wonderCost(player.age) : BUILDING_DEFS[kind].cost;
  if (kind === 'woodcutter' && player.stored.timber < (cost.timber ?? 0) && !owns(world, player.id, 'woodcutter')) return {};
  // Ironwood (a rare good): buildings cost less timber
  const f = buildTimberFactor(player);
  return f === 1 ? cost : scaleCost(cost, (r) => (r === 'timber' ? f : 1));
}

/** What training a unit costs this player (some rare goods make some units cheaper). */
export function unitCost(player: Player, kind: UnitKind): Cost {
  const cost = UNIT_DEFS[kind].cost;
  const f = unitCostFactor(player, kind);
  return f === 1 ? cost : scaleCost(cost, () => f);
}

function owns(world: World, owner: number, kind: BuildingKind): boolean {
  for (const e of world.entities.values()) if (e.type === 'building' && e.owner === owner && e.kind === kind) return true;
  return false;
}
