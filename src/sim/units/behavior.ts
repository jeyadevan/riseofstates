/**
 * Per-unit order logic: decides where each unit wants to go this tick and
 * which entity it is fighting. Sets desired velocity and `target`; the combat
 * system resolves hits afterwards. Runs in ascending id order.
 */
import { stepDeploy } from '../economy/rare';
import { ARRIVE_EPSILON, FISH_REACH, LEASH_FACTOR, UNIT_DEFS, WORK_DISTANCE } from '../config';
import { garrisonCapacity } from '../buildings/cities';
import { distToBuilding, type Building, type Entity, type FormationSlot, type Unit, type World } from '../world';
import { acquireTarget, canFight, canHit, inRange, validTarget } from './combat';
import { stepMissile } from './missiles';
import { marchInFormation, updateAnchors } from './formation';
import { gridOf, navigate, resetNav, unitRadius, unitSpeed } from './movement';
import { lineClear } from './pathfinding';
import { stepEmbark, stepFerry, stepUnload } from './transport';
import { stepTrade } from '../economy/trade';
import { stepExplore, stepSpy } from './agents';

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
export function stepPointMove(world: World, u: Unit, gx: number, gy: number, group: number, groupSize: number, form?: FormationSlot): boolean {
  // in formation, the unit's goal is its own place in the block
  const cx = gx;
  const cy = gy;
  if (form) {
    gx = form.sx;
    gy = form.sy;
  }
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
  if (form) {
    // the last stretch: straight to its place, still at the block's pace
    const { width, height } = world.map;
    if (d <= 6 && (isAirLayer(form) || lineClear(gridOf(world, u), width, height, u.x, u.y, gx, gy, unitRadius(u) * 0.9))) {
      navigate(world, u, gx, gy, false, Math.min(unitSpeed(u), form.pace * 1.2));
      return false;
    }
    if (marchInFormation(world, u, form)) return false;
    // out of the line: make its own way toward the destination
    if (!navigate(world, u, cx, cy, true)) return true;
    return false;
  }
  if (!navigate(world, u, gx, gy, groupSize > 1)) return true; // unreachable: give up
  return false;
}

function isAirLayer(form: FormationSlot): boolean {
  return form.key % 4 === 1;
}

/** Close to attack range of `t` (or hold still if already in range). */
function engage(world: World, u: Unit, t: Entity): void {
  u.target = t.id;
  if (inRange(u, t)) return;
  if (t.type === 'unit') {
    navigate(world, u, t.x, t.y, false);
  } else {
    const px = Math.min(t.tx + t.size + 0.4, Math.max(t.tx - 0.4, u.x));
    const py = Math.min(t.ty + t.size + 0.4, Math.max(t.ty - 0.4, u.y));
    navigate(world, u, px, py, false);
  }
}

/** Staggered so not every unit searches every tick. */
function shouldScan(world: World, u: Unit): boolean {
  return (world.tick + u.id) % 4 === 0;
}

function stepIdle(world: World, u: Unit): void {
  if (!canFight(u)) {
    u.target = 0;
    return;
  }
  const sight = UNIT_DEFS[u.kind].sight;
  let t = u.target ? validTarget(world, u.owner, u.target) : null;
  if (t) {
    // Leash: give up a chase that drags the unit too far from its post.
    const lx = (t.type === 'unit' ? t.x : t.tx + t.size / 2) - u.homeX;
    const ly = (t.type === 'unit' ? t.y : t.ty + t.size / 2) - u.homeY;
    if (lx * lx + ly * ly > (sight * LEASH_FACTOR) ** 2) t = null;
  }
  if (!t && shouldScan(world, u)) {
    const id = acquireTarget(world, u, sight, u.kind === 'siege' || u.kind === 'bomber' || u.kind === 'battleship');
    t = id ? validTarget(world, u.owner, id) : null;
  }
  if (t) {
    engage(world, u, t);
    return;
  }
  const chased = u.target !== 0;
  u.target = 0;
  const hx = u.homeX - u.x;
  const hy = u.homeY - u.y;
  if (chased && hx * hx + hy * hy > 4) {
    // A chase ended away from the post: walk back.
    u.order = { type: 'move', x: u.homeX, y: u.homeY, group: world.nextGroup++, groupSize: 1 };
    resetNav(world, u);
    return;
  }
  // Otherwise the post follows the unit (separation nudges are not chases).
  u.homeX = u.x;
  u.homeY = u.y;
}

