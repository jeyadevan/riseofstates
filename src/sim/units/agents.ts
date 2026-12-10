/**
 * Generals, spies and scouts: the units that fight with something other
 * than weapons.
 *
 *  General  Leadership: own soldiers within GENERAL_RADIUS take less damage.
 *           Forced march: on command, those soldiers move faster for a time;
 *           then the general rests before it can be ordered again. (Its
 *           supply, against attrition, lives in territory/attrition.)
 *  Spy      Unseen by rivals unless close to one of their cities or forts,
 *           scouts or spies (or for a while after acting). It sabotages an
 *           enemy building (which trains, gathers and shoots nothing for a
 *           time) or bribes an enemy soldier over to its side, for metal;
 *           then it rests.
 *  Scout    Fast and far-seeing. Told to explore, it makes for the nearest
 *           land its nation has not seen, again and again, until it has seen
 *           all it can reach.
 *
 * What each player has seen is kept in `world.explored`, in cells of
 * EXPLORE_CELL tiles. All of it is deterministic: entities go in id order.
 */
import {
  BRIBE_COST_FACTOR,
  BUILDING_DEFS,
  DT,
  EXPLORE_CELL,
  GENERAL_RADIUS,
  LEADERSHIP_REDUCTION,
  MARCH_COOLDOWN,
  MARCH_SECONDS,
  SABOTAGE_SECONDS,
  BOMB_DAMAGE,
  BOMB_FUSE,
  SPY_COOLDOWN,
  SPY_MISSION_COOLDOWN,
  SPY_RAID_COOLDOWN,
  SPY_MISSION_REACH,
  SPY_MISSION_SIGHT,
  SPY_DETECT_RANGE,
  SPY_REACH,
  SPY_REVEAL_SECONDS,
  TURNED_UNNOTICED_SECONDS,
  UNIT_DEFS,
} from '../config';
import type { Cost, EntityId, PlayerId } from '../types';
import { RESOURCES } from '../types';
import { distToBuilding, exploreCells, hostile, landRegionAt, type Building, type Entity, type Unit, type UnitOrder, type World } from '../world';
import { inSpyMission } from '../battle';
import { isAir, isNaval } from './kinds';
import { navigate, resetNav, unitRadius } from './movement';

/** Buildings see this far around them (tiles from the centre, beyond their own half-size). */
const BUILDING_SIGHT = 7;
/** A scout exploring picks its next goal at least this often (seconds). */
const EXPLORE_REPICK = 6;

// ── Per tick ────────────────────────────────────────────────────────────────

/** The bookkeeping run at the start of every tick: marches, the generals, who sees each spy, and the explored map. */
export function updateAgents(world: World): void {
  const generals = world.cache.generals;
  generals.length = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit') continue;
    if (u.marchLeft) u.marchLeft = Math.max(0, u.marchLeft - DT);
    if (u.unnoticedUntil !== undefined && world.tick >= u.unnoticedUntil) noticed(u);
    if (u.kind === 'general' && !u.garrisonedIn) generals.push(u);
  }
  updateDetection(world);
  if (world.tick % 10 === 0) updateExplored(world);
}

/** Can `viewer` see this entity? Spies hide, and so does a unit just turned from its old side; their own side always sees them. */
export function visibleTo(e: Entity, viewer: PlayerId): boolean {
  if (e.type !== 'unit' || e.owner === viewer || viewer < 0) return true;
  if (e.unnoticedBy === viewer) return false;
  if (e.kind !== 'spy') return true;
  return ((e.seenBy ?? 0) & (1 << viewer)) !== 0;
}

/** A turned unit is noticed by its old side again (its time is up, or it struck). */
export function noticed(u: Unit): void {
  delete u.unnoticedUntil;
  delete u.unnoticedBy;
}

/**
 * Each spy's `seenBy`: its own side, and every rival with a city, fort, scout
 * or spy close by (or all, just after it acted). In a spy mission the
 * player's spies are seen only by an enemy soldier, scout or spy within
 * SPY_MISSION_SIGHT: a city or fort never sees them.
 */
