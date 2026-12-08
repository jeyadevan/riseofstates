/**
 * Building placement rules. You may only place buildings on tiles you own
 * (spec §3.3) — that check lives here and is non-negotiable. The one
 * exception is a colony: a city founded on an island no city stands on, on
 * land nobody claims (so that islands across the sea can be settled at all;
 * on a continent the mainland always holds a city, so it never applies).
 */
import { AGE_NAMES, BUILDING_DEFS, CITY_MIN_SPACING, DOCK_MIN_WATER, RESOURCE_ADJACENCY } from '../config';
import { inBounds, T_FOREST, T_GRASS, T_HILLS, T_OIL } from '../map/tiles';
import { cityLimit } from '../territory/borders';
import type { BuildingKind, PlayerId } from '../types';
import { buildingCenter, citiesOf, siteAt, type World } from '../world';

export type PlacementResult = { ok: true } | { ok: false; reason: string };

function nearTerrain(world: World, tx: number, ty: number, size: number, terrain: number): boolean {
  const r = RESOURCE_ADJACENCY;
  for (let y = ty - r; y < ty + size + r; y++)
    for (let x = tx - r; x < tx + size + r; x++) {
      if (!inBounds(world.map, x, y)) continue;
      if (world.map.terrain[y * world.map.width + x] === terrain) return true;
    }
  return false;
}

/** The largest body of water touching the footprint's edge (its tile count), or 0. */
export function shoreWater(world: World, tx: number, ty: number, size: number): number {
  let best = 0;
  const { width } = world.map;
  for (let y = ty - 1; y <= ty + size; y++)
    for (let x = tx - 1; x <= tx + size; x++) {
      if (!inBounds(world.map, x, y)) continue;
      const body = world.waterBody[y * width + x] as number;
      if (body) best = Math.max(best, world.waterSize[body] ?? 0);
    }
  return best;
}

/**
 * May a colony be founded here: every tile of the footprint unclaimed open
 * land of one island (stretch of land) that no city stands on?
 */
export function colonySite(world: World, tx: number, ty: number, size: number): boolean {
  const { width } = world.map;
  let region = -1;
  for (let y = ty; y < ty + size; y++)
    for (let x = tx; x < tx + size; x++) {
      if (!inBounds(world.map, x, y)) return false;
      const i = y * width + x;
      const r = world.landRegion[i] as number;
      if (world.owner[i] !== -1 || !r || (region >= 0 && r !== region)) return false;
      region = r;
    }
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'building' || e.kind !== 'city') continue;
    const c = buildingCenter(e);
    if (world.landRegion[Math.floor(c.y) * width + Math.floor(c.x)] === region) return false;
  }
  return true;
}

export function checkPlacement(world: World, player: PlayerId, kind: BuildingKind, tx: number, ty: number): PlacementResult {
  const p = world.players[player];
  if (!p) return { ok: false, reason: 'No such player' };
  const def = BUILDING_DEFS[kind];
  if (p.age < def.minAge) return { ok: false, reason: `${def.name} requires the ${AGE_NAMES[def.minAge]} Age` };
  if (kind === 'city') {
    const n = citiesOf(world, player).length;
    if (n >= cityLimit(world, player)) return { ok: false, reason: `City limit reached (${n}) — research Civics` };
  }
  const { width } = world.map;
  let outside = false;
  for (let y = ty; y < ty + def.size; y++)
    for (let x = tx; x < tx + def.size; x++) {
      if (!inBounds(world.map, x, y)) return { ok: false, reason: 'Outside the map' };
      const i = y * width + x;
      if (world.owner[i] !== player) outside = true;
    }
  if (outside && !(kind === 'city' && colonySite(world, tx, ty, def.size)))
    return { ok: false, reason: kind === 'city' ? 'Outside your territory: a city can only be founded inside your borders or on an unsettled island' : 'Outside your territory — you can only build inside your borders' };
  for (let y = ty; y < ty + def.size; y++)
    for (let x = tx; x < tx + def.size; x++)
      if (siteAt(world, x, y) >= 0) return { ok: false, reason: 'A rare site: send a Merchant to set up camp' };
  for (let y = ty; y < ty + def.size; y++)
    for (let x = tx; x < tx + def.size; x++) {
      const i = y * width + x;
      if (world.buildingAt[i]) return { ok: false, reason: 'Blocked by another building' };
      if (!world.passable[i]) return { ok: false, reason: 'Cannot build on forest, mountains or water' };
      if (kind === 'farm' && world.map.terrain[i] !== T_GRASS) return { ok: false, reason: 'Farms need open grassland' };
    }
  if (kind === 'woodcutter' && !nearTerrain(world, tx, ty, def.size, T_FOREST))
    return { ok: false, reason: "A woodcutter's camp must be next to forest" };
  if (kind === 'mine' && !nearTerrain(world, tx, ty, def.size, T_HILLS)) return { ok: false, reason: 'A mine must be next to hills' };
  if (kind === 'oilWell' && !nearTerrain(world, tx, ty, def.size, T_OIL)) return { ok: false, reason: 'An oil well must be next to an oil seep' };
  if (kind === 'dock') {
    const sea = shoreWater(world, tx, ty, def.size);
    if (!sea) return { ok: false, reason: 'A dock must be on the shore' };
    if (sea < DOCK_MIN_WATER) return { ok: false, reason: 'That water is too small for a harbour' };
  }
  if (kind === 'city') {
    const cx = tx + def.size / 2;
    const cy = ty + def.size / 2;
    for (const id of world.ids) {
      const e = world.entities.get(id);
      if (!e || e.type !== 'building' || e.kind !== 'city') continue;
      const c = buildingCenter(e);
      if ((c.x - cx) ** 2 + (c.y - cy) ** 2 < CITY_MIN_SPACING * CITY_MIN_SPACING)
        return { ok: false, reason: `Too close to another city (min ${CITY_MIN_SPACING} tiles)` };
    }
  }
  return { ok: true };
}
