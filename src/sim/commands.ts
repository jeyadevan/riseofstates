/**
 * Commands: the only way anything outside the sim changes the world.
 * The UI and the AI both go through `validateCommand` — the same validator.
 */
import type { EntityId, PlayerId, Vec2 } from './types';
import { getUnit, type Unit, type World } from './world';
import { resetNav } from './units/movement';

export type Command =
  | { kind: 'move'; units: EntityId[]; to: Vec2 }
  | { kind: 'stop'; units: EntityId[] };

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
  switch (cmd.kind) {
    case 'move': {
      const group = world.nextGroup++;
      for (const id of cmd.units) {
        const u = getUnit(world, id);
        if (!u) continue;
        u.order = { type: 'move', x: cmd.to.x, y: cmd.to.y, group, groupSize: cmd.units.length };
        u.target = 0;
        u.working = false;
        resetNav(world, u);
      }
      break;
    }
    case 'stop': {
      for (const id of cmd.units) {
        const u = getUnit(world, id);
        if (!u) continue;
        u.order = { type: 'idle' };
        u.target = 0;
        u.working = false;
        u.homeX = u.x;
        u.homeY = u.y;
        resetNav(world, u);
      }
      break;
    }
  }
  return v;
}