function updateDetection(world: World): void {
  const spies: Unit[] = [];
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.kind === 'spy') spies.push(u);
  }
  if (spies.length === 0) return;
  // the watchers: x, y, reach, owner
  const watch: number[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e) continue;
    if (e.type === 'building') {
      if ((e.kind === 'city' || e.kind === 'fort') && e.progress >= 1) watch.push(e.tx + e.size / 2, e.ty + e.size / 2, SPY_DETECT_RANGE + e.size / 2, e.owner);
    } else if ((e.kind === 'scout' || e.kind === 'spy') && !e.garrisonedIn) watch.push(e.x, e.y, SPY_DETECT_RANGE, e.owner);
  }
  const all = (1 << world.players.length) - 1;
  // a spy mission's watchers: the units that can see the player's spies
  const mission = world.battle?.goal === 'spy' ? world.battle.attacker : -1;
  const eyes: number[] = [];
  if (mission >= 0)
    for (const id of world.ids) {
      const e = world.entities.get(id);
      if (!e || e.type !== 'unit' || e.garrisonedIn || e.hp <= 0 || e.owner === mission) continue;
      if (UNIT_DEFS[e.kind].military || e.kind === 'scout' || e.kind === 'spy') eyes.push(e.x, e.y, SPY_MISSION_SIGHT, e.owner);
    }
  for (const s of spies) {
    let seen = 1 << s.owner;
    const watchers = s.owner === mission ? eyes : watch;
    if ((s.revealedUntil ?? -1) > world.tick) seen = all;
    else
      for (let k = 0; k < watchers.length; k += 4) {
        const o = watchers[k + 3] as number;
        if (o === s.owner || seen & (1 << o)) continue;
        const r = watchers[k + 2] as number;
        if (((watchers[k] as number) - s.x) ** 2 + ((watchers[k + 1] as number) - s.y) ** 2 <= r * r) seen |= 1 << o;
      }
    s.seenBy = seen;
  }
}

/** Mark the cells each player's units and buildings can see. */
function updateExplored(world: World): void {
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e) continue;
    const grid = world.explored[e.owner];
    if (!grid) continue;
    if (e.type === 'unit') {
      if (!e.garrisonedIn) reveal(world, grid, e.x, e.y, UNIT_DEFS[e.kind].sight);
    } else if (e.progress >= 1) reveal(world, grid, e.tx + e.size / 2, e.ty + e.size / 2, (BUILDING_DEFS[e.kind].sight ?? BUILDING_SIGHT) + e.size / 2);
  }
}

function reveal(world: World, grid: Uint8Array, x: number, y: number, r: number): void {
  const { w, h } = exploreCells(world.map);
  const reach = r + EXPLORE_CELL * 0.35; // a cell counts as seen once its middle part is in sight
  const c0 = Math.max(0, Math.floor((x - r) / EXPLORE_CELL));
  const c1 = Math.min(w - 1, Math.floor((x + r) / EXPLORE_CELL));
  const r0 = Math.max(0, Math.floor((y - r) / EXPLORE_CELL));
  const r1 = Math.min(h - 1, Math.floor((y + r) / EXPLORE_CELL));
  for (let cy = r0; cy <= r1; cy++)
    for (let cx = c0; cx <= c1; cx++) {
      const mx = (cx + 0.5) * EXPLORE_CELL;
      const my = (cy + 0.5) * EXPLORE_CELL;
      if ((mx - x) ** 2 + (my - y) ** 2 <= reach * reach) grid[cy * w + cx] = 1;
    }
}

/** Whether `player` has seen the explore cell holding (x, y). */
export function exploredAt(world: World, player: PlayerId, x: number, y: number): boolean {
  const { w, h } = exploreCells(world.map);
  const cx = Math.floor(x / EXPLORE_CELL);
  const cy = Math.floor(y / EXPLORE_CELL);
  if (cx < 0 || cy < 0 || cx >= w || cy >= h) return false;
  return world.explored[player]?.[cy * w + cx] === 1;
}

