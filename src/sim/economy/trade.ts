/**
 * Trade and wonders.
 *
 * Trade: a caravan plies between two of its owner's cities, a merchant ship
 * between two of its owner's docks on the same water. On each arrival it is
 * paid TRADE_K × d² of food, timber and metal (d the route's length, capped),
 * banked at once: trade runs outside the commerce limit. A route ends when
 * either end is lost, reduced or destroyed.
 *
 * Wonders: each finished, standing wonder gives its owner the power of the
 * age it was founded in, kept as a bit per age in `player.wonders`.
 *
 * Deterministic: buildings and units in ascending id order.
 */
import { BOARD_REACH, TRADE_K, TRADE_MAX_DIST, TRADE_MIN_DIST, TRADE_SHIP_FACTOR, WORK_DISTANCE } from '../config';
import type { EntityId, PlayerId } from '../types';
import { buildingCenter, distToBuilding, type Building, type Unit, type World } from '../world';
import { navigate, resetNav, unitRadius } from '../units/movement';

/** Bits of `player.wonders`, by the age a wonder was founded in. */
export const W_FOOD = 1 << 0;
export const W_POP = 1 << 1;
export const W_KNOWLEDGE = 1 << 2;
export const W_FORTS = 1 << 3;
export const W_TRADE = 1 << 4;
export const W_INDUSTRY = 1 << 5;
export const W_SPACE = 1 << 6;
export const W_ALL = 1 << 7;

export function hasWonder(world: World, player: PlayerId, bit: number): boolean {
  return ((world.players[player]?.wonders ?? 0) & bit) !== 0;
}

/** Recount each player's standing wonders. */
export function updateWonders(world: World): void {
  for (const p of world.players) p.wonders = 0;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.kind !== 'wonder' || b.progress < 1 || b.hp <= 0) continue;
    const p = world.players[b.owner];
    if (p) p.wonders |= 1 << Math.max(0, Math.min(7, b.era));
  }
}

/** The kind of building each trader plies between. */
export function portKind(u: Unit): 'city' | 'dock' | null {
  return u.kind === 'caravan' ? 'city' : u.kind === 'merchant' ? 'dock' : null;
}

/** A building a trader of this owner can use as one end of a route. */
export function goodPort(world: World, owner: PlayerId, id: EntityId, kind: 'city' | 'dock'): Building | null {
  const b = world.entities.get(id);
  if (!b || b.type !== 'building' || b.kind !== kind || b.owner !== owner || b.progress < 1 || b.reduced) return null;
  return b;
}

export function routeLength(a: Building, b: Building): number {
  const p = buildingCenter(a);
  const q = buildingCenter(b);
  return Math.sqrt((p.x - q.x) ** 2 + (p.y - q.y) ** 2);
}

/** Which body of water a dock lies on (0 if none). */
export function dockWater(world: World, d: Building): number {
  const { width, height } = world.map;
  for (let y = d.ty - 1; y <= d.ty + d.size; y++)
    for (let x = d.tx - 1; x <= d.tx + d.size; x++) {
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const w = world.waterBody[y * width + x] as number;
      if (w) return w;
    }
  return 0;
}

/** Why two ends cannot make a route, or null if they can. */
export function routeBlocker(world: World, a: Building, b: Building): string | null {
  if (a.id === b.id) return 'A route needs two ends';
  if (routeLength(a, b) < TRADE_MIN_DIST) return `Too close: a trade route must be at least ${TRADE_MIN_DIST} tiles long`;
  if (a.kind === 'dock' && dockWater(world, a) !== dockWater(world, b)) return 'Those docks are not on the same water';
  return null;
}

/** The end nearest (x, y) that can start a route to `to` (or, with no `to`, any end of that kind). */
export function nearestPort(world: World, owner: PlayerId, kind: 'city' | 'dock', x: number, y: number, to: Building | null): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  for (const id of world.ids) {
    const b = goodPort(world, owner, id, kind);
    if (!b || (to && routeBlocker(world, b, to))) continue;
    const c = buildingCenter(b);
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** The longest route from `from`: the far end that pays best, or null. */
export function farthestPort(world: World, from: Building): Building | null {
  let best: Building | null = null;
  let bestD = -1;
  for (const id of world.ids) {
    const b = goodPort(world, from.owner, id, from.kind as 'city' | 'dock');
    if (!b || routeBlocker(world, from, b)) continue;
    const d = routeLength(from, b);
    if (d > bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** What one arrival pays, of each of food, timber and metal. */
export function tradeValue(world: World, owner: PlayerId, d: number, ship: boolean): number {
  const len = Math.min(TRADE_MAX_DIST, d);
  return TRADE_K * len * len * (ship ? TRADE_SHIP_FACTOR : 1) * (hasWonder(world, owner, W_TRADE) ? 1.5 : 1);
}

function idle(world: World, u: Unit): void {
  u.order = { type: 'idle' };
  u.working = false;
  u.vx = 0;
  u.vy = 0;
  u.homeX = u.x;
  u.homeY = u.y;
  resetNav(world, u);
}

/** A trader on its route: make for the far end; on arrival, be paid and turn back. */
export function stepTrade(world: World, u: Unit, aId: EntityId, bId: EntityId, leg: 0 | 1): void {
  const kind = portKind(u);
  const a = kind ? goodPort(world, u.owner, aId, kind) : null;
  const b = kind ? goodPort(world, u.owner, bId, kind) : null;
  if (!a || !b) {
    idle(world, u);
    return;
  }
  const dest = leg === 0 ? b : a;
  const ship = u.kind === 'merchant';
  const reach = ship ? unitRadius(u) + BOARD_REACH : unitRadius(u) + WORK_DISTANCE + 0.3;
  if (distToBuilding(dest, u.x, u.y) <= reach) {
    const each = tradeValue(world, u.owner, routeLength(a, b), ship);
    const p = world.players[u.owner];
    if (p) {
      p.stored.food += each;
      p.stored.timber += each;
      p.stored.metal += each;
    }
    world.events.push({ kind: 'trade', x: u.x, y: u.y, owner: u.owner, amount: Math.round(each * 3) });
    u.order = { type: 'trade', a: aId, b: bId, leg: leg === 0 ? 1 : 0 };
    resetNav(world, u);
    return;
  }
  if (ship) {
    const c = buildingCenter(dest);
    if (!navigate(world, u, c.x, c.y, true)) idle(world, u);
    return;
  }
  // a caravan makes for the near side of the city
  const px = Math.min(dest.tx + dest.size + 0.6, Math.max(dest.tx - 0.6, u.x));
  const py = Math.min(dest.ty + dest.size + 0.6, Math.max(dest.ty - 0.6, u.y));
  if (!navigate(world, u, px, py, true)) idle(world, u);
}
