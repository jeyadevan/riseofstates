/**
 * Commands: the only way anything outside the sim changes the world.
 * The UI and the AI both go through `validateCommand` — the same validator —
 * and `applyCommand` re-validates at the tick that drains the queue.
 */
import { AGE_NAMES, BUILDING_DEFS, EXPLORE_CELL, RARE_GOODS, WONDERS, NUKE_LIMIT, NUKE_RANGE, TRAIN_QUEUE_MAX, TRANSPORT_CAPACITY, UNIT_DEFS } from './config';
import { canAfford, missing, pay, refund } from './economy/resources';
import { buildCost, trains, unitCost } from './buildings/kinds';
import { nearestPort, portKind, routeBlocker } from './economy/trade';
import { checkPlacement } from './buildings/placement';
import { popLimit, queuedCount } from './buildings/production';
import type { BuildingKind, EntityId, PlayerId, RareSite, TilePos, TrackKind, UnitKind, Vec2 } from './types';
import { buildingCenter, distToBuilding, exploreCells, getBuilding, getUnit, placeBuilding, siteCamp, type Unit, type UnitOrder, type World } from './world';
import { resetNav } from './units/movement';
import { assignFormation } from './units/formation';
import { canFight, canHit, ejectFromGarrison, validTarget } from './units/combat';
import { isAir, isNaval, layerOf } from './units/kinds';
import { cargoCount, coastNear, meetingPoint, planFerries, roomAboard, waterBodyAt } from './units/transport';
import { missileCount, missileRange } from './units/missiles';
import { advanceAge, ageBlocker } from './tech/ages';
import { bribeBlocker, bribePrice, forcedMarch, nextUnexplored, restLeft, sabotageBlocker } from './units/agents';
import { inSpyMission } from './battle';
import { applyResearch, researchBlocker } from './tech/tracks';

export type Command =
  | { kind: 'move'; units: EntityId[]; to: Vec2 }
  | { kind: 'stop'; units: EntityId[] }
  | { kind: 'build'; workers: EntityId[]; building: BuildingKind; at: TilePos }
  | { kind: 'gather'; units: EntityId[]; site: EntityId }
  | { kind: 'fish'; units: EntityId[]; shoal: number }
  | { kind: 'construct'; units: EntityId[]; site: EntityId }
  | { kind: 'train'; building: EntityId; unit: UnitKind }
  | { kind: 'cancelTrain'; building: EntityId }
  | { kind: 'rally'; building: EntityId; to: Vec2 }
  | { kind: 'attack'; units: EntityId[]; target: EntityId }
  | { kind: 'attackMove'; units: EntityId[]; to: Vec2 }
  | { kind: 'garrison'; units: EntityId[]; city: EntityId }
  | { kind: 'ungarrison'; city: EntityId }
  /** Land units board a transport (the ship comes to meet them). */
  | { kind: 'embark'; units: EntityId[]; ship: EntityId }
  /** A transport lands its troops on the shore nearest `to`, and they go on to `to`. */
  | { kind: 'unload'; ship: EntityId; to: Vec2 }
  /** Caravans (to a city) or merchant ships (to a dock) take up a route from the nearest own city or dock to `to`. */
  | { kind: 'trade'; units: EntityId[]; to: EntityId }
  /** Scouts go exploring on their own, to the nearest land their nation has not seen. */
  | { kind: 'explore'; units: EntityId[] }
  /** Generals hurry the soldiers about them on. */
  | { kind: 'forcedMarch'; units: EntityId[] }
  /** Spies put an enemy building out of action for a while. */
  | { kind: 'sabotage'; units: EntityId[]; target: EntityId }
  /** Spies buy an enemy soldier over to their side, for metal. */
  | { kind: 'bribe'; units: EntityId[]; target: EntityId }
  /** The Merchant nearest rare site `site` (an index into `world.sites`) goes to set up camp there. */
  | { kind: 'deploy'; units: EntityId[]; site: number }
  | { kind: 'research'; track: TrackKind }
  | { kind: 'advanceAge' }
  /** Campaign battles: leave the field; it counts as a loss. */
  | { kind: 'retreat' };

