/**
 * The world: one plain-data container holding all simulation state.
 *
 * Entity storage decision (Phase 2): a `Map<EntityId, Entity>` plus `ids`, an
 * ascending array of live ids. All iteration goes through `ids`, never through
 * Map insertion order, so determinism never depends on engine internals.
 *
 * Fields under `cache` are derived and rebuilt on demand; they are never
 * serialised or hashed.
 */
import {
  BUILDING_DEFS,
  DOCK_MIN_WATER,
  EXPLORE_CELL,
  SHOAL_SPACING,
  START_CITIZENS,
  START_STORED,
  UNIT_DEFS,
  SPATIAL_CELL,
  LARGE_CITY_HP,
  WARDENS_WALLS,
} from './config';
import { inFirstPart, matchMap, orbit, seatsOf, type GeneratedMap, type MapKind } from './map/generate';
import { SpatialGrid } from './map/spatial';
import { inBounds, isLand, terrainPassable, type TileMap } from './map/tiles';
import { createRng, type Rng } from './rng';
import type {
  Age,
  AiDifficulty,
  BuildingKind,
  Cost,
  EntityId,
  FarmKind,
  NationKind,
  PlayerId,
  RareGood,
  RareSite,
  ResourceKind,
  TilePos,
  TrackKind,
  UnitKind,
} from './types';
import type { FlowField } from './units/pathfinding';
import { PathFinder } from './units/pathfinding';
import { Borders } from './territory/borders';
import { tierScale } from './units/kinds';
import { rollFarmKind } from './economy/farms';
import { placeSites } from './map/sites';
import { createBattle, landlocked, type BattleSetup, type BattleState } from './battle';

// ── Entities ────────────────────────────────────────────────────────────────

/**
 * A unit's place in a marching formation: its offset from the formation's
 * centre (`ox`, `oy`), its final place on the ground (`sx`, `sy`), the pace
 * the formation keeps (its slowest unit), and the key the formation's units
 * share (group and layer).
 */
export interface FormationSlot {
  ox: number;
  oy: number;
  sx: number;
  sy: number;
  pace: number;
  key: number;
}

export type UnitOrder =
  | { type: 'idle' }
  | { type: 'move'; x: number; y: number; group: number; groupSize: number; form?: FormationSlot }
  | { type: 'attackMove'; x: number; y: number; group: number; groupSize: number; form?: FormationSlot }
  | { type: 'attack'; target: EntityId }
  | { type: 'gather'; site: EntityId }
  | { type: 'construct'; site: EntityId }
  | { type: 'garrison'; city: EntityId }
  | { type: 'fish'; shoal: number }
  /** A land unit walking to the shore at (x, y) to board a transport. */
  | { type: 'embark'; ship: EntityId; x: number; y: number }
  /** A transport sailing to (wx, wy), off the land at (x, y), to put its troops ashore and send them on to (tx, ty). */
  | { type: 'unload'; x: number; y: number; wx: number; wy: number; tx: number; ty: number }
  /**
   * A transport called to ferry troops: it waits at (wx, wy) while they
   * board (`waited` ticks so far, with some aboard), then carries them over
   * to land and sends them on to (tx, ty).
   */
  | { type: 'ferry'; wx: number; wy: number; tx: number; ty: number; waited: number }
  /** A caravan or merchant ship plying between two own cities or docks; `leg` 0 is outward to `b`. */
  | { type: 'trade'; a: EntityId; b: EntityId; leg: 0 | 1 }
  /** A scout exploring on its own: making for (x, y), the nearest land it has not seen; it picks again at `pick`. */
  | { type: 'explore'; x: number; y: number; pick: number }
  /** A spy closing on an enemy building to sabotage it, or an enemy soldier to bribe. */
  | { type: 'sabotage'; target: EntityId }
  | { type: 'bribe'; target: EntityId }
  /** A Merchant walking to rare site `site` (an index into `world.sites`) to set up camp there. */
  | { type: 'deploy'; site: number };