/** The share of all cells a player has seen (0..1). */
export function exploredFraction(world: World, player: PlayerId): number {
  const grid = world.explored[player];
  if (!grid || grid.length === 0) return 0;
  let n = 0;
  for (let i = 0; i < grid.length; i++) n += grid[i] as number;
  return n / grid.length;
}

// ── Generals ────────────────────────────────────────────────────────────────

/** Is this unit one a general leads: a soldier on land (not a ship or an aircraft)? */
function led(u: Unit): boolean {
  return UNIT_DEFS[u.kind].military && !isAir(u.kind) && !isNaval(u.kind) && u.kind !== 'missile';
}

/** What share of a hit a unit takes: less for a soldier with a general of its own close by. */
export function leadership(world: World, t: Entity): number {
  if (t.type !== 'unit' || !led(t)) return 1;
  const r2 = GENERAL_RADIUS * GENERAL_RADIUS;
  for (const g of world.cache.generals) if (g.owner === t.owner && (g.x - t.x) ** 2 + (g.y - t.y) ** 2 <= r2) return 1 - LEADERSHIP_REDUCTION;
  return 1;
}

/** Seconds until this general or spy can act again (0 = ready). */
export function restLeft(world: World, u: Unit): number {
  return Math.max(0, ((u.readyAt ?? 0) - world.tick) * DT);
}

/** Forced march: every soldier of the general's side within reach (the general too) moves faster for a while. */
export function forcedMarch(world: World, g: Unit): number {
  const r2 = GENERAL_RADIUS * GENERAL_RADIUS;
  let n = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.owner !== g.owner || u.garrisonedIn || !(led(u) || u === g)) continue;
    if ((u.x - g.x) ** 2 + (u.y - g.y) ** 2 > r2) continue;
    u.marchLeft = MARCH_SECONDS;
    if (u !== g) n++;
  }
  g.readyAt = world.tick + Math.round(MARCH_COOLDOWN / DT);
  world.events.push({ kind: 'notice', player: g.owner, text: `Forced march: ${n} soldier${n === 1 ? '' : 's'} hurry on` });
  return n;
}

// ── Spies ───────────────────────────────────────────────────────────────────

/** Why a building cannot be sabotaged (null if it can). */
export function sabotageBlocker(world: World, owner: PlayerId, b: Entity | undefined): string | null {
  if (!b || b.type !== 'building' || !hostile(owner, b.owner)) return 'Choose an enemy building';
  if (b.progress < 1) return 'It is not built yet';
  if (b.kind === 'wonder') return 'Wonders are too well guarded';
  return null;
}

/** Why a unit cannot be bribed (null if it can): only enemy soldiers on land. */
export function bribeBlocker(world: World, owner: PlayerId, u: Entity | undefined): string | null {
  if (!u || u.type !== 'unit' || !hostile(owner, u.owner)) return 'Choose an enemy soldier';
  // in a spy mission any unit on land can be turned, but a spy: each side's band of spies stays fixed
  if (inSpyMission(world, owner)) {
    if (u.kind === 'spy') return 'A spy cannot be turned';
    if (isAir(u.kind) || isNaval(u.kind) || u.kind === 'missile') return 'Only units on land can be turned';
  } else if (!led(u)) return 'Only soldiers on land can be bribed';
  if (u.garrisonedIn) return 'It is inside a city';
  if (!visibleTo(u, owner)) return 'It cannot be seen';
  return null;
}

/** What it costs to bribe a soldier: its price, all in metal. */
export function bribeCost(u: Unit): Cost {
  const c = UNIT_DEFS[u.kind].cost;
  let total = 0;
  for (const r of RESOURCES) total += c[r] ?? 0;
  return { metal: Math.round(total * BRIBE_COST_FACTOR * (1 + 0.25 * u.tier)) };
}

