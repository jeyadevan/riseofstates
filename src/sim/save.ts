/**
 * Save and load (Phase 11): a save is the match setup, a full snapshot of the
 * world's state, and the command log, as JSON.
 *
 * The snapshot holds every authoritative field. Tile grids are run-length
 * encoded. Grids that follow from the entities (`buildingAt`, `passable`) and
 * the caches are rebuilt on load, never stored. Events are transient and
 * start empty. The command log lets a save be checked or replayed from the
 * setup, and the commands issued since the last tick are kept, so they still
 * apply.
 *
 * `hashWorld` hashes a canonical form (sorted keys, exact numbers, every grid)
 * of the same state, so "a save reloaded produces an identical world hash" is
 * a real check on both the snapshot and the rebuild.
 */
import type { GeneratedMap } from './map/generate';
import { terrainPassable } from './map/tiles';
import { openLand, seatsOf } from './map/generate';
import { fnv1a } from './hash';
import { updateGoods } from './economy/rare';
import { Session, type LoggedCommand } from './session';
import type { EntityId, RareSite, TilePos } from './types';
import type { BattleState } from './battle';
import { deriveWater, exploreCells, makeCache, type Entity, type Player, type Victory, type World, type WorldSetup } from './world';

export const SAVE_FORMAT = 'rise-of-states-save';
export const SAVE_VERSION = 3; // 2: eight ages, oil, aircraft and missiles; 3: the central sea and ships

/** Run-length encoding: [value, count, value, count, …]. */
type Rle = number[];

interface SavedMap {
  width: number;
  height: number;
  terrain: Rle;
}

interface SavedSetup extends Omit<WorldSetup, 'map'> {
  map?: SavedMap & { seed: number; starts: TilePos[] };
}

interface SavedWorld {
  tick: number;
  seed: number;
  rng: { state: number };
  map: SavedMap;
  starts: TilePos[];
  /** In ascending id order. */
  entities: Entity[];
  nextId: number;
  nextGroup: number;
  players: Player[];
  victory: Victory;
  sandbox: boolean;
  /** A campaign battle's state; absent in normal matches and in saves from before battles. */
  battle?: BattleState;
  ai: unknown[];
  /** Absent in saves from before scouts explored. */
  explored?: Rle[];
  /** Absent in saves from before rare sites. */
  sites?: RareSite[];
  passVersion: number;
  owner: Rle;
  ownerCity: Rle;
  bordersDirty: boolean;
  bordersVersion: number;
  landTiles: number;
  stats: World['stats'];
}

interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  setup: SavedSetup;
  world: SavedWorld;
  log: LoggedCommand[];
  pending: LoggedCommand[];
}

// ── Encoding helpers ───────────────────────────────────────────────────────

function rle(values: ArrayLike<number>): Rle {
  const out: Rle = [];
  let i = 0;
  while (i < values.length) {
    const v = values[i] as number;
    let n = 1;
    while (i + n < values.length && values[i + n] === v) n++;
    out.push(v, n);
    i += n;
  }
  return out;
}

function unrle<T extends Uint8Array | Int8Array | Int32Array>(data: Rle, into: T): T {
  let at = 0;
  for (let k = 0; k + 1 < data.length; k += 2) {
    const v = data[k] as number;
    const n = data[k + 1] as number;
    into.fill(v, at, at + n);
    at += n;
  }
  if (at !== into.length) throw new Error('Save is damaged: a tile grid has the wrong size');
  return into;
}

/** JSON has no Infinity, NaN or −0; carry them as tagged strings. */
function encodeNumber(_key: string, value: unknown): unknown {
  if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) return { $num: Object.is(value, -0) ? '-0' : String(value) };
  return value;
}

function decodeNumber(_key: string, value: unknown): unknown {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    if (typeof o.$num === 'string' && Object.keys(o).length === 1) return Number(o.$num);
  }
  return value;
}

