/**
 * Campaign battles: a match set up from a campaign attack. Two sides, each in
 * its power's age with its research at that age's level; the defender's city
 * with an economy to match the province, its forts and its garrison; the
 * attacker's forward camp and army; the same modest stockpiles for both; and
 * a goal with a clock (see `updateBattle`). Normal matches never have one.
 */
import { BUILDING_DEFS, DT, RARE_GOODS, TRACKS, UNIT_DEFS } from './config';
import { checkPlacement } from './buildings/placement';
import { promoteToLarge } from './buildings/cities';
import type { GeneratedMap } from './map/generate';
import { T_GRASS, T_WATER, terrainPassable } from './map/tiles';
import { Borders } from './territory/borders';
import { trainTier } from './units/kinds';
import { MILITARY_ROLES, type Age, type BuildingKind, type EntityId, type MilitaryRole, type PlayerId, type RareGood, type ResourceKind } from './types';
import { buildingCenter, placeBuilding, spawnUnit, type Building, type World } from './world';

export type BattleGoal = 'conquest' | 'defence';
export type BattleArmy = Partial<Record<MilitaryRole, number>>;

export interface BattleSide {
  age: Age;
  army: BattleArmy;
}

export interface BattleSetup {
  goal: BattleGoal;
  /** 0 or 1; the defender is the other. */
  attacker: PlayerId;
  /** The province's name, for the goal text. */
  place: string;
  /** Seconds: BATTLE_LIMIT by goal. */
  limit: number;
  ground: 'coastal' | 'inland';
  level: 1 | 2 | 3;
  /** 0..3 fort buildings for the defender. */
  forts: number;
  good: RareGood | null;
  /** Indexed by player id. */
  sides: [BattleSide, BattleSide];
}

export interface BattleState {
  goal: BattleGoal;
  attacker: PlayerId;
  defender: PlayerId;
  place: string;
  limit: number;
  /** The defender's city. */
  city: EntityId;
  /** The attacker's camp city. */
  camp: EntityId;
  /** The starting armies, ascending id: only these can go back to the campaign. */
  veterans: { id: EntityId; owner: PlayerId; kind: MilitaryRole }[];
  /** Added to each player's population limit, so the whole starting army fits. */
  extraPop: [number, number];
  /** The player who retreated, or -1. */
  retreated: PlayerId;
}

export const BATTLE_LIMIT: Record<BattleGoal, number> = { conquest: 2400, defence: 1800 };

/** The economy a defending province stands up with, by level. */
const ECONOMY: Record<1 | 2 | 3, { farms: number; citizens: number; extra: BuildingKind[] }> = {
  1: { farms: 2, citizens: 4, extra: [] },
  2: { farms: 3, citizens: 6, extra: [] },
  3: { farms: 4, citizens: 8, extra: ['library'] },
};
const CAMP_CITIZENS = 3;
/** How far from its city the defender's buildings may go (tiles). */
const BUILD_REACH = 16;

/** Starting stockpiles: modest, by age, the same for both sides. */
export function battleStock(age: Age): Record<ResourceKind, number> {
  return {
    food: 300 + 100 * age,
    timber: 300 + 100 * age,
    metal: age >= 1 ? 200 + 75 * age : 0,
    knowledge: age >= 1 ? 150 + 50 * age : 0,
    oil: age >= 5 ? 200 : 0,
  };
}

/** Inland ground: the map's water becomes grassland (the map stays symmetric). */
export function landlocked(map: GeneratedMap): void {
  for (let i = 0; i < map.terrain.length; i++) if (map.terrain[i] === T_WATER) map.terrain[i] = T_GRASS;
}

/** Free tiles to stand on, nearest (x, y) first (ties by tile index), at least `minR` from it. */
function standingTiles(world: World, x: number, y: number, n: number, minR = 0): { x: number; y: number }[] {
  const { width, height } = world.map;
  const out: { i: number; d: number }[] = [];
  for (let r = 16; out.length < n && r <= 64; r *= 2) {
    out.length = 0;
    for (let ty = Math.max(0, Math.floor(y - r)); ty <= Math.min(height - 1, Math.floor(y + r)); ty++)
      for (let tx = Math.max(0, Math.floor(x - r)); tx <= Math.min(width - 1, Math.floor(x + r)); tx++) {
        const i = ty * width + tx;
        if (!world.passable[i] || world.buildingAt[i]) continue;
        const d = (tx + 0.5 - x) ** 2 + (ty + 0.5 - y) ** 2;
        if (d < minR * minR) continue;
        out.push({ i, d });
      }
  }
  out.sort((a, b) => a.d - b.d || a.i - b.i);
  return out.slice(0, n).map(({ i }) => ({ x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 }));
}