export interface PlayerCommand {
  player: PlayerId;
  cmd: Command;
}

export type Validation = { ok: true } | { ok: false; reason: string };

const OK: Validation = { ok: true };
const fail = (reason: string): Validation => ({ ok: false, reason });

function ownUnits(world: World, player: PlayerId, ids: EntityId[]): Unit[] | string {
  if (ids.length === 0) return 'No units selected';
  const out: Unit[] = [];
  for (const id of ids) {
    const u = getUnit(world, id);
    if (!u) return 'Unit no longer exists';
    if (u.owner !== player) return 'Not your unit';
    if (u.garrisonedIn) return 'Unit is garrisoned';
    out.push(u);
  }
  return out;
}

/**
 * Whether `player` has found the rare site: any explore cell under its
 * footprint has been seen, or any of its tiles lies in the player's borders.
 * The one rule for the commands, the AI, and what the map shows.
 */
export function siteKnown(world: World, player: PlayerId, s: RareSite): boolean {
  const cells = exploreCells(world.map);
  const explored = world.explored[player];
  const { width } = world.map;
  for (let y = s.ty; y < s.ty + 2; y++)
    for (let x = s.tx; x < s.tx + 2; x++) {
      if (world.owner[y * width + x] === player) return true;
      if (explored?.[((y / EXPLORE_CELL) | 0) * cells.w + ((x / EXPLORE_CELL) | 0)]) return true;
    }
  return false;
}

function inMap(world: World, p: Vec2): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x < world.map.width && p.y < world.map.height;
}

/** A missile can only be sent as far as its range (an ICBM anywhere). */
function missilesReach(us: Unit[], to: Vec2): string | null {
  for (const u of us) {
    if (u.kind !== 'missile') continue;
    if (Math.hypot(to.x - u.x, to.y - u.y) > missileRange(u)) return `Out of range: a nuclear missile flies ${NUKE_RANGE} tiles (an ICBM has no limit)`;
  }
  return null;
}

function citizensOnly(us: Unit[]): string | null {
  return us.every((u) => u.kind === 'citizen') ? null : 'Only citizens can do that';
}