/** What `owner` pays to bribe `u`: nothing in a spy mission, otherwise its price in metal. */
export function bribePrice(world: World, owner: PlayerId, u: Unit): Cost {
  return inSpyMission(world, owner) ? {} : bribeCost(u);
}

function toIdle(world: World, u: Unit): void {
  u.order = { type: 'idle' };
  u.vx = 0;
  u.vy = 0;
  u.homeX = u.x;
  u.homeY = u.y;
  resetNav(world, u);
}

/** A spy on its way to act: close in, wait out its rest if it must, then sabotage or bribe. */
export function stepSpy(world: World, u: Unit, o: Extract<UnitOrder, { type: 'sabotage' | 'bribe' }>): void {
  const t = world.entities.get(o.target);
  const why = o.type === 'sabotage' ? sabotageBlocker(world, u.owner, t) : bribeBlocker(world, u.owner, t);
  if (!t || why) {
    toIdle(world, u);
    return;
  }
  const gap = t.type === 'building' ? distToBuilding(t, u.x, u.y) - unitRadius(u) : Math.hypot(t.x - u.x, t.y - u.y) - unitRadius(u) - unitRadius(t);
  // in a spy mission a soldier is turned from afar; a bomb is still planted at the wall
  const far = inSpyMission(world, u.owner) && t.type === 'unit';
  if (gap > (far ? SPY_MISSION_REACH : SPY_REACH)) {
    const gx = t.type === 'building' ? Math.min(t.tx + t.size + 0.6, Math.max(t.tx - 0.6, u.x)) : t.x;
    const gy = t.type === 'building' ? Math.min(t.ty + t.size + 0.6, Math.max(t.ty - 0.6, u.y)) : t.y;
    if (!navigate(world, u, gx, gy, false)) toIdle(world, u);
    return;
  }
  u.vx = 0;
  u.vy = 0;
  if ((u.readyAt ?? 0) > world.tick) return; // resting: it waits, close by
  const p = world.players[u.owner];
  if (!p) return;
  const mission = inSpyMission(world, u.owner) ? world.battle!.spy : undefined;
  if (t.type === 'building') {
    if (mission) plantBomb(world, u, t, mission.charges);
    else sabotage(world, u, t);
  } else {
    const cost = bribePrice(world, u.owner, t);
    if ((cost.metal ?? 0) > p.stored.metal + 1e-9) {
      world.events.push({ kind: 'notice', player: u.owner, text: `A bribe needs ${cost.metal} metal` });
      toIdle(world, u);
      return;
    }
    p.stored.metal -= cost.metal ?? 0;
    const was = t.owner;
    t.owner = u.owner;
    t.target = 0;
    t.after = undefined;
    toIdle(world, t);
    world.events.push({ kind: 'notice', player: u.owner, text: 'Your spy bought an enemy soldier' });
    world.events.push({ kind: 'notice', player: was, text: 'One of your soldiers was bribed by an enemy spy' });
    if (mission) turnedAway(world, t, was, mission);
  }
  // a spy the AI sends rests longer than the player's, so the player has time to hunt it
  const rest = mission ? (p.ai ? SPY_RAID_COOLDOWN : SPY_MISSION_COOLDOWN) : SPY_COOLDOWN;
  u.readyAt = world.tick + Math.round(rest / DT);
  // in a spy mission acting gives nothing away: only a soldier close by sees the spy
  if (!mission) u.revealedUntil = world.tick + Math.round(SPY_REVEAL_SECONDS / DT);
  toIdle(world, u);
}

/**
 * A spy mission's turned unit: unnoticed by its old side for
 * TURNED_UNNOTICED_SECONDS, it walks back to the hideout. Only soldiers count
 * towards the soldiers turned.
 */