export function updateBehaviors(world: World): void {
  updateAnchors(world);
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn) continue;
    u.vx = 0;
    u.vy = 0;
    if (u.kind === 'missile') {
      stepMissile(world, u);
      continue;
    }
    const o = u.order;
    if (o.type !== 'gather' && o.type !== 'construct' && o.type !== 'fish') u.working = false;
    switch (o.type) {
      case 'idle':
        stepIdle(world, u);
        break;
      case 'move':
        u.target = 0;
        if (stepPointMove(world, u, o.x, o.y, o.group, o.groupSize, o.form)) {
          becomeIdle(world, u);
          u.arrivedGroup = o.group;
        }
        break;
      case 'attackMove': {
        let t = u.target ? validTarget(world, u.owner, u.target) : null;
        if (!t && canFight(u) && shouldScan(world, u)) {
          const tid = acquireTarget(world, u, UNIT_DEFS[u.kind].sight, true);
          t = tid ? validTarget(world, u.owner, tid) : null;
        }
        if (t && canFight(u)) {
          engage(world, u, t);
          u.bestDistTick = world.tick; // fighting is not being stuck
        } else {
          u.target = 0;
          if (stepPointMove(world, u, o.x, o.y, o.group, o.groupSize, o.form)) {
            becomeIdle(world, u);
            u.arrivedGroup = o.group;
          }
        }
        break;
      }
      case 'attack': {
        const t = validTarget(world, u.owner, o.target);
        if (!t || !canFight(u) || !canHit(u.kind, t)) {
          u.target = 0;
          becomeIdle(world, u);
        } else engage(world, u, t);
        break;
      }
      case 'gather':
      case 'construct':
        u.target = 0;
        stepWork(world, u, o.site, o.type === 'construct');
        break;
      case 'garrison':
        u.target = 0;
        stepGarrison(world, u, o.city);
        break;
      case 'fish':
        u.target = 0;
        stepFish(world, u, o.shoal);
        break;
      case 'embark':
        u.target = 0;
        stepEmbark(world, u, o.ship, o.x, o.y);
        break;
      case 'unload':
        u.target = 0;
        stepUnload(world, u, o);
        break;
      case 'ferry':
        u.target = 0;
        stepFerry(world, u, o);
        break;
      case 'trade':
        u.target = 0;
        stepTrade(world, u, o.a, o.b, o.leg);
        break;
      case 'explore':
        u.target = 0;
        stepExplore(world, u, o);
        break;
      case 'sabotage':
      case 'bribe':
        u.target = 0;
        stepSpy(world, u, o);
        break;
      case 'deploy':
        u.target = 0;
        stepDeploy(world, u, o.site);
        break;
    }
  }
}

/** Where boats lie round a shoal, so several can fish it without crowding: a ring, picked by id. */
const FISH_BERTHS: readonly [number, number][] = [
  [0.9, 0],
  [0.45, 0.78],
  [-0.45, 0.78],
  [-0.9, 0],
  [-0.45, -0.78],
  [0.45, -0.78],
];