export interface Unit {
  id: EntityId;
  type: 'unit';
  owner: PlayerId;
  kind: UnitKind;
  x: number;
  y: number;
  /** Desired velocity this tick (tiles/s), set by behaviour, consumed by movement. */
  vx: number;
  vy: number;
  /** Actual velocity (tiles/s): it turns toward the desired one as fast as the unit can accelerate. */
  mvx: number;
  mvy: number;
  /** Position at the start of the tick, for render interpolation. */
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  tier: number;
  order: UnitOrder;
  /** Current combat target (0 = none); may differ from an explicit attack order. */
  target: EntityId;
  cooldown: number;
  /** Remaining A* waypoints as tile indices. */
  path: number[];
  /** Tile index the current path / flow field leads to (-1 = none). */
  navGoal: number;
  /** 1 = following `path`, 2 = following the flow field for `navGoal`. */
  navMode: 0 | 1 | 2;
  repathTick: number;
  /** Stuck detection: best distance-to-goal seen and when it last improved. */
  bestDist: number;
  bestDistTick: number;
  /** At a gather/construct site and contributing. */
  working: boolean;
  /** City this unit is garrisoned inside, or transport it is aboard (0 = on the map). */
  garrisonedIn: EntityId;
  /** What a unit being ferried takes up once landed (to build or gather over the water); otherwise it marches on. */
  after?: UnitOrder;
  /** Group id of the last move this unit arrived from (arrival contagion). */
  arrivedGroup: number;
  /** Generals and spies: the tick their ability can next be used. */
  readyAt?: number;
  /** Forced march: seconds left of moving faster. */
  marchLeft?: number;
  /** Spies: seen by every rival until this tick (after acting). */
  revealedUntil?: number;
  /** Spies: the players who can see it this tick, one bit each (derived each tick). */
  seenBy?: number;
  /** Spy missions: a unit just turned goes unnoticed by its old side (`unnoticedBy`) until this tick, unless it strikes first. */
  unnoticedUntil?: number;
  unnoticedBy?: PlayerId;
  /** Anchor for idle auto-acquire leash. */
  homeX: number;
  homeY: number;
}

export interface Building {
  id: EntityId;
  type: 'building';
  owner: PlayerId;
  kind: BuildingKind;
  tx: number;
  ty: number;
  size: number;
  hp: number;
  maxHp: number;
  /** Construction progress 0..1. 1 = complete. */
  progress: number;
  queue: UnitKind[];
  trainElapsed: number;
  cooldown: number;
  rallyX: number;
  rallyY: number;
  /** Workers contributing this tick (derived each tick, deterministic). */
  workers: number;
  // City state (unused by other kinds)
  tier: 0 | 1;
  reduced: boolean;
  captureBy: PlayerId;
  captureTime: number;
  /** The age the building was founded in (a wonder's look and power). */
  era: number;
  /** Sabotaged by a spy: it trains, gathers and shoots nothing until this tick. */
  disabledUntil?: number;
  /** What a farm raises, drawn when it is placed (absent on other buildings, and on farms from older saves: crops). */
  farm?: FarmKind;
  /** A trading camp's good: the good of the site it stands on. */
  good?: RareGood;
  /** What was paid for each unit in `queue` (absent on buildings that have queued nothing since rare goods): refunds return it. */
  queuePaid?: Cost[];
}

export type Entity = Unit | Building;

// ── Players ─────────────────────────────────────────────────────────────────

export interface RateInfo {
  raw: number;
  effective: number;
  cap: number;
}

export interface Player {
  id: PlayerId;
  name: string;
  nation: NationKind;
  ai: AiDifficulty | null;
  stored: Record<ResourceKind, number>;
  rates: Record<ResourceKind, RateInfo>;
  research: Record<TrackKind, number>;
  age: Age;
  eliminated: boolean;
  /** Land tiles owned (updated on border recompute). */
  territory: number;
  /** Units alive (including garrisoned), updated each tick. */
  pop: number;
  /** Bit per age: the standing, finished wonders of that age the player holds (updated each tick). */
  wonders: number;
  /** Bit per rare good (RARE_GOODS_LIST order): the goods whose bonus the player holds (updated each tick). */
  goods: number;
}

