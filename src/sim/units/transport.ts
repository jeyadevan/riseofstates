/**
 * Transports: ships that carry troops over the sea. A land unit ordered to
 * embark walks to a meeting point on the shore, and boards once the ship lies
 * close enough; the ship sails to meet it. Troops aboard are held like a
 * garrison (`garrisonedIn` is the ship's id): off the map, out of reach,
 * carried along with the ship, and lost with it if it sinks. Ordered to
 * unload, the ship sails to the shore nearest the destination, puts its
 * troops ashore and sends them on to the destination in formation.
 *
 * Deterministic: tile scans in fixed order, units in ascending id order.
 */
import { BOARD_REACH, DT, TRANSPORT_CAPACITY } from '../config';
import type { PlayerId } from '../types';
import { landRegionAt, nearestPassableTile, type Unit, type UnitOrder, type World } from '../world';
import { assignFormation } from './formation';
import { layerOf } from './kinds';
import { navigate, resetNav, unitRadius } from './movement';

export interface Landing {
  /** The land tile's centre. */
  x: number;
  y: number;
  /** The water tile beside it, where the ship lies. */
  wx: number;
  wy: number;
}

/** The land units aboard a transport, in id order. */
export function cargoOf(world: World, ship: Unit): Unit[] {
  const out: Unit[] = [];
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.garrisonedIn === ship.id) out.push(u);
  }
  return out;
}

export function cargoCount(world: World, ship: Unit): number {
  let n = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.garrisonedIn === ship.id) n++;
  }
  return n;
}

/** Units on their way to board this ship. */
function boarding(world: World, ship: Unit): number {
  let n = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.order.type === 'embark' && u.order.ship === ship.id) n++;
  }
  return n;
}

export function waterBodyAt(world: World, x: number, y: number): number {
  const { width, height } = world.map;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return 0;
  return world.waterBody[ty * width + tx] as number;
}

const NEIGHBOURS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * The open shore nearest (x, y) on the given water: a land tile troops can
 * stand on with a tile of that water beside it (on the given stretch of land,
 * if `region` is set). Null if none lies within `maxR` tiles.
 */
export function coastNear(world: World, x: number, y: number, body: number, maxR: number, region = 0): Landing | null {
  const { width, height } = world.map;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let best: Landing | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= maxR; r++) {
    // a closer tile cannot lie in a further ring
    if (best && (r - 1) * (r - 1) > bestD) break;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 0 || ty < 0 || tx >= width || ty >= height || !world.passable[ty * width + tx]) continue;
        if (region && world.landRegion[ty * width + tx] !== region) continue;
        const lx = tx + 0.5;
        const ly = ty + 0.5;
        const d = (lx - x) * (lx - x) + (ly - y) * (ly - y);
        if (d >= bestD) continue;
        for (const [nx, ny] of NEIGHBOURS) {
          const wx = tx + nx;
          const wy = ty + ny;
          if (wx < 0 || wy < 0 || wx >= width || wy >= height) continue;
          const j = wy * width + wx;
          if (!world.navigable[j] || world.waterBody[j] !== body) continue;
          best = { x: lx, y: ly, wx: wx + 0.5, wy: wy + 0.5 };
          bestD = d;
          break;
        }
      }
  }
  return best;
}

/**
 * Where troops at (x, y) should meet a ship: the shore beside the ship if it
 * already lies close to them, otherwise the shore nearest the troops.
 */
export function meetingPoint(world: World, ship: Unit, x: number, y: number): Landing | null {
  const body = waterBodyAt(world, ship.x, ship.y);
  if (!body) return null;
  const bySide = coastNear(world, ship.x, ship.y, body, 3);
  if (bySide && (bySide.x - x) ** 2 + (bySide.y - y) ** 2 <= 64) return bySide;
  return coastNear(world, x, y, body, 40);
}

function closeEnough(u: Unit, ship: Unit): boolean {
  const lim = unitRadius(u) + unitRadius(ship) + BOARD_REACH;
  return (u.x - ship.x) ** 2 + (u.y - ship.y) ** 2 <= lim * lim;
}