/** Deep copy through JSON so the snapshot shares nothing with the live world. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, encodeNumber), decodeNumber) as T;
}

// ── World ↔ snapshot ───────────────────────────────────────────────────────

export function serializeWorld(world: World): SavedWorld {
  const entities: Entity[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e) entities.push(e);
  }
  return plain({
    tick: world.tick,
    seed: world.seed,
    rng: { state: world.rng.state },
    map: { width: world.map.width, height: world.map.height, terrain: rle(world.map.terrain) },
    starts: world.starts,
    entities,
    nextId: world.nextId,
    nextGroup: world.nextGroup,
    players: world.players,
    victory: world.victory,
    sandbox: world.sandbox,
    // written only in a battle, so a normal match's save and hash are as before
    ...(world.battle ? { battle: world.battle } : {}),
    ai: world.ai,
    explored: world.explored.map((e) => rle(e)),
    sites: world.sites,
    passVersion: world.passVersion,
    owner: rle(world.owner),
    ownerCity: rle(world.ownerCity),
    bordersDirty: world.bordersDirty,
    bordersVersion: world.bordersVersion,
    landTiles: world.landTiles,
    stats: world.stats,
  });
}

export function deserializeWorld(saved: SavedWorld): World {
  const s = plain(saved);
  const { width, height } = s.map;
  const n = width * height;
  const map = { width, height, terrain: unrle(s.map.terrain, new Uint8Array(n)) };
  // saves from when troops walked through forest: clear tracks to any land the woods now shut in
  if (s.starts[0]) openLand(map, s.starts[0], seatsOf(s.starts));
  const entities = new Map<EntityId, Entity>();
  for (const e of s.entities) {
    // saves from before units carried momentum start them at rest
    if (e.type === 'unit') {
      e.mvx ??= 0;
      e.mvy ??= 0;
    } else e.era ??= 0;
    entities.set(e.id, e);
  }
  const world: World = {
    tick: s.tick,
    seed: s.seed,
    rng: s.rng,
    map,
    starts: s.starts,
    entities,
    ids: s.entities.map((e) => e.id),
    nextId: s.nextId,
    nextGroup: s.nextGroup,
    players: s.players.map((p) => ({ ...p, wonders: p.wonders ?? 0, goods: p.goods ?? 0 })),
    victory: s.victory,
    sandbox: s.sandbox,
    battle: s.battle ?? null,
    ai: s.ai,
    explored: s.players.map((_, i) => {
      const grid = new Uint8Array(exploreCells(map).n);
      const e = s.explored?.[i];
      return e ? unrle(e, grid) : grid;
    }),
    buildingAt: new Int32Array(n),
    passable: new Uint8Array(n),
    passVersion: s.passVersion,
    navigable: new Uint8Array(n),
    waterBody: new Int32Array(n),
    waterSize: [0],
    landRegion: new Int32Array(n),
    shoals: [],
    sites: s.sites ?? [],
    owner: unrle(s.owner, new Int8Array(n)),
    ownerCity: unrle(s.ownerCity, new Int32Array(n)),
    bordersDirty: s.bordersDirty,
    bordersVersion: s.bordersVersion,
    landTiles: s.landTiles,
    events: [],
    stats: s.stats,
    cache: makeCache(map),
  };
  deriveWater(world);
  // Derived grids: terrain first, then every building footprint.
  for (let i = 0; i < n; i++) world.passable[i] = terrainPassable(map.terrain[i] as number) ? 1 : 0;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building') continue;
    for (let y = b.ty; y < b.ty + b.size; y++)
      for (let x = b.tx; x < b.tx + b.size; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        world.buildingAt[y * width + x] = b.id;
        world.passable[y * width + x] = 0;
      }
  }
  updateGoods(world);
  return world;
}

// ── Hash ───────────────────────────────────────────────────────────────────

/** Deterministic text for any plain value: sorted keys, exact numbers. */
function canonical(value: unknown, out: string[]): void {
  if (typeof value === 'number') out.push(Object.is(value, -0) ? '-0' : String(value));
  else if (value === null || typeof value !== 'object') out.push(JSON.stringify(value) ?? 'undefined');
  else if (Array.isArray(value)) {
    out.push('[');
    for (const v of value) {
      canonical(v, out);
      out.push(',');
    }
    out.push(']');
  } else {
    const o = value as Record<string, unknown>;
    out.push('{');
    for (const k of Object.keys(o).sort()) {
      out.push(k, ':');
      canonical(o[k], out);
      out.push(',');
    }
    out.push('}');
  }
}

/** Hash of all authoritative world state plus the derived tile grids. Excludes events and caches. */
export function hashWorld(world: World): string {
  const out: string[] = [];
  canonical(serializeWorld(world), out);
  out.push('|buildingAt', rle(world.buildingAt).join(','), '|passable', rle(world.passable).join(','));
  return fnv1a(out.join(''));
}

// ── Session ↔ file ─────────────────────────────────────────────────────────

function saveSetup(setup: WorldSetup): SavedSetup {
  const { map, ...rest } = setup;
  const out: SavedSetup = plain(rest);
  if (map) out.map = { seed: map.seed, starts: plain(map.starts), width: map.width, height: map.height, terrain: rle(map.terrain) };
  return out;
}

function loadSetup(saved: SavedSetup): WorldSetup {
  const { map, ...rest } = saved;
  if (!map) return rest;
  const gen: GeneratedMap = {
    seed: map.seed,
    starts: map.starts,
    width: map.width,
    height: map.height,
    terrain: unrle(map.terrain, new Uint8Array(map.width * map.height)),
  };
  return { ...rest, map: gen };
}

/** The whole match (setup, world snapshot, command log) as JSON text. */
export function saveGame(session: Session): string {
  const file: SaveFile = {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    setup: saveSetup(session.setup),
    world: serializeWorld(session.world),
    log: plain(session.log),
    pending: plain([...session.pendingCommands]),
  };
  return JSON.stringify(file, encodeNumber);
}

/** Restore a match saved by `saveGame`. Throws with a readable reason if the text is not a usable save. */
export function loadGame(text: string): Session {
  let file: Partial<SaveFile>;
  try {
    file = JSON.parse(text, decodeNumber) as Partial<SaveFile>;
  } catch {
    throw new Error('This file is not a Rise of States save (it is not valid JSON)');
  }
  if (file === null || typeof file !== 'object' || file.format !== SAVE_FORMAT || !file.setup || !file.world)
    throw new Error('This file is not a Rise of States save');
  if (file.version !== SAVE_VERSION)
    throw new Error(`This save is from version ${String(file.version)}; this game reads version ${SAVE_VERSION}`);
  return new Session(loadSetup(file.setup), deserializeWorld(file.world), file.log ?? [], file.pending ?? []);
}
