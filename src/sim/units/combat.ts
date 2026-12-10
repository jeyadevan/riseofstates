/**
 * Combat (spec §3.5).
 *  - Counter matrix: ×1.5 against what you beat, ×0.67 against what beats you.
 *  - Siege: ×4 against buildings and cities, ×0.3 against units.
 *  - Anti-focus-fire: damage × 1 / (1 + 0.25 (n − 1)), n = friendly units
 *    currently attacking the same unit. Armies spread out instead of balling.
 *  - Air: only fighters, ranged infantry, warships and defensive buildings
 *    can hit aircraft. Fighters hunt aircraft; gunships hover over troops,
 *    hardest on siege and armour; bombers hit the ground, buildings hardest.
 *    Missiles in flight cannot be hit at all.
 *  - Sea: ships can be hit only by what can reach them — ranged troops, guns,
 *    defensive buildings, aircraft and other ships. Warships hunt submarines,
 *    submarines sink big ships, battleships shell the shore. Only warships and
 *    submarines can find a submarine, and a submarine hits only ships.
 */
import { campLostText } from '../economy/rare';
import { siegeFactor } from '../economy/goods';
import {
  BOMBER_VS_BUILDING,
  BOMBER_VS_UNIT,
  HELI_VS_GROUND,
  HELI_VS_SIEGE,
  FIGHTER_VS_AIR,
  FIGHTER_VS_GROUND,
  AA_VS_AIR,
  GROUND_VS_AIR,
  COUNTER_BONUS,
  COUNTER_PENALTY,
  DT,
  FOCUS_FIRE_STEP,
  NON_SIEGE_VS_BUILDING,
  SIEGE_VS_BUILDING,
  SIEGE_VS_UNIT,
  UNIT_DEFS,
  BUILDING_DEFS,
  BATTLESHIP_VS_BUILDING,
  SHORE_VS_SHIP,
  SUB_VS_BATTLESHIP,
  SUB_VS_WARSHIP,
  WARSHIP_VS_SUB,
} from '../config';
import type { EntityId, MilitaryRole, UnitKind } from '../types';
import { distToBuilding, hostile, removeEntity, type Building, type Entity, type Unit, type World } from '../world';
import { isAir, isNaval, roleOf, tierScale, unitDamage } from './kinds';
import { unitRadius } from './movement';
import { disabled, leadership, noticed, visibleTo } from './agents';
import { hasWonder, W_FORTS } from '../economy/trade';

/**
 * Who beats whom. From the spec table: heavy > cavalry, ranged > heavy,
 * cavalry > ranged and siege; light is beaten by every other combat role;
 * siege is beaten by everything else — so even light infantry beats siege.
 */
const BEATS: Record<MilitaryRole, readonly MilitaryRole[]> = {
  light: ['siege'],
  heavy: ['cavalry', 'light', 'siege'],
  ranged: ['heavy', 'light', 'siege'],
  cavalry: ['ranged', 'siege', 'light'],
  siege: [],
};

export function beats(a: MilitaryRole, b: MilitaryRole): boolean {
  return BEATS[a].includes(b);
}

export function counterMultiplier(attacker: MilitaryRole | null, target: MilitaryRole | null): number {
  if (!attacker || !target) return 1;
  if (beats(attacker, target)) return COUNTER_BONUS;
  if (beats(target, attacker)) return COUNTER_PENALTY;
  return 1;
}

export function antiFocusMultiplier(n: number): number {
  return 1 / (1 + FOCUS_FIRE_STEP * (Math.max(1, n) - 1));
}

/**
 * Can a unit of this kind (or a defensive building, 'building') hit this target
 * at all? Aircraft are out of reach of most ground troops; missiles of everyone.
 */
export function canHit(attacker: UnitKind | 'building', target: Entity): boolean {
  if (attacker === 'missile') return false;
  // anti-aircraft: aircraft only, never a missile
  if (attacker === 'antiAir') return target.type === 'unit' && isAir(target.kind) && target.kind !== 'missile';
  if (target.type === 'building') return attacker !== 'building' && attacker !== 'submarine';
  if (target.kind === 'missile') return false;
  if (target.kind === 'submarine') return attacker === 'warship' || attacker === 'submarine';
  if (attacker === 'submarine') return isNaval(target.kind);
  if (attacker === 'bomber' || attacker === 'helicopter') return !isAir(target.kind);
  if (isAir(target.kind)) return attacker === 'fighter' || attacker === 'ranged' || attacker === 'building' || attacker === 'warship';
  if (isNaval(target.kind)) {
    // a ship lies off the shore: swords and horses cannot reach it
    return attacker === 'building' || attacker === 'ranged' || attacker === 'siege' || attacker === 'fighter' || isNaval(attacker);
  }
  return true;
}