export function validateCommand(world: World, player: PlayerId, cmd: Command): Validation {
  const p = world.players[player];
  if (!p) return fail('No such player');
  if (p.eliminated) return fail('Player eliminated');
  if (world.victory.winner >= 0) return fail(world.battle ? 'The battle is over' : 'The game is over');
  switch (cmd.kind) {
    case 'move': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (!inMap(world, cmd.to)) return fail('Outside the map');
      const r = missilesReach(us, cmd.to);
      return r ? fail(r) : OK;
    }
    case 'stop': {
      const us = ownUnits(world, player, cmd.units);
      return typeof us === 'string' ? fail(us) : OK;
    }
    case 'build': {
      const us = ownUnits(world, player, cmd.workers);
      if (typeof us === 'string') return fail(us);
      const c = citizensOnly(us);
      if (c) return fail(c);
      if (!BUILDING_DEFS[cmd.building]) return fail('Unknown building');
      if (!Number.isInteger(cmd.at.tx) || !Number.isInteger(cmd.at.ty)) return fail('Bad position');
      const pl = checkPlacement(world, player, cmd.building, cmd.at.tx, cmd.at.ty);
      if (!pl.ok) return pl;
      if (cmd.building === 'wonder') {
        for (const id of world.ids) {
          const e = world.entities.get(id);
          if (e && e.type === 'building' && e.kind === 'wonder' && e.owner === player && e.era === p.age)
            return fail(`You have raised the ${WONDERS[p.age]?.name ?? 'wonder'} already: one wonder an age`);
        }
      }
      const cost = buildCost(world, p, cmd.building);
      if (!canAfford(p, cost)) return fail(missing(p, cost));
      return OK;
    }
    case 'gather':
    case 'construct': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      const c = citizensOnly(us);
      if (c) return fail(c);
      const b = getBuilding(world, cmd.site);
      if (!b || b.owner !== player) return fail('Not your building');
      if (cmd.kind === 'gather' && !BUILDING_DEFS[b.kind].resource) return fail('Nothing to gather there');
      // a finished building is repaired, if it is damaged
      if (cmd.kind === 'construct' && b.progress >= 1 && b.hp >= b.maxHp) return fail('Not damaged');
      return OK;
    }
    case 'train': {
      const b = getBuilding(world, cmd.building);
      if (!b || b.owner !== player) return fail('Not your building');
      if (b.progress < 1) return fail('Still under construction');
      if (b.reduced) return fail('City is reduced');
      // a spy mission: the hideout trains spies, free, in any age and as many as there is room for
      if (inSpyMission(world, player)) {
        if (b.id !== world.battle!.camp || cmd.unit !== 'spy') return fail('The hideout trains only spies');
        if (b.queue.length >= TRAIN_QUEUE_MAX) return fail('Queue is full');
        if (p.pop + queuedCount(world, player) >= popLimit(world, player)) return fail('Population limit reached');
        return OK;
      }
      const def = UNIT_DEFS[cmd.unit];
      if (!def || !trains(b.kind, cmd.unit)) return fail(`${BUILDING_DEFS[b.kind].name} cannot train that`);
      if (p.age < def.minAge) return fail(`Requires the ${AGE_NAMES[def.minAge]} Age`);
      if (b.queue.length >= TRAIN_QUEUE_MAX) return fail('Queue is full');
      if (cmd.unit === 'missile' && missileCount(world, player) >= NUKE_LIMIT) return fail(`You may hold only ${NUKE_LIMIT} missiles at once`);
      if (p.pop + queuedCount(world, player) >= popLimit(world, player)) return fail('Population limit reached — research Military');
      const cost = unitCost(p, cmd.unit);
      if (!canAfford(p, cost)) return fail(missing(p, cost));
      return OK;
    }
    case 'cancelTrain': {
      const b = getBuilding(world, cmd.building);
      if (!b || b.owner !== player) return fail('Not your building');
      return b.queue.length ? OK : fail('Nothing queued');
    }
    case 'rally': {
      const b = getBuilding(world, cmd.building);
      if (!b || b.owner !== player) return fail('Not your building');
      return inMap(world, cmd.to) ? OK : fail('Outside the map');
    }
    case 'attack': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      const t = validTarget(world, player, cmd.target);
      if (!us.some(canFight) && !us.some((u) => u.kind === 'missile')) return fail('Those units cannot fight');
      if (!t) return fail('Not a valid target');
      // anti-aircraft alone is not sent at what it cannot hit (in a mixed group it goes along)
      const fighting = us.filter(canFight);
      if (fighting.length > 0 && fighting.every((u) => u.kind === 'antiAir') && !canHit('antiAir', t)) return fail('It fires only at aircraft');
      const at = t.type === 'unit' ? { x: t.x, y: t.y } : { x: t.tx + t.size / 2, y: t.ty + t.size / 2 };
      const r = missilesReach(us, at);
      return r ? fail(r) : OK;
    }
    case 'attackMove': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (!inMap(world, cmd.to)) return fail('Outside the map');
      const r = missilesReach(us, cmd.to);
      return r ? fail(r) : OK;
    }
    case 'fish': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (us.some((u) => u.kind !== 'fishingBoat')) return fail('Only fishing boats can fish');
      const shoal = Number.isInteger(cmd.shoal) ? world.shoals[cmd.shoal] : undefined;
      if (!shoal) return fail('No fish there');
      const { width } = world.map;
      if (us.some((u) => world.waterBody[Math.floor(u.y) * width + Math.floor(u.x)] !== shoal.body)) return fail('Those boats cannot reach that water');
      return OK;
    }
    case 'garrison': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (us.some((u) => isAir(u.kind))) return fail('Aircraft and missiles cannot garrison');
      if (us.some((u) => isNaval(u.kind))) return fail('Ships cannot garrison');
      const city = getBuilding(world, cmd.city);
      if (!city || city.kind !== 'city' || city.owner !== player) return fail('Garrison only in your own cities');
      if (city.reduced) return fail('City is reduced');
      if (city.progress < 1) return fail('City is still being built');
      return OK;
    }
    case 'ungarrison': {
      const city = getBuilding(world, cmd.city);
      if (!city || city.kind !== 'city' || city.owner !== player) return fail('Not your city');
      return OK;
    }
    case 'embark': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (us.some((u) => layerOf(u.kind) !== 0 || u.kind === 'missile')) return fail('Only land units can board a transport');
      const ship = getUnit(world, cmd.ship);
      if (!ship || ship.owner !== player || ship.kind !== 'transport') return fail('Board only your own transports');
      if (cargoCount(world, ship) >= TRANSPORT_CAPACITY) return fail('The transport is full');
      const c = centroid(us);
      if (!meetingPoint(world, ship, c.x, c.y)) return fail('That transport cannot reach those troops');
      return OK;
    }
    case 'unload': {
      const ship = getUnit(world, cmd.ship);
      if (!ship || ship.owner !== player || ship.kind !== 'transport') return fail('Not your transport');
      if (ship.garrisonedIn) return fail('Unit is garrisoned');
      if (!inMap(world, cmd.to)) return fail('Outside the map');
      if (cargoCount(world, ship) === 0) return fail('The transport is empty');
      const body = waterBodyAt(world, ship.x, ship.y);
      if (!body || !coastNear(world, cmd.to.x, cmd.to.y, body, 48)) return fail('No shore that transport can reach');
      return OK;
    }
    case 'trade': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      const to = getBuilding(world, cmd.to);
      const kind = portKind(us[0] as Unit);
      if (!kind || us.some((u) => portKind(u) !== kind)) return fail('Only caravans or merchant ships can trade');
      if (!to || to.owner !== player || to.kind !== kind)
        return fail(kind === 'city' ? 'Caravans trade between your own cities' : 'Merchant ships trade between your own docks');
      if (to.progress < 1 || to.reduced) return fail('That end of the route is not working');
      const c = centroid(us);
      if (!nearestPort(world, player, kind, c.x, c.y, to)) {
        for (const id of world.ids) {
          const b = getBuilding(world, id);
          if (b && b.owner === player && b.kind === kind && b.id !== to.id) {
            const why = routeBlocker(world, b, to);
            if (why) return fail(why);
          }
        }
        return fail(kind === 'city' ? 'You need a second city to trade with' : 'You need a second dock to trade with');
      }
      return OK;
    }
    case 'deploy': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (us.some((u) => u.kind !== 'factor')) return fail('Only merchants set up camp');
      const s = Number.isInteger(cmd.site) ? world.sites[cmd.site] : undefined;
      if (!s) return fail('No such site');
      if (!siteKnown(world, player, s)) return fail('You have not found that site');
      const good = RARE_GOODS[s.good];
      if (p.age < good.age) return fail(`${good.name} needs the ${AGE_NAMES[good.age]} Age`);
      if (siteCamp(world, cmd.site)) return fail('That site is already taken');
      return OK;
    }
    case 'explore': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (us.some((u) => u.kind !== 'scout')) return fail('Only scouts explore');
      if (us.every((u) => !nextUnexplored(world, u))) return fail('Nothing left to explore that it can reach');
      return OK;
    }
    case 'forcedMarch': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      const gs = us.filter((u) => u.kind === 'general');
      if (gs.length === 0) return fail('Only generals can order a forced march');
      if (gs.every((g) => restLeft(world, g) > 0)) return fail(`The men need rest: ready in ${Math.ceil(Math.min(...gs.map((g) => restLeft(world, g))))} s`);
      return OK;
    }
    case 'sabotage':
    case 'bribe': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (us.some((u) => u.kind !== 'spy')) return fail('Only spies can do that');
      const t = world.entities.get(cmd.target);
      if (cmd.kind === 'sabotage') {
        const why = sabotageBlocker(world, player, t);
        return why ? fail(why) : OK;
      }
      const why = bribeBlocker(world, player, t);
      if (why) return fail(why);
      if (t && t.type === 'unit') {
        const cost = bribePrice(world, player, t);
        if (!canAfford(p, cost)) return fail(missing(p, cost));
      }
      return OK;
    }
    case 'research': {
      const why = researchBlocker(world, p, cmd.track);
      return why ? fail(why) : OK;
    }
    case 'advanceAge': {
      if (world.battle) return fail('Ages are researched on the campaign map');
      const why = ageBlocker(world, p);
      return why ? fail(why) : OK;
    }
    case 'retreat':
      return world.battle ? OK : fail('Retreat is only for campaign battles');
  }
}

