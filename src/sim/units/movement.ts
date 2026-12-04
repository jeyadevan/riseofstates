/**
 * Navigation and steering.
 *  - `navigate` turns a destination into a desired velocity, using a direct
 *    line when clear, a shared flow field for group moves, or A* otherwise.
 *  - `integrateMovement` applies desired velocity plus local separation, with
 *    terrain sliding, for every unit in ascending id order.
 */
import { DT, FLOW_FIELD_CACHE, REPATH_TICKS, SEPARATION_MAX, SEPARATION_STRENGTH, UNIT_DEFS } from '../config';
import { type Unit, type World, nearestPassableTile } from '../world';
import { buildFlowField, flowNext, lineClear, smoothPath, type FlowField } from './pathfinding';

export function unitRadius(u: Unit): number {
  return UNIT_DEFS[u.kind].radius;
}

export function unitSpeed(u: Unit): number {
  return UNIT_DEFS[u.kind].speed;
}

export function tileOf(world: World, x: number, y: number): number {
  const { width, height } = world.map;
  const tx = Math.min(width - 1, Math.max(0, Math.floor(x)));
  const ty = Math.min(height - 1, Math.max(0, Math.floor(y)));
  return ty * width + tx;
}

export function getFlowField(world: World, goal: number): FlowField {
  const cache = world.cache.flowFields;
  const hit = cache.get(goal);
  if (hit && hit.passVersion === world.passVersion) return hit;
  const { width, height } = world.map;
  const field = buildFlowField(world.passable, width, height, goal, world.passVersion);
  cache.delete(goal);
  cache.set(goal, field);
  if (cache.size > FLOW_FIELD_CACHE) {
    // Evict the oldest. A cache miss only costs time: a rebuilt field is identical.
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  return field;
}

/** Clear any navigation state, e.g. when an order changes. */
export function resetNav(world: World, u: Unit): void {
  u.path.length = 0;
  u.navGoal = -1;
  u.navMode = 0;
  u.repathTick = 0;
  u.bestDist = Infinity;
  u.bestDistTick = world.tick;
}

function setVel(u: Unit, tx: number, ty: number, speed: number): void {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-6) {
    u.vx = 0;
    u.vy = 0;
    return;
  }
  // Ease in over the last few hundredths of a tile so units don't overshoot.
  const s = Math.min(speed, d / DT);
  u.vx = (dx / d) * s;
  u.vy = (dy / d) * s;
}

/**
 * Sets `u.vx/vy` to move toward (dx, dy). `flow` selects a shared flow field
 * (group moves); otherwise A* is used. Returns false if no route exists.
 */
export function navigate(world: World, u: Unit, dx: number, dy: number, flow: boolean): boolean {
  const { width, height } = world.map;
  const speed = unitSpeed(u);
  const r = unitRadius(u) * 0.9;
  const ddx = dx - u.x;
  const ddy = dy - u.y;
  const dist = Math.sqrt(ddx * ddx + ddy * ddy);
  if (dist < 0.02) {
    u.vx = 0;
    u.vy = 0;
    return true;
  }
  if (dist <= 6 && lineClear(world.passable, width, height, u.x, u.y, dx, dy, r)) {
    setVel(u, dx, dy, speed);
    return true;
  }
  let goal = tileOf(world, dx, dy);
  if (!world.passable[goal]) {
    const alt = nearestPassableTile(world, goal % width, Math.floor(goal / width), 6);
    if (alt < 0) return false;
    goal = alt;
  }
  const here = tileOf(world, u.x, u.y);

  if (flow) {
    u.navMode = 2;
    u.navGoal = goal;
    const field = getFlowField(world, goal);
    if (!((field.dist[here] as number) < Infinity)) return false;
    // Walk the descent chain a few steps and aim at the furthest visible tile.
    let aimX = dx;
    let aimY = dy;
    let t = here;
    let firstX = NaN;
    let firstY = NaN;
    for (let k = 0; k < 6; k++) {
      const nxt = flowNext(field, world.passable, width, height, t);
      if (nxt < 0) break;
      const cx = (nxt % width) + 0.5;
      const cy = Math.floor(nxt / width) + 0.5;
      if (k === 0) {
        firstX = cx;
        firstY = cy;
      }
      if (k > 0 && !lineClear(world.passable, width, height, u.x, u.y, cx, cy, r)) break;
      aimX = cx;
      aimY = cy;
      t = nxt;
    }
    if (t === here && !Number.isNaN(firstX)) {
      aimX = firstX;
      aimY = firstY;
    }
    setVel(u, aimX, aimY, speed);
    return true;
  }

  // A*: recompute when the goal tile moved meaningfully, or the path ran out.
  const gx = goal % width;
  const gy = Math.floor(goal / width);
  const oldGoal = u.navGoal;
  const goalShift =
    oldGoal < 0 ? Infinity : Math.max(Math.abs((oldGoal % width) - gx), Math.abs(Math.floor(oldGoal / width) - gy));
  const needPath = u.navMode !== 1 || oldGoal < 0 || (u.path.length === 0 && goalShift > 0) || goalShift > 2;
  if (needPath && world.tick >= u.repathTick) {
    world.cache.pathFinder.find(world.passable, here, goal, u.path);
    smoothPath(world.passable, width, height, u.x, u.y, u.path, r);
    u.navGoal = goal;
    u.navMode = 1;
    // stagger repaths across units deterministically
    u.repathTick = world.tick + REPATH_TICKS / 3 + (u.id % 7);
  }
  // Follow waypoints.
  while (u.path.length > 0) {
    const wp = u.path[0] as number;
    const wx = (wp % width) + 0.5;
    const wy = Math.floor(wp / width) + 0.5;
    const ex = wx - u.x;
    const ey = wy - u.y;
    if (ex * ex + ey * ey < 0.16 && u.path.length > 1) {
      u.path.shift();
      continue;
    }
    if (u.path.length > 1) {
      const nx = u.path[1] as number;
      if (lineClear(world.passable, width, height, u.x, u.y, (nx % width) + 0.5, Math.floor(nx / width) + 0.5, r)) {
        u.path.shift();
        continue;
      }
    }
    if (u.path.length === 1 && ex * ex + ey * ey < 0.16) {
      u.path.length = 0;
      break;
    }
    setVel(u, wx, wy, speed);
    return true;
  }
  setVel(u, dx, dy, speed);
  return true;
}

