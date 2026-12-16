/**
 * Cities: automatic tiers (spec §3.3) and, in Phase 8, capture (spec §3.7).
 * Cities cannot be destroyed.
 */
import { destroyCamp } from '../economy/rare';
import {
  BUILDERS_LARGE_CITY_KINDS,
  CAPTURE_MIN_UNITS,
  CAPTURE_RADIUS,
  CAPTURE_SECONDS,
  CAPTURED_HP_FRACTION,
  DT,
  REDUCED_RECOVER_FRACTION,
  UNIT_DEFS,
  CITY_TIER_CHECK_TICKS,
  LARGE_CITY_GARRISON,
  LARGE_CITY_KINDS,
  LARGE_CITY_MIN_AGE,
  SMALL_CITY_GARRISON,
} from '../config';
import { borderRadius, inCityRadius } from '../territory/borders';
import { AIR_UNITS, NAVAL_UNITS, type BuildingKind, type PlayerId } from '../types';
import { buildingCenter, buildingMaxHp, hostile, type Building, type World } from '../world';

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
    if (!b || b.type !== 'building' || b.kind === 'city' || b.kind === 'tradingCamp' || b.owner !== city.owner || b.progress < 1) continue;
    const c = buildingCenter(b);
    if (inCityRadius(world, city, c.x, c.y)) kinds.add(b.kind);
  }
  return kinds.size;
}

export function promoteToLarge(world: World, city: Building): void {
  if (city.tier === 1) return;
  city.tier = 1;
  const maxHp = buildingMaxHp(world, city.owner, 'city', true);
  const gain = maxHp - city.maxHp;
  city.maxHp = maxHp;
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

// ── Capture (spec §3.7) ─────────────────────────────────────────────────────
// 1. Damage reduces a city's HP; at 0 it becomes `reduced` (never destroyed).
// 2. A reduced city is captured when one attacker has ≥ 3 military units
//    within the capture radius, no defending military unit is present, and
//    that holds continuously for 10 s. Any break resets the timer.
// 3. On capture the city and every building of its old owner inside its
//    radius change hands intact, and borders recompute.

const counts = new Map<number, number>();

function militaryAround(world: World, city: Building): Map<number, number> {
  counts.clear();
  const { x, y } = buildingCenter(city);
  const near = world.cache.scratch2;
  world.cache.spatial.queryRadius(x, y, CAPTURE_RADIUS, near);
  for (const id of near) {
    const u = world.entities.get(id);
    // aircraft cannot hold ground
    if (!u || u.type !== 'unit' || u.garrisonedIn || u.hp <= 0 || !UNIT_DEFS[u.kind].military || AIR_UNITS.has(u.kind) || NAVAL_UNITS.has(u.kind)) continue;
    counts.set(u.owner, (counts.get(u.owner) ?? 0) + 1);
  }
  return counts;
}

export function captureCity(world: World, city: Building, newOwner: PlayerId): void {
  const old = city.owner;
  const r = borderRadius(world, city);
  const { x: cx, y: cy } = buildingCenter(city);
  const legion = world.players[newOwner]?.nation === 'legion';
  city.owner = newOwner;
  city.reduced = false;
  city.maxHp = buildingMaxHp(world, newOwner, 'city', city.tier === 1);
  city.hp = city.maxHp * (legion ? 1 : CAPTURED_HP_FRACTION);
  city.captureBy = -1;
  city.captureTime = 0;
  city.queue.length = 0;
  delete city.queuePaid;
  city.trainElapsed = 0;
  city.rallyX = -1;
  city.rallyY = -1;
  let transferred = 0;
  // trading camps do not change hands: they are lost in the fighting, and their sites freed
  const burnt: Building[] = [];
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.kind === 'city' || b.owner !== old) continue;
    const c = buildingCenter(b);
    if ((c.x - cx) ** 2 + (c.y - cy) ** 2 > r * r) continue;
    if (b.kind === 'tradingCamp') {
      burnt.push(b);
      continue;
    }
    b.owner = newOwner;
    // Wardens' stronger walls come and go with their owner
    const maxHp = buildingMaxHp(world, newOwner, b.kind);
    if (maxHp !== b.maxHp) {
      b.hp *= maxHp / b.maxHp;
      b.maxHp = maxHp;
    }
    b.queue.length = 0;
    delete b.queuePaid;
    b.trainElapsed = 0;
    b.rallyX = -1;
    b.rallyY = -1;
    transferred++;
  }
  for (const b of burnt) destroyCamp(world, b);
  world.bordersDirty = true;
  world.events.push({ kind: 'captured', city: city.id, from: old, to: newOwner });
  world.events.push({ kind: 'notice', player: newOwner, text: `City captured with ${transferred} building${transferred === 1 ? '' : 's'}` });
  world.events.push({ kind: 'notice', player: old, text: 'A city has been captured by the enemy' });
}

export function updateCapture(world: World): void {
  for (const id of world.ids) {
    const city = world.entities.get(id);
    if (!city || city.type !== 'building' || city.kind !== 'city' || city.progress < 1) continue;
    const around = militaryAround(world, city);
    let hostileNear = false;
    let attacker = -1;
    let contested = false;
    for (const [owner, n] of around) {
      if (!hostile(owner, city.owner)) continue;
      hostileNear = true;
      if (n >= CAPTURE_MIN_UNITS) {
        if (attacker >= 0 && attacker !== owner) contested = true;
        attacker = owner;
      }
    }
    // a city never heals on its own: only citizens repairing it restore it
    if (!city.reduced) continue;
    const defenders = around.get(city.owner) ?? 0;
    if (defenders > 0 || contested || attacker < 0) {
      city.captureBy = -1;
      city.captureTime = 0;
      // repaired far enough, with the enemy gone, a reduced city stands again
      if (!hostileNear && city.hp >= city.maxHp * REDUCED_RECOVER_FRACTION) city.reduced = false;
      continue;
    }
    if (city.captureBy !== attacker) {
      city.captureBy = attacker;
      city.captureTime = 0;
    }
    city.captureTime += DT;
    if (city.captureTime >= CAPTURE_SECONDS - 1e-9) captureCity(world, city, attacker);
  }
}