/** Multiplier for an attacker kind hitting a target, before anti-focus. */
export function damageMultiplier(attacker: UnitKind, target: Entity): number {
  if (isNaval(attacker)) {
    if (target.type === 'building') return attacker === 'battleship' ? BATTLESHIP_VS_BUILDING : NON_SIEGE_VS_BUILDING;
    if (isAir(target.kind)) return GROUND_VS_AIR;
    if (attacker === 'warship' && target.kind === 'submarine') return WARSHIP_VS_SUB;
    if (attacker === 'submarine') return target.kind === 'battleship' ? SUB_VS_BATTLESHIP : target.kind === 'warship' ? SUB_VS_WARSHIP : 1;
    return 1;
  }
  if (attacker === 'antiAir') return AA_VS_AIR;
  if (attacker === 'helicopter') {
    if (target.type === 'building') return NON_SIEGE_VS_BUILDING;
    return roleOf(target.kind) === 'siege' ? HELI_VS_SIEGE : HELI_VS_GROUND;
  }
  if (target.type === 'unit' && isNaval(target.kind) && attacker !== 'fighter' && attacker !== 'bomber') return SHORE_VS_SHIP;
  if (attacker === 'fighter') return target.type === 'building' ? NON_SIEGE_VS_BUILDING : isAir(target.kind) ? FIGHTER_VS_AIR : FIGHTER_VS_GROUND;
  if (attacker === 'bomber') return target.type === 'building' ? BOMBER_VS_BUILDING : BOMBER_VS_UNIT;
  if (target.type === 'building') return attacker === 'siege' ? SIEGE_VS_BUILDING : NON_SIEGE_VS_BUILDING;
  if (isAir(target.kind)) return GROUND_VS_AIR;
  const siege = attacker === 'siege' ? SIEGE_VS_UNIT : 1;
  return counterMultiplier(roleOf(attacker), roleOf(target.kind)) * siege;
}

/** Damage of one hit from `u` on `target` with `n` friendly attackers on it. */
export function hitDamage(u: Unit, target: Entity, n: number): number {
  const base = unitDamage(u.kind, u.tier) * damageMultiplier(u.kind, target);
  // Anti-focus applies to units; buildings are meant to be focused (with siege).
  return target.type === 'unit' ? base * antiFocusMultiplier(n) : base;
}

export function canFight(u: Unit): boolean {
  return UNIT_DEFS[u.kind].damage > 0 && (UNIT_DEFS[u.kind].military || u.kind === 'general');
}

export function edgeDistance(u: Unit, t: Entity): number {
  if (t.type === 'building') return distToBuilding(t, u.x, u.y) - unitRadius(u);
  const d = Math.sqrt((t.x - u.x) ** 2 + (t.y - u.y) ** 2);
  return d - unitRadius(u) - unitRadius(t);
}

export function inRange(u: Unit, t: Entity): boolean {
  return edgeDistance(u, t) <= UNIT_DEFS[u.kind].range + 0.05;
}

/** A target worth attacking: alive, hostile, on the map, not an already-reduced city. */
export function validTarget(world: World, owner: number, id: EntityId): Entity | null {
  const t = world.entities.get(id);
  if (!t || !hostile(owner, t.owner)) return null;
  if (t.type === 'unit') return t.garrisonedIn || t.hp <= 0 || !visibleTo(t, owner) ? null : t;
  if (t.hp <= 0 || (t.kind === 'city' && t.reduced)) return null;
  return t;
}

/**
 * Nearest hostile within `radius` that this unit can hit. Units are preferred
 * over buildings, except by siege and bombers, which prefer buildings; fighters
 * prefer aircraft. Ties break on lower id.
 */