export interface PlayerSetup {
  name: string;
  nation: NationKind;
  ai?: AiDifficulty | null;
}

export interface WorldSetup {
  seed: number;
  players: PlayerSetup[];
  /** Optional pre-built map (tests). */
  map?: GeneratedMap;
  /** The kind of map to generate from the seed (default a continent). */
  mapKind?: MapKind;
  /** Skip the standard starting city and citizens (tests). */
  empty?: boolean;
  /** Sandbox: no victory or elimination checks (system tests, demos). */
  sandbox?: boolean;
  /** A campaign battle: two players, set up from the campaign (see sim/battle). */
  battle?: BattleSetup;
}

// ── Events (transient, for the renderer / HUD) ─────────────────────────────

export type SimEvent =
  | { kind: 'attack'; from: EntityId; to: EntityId; ranged: boolean }
  | { kind: 'death'; x: number; y: number; owner: PlayerId; unit?: UnitKind; /** Lost aboard a ship that sank (no body on the ground). */ aboard?: boolean }
  | { kind: 'nuke'; x: number; y: number; owner: PlayerId }
  | { kind: 'reject'; player: PlayerId; reason: string }
  | { kind: 'notice'; player: PlayerId; text: string }
  | { kind: 'captured'; city: EntityId; from: PlayerId; to: PlayerId }
  | { kind: 'trade'; x: number; y: number; owner: PlayerId; amount: number };

export interface Victory {
  winner: PlayerId;
  /** Normal matches: conquest or territorial. Campaign battles: a city taken, the defender held, the attack routed, or a retreat; a rescue: the convoy rescued, ambushed or late. */
  reason: '' | 'conquest' | 'territorial' | 'taken' | 'held' | 'routed' | 'retreat' | 'rescued' | 'ambushed' | 'late' | 'exposed';
  territorialHolder: PlayerId;
  territorialTime: number;
}

export interface WorldCache {
  spatial: SpatialGrid;
  pathFinder: PathFinder;
  flowFields: Map<number, FlowField>;
  scratch: number[];
  scratch2: number[];
  /** Marching formations this tick, by key: where their centre is, and where they are going. */
  anchors: Map<number, FormationAnchor>;
  /** Generals on the map this tick, for their leadership (derived each tick). */
  generals: Unit[];
}

export interface FormationAnchor {
  x: number;
  y: number;
  n: number;
  /** The destination tile the formation's flow field leads to (-1 = unreachable). */
  goal: number;
  tx: number;
  ty: number;
}

export interface World {
  tick: number;
  seed: number;
  rng: Rng;
  map: TileMap;
  starts: TilePos[];
  entities: Map<EntityId, Entity>;
  /** Live entity ids, ascending. The only sanctioned iteration order. */
  ids: EntityId[];
  nextId: number;
  nextGroup: number;
  players: Player[];
  victory: Victory;
  /** No victory or elimination checks. */
  sandbox: boolean;
  /** A campaign battle's goal, clock and starting armies (null in a normal match). */
  battle: BattleState | null;
  /** Per-AI-player plain-data state (owned by sim/ai). */
  ai: unknown[];
  /**
   * What each player has seen of the map, in cells of EXPLORE_CELL tiles
   * (1 = seen): scouts exploring on their own make for the nearest unseen.
   */
  explored: Uint8Array[];
  // ── derived ──
  buildingAt: Int32Array;
  passable: Uint8Array;
  passVersion: number;
  /** Water tiles ships can sail (fixed for the match). */
  navigable: Uint8Array;
  /** Connected body of water per tile (0 = land); sizes in `waterSize`, indexed by body. */
  waterBody: Int32Array;
  waterSize: number[];
  /**
   * Connected stretch of land troops can walk, per tile, by terrain alone
   * (0 = forest, mountain or water). Troops cross between stretches only by
   * transport.
   */
  landRegion: Int32Array;
  /** Fishing grounds in open water (fixed for the match), indexed by `fish` orders. */
  shoals: Shoal[];
  /** Rare sites (placed with the map; none on a map supplied by a test), indexed by `deploy` orders. */
  sites: RareSite[];
  /** Territory owner per tile (-1 = none). */
  owner: Int8Array;
  /** City id whose border claims each tile (0 = none). */
  ownerCity: Int32Array;
  bordersDirty: boolean;
  bordersVersion: number;
  landTiles: number;
  events: SimEvent[];
  stats: { borderRecomputes: number; rejected: number[] };
  cache: WorldCache;
}