function turnedAway(world: World, t: Unit, was: PlayerId, mission: NonNullable<NonNullable<World['battle']>['spy']>): void {
  if (UNIT_DEFS[t.kind].military) mission.turned++;
  t.unnoticedBy = was;
  t.unnoticedUntil = world.tick + Math.round(TURNED_UNNOTICED_SECONDS / DT);
  const camp = world.entities.get(world.battle!.camp);
  if (!camp || camp.type !== 'building') return;
  t.order = { type: 'move', x: camp.tx + camp.size / 2, y: camp.ty + camp.size + 1.5, group: world.nextGroup++, groupSize: 1 };
  resetNav(world, t);
}

function sabotage(world: World, u: Unit, b: Building): void {
  b.disabledUntil = world.tick + Math.round(SABOTAGE_SECONDS / DT);
  const name = BUILDING_DEFS[b.kind].name;
  world.events.push({ kind: 'notice', player: u.owner, text: `Your spy sabotaged an enemy ${name}` });
  world.events.push({ kind: 'notice', player: b.owner, text: `A ${name} was sabotaged by an enemy spy` });
}

/** A spy mission's sabotage: a bomb that goes off BOMB_FUSE seconds from now. */
function plantBomb(world: World, u: Unit, b: Building, charges: { building: EntityId; owner: PlayerId; at: number }[]): void {
  charges.push({ building: b.id, owner: u.owner, at: world.tick + Math.round(BOMB_FUSE / DT) });
  const name = BUILDING_DEFS[b.kind].name;
  world.events.push({ kind: 'notice', player: u.owner, text: `Your spy planted a bomb at an enemy ${name}` });
  world.events.push({ kind: 'notice', player: b.owner, text: `An enemy spy planted a bomb at your ${name}` });
}

/**
 * Spy missions: the bombs whose fuse has run out go off, in the order they
 * were planted. Any building loses BOMB_DAMAGE of its full hit points, so a
 * third bomb finishes one (at 0 a city is reduced and any other building
 * falls, as in any battle). A bomb whose building is gone, or no longer the
 * planter's enemy, does nothing.
 */
export function updateCharges(world: World): void {
  const spy = world.battle?.spy;
  if (!spy || spy.charges.length === 0) return;
  const left: typeof spy.charges = [];
  for (const c of spy.charges) {
    if (world.tick < c.at) {
      left.push(c);
      continue;
    }
    const b = world.entities.get(c.building);
    if (!b || b.type !== 'building' || b.hp <= 0 || !hostile(c.owner, b.owner)) continue;
    b.hp = Math.max(0, b.hp - BOMB_DAMAGE * b.maxHp);
    spy.bombs++;
    const name = BUILDING_DEFS[b.kind].name;
    world.events.push({ kind: 'notice', player: c.owner, text: `Your bomb went off at an enemy ${name}` });
    world.events.push({ kind: 'notice', player: b.owner, text: `A bomb went off at your ${name}` });
  }
  spy.charges = left;
}

/** Is a building out of action (sabotaged)? */
export function disabled(world: World, b: Building): boolean {
  return (b.disabledUntil ?? -1) > world.tick;
}

// ── Scouts ──────────────────────────────────────────────────────────────────

/**
 * The middle of the nearest cell this player has not seen that has land the
 * scout can walk to (on its own stretch of land), or null when there is none.
 */