/** The nearest spot to (x, y), within `reach`, where `ok` accepts a building's top-left tile. */
function nearestSpot(world: World, x: number, y: number, reach: number, ok: (tx: number, ty: number) => boolean): { tx: number; ty: number } | null {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let r = 0; r <= reach; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (ok(cx + dx, cy + dy)) return { tx: cx + dx, ty: cy + dy };
      }
  return null;
}

/** Open land for a footprint, with a tile's margin all round, and no rare site on it. */
function openFootprint(world: World, tx: number, ty: number, size: number): boolean {
  const { width, height } = world.map;
  if (tx < 1 || ty < 1 || tx + size >= width || ty + size >= height) return false;
  for (let y = ty - 1; y <= ty + size; y++)
    for (let x = tx - 1; x <= tx + size; x++) {
      const i = y * width + x;
      if (!world.passable[i] || world.buildingAt[i]) return false;
      if (world.sites.some((s) => x >= s.tx && x < s.tx + 2 && y >= s.ty && y < s.ty + 2)) return false;
    }
  return true;
}

/** Spreads citizens over the economy buildings, round the city. */
function setToWork(world: World, owner: PlayerId, city: Building, count: number, work: Building[]): number {
  const c = buildingCenter(city);
  const spots = standingTiles(world, c.x, c.y + city.size / 2 + 1, count);
  spots.forEach((s, k) => {
    const u = spawnUnit(world, owner, 'citizen', s.x, s.y);
    const site = work[k % Math.max(1, work.length)];
    if (site) u.order = { type: 'gather', site: site.id };
  });
  return spots.length;
}

/** Stands an army on the tiles nearest (x, y), at least `minR` from it; returns the veterans. */
function standArmy(world: World, owner: PlayerId, army: BattleArmy, x: number, y: number, minR: number): BattleState['veterans'] {
  const p = world.players[owner]!;
  const kinds = MILITARY_ROLES.flatMap((k) => Array.from({ length: Math.max(0, Math.floor(army[k] ?? 0)) }, () => k));
  const spots = standingTiles(world, x, y, kinds.length, minR);
  return spots.map((s, k) => {
    const kind = kinds[k] as MilitaryRole;
    const u = spawnUnit(world, owner, kind, s.x, s.y, trainTier(p, kind));
    return { id: u.id, owner, kind };
  });
}