/** Sail to a shoal and fish it: lie to at a berth beside it, nets out. */
function stepFish(world: World, u: Unit, index: number): void {
  const s = world.shoals[index];
  if (!s || u.kind !== 'fishingBoat') {
    u.working = false;
    becomeIdle(world, u);
    return;
  }
  const [ox, oy] = FISH_BERTHS[u.id % FISH_BERTHS.length] as [number, number];
  const { width } = world.map;
  let bx = s.x + ox;
  let by = s.y + oy;
  if (!world.navigable[Math.floor(by) * width + Math.floor(bx)]) {
    bx = s.x;
    by = s.y;
  }
  u.working = (s.x - u.x) ** 2 + (s.y - u.y) ** 2 <= FISH_REACH * FISH_REACH;
  // at the berth: lie still (separation keeps the boats apart)
  if ((bx - u.x) ** 2 + (by - u.y) ** 2 < 0.04) return;
  navigate(world, u, bx, by, false);
}

/** Walk to a site and work it once within reach. */
function stepWork(world: World, u: Unit, siteId: number, construct: boolean): void {
  const b = world.entities.get(siteId);
  // builders stop when it is built, or (repairing) when it is whole again
  if (!b || b.type !== 'building' || b.owner !== u.owner || (construct && b.progress >= 1 && b.hp >= b.maxHp)) {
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
  // Aim for the point on the footprint's edge nearest the unit…
  let px = Math.min(b.tx + b.size + 0.6, Math.max(b.tx - 0.6, u.x));
  let py = Math.min(b.ty + b.size + 0.6, Math.max(b.ty - 0.6, u.y));
  // …unless that side is forest or water: then the nearest open tile beside it
  // (left to itself, the walk would stop at whatever open ground is nearest the
  // blocked point, which may be out of reach of the work)
  const { width, height } = world.map;
  const tx = Math.floor(px);
  const ty = Math.floor(py);
  if (tx >= 0 && ty >= 0 && tx < width && ty < height && !world.passable[ty * width + tx]) {
    const side = openSide(world, b, u.x, u.y);
    if (side) {
      px = side.x;
      py = side.y;
    }
  }
  navigate(world, u, px, py, false);
}

/** The centre of the open tile touching a building's footprint nearest (x, y), or null if it is walled in. */
function openSide(world: World, b: Building, x: number, y: number): { x: number; y: number } | null {
  const { width, height } = world.map;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let ty = b.ty - 1; ty <= b.ty + b.size; ty++)
    for (let tx = b.tx - 1; tx <= b.tx + b.size; tx++) {
      if (tx >= b.tx && tx < b.tx + b.size && ty >= b.ty && ty < b.ty + b.size) continue;
      if (tx < 0 || ty < 0 || tx >= width || ty >= height || !world.passable[ty * width + tx]) continue;
      const d = (tx + 0.5 - x) ** 2 + (ty + 0.5 - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x: tx + 0.5, y: ty + 0.5 };
      }
    }
  return best;
}

/** Walk to an own city and go inside (garrison capacity checked on entry). */
function stepGarrison(world: World, u: Unit, cityId: number): void {
  const c = world.entities.get(cityId);
  if (!c || c.type !== 'building' || c.kind !== 'city' || c.owner !== u.owner || c.reduced) {
    becomeIdle(world, u);
    return;
  }
  if (distToBuilding(c, u.x, u.y) - unitRadius(u) <= WORK_DISTANCE) {
    let inside = 0;
    for (const id of world.ids) {
      const g = world.entities.get(id);
      if (g && g.type === 'unit' && g.garrisonedIn === c.id) inside++;
    }
    if (inside >= garrisonCapacity(c)) {
      world.events.push({ kind: 'notice', player: u.owner, text: 'The city garrison is full' });
      becomeIdle(world, u);
      return;
    }
    u.garrisonedIn = c.id;
    u.order = { type: 'idle' };
    u.target = 0;
    u.vx = 0;
    u.vy = 0;
    resetNav(world, u);
    return;
  }
  const px = Math.min(c.tx + c.size + 0.6, Math.max(c.tx - 0.6, u.x));
  const py = Math.min(c.ty + c.size + 0.6, Math.max(c.ty - 0.6, u.y));
  navigate(world, u, px, py, false);
}