// ── Construction ────────────────────────────────────────────────────────────

function emptyRates(): Record<ResourceKind, RateInfo> {
  return {
    food: { raw: 0, effective: 0, cap: 0 },
    timber: { raw: 0, effective: 0, cap: 0 },
    metal: { raw: 0, effective: 0, cap: 0 },
    knowledge: { raw: 0, effective: 0, cap: 0 },
    oil: { raw: 0, effective: 0, cap: 0 },
  };
}

export function makePlayer(id: PlayerId, setup: PlayerSetup): Player {
  return {
    id,
    name: setup.name,
    nation: setup.nation,
    ai: setup.ai ?? null,
    stored: { ...START_STORED },
    rates: emptyRates(),
    research: { military: 0, commerce: 0, civics: 0, science: 0 },
    age: 0,
    eliminated: false,
    territory: 0,
    pop: 0,
    wonders: 0,
    goods: 0,
  };
}

export function makeCache(map: TileMap): WorldCache {
  return {
    spatial: new SpatialGrid(map.width, map.height, SPATIAL_CELL),
    pathFinder: new PathFinder(map.width, map.height),
    flowFields: new Map(),
    scratch: [],
    scratch2: [],
    anchors: new Map(),
    generals: [],
  };
}

/** The explored-cell grid over a map: its width and height in cells, and their count. */
export function exploreCells(map: { width: number; height: number }): { w: number; h: number; n: number } {
  const w = Math.ceil(map.width / EXPLORE_CELL);
  const h = Math.ceil(map.height / EXPLORE_CELL);
  return { w, h, n: w * h };
}

/** Build the world shell around a map, with derived grids. */
export function makeWorld(seed: number, map: TileMap, starts: TilePos[], players: Player[]): World {
  const n = map.width * map.height;
  const world: World = {
    tick: 0,
    seed,
    rng: createRng(seed),
    map,
    starts,
    entities: new Map(),
    ids: [],
    nextId: 1,
    nextGroup: 1,
    players,
    victory: { winner: -1, reason: '', territorialHolder: -1, territorialTime: 0 },
    sandbox: false,
    battle: null,
    ai: players.map(() => null),
    explored: players.map(() => new Uint8Array(exploreCells(map).n)),
    buildingAt: new Int32Array(n),
    passable: new Uint8Array(n),
    passVersion: 0,
    navigable: new Uint8Array(n),
    waterBody: new Int32Array(n),
    waterSize: [0],
    landRegion: new Int32Array(n),
    shoals: [],
    sites: [],
    owner: new Int8Array(n).fill(-1),
    ownerCity: new Int32Array(n),
    bordersDirty: true,
    bordersVersion: 0,
    landTiles: 0,
    events: [],
    stats: { borderRecomputes: 0, rejected: players.map(() => 0) },
    cache: makeCache(map),
  };
  for (let i = 0; i < n; i++) {
    const t = map.terrain[i] as number;
    world.passable[i] = terrainPassable(t) ? 1 : 0;
    if (isLand(t)) world.landTiles++;
  }
  deriveWater(world);
  return world;
}