/** Builds the battle on a fresh world shell (players made, map laid, nothing placed yet). */
export function createBattle(world: World, gen: GeneratedMap, b: BattleSetup): void {
  const att = b.attacker;
  const def = (1 - att) as PlayerId;
  world.players.forEach((p, i) => {
    const side = b.sides[i as 0 | 1];
    p.age = side.age;
    for (const t of TRACKS) p.research[t] = side.age;
    p.stored = battleStock(side.age);
  });
  const sa = gen.starts[att]!;
  const sd = gen.starts[def]!;
  const city = placeBuilding(world, def, 'city', sd.tx - 1, sd.ty - 1, true);
  const camp = placeBuilding(world, att, 'city', sa.tx - 1, sa.ty - 1, true);
  if (b.level === 3) promoteToLarge(world, city);
  world.events.length = 0;
  Borders.recompute(world);
  const cc = buildingCenter(city);
  const ac = buildingCenter(camp);
  // the way from the city towards the attacker, and across it (no trig: plain vectors)
  const len = Math.hypot(ac.x - cc.x, ac.y - cc.y) || 1;
  const dx = (ac.x - cc.x) / len;
  const dy = (ac.y - cc.y) / len;

  // its forts first (the ground facing the attacker is theirs), 5 to 9 tiles out, spread across the way in
  const fortSize = BUILDING_DEFS.fort.size;
  for (let k = 0; k < Math.min(3, Math.max(0, b.forts)); k++) {
    const spread = (k - 1) * 5;
    const fx = cc.x + dx * 7 - dy * spread - fortSize / 2;
    const fy = cc.y + dy * 7 + dx * spread - fortSize / 2;
    const at = nearestSpot(world, fx, fy, 6, (tx, ty) => {
      const d = Math.hypot(tx + fortSize / 2 - cc.x, ty + fortSize / 2 - cc.y);
      return d >= 5 && d <= 9 && openFootprint(world, tx, ty, fortSize);
    });
    if (at) placeBuilding(world, def, 'fort', at.tx, at.ty, true);
  }

  // the defender's economy, each building on the nearest spot the rules accept
  const eco = ECONOMY[b.level];
  const kinds: BuildingKind[] = [...Array.from({ length: eco.farms }, () => 'farm' as const), 'woodcutter', 'mine', ...eco.extra];
  const work: Building[] = [];
  for (const kind of kinds) {
    if (BUILDING_DEFS[kind].minAge > world.players[def]!.age) continue;
    const at = nearestSpot(world, cc.x, cc.y, BUILD_REACH, (tx, ty) => checkPlacement(world, def, kind, tx, ty).ok && openFootprint(world, tx, ty, BUILDING_DEFS[kind].size));
    if (!at) continue;
    const bld = placeBuilding(world, def, kind, at.tx, at.ty, true);
    if (kind !== 'library') work.push(bld);
  }

  // the province's rare site, with the defender's camp on it once its age pays the good
  if (b.good) {
    const at = nearestSpot(world, cc.x - dx * 8, cc.y - dy * 8, 22, (tx, ty) => {
      const d = Math.hypot(tx + 1 - cc.x, ty + 1 - cc.y);
      return d >= 6 && d <= 14 && openFootprint(world, tx, ty, 2) && terrainPassable(world.map.terrain[ty * world.map.width + tx] as number);
    });
    if (at) {
      world.sites.push({ good: b.good, tx: at.tx, ty: at.ty });
      if (world.players[def]!.age >= RARE_GOODS[b.good].age) {
        const campOnSite = placeBuilding(world, def, 'tradingCamp', at.tx, at.ty, true);
        campOnSite.good = b.good;
      }
    }
  }

  const extraPop: [number, number] = [0, 0];
  extraPop[def] += setToWork(world, def, city, eco.citizens, work);
  extraPop[att] += setToWork(world, att, camp, CAMP_CITIZENS, []);
  // the garrison round its city; the attacking army in front of its camp, facing the city
  const veterans = [
    ...standArmy(world, def, b.sides[def].army, cc.x + dx * 3, cc.y + dy * 3, 2),
    ...standArmy(world, att, b.sides[att].army, ac.x - dx * 6, ac.y - dy * 6, 0),
  ].sort((p, q) => p.id - q.id);
  for (const v of veterans) extraPop[v.owner]++;

  world.battle = { goal: b.goal, attacker: att, defender: def, place: b.place, limit: b.limit, city: city.id, camp: camp.id, veterans, extraPop, retreated: -1 };
  Borders.recompute(world);
}

/**
 * A battle's end, checked each tick in place of conquest and territory; the
 * first that holds decides: the defender's city taken, the attacker's camp
 * taken, the attacker without a single soldier, or the clock run out (the
 * defender holds). A retreat ends it in the command itself.
 */
export function updateBattle(world: World): void {
  const b = world.battle;
  const v = world.victory;
  if (!b || v.winner >= 0) return;
  const end = (winner: PlayerId, reason: 'taken' | 'held' | 'routed') => {
    v.winner = winner;
    v.reason = reason;
  };
  const city = world.entities.get(b.city);
  if (!city || city.owner !== b.defender) return end(b.attacker, 'taken');
  const camp = world.entities.get(b.camp);
  if (!camp || camp.owner !== b.attacker) return end(b.defender, 'taken');
  let soldiers = false;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.owner === b.attacker && UNIT_DEFS[u.kind].military) {
      soldiers = true;
      break;
    }
  }
  if (!soldiers) return end(b.defender, 'routed');
  // checked before the tick count moves on: this tick ends at (tick + 1) × DT
  if ((world.tick + 1) * DT >= b.limit - 1e-9) end(b.defender, 'held');
}
