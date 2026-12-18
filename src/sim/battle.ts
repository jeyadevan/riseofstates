/**
 * Campaign battles: a match set up from a campaign attack. Two sides, each in
 * its power's age with its research at that age's level; the defender's city
 * with an economy to match the province, its forts and its garrison; the
 * attacker's forward camp and army; the same modest stockpiles for both; and
 * a goal with a clock (see `updateBattle`). Normal matches never have one.
 */
import { BUILDING_DEFS, DT, RARE_GOODS, SPY_MISSION_SPIES, SPY_RAID_SPIES, TRACKS, UNIT_DEFS } from './config';
import { checkPlacement } from './buildings/placement';
import { promoteToLarge } from './buildings/cities';
import type { GeneratedMap } from './map/generate';
import { T_GRASS, T_WATER, terrainPassable } from './map/tiles';
import { Borders } from './territory/borders';
import { trainTier } from './units/kinds';
import { MILITARY_ROLES, type Age, type BuildingKind, type EntityId, type MilitaryRole, type PlayerId, type RareGood, type ResourceKind } from './types';
import { buildingCenter, landRegionAt, placeBuilding, removeEntity, spawnUnit, type Building, type World } from './world';

export type BattleGoal = 'conquest' | 'defence' | 'rescue' | 'spy';
export type BattleArmy = Partial<Record<MilitaryRole, number>>;

export interface BattleSide {
  age: Age;
  army: BattleArmy;
  /** Generals standing with the army: veterans, placed whatever the age. */
  generals?: number;
  /** Supply wagons standing with the army: placed whatever the age, never veterans. */
  wagons?: number;
  /** An attack carrying stores: the stockpiles are half again (rounded down). */
  supplied?: boolean;
}

/** A unit that can go back to the campaign. */
export type VeteranKind = MilitaryRole | 'general';
/** A unit a side brings onto the field. */
export type CargoKind = MilitaryRole | 'general' | 'supply';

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
  /** How far the province is built up (0 or absent: not at all): more farms, workers and stockpiles for the defender. */
  built?: number;
  good: RareGood | null;
  /** Indexed by player id. In a rescue the escort is the defender's side and the ambush the attacker's army. */
  sides: [BattleSide, BattleSide];
  /** A rescue's convoy, which belongs to the defender (the ally's units, under the player's command). */
  rescue?: RescueSetup;
}

export interface RescueSetup {
  cargo: 'supplies' | 'troops' | 'relief';
  /** Supply wagons (a supply convoy). */
  wagons: number;
  /** The ally's generals (a troop convoy). */
  generals: number;
  /** The ally's soldiers (a troop convoy). */
  troops: BattleArmy;
  /** Wagons that must arrive to win a supply convoy. */
  need: number;
}

export interface RescueState {
  cargo: 'supplies' | 'troops' | 'relief';
  need: number;
  wagons: number;
  /** The convoy's units still on the field, ascending id. */
  convoy: { id: EntityId; kind: CargoKind }[];
  /** The convoy's units that entered the city, in the order they did. */
  arrived: { id: EntityId; kind: CargoKind }[];
}

export interface BattleState {
  goal: BattleGoal;
  attacker: PlayerId;
  defender: PlayerId;
  place: string;
  limit: number;
  /** The defender's city. */
  city: EntityId;
  /** The attacker's camp city (-1 in a rescue: the ambush has none). */
  camp: EntityId;
  /** The starting armies, ascending id: only these can go back to the campaign. */
  veterans: { id: EntityId; owner: PlayerId; kind: VeteranKind }[];
  /** Added to each player's population limit, so the whole starting army fits. */
  extraPop: [number, number];
  /** The player who retreated, or -1. */
  retreated: PlayerId;
  /** A rescue's convoy: what is on the road and what has arrived. */
  rescue?: RescueState;
  /** A spy mission: what the attacker's spy has done, and its bombs still to go off. */
  spy?: SpyState;
}

export interface SpyState {
  /** Soldiers turned by bribes. */
  turned: number;
  /** Bombs that went off. */
  bombs: number;
  /** Bombs planted, each going off when the tick reaches `at`, in the order planted. */
  charges: { building: EntityId; owner: PlayerId; at: number }[];
}

/** Whether `player` has a spy on the field. */
export function spyAlive(world: World, player: PlayerId): boolean {
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.owner === player && u.kind === 'spy' && u.hp > 0) return true;
  }
  return false;
}

/** Whether `player` is the attacker in a spy mission: the side the spy-mission rules are for. */
export function inSpyMission(world: World, player: PlayerId): boolean {
  return world.battle?.goal === 'spy' && world.battle.attacker === player;
}