/** Label each connected stretch of walkable land (4-way, by terrain). */
export function deriveLand(world: World): void {
  const { width, height } = world.map;
  const n = width * height;
  const region = world.landRegion;
  region.fill(0);
  const queue = new Int32Array(n);
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (region[s] || !terrainPassable(world.map.terrain[s] as number)) continue;
    id++;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    region[s] = id;
    while (head < tail) {
      const i = queue[head++] as number;
      const x = i % width;
      const y = (i / width) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
      for (const j of nb) {
        if (j < 0 || region[j] || !terrainPassable(world.map.terrain[j] as number)) continue;
        region[j] = id;
        queue[tail++] = j;
      }
    }
  }
}

/** The stretch of land at (x, y), or 0 off the land. */
export function landRegionAt(world: World, x: number, y: number): number {
  const { width, height } = world.map;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return 0;
  return world.landRegion[ty * width + tx] as number;
}

/** Mark the sailable tiles and label each connected body of water (4-way), so harbours can tell a sea from a pond. */
export function deriveWater(world: World): void {
  const { width, height } = world.map;
  const n = width * height;
  for (let i = 0; i < n; i++) world.navigable[i] = isLand(world.map.terrain[i] as number) ? 0 : 1;
  world.waterBody.fill(0);
  world.waterSize = [0];
  const queue = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (!world.navigable[s] || world.waterBody[s]) continue;
    const id = world.waterSize.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    world.waterBody[s] = id;
    while (head < tail) {
      const i = queue[head++] as number;
      const x = i % width;
      const y = (i / width) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
      for (const j of nb) {
        if (j < 0 || !world.navigable[j] || world.waterBody[j]) continue;
        world.waterBody[j] = id;
        queue[tail++] = j;
      }
    }
    world.waterSize.push(tail);
  }
  deriveLand(world);
  deriveShoals(world);
}

/** A fishing ground: the centre of a water tile, and the body of water it lies in. */
export interface Shoal {
  x: number;
  y: number;
  body: number;
  /** Tiles to the nearest land. */
  depth: number;
}

/**
 * Fishing grounds: water two to seven tiles from shore in seas big enough
 * for a harbour, at least SHOAL_SPACING apart. Tiles are taken with their
 * images under the map's symmetry (mirrored through the centre, or turned
 * four ways round it, as the map was made), so every side gets the same grounds.
 */
function deriveShoals(world: World): void {
  const { width, height } = world.map;
  const n = width * height;
  // distance to land over the water
  const dist = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i++)
    if (!world.navigable[i]) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  while (head < tail) {
    const i = queue[head++] as number;
    const x = i % width;
    const y = (i / width) | 0;
    const nb = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
    for (const j of nb) {
      if (j < 0 || (dist[j] as number) >= 0) continue;
      dist[j] = (dist[i] as number) + 1;
      queue[tail++] = j;
    }
  }
  const shoals: Shoal[] = [];
  const s2 = SHOAL_SPACING * SHOAL_SPACING;
  const take = (i: number) => {
    const d = dist[i] as number;
    if (d < 2 || d > 7 || (world.waterSize[world.waterBody[i] as number] ?? 0) < DOCK_MIN_WATER) return;
    const x = (i % width) + 0.5;
    const y = Math.floor(i / width) + 0.5;
    for (const s of shoals) if ((s.x - x) ** 2 + (s.y - y) ** 2 < s2) return;
    shoals.push({ x, y, body: world.waterBody[i] as number, depth: d });
  };
  const seats = seatsOf(world.starts);
  for (let i = 0; i < n; i++) if (inFirstPart(i, width, height, seats)) for (const j of orbit(i, width, height, seats)) take(j);
  world.shoals = shoals;
}

