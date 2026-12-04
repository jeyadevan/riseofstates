/**
 * Commands: the only way anything outside the sim changes the world.
 * The UI and the AI both go through `validateCommand` — the same validator —
 * and `applyCommand` re-validates at the tick that drains the queue.
 */
import { AGE_NAMES, BUILDING_DEFS, TRAIN_QUEUE_MAX, UNIT_DEFS } from './config';
import { canAfford, missing, pay, refund } from './economy/resources';
import { trains } from './buildings/kinds';
import { checkPlacement } from './buildings/placement';
import { popLimit, queuedCount } from './buildings/production';
import type { BuildingKind, EntityId, PlayerId, TilePos, TrackKind, UnitKind, Vec2 } from './types';
import { getBuilding, getUnit, placeBuilding, type Unit, type World } from './world';
import { resetNav } from './units/movement';
import { canFight, ejectFromGarrison, validTarget } from './units/combat';
import { advanceAge, ageBlocker } from './tech/ages';
import { applyResearch, researchBlocker } from './tech/tracks';

export type Command =
  | { kind: 'move'; units: EntityId[]; to: Vec2 }
  | { kind: 'stop'; units: EntityId[] }
  | { kind: 'build'; workers: EntityId[]; building: BuildingKind; at: TilePos }
  | { kind: 'gather'; units: EntityId[]; site: EntityId }
  | { kind: 'construct'; units: EntityId[]; site: EntityId }
  | { kind: 'train'; building: EntityId; unit: UnitKind }
  | { kind: 'cancelTrain'; building: EntityId }
  | { kind: 'rally'; building: EntityId; to: Vec2 }
  | { kind: 'attack'; units: EntityId[]; target: EntityId }
  | { kind: 'attackMove'; units: EntityId[]; to: Vec2 }
  | { kind: 'garrison'; units: EntityId[]; city: EntityId }
  | { kind: 'ungarrison'; city: EntityId }
  | { kind: 'research'; track: TrackKind }
  | { kind: 'advanceAge' };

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

function inMap(world: World, p: Vec2): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x < world.map.width && p.y < world.map.height;
}

function citizensOnly(us: Unit[]): string | null {
  return us.every((u) => u.kind === 'citizen') ? null : 'Only citizens can do that';
}

export function validateCommand(world: World, player: PlayerId, cmd: Command): Validation {
  const p = world.players[player];
  if (!p) return fail('No such player');
  if (p.eliminated) return fail('Player eliminated');
  if (world.victory.winner >= 0) return fail('The game is over');
  switch (cmd.kind) {
    case 'move': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (!inMap(world, cmd.to)) return fail('Outside the map');
      return OK;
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
      const cost = BUILDING_DEFS[cmd.building].cost;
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
      if (cmd.kind === 'construct' && b.progress >= 1) return fail('Already built');
      return OK;
    }
    case 'train': {
      const b = getBuilding(world, cmd.building);
      if (!b || b.owner !== player) return fail('Not your building');
      if (b.progress < 1) return fail('Still under construction');
      if (b.reduced) return fail('City is reduced');
      const def = UNIT_DEFS[cmd.unit];
      if (!def || !trains(b.kind, cmd.unit)) return fail(`${BUILDING_DEFS[b.kind].name} cannot train that`);
      if (p.age < def.minAge) return fail(`Requires the ${AGE_NAMES[def.minAge]} Age`);
      if (b.queue.length >= TRAIN_QUEUE_MAX) return fail('Queue is full');
      if (p.pop + queuedCount(world, player) >= popLimit(world, player))
        return fail('Population limit reached — research Military');
      if (!canAfford(p, def.cost)) return fail(missing(p, def.cost));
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
      if (!us.some(canFight)) return fail('Those units cannot fight');
      if (!validTarget(world, player, cmd.target)) return fail('Not a valid target');
      return OK;
    }
    case 'attackMove': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
      if (!inMap(world, cmd.to)) return fail('Outside the map');
      return OK;
    }
    case 'garrison': {
      const us = ownUnits(world, player, cmd.units);
      if (typeof us === 'string') return fail(us);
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
    case 'research': {
      const why = researchBlocker(world, p, cmd.track);
      return why ? fail(why) : OK;
    }
    case 'advanceAge': {
      const why = ageBlocker(world, p);
      return why ? fail(why) : OK;
    }
  }
}

function orderUnits(world: World, ids: EntityId[], set: (u: Unit) => void): void {
  for (const id of ids) {
    const u = getUnit(world, id);
    if (!u) continue;
    u.target = 0;
    u.working = false;
    set(u);
    resetNav(world, u);
  }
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
      const group = world.nextGroup++;
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'move', x: cmd.to.x, y: cmd.to.y, group, groupSize: cmd.units.length };
      });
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
      pay(p, BUILDING_DEFS[cmd.building].cost);
      const b = placeBuilding(world, player, cmd.building, cmd.at.tx, cmd.at.ty, false);
      orderUnits(world, cmd.workers, (u) => {
        u.order = { type: 'construct', site: b.id };
      });
      break;
    }
    case 'gather':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'gather', site: cmd.site };
      });
      break;
    case 'construct':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'construct', site: cmd.site };
      });
      break;
    case 'train': {
      const b = getBuilding(world, cmd.building);
      if (!b) break;
      pay(p, UNIT_DEFS[cmd.unit].cost);
      b.queue.push(cmd.unit);
      break;
    }
    case 'cancelTrain': {
      const b = getBuilding(world, cmd.building);
      const last = b?.queue.pop();
      if (b && last) {
        refund(p, UNIT_DEFS[last].cost);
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
    case 'attack':
      orderUnits(world, cmd.units, (u) => {
        if (!canFight(u)) return;
        u.order = { type: 'attack', target: cmd.target };
        u.target = cmd.target;
      });
      break;
    case 'attackMove': {
      const group = world.nextGroup++;
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'attackMove', x: cmd.to.x, y: cmd.to.y, group, groupSize: cmd.units.length };
      });
      break;
    }
    case 'garrison':
      orderUnits(world, cmd.units, (u) => {
        u.order = { type: 'garrison', city: cmd.city };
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
    case 'research':
      applyResearch(world, p, cmd.track);
      break;
    case 'advanceAge':
      advanceAge(world, p);
      break;
  }
  return v;
}