export const BATTLE_LIMIT: Record<BattleGoal, number> = { conquest: 2400, defence: 1800, rescue: 1200, spy: 1200 };
/** How far from the city the convoy starts (tiles). */
export const RESCUE_ROUTE = 80;
/** A convoy unit this close to the city's centre has arrived (tiles). */
export const ARRIVE_RADIUS = 6;
/** How far beside the route the ambush groups wait (tiles). */
const AMBUSH_SIDE = 12;

/** The economy a defending province stands up with, by level. */
const ECONOMY: Record<1 | 2 | 3, { farms: number; citizens: number; extra: BuildingKind[] }> = {
  1: { farms: 2, citizens: 4, extra: [] },
  2: { farms: 3, citizens: 6, extra: [] },
  3: { farms: 4, citizens: 8, extra: ['library'] },
};
/** What each level a province is built up adds: a farm, these workers and this share of the stockpiles. */
const BUILT_CITIZENS = 2;
const BUILT_STOCK = 0.15;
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

/** Free tiles to stand on, nearest (x, y) first (ties by tile index), at least `minR` from it, on land `region` when not 0. */
function standingTiles(world: World, x: number, y: number, n: number, minR = 0, region = 0): { x: number; y: number }[] {
  const { width, height } = world.map;
  const out: { i: number; d: number }[] = [];
  for (let r = 16; out.length < n && r <= 64; r *= 2) {
    out.length = 0;
    for (let ty = Math.max(0, Math.floor(y - r)); ty <= Math.min(height - 1, Math.floor(y + r)); ty++)
      for (let tx = Math.max(0, Math.floor(x - r)); tx <= Math.min(width - 1, Math.floor(x + r)); tx++) {
        const i = ty * width + tx;
        if (!world.passable[i] || world.buildingAt[i] || (region && world.landRegion[i] !== region)) continue;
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

type Placed = { id: EntityId; owner: PlayerId; kind: CargoKind };

/**
 * Stands an army on the tiles nearest (x, y), at least `minR` from it: the
 * soldiers, then `generals` generals, then `wagons` supply wagons, whatever
 * the owner's age. Returns every unit placed.
 */
function standArmy(world: World, owner: PlayerId, army: BattleArmy, x: number, y: number, minR: number, generals = 0, wagons = 0, region = 0): Placed[] {
  const p = world.players[owner]!;
  const many = <K extends CargoKind>(k: K, n: number): K[] => Array.from({ length: Math.max(0, Math.floor(n)) }, () => k);
  const kinds: CargoKind[] = [...MILITARY_ROLES.flatMap((k) => many(k, army[k] ?? 0)), ...many('general', generals), ...many('supply', wagons)];
  const spots = standingTiles(world, x, y, kinds.length, minR, region);
  return spots.map((s, k) => {
    const kind = kinds[k]!;
    const u = spawnUnit(world, owner, kind, s.x, s.y, trainTier(p, kind));
    return { id: u.id, owner, kind };
  });
}

/** The units placed that can go back to the campaign: all but the wagons. */
function veteransOf(placed: Placed[]): BattleState['veterans'] {
  return placed.flatMap((v) => (v.kind === 'supply' ? [] : [{ id: v.id, owner: v.owner, kind: v.kind }]));
}

/** Builds the battle on a fresh world shell (players made, map laid, nothing placed yet). */
export function createBattle(world: World, gen: GeneratedMap, b: BattleSetup): void {
  const att = b.attacker;
  const def = (1 - att) as PlayerId;
  world.players.forEach((p, i) => {
    const side = b.sides[i as 0 | 1];
    p.age = side.age;
    for (const t of TRACKS) p.research[t] = side.age;
    // a rescue has no stockpiles: nothing to train or build with, so it stays short
    // a spy mission's attacker has nothing either: its spy works for free
    const bare = b.goal === 'rescue' || (b.goal === 'spy' && i === att);
    const stock = bare ? { food: 0, timber: 0, metal: 0, knowledge: 0, oil: 0 } : battleStock(side.age);
    if (side.supplied) for (const r of Object.keys(stock) as ResourceKind[]) stock[r] = Math.floor(stock[r] * 1.5);
    if (i === def && b.built) for (const r of Object.keys(stock) as ResourceKind[]) stock[r] = Math.floor(stock[r] * (1 + BUILT_STOCK * b.built));
    p.stored = stock;
  });
  if (b.goal === 'rescue') return createRescue(world, gen, b);
  const sa = gen.starts[att]!;
  const sd = gen.starts[def]!;
  const city = placeBuilding(world, def, 'city', sd.tx - 1, sd.ty - 1, true);
  // the attacker's camp; in a spy mission, its hideout: a fort the spies start from (it trains nothing)
  const spy = b.goal === 'spy';
  const camp = placeBuilding(world, att, spy ? 'fort' : 'city', sa.tx - 1, sa.ty - 1, true);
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
  const base = ECONOMY[b.level];
  const built = b.built ?? 0;
  const eco = { ...base, farms: base.farms + built, citizens: base.citizens + BUILT_CITIZENS * built };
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
  if (!spy) extraPop[att] += setToWork(world, att, camp, CAMP_CITIZENS, []);
  // the garrison round its city; the attacking army in front of its camp, facing the city
  const held = b.sides[def];
  const coming = b.sides[att];
  const placed = [
    ...standArmy(world, def, held.army, cc.x + dx * 3, cc.y + dy * 3, 2, held.generals, held.wagons),
    ...standArmy(world, att, coming.army, ac.x - dx * 6, ac.y - dy * 6, 0, coming.generals, coming.wagons),
  ];
  for (const v of placed) extraPop[v.owner]++;
  const veterans = veteransOf(placed).sort((p, q) => p.id - q.id);
  // a spy mission's spies, in front of its hideout
  if (spy)
    for (const t of standingTiles(world, ac.x - dx * 3, ac.y - dy * 3, world.players[att]?.ai ? SPY_RAID_SPIES : SPY_MISSION_SPIES)) {
      spawnUnit(world, att, 'spy', t.x, t.y);
      extraPop[att]++;
    }

  world.battle = { goal: b.goal, attacker: att, defender: def, place: b.place, limit: b.limit, city: city.id, camp: camp.id, veterans, extraPop, retreated: -1 };
  if (spy) world.battle.spy = { turned: 0, bombs: 0, charges: [] };
  Borders.recompute(world);
}

/**
 * A battle's end, checked each tick in place of conquest and territory; the
 * first that holds decides: the defender's city taken, the attacker's camp
 * taken, the attacker without a single soldier, or the clock run out (the
 * defender holds). A rescue has its own rules (see `updateRescue`). A retreat
 * ends it in the command itself.
 */
export function updateBattle(world: World): void {
  const b = world.battle;
  const v = world.victory;
  if (!b || v.winner >= 0) return;
  if (b.rescue) return updateRescue(world, b, b.rescue);
  if (b.goal === 'spy') return updateSpy(world, b);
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
  if (outOfTime(world, b)) end(b.defender, 'held');
}

/**
 * A spy mission's end: the city taken by the attacker wins it; the last spy
 * dying loses it, whatever becomes of the hideout or the soldiers turned (no
 * spy is trained in a mission); so does the clock running out.
 */
function updateSpy(world: World, b: BattleState): void {
  const v = world.victory;
  const end = (winner: PlayerId, reason: 'taken' | 'exposed' | 'held') => {
    v.winner = winner;
    v.reason = reason;
  };
  const city = world.entities.get(b.city);
  if (city && city.owner === b.attacker) return end(b.attacker, 'taken');
  if (!spyAlive(world, b.attacker)) return end(b.defender, 'exposed');
  if (outOfTime(world, b)) end(b.defender, 'held');
}

/** Whether this tick ends at or past the battle's clock. */
function outOfTime(world: World, b: BattleState): boolean {
  return (world.tick + 1) * DT >= b.limit - 1e-9;
}

/**
 * A rescue's end, after the convoy units at the city have entered it: the
 * city taken loses; a supply convoy wins once `need` wagons are in (and the
 * rest of the convoy still alive comes in with them) and loses
 * once too few are left to make it; a relief column likewise, counting its
 * soldiers; a troop convoy wins when its general is
 * in and loses when he is dead; the clock running out loses. The ambush
 * wiped out ends nothing.
 */
function updateRescue(world: World, b: BattleState, r: RescueState): void {
  const v = world.victory;
  const end = (winner: PlayerId, reason: 'taken' | 'rescued' | 'ambushed' | 'late') => {
    v.winner = winner;
    v.reason = reason;
  };
  const city = world.entities.get(b.city);
  if (!city || city.type !== 'building' || city.owner !== b.defender) return end(b.attacker, 'taken');
  const cc = buildingCenter(city);
  const still: RescueState['convoy'] = [];
  for (const c of r.convoy) {
    const u = world.entities.get(c.id);
    if (!u || u.type !== 'unit' || u.owner !== b.defender || u.hp <= 0) continue;
    if (Math.hypot(u.x - cc.x, u.y - cc.y) <= ARRIVE_RADIUS) {
      r.arrived.push(c);
      removeEntity(world, c.id);
    } else still.push(c);
  }
  r.convoy = still;
  // won: the rest of the convoy still on the road comes in with it
  const rescued = () => {
    for (const c of r.convoy) {
      r.arrived.push(c);
      removeEntity(world, c.id);
    }
    r.convoy = [];
    end(b.defender, 'rescued');
  };
  if (r.cargo === 'supplies') {
    const inside = r.arrived.filter((c) => c.kind === 'supply').length;
    if (inside >= r.need) return rescued();
    if (inside + r.convoy.filter((c) => c.kind === 'supply').length < r.need) return end(b.attacker, 'ambushed');
  } else if (r.cargo === 'relief') {
    if (r.arrived.length >= r.need) return rescued();
    if (r.arrived.length + r.convoy.length < r.need) return end(b.attacker, 'ambushed');
  } else {
    if (r.arrived.some((c) => c.kind === 'general')) return rescued();
    if (!r.convoy.some((c) => c.kind === 'general')) return end(b.attacker, 'ambushed');
  }
  if (outOfTime(world, b)) end(b.attacker, 'late');
}

/** Halves an army, per kind: the first gets ceil(n / 2), the second the rest. */
function halves(army: BattleArmy): [BattleArmy, BattleArmy] {
  const a: BattleArmy = {};
  const z: BattleArmy = {};
  for (const k of MILITARY_ROLES) {
    const n = Math.max(0, Math.floor(army[k] ?? 0));
    if (n === 0) continue;
    a[k] = Math.ceil(n / 2);
    if (n - a[k] > 0) z[k] = n - a[k];
  }
  return [a, z];
}

/**
 * A rescue: the defender's city at its start, with no economy, forts or
 * citizens; the convoy and its escort RESCUE_ROUTE tiles off, towards the
 * other start; the ambush in two groups beside the route, in its middle third.
 */
function createRescue(world: World, gen: GeneratedMap, b: BattleSetup): void {
  const r = b.rescue;
  if (!r) throw new Error('A rescue needs its convoy');
  const att = b.attacker;
  const def = (1 - att) as PlayerId;
  const sa = gen.starts[att]!;
  const sd = gen.starts[def]!;
  const city = placeBuilding(world, def, 'city', sd.tx - 1, sd.ty - 1, true);
  if (b.level === 3) promoteToLarge(world, city);
  world.events.length = 0;
  Borders.recompute(world);
  const cc = buildingCenter(city);
  const len = Math.hypot(sa.tx - cc.x, sa.ty - cc.y) || 1;
  const dx = (sa.tx - cc.x) / len;
  const dy = (sa.ty - cc.y) / len;
  const { width, height } = world.map;
  const clampX = (x: number) => Math.min(width - 2, Math.max(1, x));
  const clampY = (y: number) => Math.min(height - 2, Math.max(1, y));
  // the convoy starts on the city's own land: back along the route from RESCUE_ROUTE until it is
  const home = landRegionAt(world, cc.x, cc.y);
  let sx = cc.x;
  let sy = cc.y;
  for (let d = RESCUE_ROUTE; d > 0; d--) {
    const x = clampX(cc.x + dx * d);
    const y = clampY(cc.y + dy * d);
    if (landRegionAt(world, x, y) !== home) continue;
    sx = x;
    sy = y;
    break;
  }
  // a point `t` of the way from the convoy's start to the city, `side` tiles across the route
  const along = (t: number, side: number) => ({ x: clampX(sx + (cc.x - sx) * t - dy * side), y: clampY(sy + (cc.y - sy) * t + dx * side) });

  const escort = b.sides[def];
  const convoy = standArmy(world, def, r.troops, sx, sy, 0, r.generals, r.wagons, home);
  const guard = standArmy(world, def, escort.army, sx, sy, 0, escort.generals, 0, home);
  const [first, second] = halves(b.sides[att].army);
  const g1 = along(0.45, AMBUSH_SIDE);
  const g2 = along(0.6, -AMBUSH_SIDE);
  const ambush = [...standArmy(world, att, first, g1.x, g1.y, 0, 0, 0, home), ...standArmy(world, att, second, g2.x, g2.y, 0, 0, 0, home)];

  const extraPop: [number, number] = [0, 0];
  for (const v of [...convoy, ...guard, ...ambush]) extraPop[v.owner]++;
  const veterans = veteransOf([...guard, ...ambush]).sort((p, q) => p.id - q.id);
  world.battle = {
    goal: b.goal,
    attacker: att,
    defender: def,
    place: b.place,
    limit: b.limit,
    city: city.id,
    camp: -1,
    veterans,
    extraPop,
    retreated: -1,
    rescue: { cargo: r.cargo, need: r.need, wagons: r.wagons, convoy: convoy.map((v) => ({ id: v.id, kind: v.kind })).sort((p, q) => p.id - q.id), arrived: [] },
  };
  Borders.recompute(world);
}
