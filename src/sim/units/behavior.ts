/**
 * Per-unit order logic: decides where each unit wants to go this tick and
 * sets its desired velocity. Runs in ascending id order.
 */
import { ARRIVE_EPSILON, WORK_DISTANCE } from '../config';
import { distToBuilding, type Unit, type World } from '../world';
import { navigate, resetNav, unitRadius } from './movement';

export function groupArriveRadius(groupSize: number): number {
  return 0.5 + 0.6 * Math.sqrt(groupSize);
}

export function becomeIdle(world: World, u: Unit): void {
  u.order = { type: 'idle' };
  u.vx = 0;
  u.vy = 0;
  u.homeX = u.x;
  u.homeY = u.y;
  resetNav(world, u);
}

/**
 * Point-move with group arrival. Returns true when the unit has arrived.
 * Arrival contagion: inside the group radius, touching a group-mate that has
 * already arrived counts as arriving — so a crowd settles around the point
 * instead of fighting over it.
 */
export function stepPointMove(world: World, u: Unit, gx: number, gy: number, group: number, groupSize: number): boolean {
  const dx = gx - u.x;
  const dy = gy - u.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d <= ARRIVE_EPSILON) return true;
  const groupR = groupArriveRadius(groupSize);
  if (groupSize > 1 && d <= groupR) {
    const near = world.cache.scratch2;
    const ri = unitRadius(u);
    world.cache.spatial.queryRadius(u.x, u.y, ri + 0.7, near);
    for (const oid of near) {
      if (oid === u.id) continue;
      const o = world.entities.get(oid);
      if (!o || o.type !== 'unit' || o.order.type !== 'idle' || o.arrivedGroup !== group) continue;
      const ox = o.x - u.x;
      const oy = o.y - u.y;
      const lim = ri + unitRadius(o) + 0.2;
      if (ox * ox + oy * oy <= lim * lim) return true;
    }
  }
  // Stuck detection: no progress for 2 s.
  if (d < u.bestDist - 0.05) {
    u.bestDist = d;
    u.bestDistTick = world.tick;
  } else if (world.tick - u.bestDistTick > 40) {
    if (d <= groupR * 1.5 || world.tick - u.bestDistTick > 400) return true;
    u.navGoal = -1;
    u.repathTick = 0;
    u.bestDist = d;
    u.bestDistTick = world.tick;
  }
  if (!navigate(world, u, gx, gy, groupSize > 1)) return true; // unreachable: give up
  return false;
}

export function updateBehaviors(world: World): void {
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn) continue;
    u.vx = 0;
    u.vy = 0;
    const o = u.order;
    if (o.type !== 'gather' && o.type !== 'construct') u.working = false;
    switch (o.type) {
      case 'idle':
        break;
      case 'move':
      case 'attackMove':
        if (stepPointMove(world, u, o.x, o.y, o.group, o.groupSize)) {
          becomeIdle(world, u);
          u.arrivedGroup = o.group;
        }
        break;
      case 'gather':
      case 'construct':
        stepWork(world, u, o.site, o.type === 'construct');
        break;
      default:
        break;
    }
  }
}

/** Walk to a site and work it once within reach. */
function stepWork(world: World, u: Unit, siteId: number, construct: boolean): void {
  const b = world.entities.get(siteId);
  if (!b || b.type !== 'building' || b.owner !== u.owner || (construct && b.progress >= 1)) {
    u.working = false;
    becomeIdle(world, u);
    return;
  }
  const d = distToBuilding(b, u.x, u.y) - unitRadius(u);
  if (d <= WORK_DISTANCE) {
    u.working = true;
    return;
  }
  u.working = false;
  // Aim for the point on the footprint's edge nearest the unit.
  const px = Math.min(b.tx + b.size + 0.6, Math.max(b.tx - 0.6, u.x));
  const py = Math.min(b.ty + b.size + 0.6, Math.max(b.ty - 0.6, u.y));
  navigate(world, u, px, py, false);
}