function stopDead(world: World, u: Unit): void {
  u.vx = 0;
  u.vy = 0;
  u.mvx = 0;
  u.mvy = 0;
  u.target = 0;
  u.working = false;
  resetNav(world, u);
}

function toIdle(world: World, u: Unit): void {
  u.order = { type: 'idle' };
  delete u.after;
  u.vx = 0;
  u.vy = 0;
  u.homeX = u.x;
  u.homeY = u.y;
  resetNav(world, u);
}

/** A land unit making for its ship: board it once alongside. */
export function stepEmbark(world: World, u: Unit, shipId: number, mx: number, my: number): void {
  const ship = world.entities.get(shipId);
  if (!ship || ship.type !== 'unit' || ship.kind !== 'transport' || ship.owner !== u.owner || ship.hp <= 0) {
    toIdle(world, u);
    return;
  }
  if (closeEnough(u, ship)) {
    if (cargoCount(world, ship) >= TRANSPORT_CAPACITY) {
      world.events.push({ kind: 'notice', player: u.owner, text: 'The transport is full' });
      toIdle(world, u);
      return;
    }
    u.garrisonedIn = ship.id;
    u.order = { type: 'idle' };
    u.x = ship.x;
    u.y = ship.y;
    stopDead(world, u);
    return;
  }
  // wait on the shore for the ship
  if ((mx - u.x) ** 2 + (my - u.y) ** 2 < 0.09) return;
  if (!navigate(world, u, mx, my, false)) toIdle(world, u);
}

/** Where each landed unit is set down: two to a tile, on the open ground nearest the landing. */
function landingSpots(world: World, x: number, y: number, n: number): [number, number][] {
  const { width, height } = world.map;
  const tiles: { i: number; d: number }[] = [];
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const need = Math.ceil(n / 2);
  for (let r = 0; r <= 5 && tiles.length < need; r++) {
    const ring: { i: number; d: number }[] = [];
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 0 || ty < 0 || tx >= width || ty >= height || !world.passable[ty * width + tx]) continue;
        ring.push({ i: ty * width + tx, d: dx * dx + dy * dy });
      }
    ring.sort((a, b) => a.d - b.d || a.i - b.i);
    tiles.push(...ring);
  }
  if (tiles.length === 0) tiles.push({ i: cy * width + cx, d: 0 });
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const t = tiles[Math.floor(k / 2) % tiles.length] as { i: number; d: number };
    const side = k % 2 === 0 ? -0.22 : 0.22;
    out.push([(t.i % width) + 0.5 + side, Math.floor(t.i / width) + 0.5 - side * 0.5]);
  }
  return out;
}

/** Put a transport's troops ashore at (x, y) and send them on to (tx, ty). */
export function disembark(world: World, ship: Unit, x: number, y: number, tx: number, ty: number): number {
  const cargo = cargoOf(world, ship);
  if (cargo.length === 0) return 0;
  const spots = landingSpots(world, x, y, cargo.length);
  const onward = (tx - x) ** 2 + (ty - y) ** 2 > 4;
  const group = world.nextGroup++;
  cargo.forEach((u, k) => {
    const [sx, sy] = spots[k] as [number, number];
    u.garrisonedIn = 0;
    u.x = sx;
    u.y = sy;
    u.px = sx;
    u.py = sy;
    u.homeX = sx;
    u.homeY = sy;
    stopDead(world, u);
    u.order = u.after ?? (onward ? { type: 'attackMove', x: tx, y: ty, group, groupSize: cargo.length } : { type: 'idle' });
    delete u.after;
    u.bestDist = Infinity;
    u.bestDistTick = world.tick;
  });
  const marching = cargo.filter((u) => u.order.type === 'attackMove' && u.order.group === group);
  if (marching.length) assignFormation(world, marching, tx, ty, group);
  world.events.push({ kind: 'notice', player: ship.owner, text: `${cargo.length} ${cargo.length === 1 ? 'unit' : 'units'} landed` });
  return cargo.length;
}

