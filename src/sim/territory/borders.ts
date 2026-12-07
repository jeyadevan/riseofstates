/**
 * National borders (spec §3.3). Each city projects a radius; every tile within
 * radius of any of your cities is yours. Where borders overlap, the tile goes
 * to the nearest city centre (ties: lower city id).
 *
 * Borders are recomputed only when something sets `world.bordersDirty`: a city
 * founded, captured or destroyed, a tier change, or a Civics level — never per
 * tick. `Borders.recompute` is an object method so tests can spy on it.
 */
import {
  BORDER_FULL_CIVICS_LEVELS,
  BORDER_RADIUS_BASE,
  BORDER_RADIUS_PER_CIVICS,
  BUILDERS_RADIUS_BONUS,
  CITY_LIMIT_BASE,
  CITY_LIMIT_MAX,
  CITY_LIMIT_PER_CIVICS,
  LARGE_CITY_RADIUS_BONUS,
} from '../config';
import { isLand } from '../map/tiles';
import type { PlayerId } from '../types';
import { buildingCenter, type Building, type World } from '../world';

export function borderRadius(world: World, city: Building): number {
  const p = world.players[city.owner];
  if (!p) return 0;
  const civ = p.research.civics;
  const full = Math.min(civ, BORDER_FULL_CIVICS_LEVELS);
  let r = BORDER_RADIUS_BASE + BORDER_RADIUS_PER_CIVICS * full + (civ - full);
  if (p.nation === 'builders') r += BUILDERS_RADIUS_BONUS;
  if (city.tier === 1) r += LARGE_CITY_RADIUS_BONUS;
  return r;
}

export function cityLimit(world: World, player: PlayerId): number {
  const p = world.players[player];
  if (!p) return 0;
  return Math.min(CITY_LIMIT_MAX, CITY_LIMIT_BASE + CITY_LIMIT_PER_CIVICS * p.research.civics);
}

let bestDist = new Float64Array(0);

export const Borders = {
  recompute(world: World): void {
    const { width, height, terrain } = world.map;
    const n = width * height;
    if (bestDist.length !== n) bestDist = new Float64Array(n);
    bestDist.fill(Infinity);
    world.owner.fill(-1);
    world.ownerCity.fill(0);
    for (const id of world.ids) {
      const c = world.entities.get(id);
      // Foundations do not project borders until the city is complete.
      if (!c || c.type !== 'building' || c.kind !== 'city' || c.progress < 1) continue;
      const r = borderRadius(world, c);
      const { x: cx, y: cy } = buildingCenter(c);
      const r2 = r * r;
      const y0 = Math.max(0, Math.floor(cy - r));
      const y1 = Math.min(height - 1, Math.ceil(cy + r));
      const x0 = Math.max(0, Math.floor(cx - r));
      const x1 = Math.min(width - 1, Math.ceil(cx + r));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 > r2) continue;
          const i = y * width + x;
          if (d2 < (bestDist[i] as number)) {
            bestDist[i] = d2;
            world.owner[i] = c.owner;
            world.ownerCity[i] = id;
          }
        }
    }
    for (const p of world.players) p.territory = 0;
    for (let i = 0; i < n; i++) {
      const o = world.owner[i] as number;
      if (o >= 0 && isLand(terrain[i] as number)) {
        const p = world.players[o];
        if (p) p.territory++;
      }
    }
    world.bordersDirty = false;
    world.bordersVersion++;
    world.stats.borderRecomputes++;
  },
};

export function updateBorders(world: World): void {
  if (world.bordersDirty) Borders.recompute(world);
}

/** True if (x, y) in tiles is inside a building's border-radius circle. */
export function inCityRadius(world: World, city: Building, x: number, y: number): boolean {
  const r = borderRadius(world, city);
  const c = buildingCenter(city);
  return (x - c.x) ** 2 + (y - c.y) ** 2 <= r * r;
}