function orderUnits(world: World, ids: EntityId[], set: (u: Unit) => void): void {
  for (const id of ids) {
    const u = getUnit(world, id);
    if (!u) continue;
    u.target = 0;
    u.working = false;
    delete u.after;
    set(u);
    resetNav(world, u);
  }
}

/** A group move: the units given this group's order take places in a formation. */
function formUp(world: World, ids: EntityId[], x: number, y: number, group: number): void {
  if (ids.length < 2) return;
  const units: Unit[] = [];
  for (const id of ids) {
    const u = getUnit(world, id);
    const o = u?.order;
    if (u && o && (o.type === 'move' || o.type === 'attackMove') && o.group === group) units.push(u);
  }
  assignFormation(world, units, x, y, group);
}

/** Workers sent to a site over the water are ferried there, and take up their work once landed. */
function ferryTo(world: World, player: PlayerId, ids: readonly EntityId[], site: EntityId, after: UnitOrder): void {
  const b = getBuilding(world, site);
  if (!b) return;
  const c = buildingCenter(b);
  planFerries(world, player, ownedUnits(world, ids), c.x, c.y, after);
}

function ownedUnits(world: World, ids: readonly EntityId[]): Unit[] {
  return ids.map((id) => getUnit(world, id)).filter((u): u is Unit => !!u);
}

