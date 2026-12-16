/**
 * Construction and training.
 *  - Construction: each builder at a foundation adds DT / buildTime progress.
 *  - Training: the head of a building's queue trains for trainTime seconds,
 *    then spawns next to the building — unless the population limit is full,
 *    in which case it waits.
 */
import { BUILDING_DEFS, DT, POP_BASE, POP_MAX, POP_PER_MILITARY, REPAIR_SLOWDOWN, RIDERS_TRAINING, UNIT_DEFS, WONDER_POP, WORK_DISTANCE } from '../config';
import { farthestPort, hasWonder, nearestPort, W_POP } from '../economy/trade';
import { isNaval, trainTier } from '../units/kinds';
import { unitRadius } from '../units/movement';
import { disabled } from '../units/agents';
import type { PlayerId, UnitKind } from '../types';
import { buildingCenter, distToBuilding, nearestPassableTile, spawnUnit, type Building, type Player, type World } from '../world';
import { freeShoal, shoalAt } from '../economy/fishing';

export function popLimit(world: World, player: PlayerId): number {
  const p = world.players[player];
  if (!p) return 0;
  return Math.min(POP_MAX, POP_BASE + POP_PER_MILITARY * p.research.military) + (hasWonder(world, player, W_POP) ? WONDER_POP : 0) + (world.battle?.extraPop[player] ?? 0);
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
  releaseBuilders(world, b);
}

function repaired(world: World, b: Building): void {
  b.hp = b.maxHp;
  world.events.push({ kind: 'notice', player: b.owner, text: `${BUILDING_DEFS[b.kind].name} repaired` });
  releaseBuilders(world, b);
}

/** Builders of a gather site start working it (while it has places); other builders go idle. */
function releaseBuilders(world: World, b: Building): void {
  const def = BUILDING_DEFS[b.kind];
  let assigned = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.order.type === 'gather' && u.order.site === b.id) assigned++;
  }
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

/**
 * Citizens at work on a site: raising a foundation (builders, and gatherers
 * sent to one), or repairing a finished building that has been damaged —
 * in battle or after it. Repair is free, but slower than building:
 * each citizen restores the building's full strength in REPAIR_SLOWDOWN times
 * its build time.
 */
export function updateConstruction(world: World): void {
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn) continue;
    const o = u.order;
    const siteId = o.type === 'construct' || o.type === 'gather' ? o.site : 0;
    if (!siteId) continue;
    const b = world.entities.get(siteId);
    if (!b || b.type !== 'building' || b.owner !== u.owner) continue;
    const repair = b.progress >= 1;
    if (repair && (o.type !== 'construct' || b.hp >= b.maxHp)) continue;
    if (distToBuilding(b, u.x, u.y) - unitRadius(u) > WORK_DISTANCE) continue;
    const def = BUILDING_DEFS[b.kind];
    if (repair) {
      b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * DT) / (def.buildTime * REPAIR_SLOWDOWN));
      if (b.hp >= b.maxHp) repaired(world, b);
      continue;
    }
    b.progress = Math.min(1, b.progress + DT / def.buildTime);
    b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * 0.9 * DT) / def.buildTime);
    if (b.progress >= 1) completeBuilding(world, b);
  }
}

/** Seconds `kind` takes this player to train: Riders' cavalry is quicker. */
export function trainTime(player: Pick<Player, 'nation'> | undefined, kind: UnitKind): number {
  return UNIT_DEFS[kind].trainTime / (kind === 'cavalry' && player?.nation === 'riders' ? RIDERS_TRAINING : 1);
}

export function updateTraining(world: World): void {
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.progress < 1 || b.queue.length === 0 || b.reduced || disabled(world, b)) continue;
    const kind = b.queue[0];
    if (!kind) continue;
    const p = world.players[b.owner];
    const time = trainTime(p, kind);
    if (b.trainElapsed < time) b.trainElapsed += DT;
    if (b.trainElapsed < time) continue;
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
    // ships are launched onto the nearest water
    const tile = isNaval(kind) ? nearestPassableTile(world, sx, sy, 8, world.navigable) : nearestPassableTile(world, sx, sy, 6);
    if (tile < 0) continue;
    const { width } = world.map;
    const u = spawnUnit(world, b.owner, kind, (tile % width) + 0.5, Math.floor(tile / width) + 0.5, trainTier(p, kind));
    u.homeX = u.x;
    u.homeY = u.y;
    p.pop++;
    b.queue.shift();
    b.queuePaid?.shift();
    b.trainElapsed = 0;
    if (kind === 'fishingBoat') {
      // a new fishing boat makes for the shoal at the rally point, or else the nearest with room
      const at = b.rallyX >= 0 ? shoalAt(world, b.rallyX, b.rallyY) : -1;
      const shoal = at >= 0 && world.shoals[at]?.body === world.waterBody[tile] ? at : b.rallyX >= 0 ? -1 : freeShoal(world, b.owner, u.x, u.y);
      if (shoal >= 0) {
        u.order = { type: 'fish', shoal };
        continue;
      }
    }
    if (kind === 'caravan' || kind === 'merchant') {
      // a new trader takes up the longest route from its market's city, or from its dock
      const c = buildingCenter(b);
      const home = kind === 'merchant' ? b : nearestPort(world, b.owner, 'city', c.x, c.y, null);
      const far = home ? farthestPort(world, home) : null;
      if (home && far) {
        u.order = { type: 'trade', a: home.id, b: far.id, leg: 0 };
        continue;
      }
    }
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