export function createWorld(setup: WorldSetup): World {
  if (setup.battle) {
    const gen = matchMap(setup.seed, 'continent', 2);
    if (setup.battle.ground === 'inland') landlocked(gen);
    const world = makeWorld(setup.seed, gen, gen.starts.map((s) => ({ ...s })), setup.players.slice(0, 2).map((p, i) => makePlayer(i, p)));
    createBattle(world, gen, setup.battle);
    return world;
  }
  const gen = setup.map ?? matchMap(setup.seed, setup.mapKind, setup.players.length);
  const players = setup.players.map((p, i) => makePlayer(i, p));
  const world = makeWorld(setup.seed, gen, gen.starts.map((s) => ({ ...s })), players);
  world.sandbox = setup.sandbox ?? false;
  if (!setup.map) world.sites = placeSites(gen);
  if (!setup.empty) {
    players.forEach((p, i) => {
      const s = gen.starts[i];
      if (!s) return;
      const city = placeBuilding(world, p.id, 'city', s.tx - 1, s.ty - 1, true);
      const cx = city.tx + city.size / 2;
      const cy = city.ty + city.size + 0.8;
      for (let k = 0; k < START_CITIZENS; k++) spawnUnit(world, p.id, 'citizen', cx - 2 + k, cy);
      spawnUnit(world, p.id, 'light', cx + 3.5, cy - 2);
      // every nation starts with a scout to look about it
      spawnUnit(world, p.id, 'scout', cx - 3.5, cy - 2);
    });
  }
  Borders.recompute(world);
  return world;
}

// ── Entity helpers ─────────────────────────────────────────────────────────

export function unitMaxHp(kind: UnitKind, tier: number): number {
  return UNIT_DEFS[kind].hp * tierScale(tier);
}

/** A building's full health: Wardens' cities and forts have more. */
export function buildingMaxHp(world: World, owner: PlayerId, kind: BuildingKind, large = false): number {
  const hp = kind === 'city' && large ? LARGE_CITY_HP : BUILDING_DEFS[kind].hp;
  return (kind === 'city' || kind === 'fort') && world.players[owner]?.nation === 'wardens' ? Math.round(hp * WARDENS_WALLS) : hp;
}

export function spawnUnit(world: World, owner: PlayerId, kind: UnitKind, x: number, y: number, tier = 0): Unit {
  const id = world.nextId++;
  const maxHp = unitMaxHp(kind, tier);
  const unit: Unit = {
    id,
    type: 'unit',
    owner,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    mvx: 0,
    mvy: 0,
    px: x,
    py: y,
    hp: maxHp,
    maxHp,
    tier,
    order: { type: 'idle' },
    target: 0,
    cooldown: 0,
    path: [],
    navGoal: -1,
    navMode: 0,
    repathTick: 0,
    bestDist: Infinity,
    bestDistTick: 0,
    working: false,
    garrisonedIn: 0,
    arrivedGroup: 0,
    homeX: x,
    homeY: y,
  };
  world.entities.set(id, unit);
  world.ids.push(id);
  return unit;
}

export function placeBuilding(
  world: World,
  owner: PlayerId,
  kind: BuildingKind,
  tx: number,
  ty: number,
  complete: boolean,
): Building {
  const def = BUILDING_DEFS[kind];
  const maxHp = buildingMaxHp(world, owner, kind);
  const id = world.nextId++;
  const b: Building = {
    id,
    type: 'building',
    owner,
    kind,
    tx,
    ty,
    size: def.size,
    hp: complete ? maxHp : maxHp * 0.1,
    maxHp,
    progress: complete ? 1 : 0,
    queue: [],
    trainElapsed: 0,
    cooldown: 0,
    rallyX: -1,
    rallyY: -1,
    workers: 0,
    tier: 0,
    reduced: false,
    captureBy: -1,
    captureTime: 0,
    era: world.players[owner]?.age ?? 0,
  };
  if (kind === 'farm') b.farm = rollFarmKind(world.rng);
  world.entities.set(id, b);
  world.ids.push(id);
  setFootprint(world, b, id);
  if (kind === 'city' && complete) world.bordersDirty = true;
  evictUnitsFrom(world, b);
  return b;
}

