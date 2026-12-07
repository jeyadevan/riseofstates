/**
 * Attrition (spec §3.6). From the Classical Age, a unit standing on a tile
 * owned by a hostile player loses 2 HP/s — unless a friendly supply wagon or
 * general is within 8 tiles. Attrition never takes a unit below 20% HP: it
 * cripples an invasion; it does not silently delete armies.
 */
import { ATTRITION_DPS, ATTRITION_FLOOR, ATTRITION_MIN_AGE, DT, SUPPLY_RADIUS } from '../config';
import { AIR_UNITS, NAVAL_UNITS } from '../types';
import { hostile, type Unit, type World } from '../world';

export function isSupplyProvider(u: Unit): boolean {
  return u.kind === 'supply' || u.kind === 'general';
}

/** True if a friendly supply wagon or general is within SUPPLY_RADIUS of (x, y). */
export function isSupplied(world: World, owner: number, x: number, y: number): boolean {
  const r2 = SUPPLY_RADIUS * SUPPLY_RADIUS;
  for (const id of world.ids) {
    const s = world.entities.get(id);
    if (!s || s.type !== 'unit' || s.owner !== owner || s.garrisonedIn || !isSupplyProvider(s)) continue;
    if ((s.x - x) ** 2 + (s.y - y) ** 2 <= r2) return true;
  }
  return false;
}

/** Whether this unit's tile is hostile territory that currently inflicts attrition. */
export function inHostileTerritory(world: World, u: Unit): boolean {
  const { width, height } = world.map;
  const tx = Math.floor(u.x);
  const ty = Math.floor(u.y);
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
  const o = world.owner[ty * width + tx] as number;
  if (o < 0 || !hostile(o, u.owner)) return false;
  const p = world.players[o];
  return !!p && p.age >= ATTRITION_MIN_AGE && !p.eliminated;
}

export function suffersAttrition(world: World, u: Unit): boolean {
  if (u.garrisonedIn || AIR_UNITS.has(u.kind) || NAVAL_UNITS.has(u.kind) || !inHostileTerritory(world, u)) return false;
  return !isSupplied(world, u.owner, u.x, u.y);
}

export function updateAttrition(world: World): void {
  // Gather supply providers once per tick so the check is O(units × providers).
  const providers = world.cache.scratch;
  providers.length = 0;
  for (const id of world.ids) {
    const s = world.entities.get(id);
    if (s && s.type === 'unit' && !s.garrisonedIn && isSupplyProvider(s)) providers.push(id);
  }
  const r2 = SUPPLY_RADIUS * SUPPLY_RADIUS;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    // aircraft fly home to their own lines: no attrition in the air
    if (!u || u.type !== 'unit' || u.garrisonedIn || u.hp <= 0 || AIR_UNITS.has(u.kind) || NAVAL_UNITS.has(u.kind)) continue;
    const floor = u.maxHp * ATTRITION_FLOOR;
    if (u.hp <= floor || !inHostileTerritory(world, u)) continue;
    let supplied = false;
    for (const pid of providers) {
      const s = world.entities.get(pid);
      if (s && s.type === 'unit' && s.owner === u.owner && (s.x - u.x) ** 2 + (s.y - u.y) ** 2 <= r2) {
        supplied = true;
        break;
      }
    }
    if (!supplied) u.hp = Math.max(floor, u.hp - ATTRITION_DPS * DT);
  }
}