const SEP_DIRS: readonly [number, number][] = [
  [1, 0],
  [0.7071, 0.7071],
  [0, 1],
  [-0.7071, 0.7071],
  [-1, 0],
  [-0.7071, -0.7071],
  [0, -1],
  [0.7071, -0.7071],
];

/** Move every on-map unit by its desired velocity plus separation, with terrain sliding. */
export function integrateMovement(world: World): void {
  const grid = world.cache.spatial;
  const near = world.cache.scratch;
  const { width, height } = world.map;
  const passable = world.passable;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn) continue;
    const ri = unitRadius(u);
    let sx = 0;
    let sy = 0;
    grid.queryRadius(u.x, u.y, ri + 0.6, near);
    for (const oid of near) {
      if (oid === id) continue;
      const o = world.entities.get(oid);
      if (!o || o.type !== 'unit' || o.garrisonedIn) continue;
      const minD = ri + unitRadius(o);
      const dx = u.x - o.x;
      const dy = u.y - o.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) continue;
      const d = Math.sqrt(d2);
      const overlap = minD - d;
      if (d > 1e-6) {
        sx += (dx / d) * overlap;
        sy += (dy / d) * overlap;
      } else {
        // Exactly coincident: separate along a direction derived from the ids.
        const dir = SEP_DIRS[(id * 3 + oid) % 8] ?? [1, 0];
        sx += dir[0] * overlap * (id < oid ? -1 : 1);
        sy += dir[1] * overlap * (id < oid ? -1 : 1);
      }
    }
    let svx = sx * SEPARATION_STRENGTH;
    let svy = sy * SEPARATION_STRENGTH;
    const sm = Math.sqrt(svx * svx + svy * svy);
    if (sm > SEPARATION_MAX) {
      svx = (svx / sm) * SEPARATION_MAX;
      svy = (svy / sm) * SEPARATION_MAX;
    }
    const vx = u.vx + svx;
    const vy = u.vy + svy;
    if (vx === 0 && vy === 0) continue;
    const nx = u.x + vx * DT;
    const ny = u.y + vy * DT;
    if (walkable(passable, width, height, nx, ny) || !walkable(passable, width, height, u.x, u.y)) {
      u.x = nx;
      u.y = ny;
    } else if (walkable(passable, width, height, nx, u.y)) {
      u.x = nx;
    } else if (walkable(passable, width, height, u.x, ny)) {
      u.y = ny;
    }
  }
}

function walkable(passable: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  if (x < 0.05 || y < 0.05 || x > w - 0.05 || y > h - 0.05) return false;
  return passable[Math.floor(y) * w + Math.floor(x)] === 1;
}