/** A transport under orders to land its troops: sail to the landing, then put them ashore. */
export function stepUnload(world: World, ship: Unit, o: { x: number; y: number; wx: number; wy: number; tx: number; ty: number }): void {
  if (cargoCount(world, ship) === 0) {
    toIdle(world, ship);
    return;
  }
  const lim = unitRadius(ship) + BOARD_REACH;
  const atLanding = (o.x - ship.x) ** 2 + (o.y - ship.y) ** 2 <= lim * lim;
  if (atLanding || (o.wx - ship.x) ** 2 + (o.wy - ship.y) ** 2 < 0.16) {
    disembark(world, ship, o.x, o.y, o.tx, o.ty);
    toIdle(world, ship);
    return;
  }
  if (!navigate(world, ship, o.wx, o.wy, false)) {
    world.events.push({ kind: 'notice', player: ship.owner, text: 'The transport cannot reach that shore' });
    toIdle(world, ship);
  }
}

/** Troops aboard ride with their ship (so they come ashore where it lies). */
export function carryCargo(world: World): void {
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || !u.garrisonedIn) continue;
    const ship = world.entities.get(u.garrisonedIn);
    if (!ship || ship.type !== 'unit') continue;
    u.x = ship.x;
    u.y = ship.y;
    u.px = ship.px;
    u.py = ship.py;
  }
}

/** Free places aboard, less those already on their way to board. */
export function roomAboard(world: World, ship: Unit): number {
  return TRANSPORT_CAPACITY - cargoCount(world, ship) - boarding(world, ship);
}

/**
 * The stretch of land a destination lies on: its own tile's, or (if that is
 * forest, rock or a building) the nearest open ground's. 0 for open water.
 */
export function regionOfPlace(world: World, x: number, y: number): number {
  const here = landRegionAt(world, x, y);
  if (here) return here;
  const { width } = world.map;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx >= 0 && ty >= 0 && tx < width && ty < world.map.height && world.navigable[ty * width + tx]) return 0;
  const t = nearestPassableTile(world, tx, ty, 8);
  return t < 0 ? 0 : (world.landRegion[t] as number);
}

/** How far from a crossing's two ends a shore may be sought, in tiles. */
const FERRY_REACH = 60;

/**
 * Troops ordered to land they cannot walk to (an island, a far shore) are
 * ferried: the player's nearest free transports on water that touches both
 * stretches of land put in to the shore by the troops, take them aboard,
 * carry them over and land them, and they march on to the destination.
 * Returns the ids of the troops given to ships; the rest are left to the
 * caller (they walk as far as they can, and the player is told what is
 * missing).
 */
export function planFerries(world: World, owner: PlayerId, units: readonly Unit[], x: number, y: number, after?: UnitOrder): Set<number> {
  const out = new Set<number>();
  const dest = regionOfPlace(world, x, y);
  if (!dest) return out;
  // the troops cut off from the destination, by the stretch of land they stand on
  const bySource = new Map<number, Unit[]>();
  for (const u of units) {
    if (layerOf(u.kind) !== 0 || u.kind === 'missile' || u.garrisonedIn) continue;
    const r = landRegionAt(world, u.x, u.y);
    if (!r || r === dest) continue;
    const list = bySource.get(r);
    if (list) list.push(u);
    else bySource.set(r, [u]);
  }
  if (bySource.size === 0) return out;
  let stranded = 0;
  for (const source of [...bySource.keys()].sort((a, b) => a - b)) {
    const troops = bySource.get(source) as Unit[];
    let cx = 0;
    let cy = 0;
    for (const u of troops) {
      cx += u.x;
      cy += u.y;
    }
    cx /= troops.length;
    cy /= troops.length;
    // free transports, with where each would take the troops aboard
    const ships: { ship: Unit; meet: Landing; room: number; d: number }[] = [];
    const crossings = new Map<number, Landing | null>();
    for (const id of world.ids) {
      const s = world.entities.get(id);
      if (!s || s.type !== 'unit' || s.kind !== 'transport' || s.owner !== owner || s.hp <= 0) continue;
      if (s.order.type !== 'idle' && s.order.type !== 'move') continue;
      const room = roomAboard(world, s);
      if (room <= 0) continue;
      const body = waterBodyAt(world, s.x, s.y);
      if (!body) continue;
      if (!crossings.has(body)) {
        const far = coastNear(world, x, y, body, FERRY_REACH, dest);
        crossings.set(body, far ? coastNear(world, cx, cy, body, FERRY_REACH, source) : null);
      }
      const meet = crossings.get(body);
      if (!meet) continue;
      ships.push({ ship: s, meet, room, d: (s.x - meet.wx) ** 2 + (s.y - meet.wy) ** 2 });
    }
    ships.sort((a, b) => a.d - b.d || a.ship.id - b.ship.id);
    const first = ships[0];
    if (!first) {
      stranded += troops.length;
      continue;
    }
    // nearest the shore board first, filling one ship before the next
    const m = first.meet;
    const queue = troops.slice().sort((a, b) => (a.x - m.x) ** 2 + (a.y - m.y) ** 2 - ((b.x - m.x) ** 2 + (b.y - m.y) ** 2) || a.id - b.id);
    let k = 0;
    for (const { ship, meet, room } of ships) {
      if (k >= queue.length) break;
      const load = queue.slice(k, k + room);
      k += load.length;
      for (const u of load) {
        u.order = { type: 'embark', ship: ship.id, x: meet.x, y: meet.y };
        if (after) u.after = { ...after };
        else delete u.after;
        u.target = 0;
        u.working = false;
        resetNav(world, u);
        out.add(u.id);
      }
      ship.target = 0;
      ship.order = { type: 'ferry', wx: meet.wx, wy: meet.wy, tx: x, ty: y, waited: 0 };
      resetNav(world, ship);
    }
    stranded += queue.length - k;
  }
  if (stranded > 0)
    world.events.push({
      kind: 'notice',
      player: owner,
      text: out.size > 0 ? `Not enough transports: ${stranded} must wait for another` : 'Those troops need a transport to cross the water: train one at a dock',
    });
  return out;
}

