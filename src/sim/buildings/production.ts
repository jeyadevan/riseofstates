/**
 * Construction and training.
 *  - Construction: each builder at a foundation adds DT / buildTime progress.
 *  - Training: the head of a building's queue trains for trainTime seconds,
 *    then spawns next to the building — unless the population limit is full,
 *    in which case it waits.
 */
import { BUILDING_DEFS, DT, POP_BASE, POP_MAX, POP_PER_MILITARY, UNIT_DEFS, WORK_DISTANCE } from '../config';
import { trainTier } from '../units/kinds';
import { unitRadius } from '../units/movement';
import type { PlayerId } from '../types';
import { distToBuilding, nearestPassableTile, spawnUnit, type Building, type World } from '../world';

export function popLimit(world: World, player: PlayerId): number {
  const p = world.players[player];
  if (!p) return 0;
  return Math.min(POP_MAX, POP_BASE + POP_PER_MILITARY * p.research.military);
}

export function queuedCount(world: World, player: PlayerId): number {
  let n = 0;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (b && b.type === 'building' && b.owner === player) n += b.queue.length;
  }
  return n;
}

export function countPop(world: World): void {
  for (const p of world.players) p.pop = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit') {
      const p = world.players[u.owner];
      if (p) p.pop++;
    }
  }
}

function completeBuilding(world: World, b: Building): void {
  b.progress = 1;
  b.hp = b.maxHp;
  if (b.kind === 'city') world.bordersDirty = true;
  world.events.push({ kind: 'notice', player: b.owner, text: `${BUILDING_DEFS[b.kind].name} complete` });
  // Builders of a gather site start working it; other builders go idle.
  const def = BUILDING_DEFS[b.kind];
  let assigned = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.order.type !== 'construct' || u.order.site !== b.id) continue;
    if (def.resource && assigned < def.slots) {
      u.order = { type: 'gather', site: b.id };
      assigned++;
    } else {
      u.order = { type: 'idle' };
      u.working = false;
      u.homeX = u.x;
      u.homeY = u.y;
    }
  }
}

export function updateConstruction(world: World): void {
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn) continue;
    const o = u.order;
    const siteId = o.type === 'construct' || o.type === 'gather' ? o.site : 0;
    if (!siteId) continue;
    const b = world.entities.get(siteId);
    if (!b || b.type !== 'building' || b.progress >= 1 || b.owner !== u.owner) continue;
    if (distToBuilding(b, u.x, u.y) - unitRadius(u) > WORK_DISTANCE) continue;
    const def = BUILDING_DEFS[b.kind];
    b.progress = Math.min(1, b.progress + DT / def.buildTime);
    b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * 0.9 * DT) / def.buildTime);
    if (b.progress >= 1) completeBuilding(world, b);
  }
}

export function updateTraining(world: World): void {
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.progress < 1 || b.queue.length === 0 || b.reduced) continue;
    const kind = b.queue[0];
    if (!kind) continue;
    const def = UNIT_DEFS[kind];
    if (b.trainElapsed < def.trainTime) b.trainElapsed += DT;
    if (b.trainElapsed < def.trainTime) continue;
    const p = world.players[b.owner];
    if (!p || p.pop >= popLimit(world, b.owner)) continue; // wait for room
    // Spawn on the side facing the rally point (or below the building).
    const cx = b.tx + b.size / 2;
    const cy = b.ty + b.size / 2;
    const tx = b.rallyX >= 0 ? b.rallyX : cx;
    const ty = b.rallyY >= 0 ? b.rallyY : cy + b.size;
    const dx = tx - cx;
    const dy = ty - cy;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const reach = b.size / 2 + 0.8;
    const sx = Math.floor(cx + (dx / d) * reach);
    const sy = Math.floor(cy + (dy / d) * reach);
    const tile = nearestPassableTile(world, sx, sy, 6);
    if (tile < 0) continue;
    const { width } = world.map;
    const u = spawnUnit(world, b.owner, kind, (tile % width) + 0.5, Math.floor(tile / width) + 0.5, trainTier(p, kind));
    u.homeX = u.x;
    u.homeY = u.y;
    p.pop++;
    b.queue.shift();
    b.trainElapsed = 0;
    if (b.rallyX >= 0) {
      const rallySite = world.ids.length ? siteAt(world, b.rallyX, b.rallyY, b.owner) : null;
      if (rallySite && kind === 'citizen') {
        u.order = rallySite.progress < 1 ? { type: 'construct', site: rallySite.id } : { type: 'gather', site: rallySite.id };
      } else {
        u.order = { type: 'move', x: b.rallyX, y: b.rallyY, group: world.nextGroup++, groupSize: 1 };
      }
    }
  }
}

function siteAt(world: World, x: number, y: number, owner: PlayerId): Building | null {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= world.map.width || ty >= world.map.height) return null;
  const id = world.buildingAt[ty * world.map.width + tx] as number;
  const b = id ? world.entities.get(id) : undefined;
  if (!b || b.type !== 'building' || b.owner !== owner || !BUILDING_DEFS[b.kind].resource) return null;
  return b;
}