export function acquireTarget(world: World, u: Unit, radius: number, includeBuildings: boolean): EntityId {
  const near = world.cache.scratch2;
  world.cache.spatial.queryRadius(u.x, u.y, radius, near);
  let bestUnit = 0;
  let bestUnitD = Infinity;
  let bestAir = 0;
  let bestAirD = Infinity;
  for (const id of near) {
    const o = world.entities.get(id);
    if (!o || o.type !== 'unit' || !hostile(u.owner, o.owner) || o.garrisonedIn || o.hp <= 0 || !canHit(u.kind, o) || !visibleTo(o, u.owner)) continue;
    const d = (o.x - u.x) ** 2 + (o.y - u.y) ** 2;
    if (d < bestUnitD) {
      bestUnitD = d;
      bestUnit = id;
    }
    if (isAir(o.kind) && d < bestAirD) {
      bestAirD = d;
      bestAir = id;
    }
  }
  if (u.kind === 'fighter' && bestAir) return bestAir;
  if (u.kind === 'antiAir') return bestAir;
  if (!includeBuildings) return bestUnit;
  let bestB = 0;
  let bestBD = Infinity;
  const { width, height } = world.map;
  const r = Math.ceil(radius);
  const x0 = Math.max(0, Math.floor(u.x) - r);
  const x1 = Math.min(width - 1, Math.floor(u.x) + r);
  const y0 = Math.max(0, Math.floor(u.y) - r);
  const y1 = Math.min(height - 1, Math.floor(u.y) + r);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const bid = world.buildingAt[y * width + x] as number;
      if (!bid) continue;
      const b = world.entities.get(bid);
      if (!b || b.type !== 'building' || !validTarget(world, u.owner, bid)) continue;
      const d = distToBuilding(b, u.x, u.y);
      if (d <= radius && (d < bestBD || (d === bestBD && bid < bestB))) {
        bestBD = d;
        bestB = bid;
      }
    }
  if (u.kind === 'siege' || u.kind === 'bomber' || u.kind === 'battleship') return bestB || bestUnit;
  return bestUnit || bestB;
}

const focus = new Map<number, number>();

/** Resolve all attacks this tick. Units attack their `target` when in range and off cooldown. */
export function updateCombat(world: World): void {
  // Count, per (target, attacking player), the units currently engaging it.
  focus.clear();
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || !u.target || u.garrisonedIn) continue;
    const t = validTarget(world, u.owner, u.target);
    if (!t || !inRange(u, t)) continue;
    const key = t.id * 16 + u.owner;
    focus.set(key, (focus.get(key) ?? 0) + 1);
  }
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn) continue;
    if (u.cooldown > 0) u.cooldown = Math.max(0, u.cooldown - DT);
    if (!u.target || u.cooldown > 0 || u.hp <= 0) continue;
    const t = validTarget(world, u.owner, u.target);
    if (!t || !inRange(u, t) || !canHit(u.kind, t)) continue;
    const n = focus.get(t.id * 16 + u.owner) ?? 1;
    t.hp -= hitDamage(u, t, n) * leadership(world, t) * (u.kind === 'siege' ? siegeFactor(world.players[u.owner]) : 1);
    u.cooldown = UNIT_DEFS[u.kind].period;
    if (u.unnoticedUntil !== undefined) noticed(u); // a turned unit that strikes gives itself away
    world.events.push({ kind: 'attack', from: u.id, to: t.id, ranged: UNIT_DEFS[u.kind].range > 1 });
  }
  buildingFire(world);
}