function centroid(us: readonly Unit[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const u of us) {
    x += u.x;
    y += u.y;
  }
  return { x: x / us.length, y: y / us.length };
}

/** Applies a command if it is (still) valid. Returns the validation result. */
export function applyCommand(world: World, player: PlayerId, cmd: Command): Validation {
  const v = validateCommand(world, player, cmd);
  if (!v.ok) {
    world.stats.rejected[player] = (world.stats.rejected[player] ?? 0) + 1;
    world.events.push({ kind: 'reject', player, reason: v.reason });
    return v;
  }
  const p = world.players[player];
  if (!p) return v;
  switch (cmd.kind) {
    case 'move': {
      // troops bound for land across the water are ferried; the rest march
      const ferried = planFerries(world, player, ownedUnits(world, cmd.units), cmd.to.x, cmd.to.y);
      const marching = cmd.units.filter((id) => !ferried.has(id));
      const group = world.nextGroup++;
      orderUnits(world, marching, (u) => {
        u.order = { type: 'move', x: cmd.to.x, y: cmd.to.y, group, groupSize: marching.length };
      });
      formUp(world, marching, cmd.to.x, cmd.to.y, group);
      break;
    }
    case 'stop':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'idle' };
        u.homeX = u.x;
        u.homeY = u.y;
      });
      break;
    case 'build': {
      pay(p, buildCost(world, p, cmd.building));
      const b = placeBuilding(world, player, cmd.building, cmd.at.tx, cmd.at.ty, false);
      orderUnits(world, cmd.workers, (u) => {
        u.order = { type: 'construct', site: b.id };
      });
      ferryTo(world, player, cmd.workers, b.id, { type: 'construct', site: b.id });
      break;
    }
    case 'gather':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'gather', site: cmd.site };
      });
      ferryTo(world, player, cmd.units, cmd.site, { type: 'gather', site: cmd.site });
      break;
    case 'construct':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'construct', site: cmd.site };
      });
      ferryTo(world, player, cmd.units, cmd.site, { type: 'construct', site: cmd.site });
      break;
    case 'train': {
      const b = getBuilding(world, cmd.building);
      if (!b) break;
      const cost = inSpyMission(world, player) ? {} : unitCost(p, cmd.unit);
      pay(p, cost);
      // what each queued unit cost, so a cancel refunds what was paid
      b.queuePaid ??= b.queue.map((k) => UNIT_DEFS[k].cost);
      b.queue.push(cmd.unit);
      b.queuePaid.push(cost);
      break;
    }
    case 'cancelTrain': {
      const b = getBuilding(world, cmd.building);
      const last = b?.queue.pop();
      if (b && last) {
        refund(p, b.queuePaid?.pop() ?? UNIT_DEFS[last].cost);
        if (b.queue.length === 0) b.trainElapsed = 0;
      }
      break;
    }
    case 'rally': {
      const b = getBuilding(world, cmd.building);
      if (b) {
        b.rallyX = cmd.to.x;
        b.rallyY = cmd.to.y;
      }
      break;
    }
    case 'attack': {
      const t = world.entities.get(cmd.target);
      if (!t) break;
      const tx = t.type === 'unit' ? t.x : t.tx + t.size / 2;
      const ty = t.type === 'unit' ? t.y : t.ty + t.size / 2;
      const group = world.nextGroup++;
      orderUnits(world, cmd.units, (u) => {
        if (u.kind === 'missile' || (canFight(u) && !canHit(u.kind, t))) {
          // a missile strikes where the target stands; troops that cannot reach it go beneath it
          u.order = { type: 'move', x: tx, y: ty, group, groupSize: 1 };
          return;
        }
        if (!canFight(u)) return;
        u.order = { type: 'attack', target: cmd.target };
        u.target = cmd.target;
      });
      break;
    }
    case 'attackMove': {
      // troops bound for land across the water are ferried; the rest march
      const ferried = planFerries(world, player, ownedUnits(world, cmd.units), cmd.to.x, cmd.to.y);
      const marching = cmd.units.filter((id) => !ferried.has(id));
      const group = world.nextGroup++;
      orderUnits(world, marching, (u) => {
        u.order = { type: 'attackMove', x: cmd.to.x, y: cmd.to.y, group, groupSize: marching.length };
      });
      formUp(world, marching, cmd.to.x, cmd.to.y, group);
      break;
    }
    case 'garrison':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'garrison', city: cmd.city };
      });
      break;
    case 'fish':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'fish', shoal: cmd.shoal };
      });
      break;
    case 'ungarrison': {
      const city = getBuilding(world, cmd.city);
      if (!city) break;
      for (const id of world.ids) {
        const u = world.entities.get(id);
        if (u && u.type === 'unit' && u.garrisonedIn === city.id) ejectFromGarrison(world, u, city);
      }
      break;
    }
    case 'embark': {
      const ship = getUnit(world, cmd.ship);
      if (!ship) break;
      const us = cmd.units.map((id) => getUnit(world, id)).filter((u): u is Unit => !!u);
      const c = centroid(us);
      const meet = meetingPoint(world, ship, c.x, c.y);
      if (!meet) break;
      // as many as there is room for, nearest the shore first
      const room = roomAboard(world, ship);
      const byNear = us.slice().sort((a, b) => (a.x - meet.x) ** 2 + (a.y - meet.y) ** 2 - ((b.x - meet.x) ** 2 + (b.y - meet.y) ** 2) || a.id - b.id);
      const going = new Set(byNear.slice(0, Math.max(0, room)).map((u) => u.id));
      if (going.size < us.length) world.events.push({ kind: 'notice', player, text: `The transport has room for ${going.size} more` });
      orderUnits(world, cmd.units, (u) => {
        if (going.has(u.id)) u.order = { type: 'embark', ship: ship.id, x: meet.x, y: meet.y };
      });
      // the ship comes in to the shore (unless it is busy landing troops)
      if (ship.order.type !== 'unload') {
        ship.order = { type: 'move', x: meet.wx, y: meet.wy, group: world.nextGroup++, groupSize: 1 };
        resetNav(world, ship);
      }
      break;
    }
    case 'unload': {
      const ship = getUnit(world, cmd.ship);
      const body = ship ? waterBodyAt(world, ship.x, ship.y) : 0;
      const land = body ? coastNear(world, cmd.to.x, cmd.to.y, body, 48) : null;
      if (!ship || !land) break;
      ship.target = 0;
      ship.order = { type: 'unload', x: land.x, y: land.y, wx: land.wx, wy: land.wy, tx: cmd.to.x, ty: cmd.to.y };
      resetNav(world, ship);
      break;
    }
    case 'trade': {
      const to = getBuilding(world, cmd.to);
      if (!to) break;
      orderUnits(world, cmd.units, (u) => {
        const kind = portKind(u);
        const home = kind ? nearestPort(world, player, kind, u.x, u.y, to) : null;
        // the trader sets out for whichever end is further (no pay for a trip not made)
        if (home) u.order = { type: 'trade', a: home.id, b: to.id, leg: distToBuilding(to, u.x, u.y) < distToBuilding(home, u.x, u.y) ? 1 : 0 };
      });
      break;
    }
    case 'deploy': {
      const s = world.sites[cmd.site];
      if (!s) break;
      // only the nearest goes: a site takes one camp
      let best: Unit | null = null;
      let bestD = Infinity;
      for (const id of cmd.units) {
        const u = getUnit(world, id);
        if (!u) continue;
        const d = (u.x - s.tx - 1) ** 2 + (u.y - s.ty - 1) ** 2;
        if (d < bestD) {
          bestD = d;
          best = u;
        }
      }
      if (!best) break;
      orderUnits(world, [best.id], (u) => {
        u.order = { type: 'deploy', site: cmd.site };
      });
      // a site over the water: a transport carries the Merchant, and it sets out again once landed
      planFerries(world, player, [best], s.tx + 1, s.ty + 1, { type: 'deploy', site: cmd.site });
      break;
    }
    case 'explore':
      orderUnits(world, cmd.units, (u) => {
        const next = nextUnexplored(world, u);
        u.order = next ? { type: 'explore', x: next.x, y: next.y, pick: world.tick + 1 } : { type: 'idle' };
      });
      break;
    case 'forcedMarch':
      for (const id of cmd.units) {
        const g = getUnit(world, id);
        if (g && g.kind === 'general' && restLeft(world, g) <= 0) forcedMarch(world, g);
      }
      break;
    case 'sabotage':
    case 'bribe': {
      // one spy is enough: the nearest goes, the rest stay put
      const t = world.entities.get(cmd.target);
      if (!t) break;
      const at = t.type === 'unit' ? { x: t.x, y: t.y } : buildingCenter(t);
      const spy = ownedUnits(world, cmd.units).sort(
        (a, b) => restLeft(world, a) - restLeft(world, b) || Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y) || a.id - b.id,
      )[0];
      if (!spy) break;
      const type = cmd.kind;
      orderUnits(world, [spy.id], (u) => {
        u.order = { type, target: cmd.target };
      });
      break;
    }
    case 'research':
      applyResearch(world, p, cmd.track);
      break;
    case 'advanceAge':
      advanceAge(world, p);
      break;
    case 'retreat':
      if (world.battle) {
        world.battle.retreated = player;
        world.victory.winner = world.players.find((o) => o.id !== player)?.id ?? -1;
        world.victory.reason = 'retreat';
      }
      break;
  }
  return v;
}
