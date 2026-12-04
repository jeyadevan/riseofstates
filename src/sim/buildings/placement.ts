/**
 * Building placement rules. You may only place buildings on tiles you own
 * (spec §3.3) — that check lives here and is non-negotiable.
 */
import { AGE_NAMES, BUILDING_DEFS, CITY_MIN_SPACING, RESOURCE_ADJACENCY } from '../config';
import { inBounds, T_FOREST, T_GRASS, T_HILLS } from '../map/tiles';
import { cityLimit } from '../territory/borders';
import type { BuildingKind, PlayerId } from '../types';
import { buildingCenter, citiesOf, type World } from '../world';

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
  if (outside) return { ok: false, reason: 'Outside your territory — you can only build inside your borders' };
  for (let y = ty; y < ty + def.size; y++)
    for (let x = tx; x < tx + def.size; x++) {
      const i = y * width + x;
      if (world.buildingAt[i]) return { ok: false, reason: 'Blocked by another building' };
      if (!world.passable[i]) return { ok: false, reason: 'Cannot build on mountains or water' };
      if (kind === 'farm' && world.map.terrain[i] !== T_GRASS) return { ok: false, reason: 'Farms need open grassland' };
    }
  if (kind === 'woodcutter' && !nearTerrain(world, tx, ty, def.size, T_FOREST))
    return { ok: false, reason: "A woodcutter's camp must be next to forest" };
  if (kind === 'mine' && !nearTerrain(world, tx, ty, def.size, T_HILLS)) return { ok: false, reason: 'A mine must be next to hills' };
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