/** Cities and forts shoot the nearest hostile unit in range; a SAM site only the nearest aircraft. */
function buildingFire(world: World): void {
  const near = world.cache.scratch2;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.progress < 1 || b.reduced || disabled(world, b)) continue;
    const atk = BUILDING_DEFS[b.kind].attack;
    if (!atk) continue;
    if (b.cooldown > 0) {
      b.cooldown = Math.max(0, b.cooldown - DT);
      continue;
    }
    const cx = b.tx + b.size / 2;
    const cy = b.ty + b.size / 2;
    world.cache.spatial.queryRadius(cx, cy, atk.range + b.size / 2 + 0.5, near);
    let best: Unit | null = null;
    let bestD = Infinity;
    for (const uid of near) {
      const o = world.entities.get(uid);
      if (!o || o.type !== 'unit' || !hostile(b.owner, o.owner) || o.hp <= 0 || !canHit('building', o) || !visibleTo(o, b.owner)) continue;
      if (atk.airOnly && !isAir(o.kind)) continue;
      const d = distToBuilding(b, o.x, o.y);
      if (d <= atk.range && d < bestD) {
        bestD = d;
        best = o;
      }
    }
    if (!best) continue;
    const shots = 1 + garrisonBonus(world, b);
    const walls = hasWonder(world, b.owner, W_FORTS) && (b.kind === 'city' || b.kind === 'fort') ? 1.5 : 1;
    const owner = world.players[b.owner];
    // a SAM site's missiles keep up with the aircraft: its fire grows with its owner's tier, as a unit's does
    const strength = atk.airOnly ? (owner ? tierScale(Math.min(owner.age, owner.research.military)) : 1) : isAir(best.kind) ? GROUND_VS_AIR : 1;
    best.hp -= atk.damage * shots * walls * strength * leadership(world, best);
    b.cooldown = atk.period;
    world.events.push({ kind: 'attack', from: b.id, to: best.id, ranged: true });
  }
}

/** Extra arrows from garrisoned units: one per two units inside. */
export function garrisonBonus(world: World, b: Building): number {
  if (b.kind !== 'city') return 0;
  let n = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.garrisonedIn === b.id) n++;
  }
  return Math.floor(n / 2);
}

/**
 * Remove dead units and destroyed buildings. A finished city is reduced,
 * never destroyed (it is there to be captured); a city still being built is
 * razed like any other building.
 */
export function resolveDeaths(world: World): void {
  const dead: EntityId[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.hp > 0) continue;
    if (e.type === 'unit') {
      world.events.push({ kind: 'death', x: e.x, y: e.y, owner: e.owner, unit: e.kind });
      dead.push(id);
    } else if (e.kind === 'city' && e.progress >= 1) {
      if (!e.reduced) {
        e.reduced = true;
        e.hp = 0;
        e.queue.length = 0;
        delete e.queuePaid;
        e.trainElapsed = 0;
        e.captureBy = -1;
        e.captureTime = 0;
        world.events.push({ kind: 'notice', player: e.owner, text: 'A city has been reduced! Drive the enemy out before they occupy it.' });
        // garrison is forced out
        for (const uid of world.ids) {
          const g = world.entities.get(uid);
          if (g && g.type === 'unit' && g.garrisonedIn === e.id) ejectFromGarrison(world, g, e);
        }
      }
      e.hp = 0;
    } else {
      world.events.push({ kind: 'notice', player: e.owner, text: e.kind === 'city' ? 'An unfinished city was razed' : e.kind === 'tradingCamp' ? campLostText(e) : `${BUILDING_DEFS[e.kind].name} destroyed` });
      dead.push(id);
    }
  }
  // troops aboard a ship that sinks go down with it
  if (dead.length) {
    const sunk = new Set<EntityId>();
    for (const id of dead) if (world.entities.get(id)?.type === 'unit') sunk.add(id);
    for (const id of world.ids) {
      const g = world.entities.get(id);
      if (!g || g.type !== 'unit' || !g.garrisonedIn || !sunk.has(g.garrisonedIn)) continue;
      world.events.push({ kind: 'death', x: g.x, y: g.y, owner: g.owner, unit: g.kind, aboard: true });
      dead.push(id);
    }
  }
  for (const id of dead) removeEntity(world, id);
}

export function ejectFromGarrison(world: World, u: Unit, city: Building): void {
  u.garrisonedIn = 0;
  const { width } = world.map;
  let tile = -1;
  // nearest free tile just below the city
  for (let r = 0; r < 6 && tile < 0; r++) {
    for (let dx = -r - 1; dx <= city.size + r && tile < 0; dx++) {
      const x = city.tx + dx;
      const y = city.ty + city.size + r;
      if (x < 0 || y < 0 || x >= width || y >= world.map.height) continue;
      if (world.passable[y * width + x]) tile = y * width + x;
    }
  }
  if (tile < 0) tile = Math.floor(city.ty + city.size) * width + city.tx;
  u.x = (tile % width) + 0.5 + ((u.id % 5) - 2) * 0.05;
  u.y = Math.floor(tile / width) + 0.5;
  u.px = u.x;
  u.py = u.y;
  u.order = { type: 'idle' };
  u.homeX = u.x;
  u.homeY = u.y;
}
