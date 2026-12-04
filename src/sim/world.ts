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
  START_CITIZENS,
  START_STORED,
  UNIT_DEFS,
  UNIT_TIER_SCALE,
  SPATIAL_CELL,
} from './config';
import { generateMap, type GeneratedMap } from './map/generate';
import { SpatialGrid } from './map/spatial';
import { inBounds, isLand, terrainPassable, type TileMap } from './map/tiles';
import { createRng, type Rng } from './rng';
import type {
  Age,
  AiDifficulty,
  BuildingKind,
  EntityId,
  NationKind,
  PlayerId,
  ResourceKind,
  TilePos,
  TrackKind,
  UnitKind,
} from './types';
import type { FlowField } from './units/pathfinding';
import { PathFinder } from './units/pathfinding';
import { Borders } from './territory/borders';

// ── Entities ────────────────────────────────────────────────────────────────

export type UnitOrder =
  | { type: 'idle' }
  | { type: 'move'; x: number; y: number; group: number; groupSize: number }
  | { type: 'attackMove'; x: number; y: number; group: number; groupSize: number }
  | { type: 'attack'; target: EntityId }
  | { type: 'gather'; site: EntityId }
  | { type: 'construct'; site: EntityId }
  | { type: 'garrison'; city: EntityId };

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
  /** City this unit is garrisoned inside (0 = on the map). */
  garrisonedIn: EntityId;
  /** Group id of the last move this unit arrived from (arrival contagion). */
  arrivedGroup: number;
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
  /** Skip the standard starting city and citizens (tests). */
  empty?: boolean;
  /** Sandbox: no victory or elimination checks (system tests, demos). */
  sandbox?: boolean;
}

// ── Events (transient, for the renderer / HUD) ─────────────────────────────

export type SimEvent =
  | { kind: 'attack'; from: EntityId; to: EntityId; ranged: boolean }
  | { kind: 'death'; x: number; y: number; owner: PlayerId }
  | { kind: 'reject'; player: PlayerId; reason: string }
  | { kind: 'notice'; player: PlayerId; text: string }
  | { kind: 'captured'; city: EntityId; from: PlayerId; to: PlayerId };

export interface Victory {
  winner: PlayerId;
  reason: '' | 'conquest' | 'territorial';
  territorialHolder: PlayerId;
  territorialTime: number;
}

export interface WorldCache {
  spatial: SpatialGrid;
  pathFinder: PathFinder;
  flowFields: Map<number, FlowField>;
  scratch: number[];
  scratch2: number[];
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
  /** Per-AI-player plain-data state (owned by sim/ai). */
  ai: unknown[];
  // ── derived ──
  buildingAt: Int32Array;
  passable: Uint8Array;
  passVersion: number;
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
  };
}

export function makeCache(map: TileMap): WorldCache {
  return {
    spatial: new SpatialGrid(map.width, map.height, SPATIAL_CELL),
    pathFinder: new PathFinder(map.width, map.height),
    flowFields: new Map(),
    scratch: [],
    scratch2: [],
  };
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
    ai: players.map(() => null),
    buildingAt: new Int32Array(n),
    passable: new Uint8Array(n),
    passVersion: 0,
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
  return world;
}

export function createWorld(setup: WorldSetup): World {
  const gen = setup.map ?? generateMap(setup.seed);
  const players = setup.players.map((p, i) => makePlayer(i, p));
  const world = makeWorld(setup.seed, gen, gen.starts.map((s) => ({ ...s })), players);
  world.sandbox = setup.sandbox ?? false;
  if (!setup.empty) {
    players.forEach((p, i) => {
      const s = gen.starts[i];
      if (!s) return;
      const city = placeBuilding(world, p.id, 'city', s.tx - 1, s.ty - 1, true);
      const cx = city.tx + city.size / 2;
      const cy = city.ty + city.size + 0.8;
      for (let k = 0; k < START_CITIZENS; k++) spawnUnit(world, p.id, 'citizen', cx - 2 + k, cy);
      spawnUnit(world, p.id, 'light', cx + 3.5, cy - 2);
    });
  }
  Borders.recompute(world);
  return world;
}

// ── Entity helpers ─────────────────────────────────────────────────────────

export function unitMaxHp(kind: UnitKind, tier: number): number {
  return UNIT_DEFS[kind].hp * Math.pow(UNIT_TIER_SCALE, tier);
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
  const id = world.nextId++;
  const b: Building = {
    id,
    type: 'building',
    owner,
    kind,
    tx,
    ty,
    size: def.size,
    hp: complete ? def.hp : def.hp * 0.1,
    maxHp: def.hp,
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
  };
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

/** Nearest passable tile index to (tx, ty) within `maxR` rings, or -1. Deterministic scan order. */
export function nearestPassableTile(world: World, tx: number, ty: number, maxR: number): number {
  const { width, height } = world.map;
  if (inBounds(world.map, tx, ty) && world.passable[ty * width + tx]) return ty * width + tx;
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
        if (!world.passable[i]) continue;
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
