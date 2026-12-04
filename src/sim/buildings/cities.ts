/**
 * Cities: automatic tiers (spec §3.3) and, in Phase 8, capture (spec §3.7).
 * Cities cannot be destroyed.
 */
import {
  BUILDERS_LARGE_CITY_KINDS,
  CITY_TIER_CHECK_TICKS,
  LARGE_CITY_GARRISON,
  LARGE_CITY_HP,
  LARGE_CITY_KINDS,
  LARGE_CITY_MIN_AGE,
  SMALL_CITY_GARRISON,
} from '../config';
import { inCityRadius } from '../territory/borders';
import type { BuildingKind } from '../types';
import { buildingCenter, type Building, type World } from '../world';

export function largeCityThreshold(world: World, city: Building): number {
  return world.players[city.owner]?.nation === 'builders' ? BUILDERS_LARGE_CITY_KINDS : LARGE_CITY_KINDS;
}

export function garrisonCapacity(city: Building): number {
  return city.tier === 1 ? LARGE_CITY_GARRISON : SMALL_CITY_GARRISON;
}

/** Distinct completed non-city building kinds the city's owner has inside its radius. */
export function distinctKindsInRadius(world: World, city: Building): number {
  const kinds = new Set<BuildingKind>();
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.kind === 'city' || b.owner !== city.owner || b.progress < 1) continue;
    const c = buildingCenter(b);
    if (inCityRadius(world, city, c.x, c.y)) kinds.add(b.kind);
  }
  return kinds.size;
}

export function promoteToLarge(world: World, city: Building): void {
  if (city.tier === 1) return;
  city.tier = 1;
  const gain = LARGE_CITY_HP - city.maxHp;
  city.maxHp = LARGE_CITY_HP;
  city.hp = Math.min(city.maxHp, city.hp + gain);
  world.bordersDirty = true;
  world.events.push({ kind: 'notice', player: city.owner, text: 'A city has grown into a Large City' });
}

/** Re-evaluates tiers periodically (not every tick). Upgrades are permanent. */
export function updateCityTiers(world: World, force = false): void {
  if (!force && world.tick % CITY_TIER_CHECK_TICKS !== 0) return;
  for (const id of world.ids) {
    const c = world.entities.get(id);
    if (!c || c.type !== 'building' || c.kind !== 'city' || c.tier === 1 || c.progress < 1) continue;
    const p = world.players[c.owner];
    if (!p || p.age < LARGE_CITY_MIN_AGE) continue;
    if (distinctKindsInRadius(world, c) >= largeCityThreshold(world, c)) promoteToLarge(world, c);
  }
}