/** How long a transport with troops aboard waits off the shore for the rest, in ticks. */
const FERRY_WAIT = 15 / DT;
/** How long it waits there for troops that never come (none aboard), in ticks. */
const FERRY_GIVE_UP = 60 / DT;

/**
 * A transport fetching troops: hold off their shore until all are aboard (or
 * it has waited long enough for stragglers), then carry them over. Waiting
 * on the shore with nobody coming aboard, it gives up after a while.
 */
export function stepFerry(world: World, ship: Unit, o: { wx: number; wy: number; tx: number; ty: number; waited: number }): void {
  if (boarding(world, ship) > 0) {
    let there = false;
    if ((o.wx - ship.x) ** 2 + (o.wy - ship.y) ** 2 > 0.16) {
      if (!navigate(world, ship, o.wx, o.wy, false)) {
        world.events.push({ kind: 'notice', player: ship.owner, text: 'The transport cannot reach those troops' });
        toIdle(world, ship);
      }
    } else {
      ship.vx = 0;
      ship.vy = 0;
      there = true;
    }
    // `waited` counts up with troops aboard; down (below 0) while it waits on the shore with nobody aboard
    if (cargoCount(world, ship) > 0) o.waited = Math.max(0, o.waited) + 1;
    else if (there) o.waited--;
    if (o.waited < FERRY_WAIT && o.waited > -FERRY_GIVE_UP) return;
    // sail with those aboard; the stragglers stay where they are
    let left = 0;
    for (const id of world.ids) {
      const u = world.entities.get(id);
      if (u && u.type === 'unit' && u.order.type === 'embark' && u.order.ship === ship.id) {
        toIdle(world, u);
        left++;
      }
    }
    world.events.push({ kind: 'notice', player: ship.owner, text: `The transport sailed without ${left} ${left === 1 ? 'straggler' : 'stragglers'}` });
  }
  if (cargoCount(world, ship) === 0) {
    toIdle(world, ship);
    return;
  }
  const body = waterBodyAt(world, ship.x, ship.y);
  const land = body ? coastNear(world, o.tx, o.ty, body, FERRY_REACH, regionOfPlace(world, o.tx, o.ty)) : null;
  if (!land) {
    world.events.push({ kind: 'notice', player: ship.owner, text: 'The transport cannot reach that shore' });
    toIdle(world, ship);
    return;
  }
  ship.order = { type: 'unload', x: land.x, y: land.y, wx: land.wx, wy: land.wy, tx: o.tx, ty: o.ty };
  resetNav(world, ship);
}