function setFootprint(world: World, b: Building, value: EntityId): void {
  const { width } = world.map;
  for (let y = b.ty; y < b.ty + b.size; y++)
    for (let x = b.tx; x < b.tx + b.size; x++) {
      if (!inBounds(world.map, x, y)) continue;
      const i = y * width + x;
      world.buildingAt[i] = value;
      world.passable[i] = value === 0 && terrainPassable(world.map.terrain[i] as number) ? 1 : 0;
    }
  world.passVersion++;
}

/** Push any unit standing on a new building's footprint to the nearest free tile. */
function evictUnitsFrom(world: World, b: Building): void {
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn) continue;
    const tx = Math.floor(u.x);
    const ty = Math.floor(u.y);
    if (tx >= b.tx && ty >= b.ty && tx < b.tx + b.size && ty < b.ty + b.size) {
      const free = nearestPassableTile(world, tx, ty, 8);
      if (free >= 0) {
        u.x = (free % world.map.width) + 0.5;
        u.y = Math.floor(free / world.map.width) + 0.5;
        u.px = u.x;
        u.py = u.y;
        u.path.length = 0;
        u.navGoal = -1;
      }
    }
  }
}

export function removeEntity(world: World, id: EntityId): void {
  const e = world.entities.get(id);
  if (!e) return;
  world.entities.delete(id);
  const k = world.ids.indexOf(id);
  if (k >= 0) world.ids.splice(k, 1);
  if (e.type === 'building') setFootprint(world, e, 0);
}

/** The rare site covering tile (tx, ty), as an index into `world.sites`, or -1. */
export function siteAt(world: World, tx: number, ty: number): number {
  for (let i = 0; i < world.sites.length; i++) {
    const s = world.sites[i] as RareSite;
    if (tx >= s.tx && ty >= s.ty && tx < s.tx + 2 && ty < s.ty + 2) return i;
  }
  return -1;
}

/** The building standing on rare site `i` (its trading camp), or null. */
export function siteCamp(world: World, i: number): Building | null {
  const s = world.sites[i];
  if (!s) return null;
  const id = world.buildingAt[s.ty * world.map.width + s.tx] as number;
  const b = id ? world.entities.get(id) : undefined;
  return b && b.type === 'building' ? b : null;
}

export function getUnit(world: World, id: EntityId): Unit | undefined {
  const e = world.entities.get(id);
  return e && e.type === 'unit' ? e : undefined;
}

export function getBuilding(world: World, id: EntityId): Building | undefined {
  const e = world.entities.get(id);
  return e && e.type === 'building' ? e : undefined;
}

export function buildingCenter(b: Building): { x: number; y: number } {
  return { x: b.tx + b.size / 2, y: b.ty + b.size / 2 };
}

/** Distance from a point to a building's footprint rectangle (0 inside). */
export function distToBuilding(b: Building, x: number, y: number): number {
  const dx = Math.max(b.tx - x, 0, x - (b.tx + b.size));
  const dy = Math.max(b.ty - y, 0, y - (b.ty + b.size));
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Nearest passable tile index to (tx, ty) within `maxR` rings, or -1. Deterministic scan order.
 * `grid` picks the layer: land (default) or `world.navigable` for ships.
 */
export function nearestPassableTile(world: World, tx: number, ty: number, maxR: number, grid: Uint8Array = world.passable): number {
  const { width, height } = world.map;
  if (inBounds(world.map, tx, ty) && grid[ty * width + tx]) return ty * width + tx;
  for (let r = 1; r <= maxR; r++) {
    let best = -1;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = tx + dx;
        const y = ty + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = y * width + x;
        if (!grid[i]) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    if (best >= 0) return best;
  }
  return -1;
}

export function hostile(a: PlayerId, b: PlayerId): boolean {
  return a !== b && a >= 0 && b >= 0;
}

export function isMilitary(u: Unit): boolean {
  return UNIT_DEFS[u.kind].military;
}

export function citiesOf(world: World, player: PlayerId): Building[] {
  const out: Building[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'building' && e.kind === 'city' && e.owner === player) out.push(e);
  }
  return out;
}

export function emit(world: World, ev: SimEvent): void {
  world.events.push(ev);
}