export function nextUnexplored(world: World, u: Unit): { x: number; y: number; cell: number } | null {
  const grid = world.explored[u.owner];
  if (!grid) return null;
  const { width, height } = world.map;
  const { w, h } = exploreCells(world.map);
  const region = landRegionAt(world, u.x, u.y);
  if (!region) return null;
  const danger = dangerZones(world, u.owner);
  let best: { x: number; y: number; cell: number } | null = null;
  let bestD = Infinity;
  for (let cy = 0; cy < h; cy++)
    for (let cx = 0; cx < w; cx++) {
      const c = cy * w + cx;
      if (grid[c]) continue;
      const mx = (cx + 0.5) * EXPLORE_CELL;
      const my = (cy + 0.5) * EXPLORE_CELL;
      const d = (mx - u.x) ** 2 + (my - u.y) ** 2;
      if (d >= bestD || inDanger(danger, mx, my)) continue;
      // a tile of the scout's land in the cell, the one nearest its middle
      let tile = -1;
      let tileD = Infinity;
      for (let y = cy * EXPLORE_CELL; y < Math.min(height, (cy + 1) * EXPLORE_CELL); y++)
        for (let x = cx * EXPLORE_CELL; x < Math.min(width, (cx + 1) * EXPLORE_CELL); x++) {
          const i = y * width + x;
          if (world.landRegion[i] !== region || !world.passable[i]) continue;
          const td = (x + 0.5 - mx) ** 2 + (y + 0.5 - my) ** 2;
          if (td < tileD) {
            tileD = td;
            tile = i;
          }
        }
      if (tile < 0) continue;
      bestD = d;
      best = { x: (tile % width) + 0.5, y: Math.floor(tile / width) + 0.5, cell: c };
    }
  return best;
}

/**
 * The ground round the enemy cities and forts this player has seen, where
 * their arrows reach (and a margin): x, y, r² for each. A scout keeps out
 * (and the AI keeps its spies' work outside them).
 */
export function dangerZones(world: World, player: PlayerId): number[] {
  const grid = world.explored[player];
  const out: number[] = [];
  if (!grid) return out;
  const { w } = exploreCells(world.map);
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || !hostile(player, b.owner) || b.progress < 1 || b.reduced) continue;
    const atk = BUILDING_DEFS[b.kind].attack;
    // a SAM site fires only at aircraft: no danger to anyone on the ground
    if (!atk || atk.airOnly) continue;
    const cx = b.tx + b.size / 2;
    const cy = b.ty + b.size / 2;
    if (!grid[Math.floor(cy / EXPLORE_CELL) * w + Math.floor(cx / EXPLORE_CELL)]) continue;
    const r = atk.range + b.size / 2 + 3;
    out.push(cx, cy, r * r);
  }
  return out;
}

export function inDanger(zones: readonly number[], x: number, y: number): boolean {
  for (let k = 0; k < zones.length; k += 3) if (((zones[k] as number) - x) ** 2 + ((zones[k + 1] as number) - y) ** 2 <= (zones[k + 2] as number)) return true;
  return false;
}

/** A scout exploring: on to the nearest unseen land, picking again on arrival or every few seconds. */
export function stepExplore(world: World, u: Unit, o: Extract<UnitOrder, { type: 'explore' }>): void {
  const grid = world.explored[u.owner];
  const { w } = exploreCells(world.map);
  const cell = Math.floor(o.y / EXPLORE_CELL) * w + Math.floor(o.x / EXPLORE_CELL);
  const there = (o.x - u.x) ** 2 + (o.y - u.y) ** 2 < 2.25;
  const threatened = world.tick % 10 === 1 && inDanger(dangerZones(world, u.owner), o.x, o.y);
  if (world.tick >= o.pick || there || threatened || (grid && grid[cell] && o.pick > 0)) {
    if (there && grid) grid[cell] = 1;
    const next = nextUnexplored(world, u);
    if (!next) {
      world.events.push({ kind: 'notice', player: u.owner, text: 'Your scout has seen all the land it can reach' });
      toIdle(world, u);
      return;
    }
    o.x = next.x;
    o.y = next.y;
    o.pick = world.tick + Math.round(EXPLORE_REPICK / DT);
  }
  if (!navigate(world, u, o.x, o.y, false) && grid) {
    // no way there after all: count it seen, and try elsewhere next tick
    grid[cell] = 1;
    o.pick = world.tick;
  }
}

/** Ids of a player's scouts. */
export function scoutsOf(world: World, player: PlayerId): EntityId[] {
  const out: EntityId[] = [];
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.owner === player && u.kind === 'scout' && !u.garrisonedIn) out.push(id);
  }
  return out;
}
