/**
 * Every tunable number in the game lives here. Tuning must be a one-file edit.
 * Values marked "spec" come straight from rts-build-plan.md §3; everything
 * else is a v1 choice where the spec was silent.
 */
import type { Age, BuildingKind, Cost, ResourceKind, TrackKind, UnitKind } from './types';

// ── Loop ────────────────────────────────────────────────────────────────────
export const TICK_RATE = 20; // spec: ticks/second
export const TICK_MS = 1000 / TICK_RATE;
export const DT = 1 / TICK_RATE; // seconds per tick
export const MAX_TICKS_PER_FRAME = 5; // spec: catch-up cap

// ── Map ─────────────────────────────────────────────────────────────────────
export const MAP_WIDTH = 128; // spec
export const MAP_HEIGHT = 128; // spec
export const TILE_PX = 32; // spec: px per tile at zoom 1
export const MIN_ZOOM = 0.5; // spec
export const MAX_ZOOM = 2.0; // spec
export const START_INSET = 22; // tiles from the corner to each start city
export const SPATIAL_CELL = 4; // tiles per spatial-grid cell

// ── Economy ─────────────────────────────────────────────────────────────────
export const START_STORED: Record<ResourceKind, number> = { food: 300, timber: 300, metal: 0, knowledge: 0 };
export const COMMERCE_BASE = 100; // spec: per resource, per minute
export const COMMERCE_PER_LEVEL = 100; // spec
export const COMMERCE_MAX = 500; // spec
/** Knowledge has its own cap, not governed by Commerce (spec). It grows with age. */
export const KNOWLEDGE_CAP_BASE = 100;
export const KNOWLEDGE_CAP_PER_AGE = 50;
/** Per-worker gather rate, resource units per minute. */
export const WORKER_RATE: Record<ResourceKind, number> = { food: 25, timber: 25, metal: 25, knowledge: 20 };
/** Resources unlocked later than Ancient (spec: metal + knowledge at Classical). */
export const RESOURCE_MIN_AGE: Record<ResourceKind, Age> = { food: 0, timber: 0, metal: 1, knowledge: 1 };
/** How close (tiles, to the footprint edge) a worker must be to work a site. */
export const WORK_DISTANCE = 1.25;
/** How far from a woodcutter/mine footprint the matching terrain may be. */
export const RESOURCE_ADJACENCY = 2;

// ── Territory & cities ─────────────────────────────────────────────────────
export const BORDER_RADIUS_BASE = 12; // spec
export const BORDER_RADIUS_PER_CIVICS = 2; // spec
export const LARGE_CITY_RADIUS_BONUS = 4; // spec
export const CITY_LIMIT_BASE = 2; // spec
export const CITY_LIMIT_PER_CIVICS = 1; // spec
export const CITY_LIMIT_MAX = 6; // spec
export const CITY_MIN_SPACING = 8; // tiles between city centres
export const SMALL_CITY_HP = 1500; // spec
export const LARGE_CITY_HP = 2500; // spec
export const SMALL_CITY_GARRISON = 8; // spec
export const LARGE_CITY_GARRISON = 15; // spec
export const LARGE_CITY_KINDS = 5; // spec: distinct building kinds in radius
export const LARGE_CITY_MIN_AGE: Age = 2; // spec: Medieval unlocks the Large City upgrade
export const CITY_TIER_CHECK_TICKS = 20; // how often tiers are re-evaluated
export const CITY_REGEN_PER_SEC = 4; // HP/s when no hostile army is near
export const REDUCED_RECOVER_FRACTION = 0.25; // a reduced city recovers at this HP fraction

// ── City capture ───────────────────────────────────────────────────────────
export const CAPTURE_MIN_UNITS = 3; // spec
export const CAPTURE_SECONDS = 10; // spec
/** "Inside its radius" for occupation: the capture zone around the city centre. */
export const CAPTURE_RADIUS = 8;
export const CAPTURED_HP_FRACTION = 0.5; // spec (Legion keeps full HP)

// ── Research & ages ────────────────────────────────────────────────────────
export const TRACKS: readonly TrackKind[] = ['military', 'commerce', 'civics', 'science'];
export const TRACK_MAX_LEVEL = 4; // spec
/** Base cost of researching level N (index N-1). Level 1 predates knowledge. */
export const RESEARCH_COST: readonly Cost[] = [
  { food: 60, timber: 60 },
  { food: 100, knowledge: 120 },
  { food: 160, knowledge: 240 },
  { food: 220, knowledge: 400 },
];
export const SCIENCE_DISCOUNT = 0.85; // spec: −15% per level, compounding
export const POP_BASE = 50; // spec
export const POP_PER_MILITARY = 25; // spec
export const POP_MAX = 150; // spec
export const AGE_NAMES = ['Ancient', 'Classical', 'Medieval', 'Gunpowder'] as const;
export const AGE_TECHS_REQUIRED: readonly number[] = [0, 2, 6, 12]; // spec
export const AGE_COST: readonly Cost[] = [
  {},
  { food: 250 },
  { food: 400, knowledge: 400 },
  { food: 800, knowledge: 1200 },
]; // spec
export const CATCHUP_ONE_AHEAD = { knowledge: 0.8, other: 0.9 }; // spec
export const CATCHUP_TWO_AHEAD = { knowledge: 0.6, other: 0.8 }; // spec
export const ATTRITION_MIN_AGE: Age = 1; // spec: Classical

// ── Combat ─────────────────────────────────────────────────────────────────
export const COUNTER_BONUS = 1.5; // spec
export const COUNTER_PENALTY = 0.67; // spec
export const SIEGE_VS_BUILDING = 4; // spec
export const SIEGE_VS_UNIT = 0.3; // spec
/** Non-siege units barely scratch buildings: siege is the way to reduce a city. */
export const NON_SIEGE_VS_BUILDING = 0.25;
export const FOCUS_FIRE_STEP = 0.25; // spec: 1 / (1 + 0.25 (n-1))
export const UNIT_TIER_SCALE = 1.25; // stat multiplier per tier (age upgrade)
export const LEASH_FACTOR = 1.6; // idle units give up a chase beyond sight × this

// ── Attrition & supply ─────────────────────────────────────────────────────
export const ATTRITION_DPS = 2; // spec: HP per second
export const ATTRITION_FLOOR = 0.2; // spec: never below 20% HP
export const SUPPLY_RADIUS = 8; // spec: tiles

// ── Victory ────────────────────────────────────────────────────────────────
export const TERRITORY_WIN_FRACTION = 0.7; // spec
export const TERRITORY_HOLD_SECONDS = 180; // spec

// ── Nations ────────────────────────────────────────────────────────────────
export const TRADERS_STEP = 20; // spec: +1 rate per 20 held above start
export const TRADERS_MAX_OVER_CAP = 50; // spec
export const BUILDERS_RADIUS_BONUS = 4; // spec
export const BUILDERS_LARGE_CITY_KINDS = 4; // spec
export const LEGION_MILITARY_DISCOUNT = 0.75; // spec: −25%

// ── Movement ───────────────────────────────────────────────────────────────
export const ARRIVE_EPSILON = 0.25; // tiles
export const SEPARATION_STRENGTH = 6; // tiles/s per tile of overlap
export const SEPARATION_MAX = 3; // tiles/s
export const FLOW_FIELD_CACHE = 24;
export const REPATH_TICKS = 30;

// ── Unit stats (tier 0); each tier multiplies hp and damage by UNIT_TIER_SCALE ──
export interface UnitDef {
  kind: UnitKind;
  names: readonly [string, string, string, string];
  hp: number;
  damage: number;
  range: number; // tiles, edge to edge
  period: number; // seconds between attacks
  sight: number; // tiles
  speed: number; // tiles / second
  radius: number; // tiles
  cost: Cost;
  trainTime: number; // seconds
  minAge: Age;
  trainedAt: BuildingKind;
  military: boolean;
}

export const UNIT_DEFS: Record<UnitKind, UnitDef> = {
  citizen: {
    kind: 'citizen', names: ['Citizen', 'Citizen', 'Citizen', 'Citizen'],
    hp: 40, damage: 2, range: 0.3, period: 1.5, sight: 5, speed: 2.4, radius: 0.3,
    cost: { food: 50 }, trainTime: 6, minAge: 0, trainedAt: 'city', military: false,
  },
  light: {
    kind: 'light', names: ['Slinger', 'Peltast', 'Skirmisher', 'Fusilier'],
    hp: 70, damage: 6, range: 0.3, period: 1.0, sight: 8, speed: 2.8, radius: 0.32,
    cost: { food: 35, timber: 25 }, trainTime: 6, minAge: 0, trainedAt: 'barracks', military: true,
  },
  heavy: {
    kind: 'heavy', names: ['Spearman', 'Hoplite', 'Pikeman', 'Musketeer'],
    hp: 130, damage: 9, range: 0.3, period: 1.2, sight: 6, speed: 1.9, radius: 0.36,
    cost: { food: 30, metal: 40 }, trainTime: 8, minAge: 1, trainedAt: 'barracks', military: true,
  },
  ranged: {
    kind: 'ranged', names: ['Archer', 'Composite Archer', 'Crossbowman', 'Arquebusier'],
    hp: 65, damage: 9, range: 5, period: 1.4, sight: 7, speed: 2.1, radius: 0.32,
    cost: { food: 30, timber: 40 }, trainTime: 7, minAge: 0, trainedAt: 'barracks', military: true,
  },
  cavalry: {
    kind: 'cavalry', names: ['Rider', 'Horseman', 'Knight', 'Cuirassier'],
    hp: 120, damage: 11, range: 0.3, period: 1.1, sight: 8, speed: 3.8, radius: 0.42,
    cost: { food: 50, metal: 35 }, trainTime: 9, minAge: 1, trainedAt: 'stable', military: true,
  },
  siege: {
    kind: 'siege', names: ['Ram', 'Catapult', 'Trebuchet', 'Cannon'],
    hp: 100, damage: 30, range: 6, period: 3.0, sight: 7, speed: 1.4, radius: 0.48,
    cost: { timber: 70, metal: 60 }, trainTime: 12, minAge: 1, trainedAt: 'siegeWorks', military: true,
  },
  supply: {
    kind: 'supply', names: ['Supply Wagon', 'Supply Wagon', 'Supply Wagon', 'Supply Wagon'],
    hp: 160, damage: 0, range: 0, period: 1, sight: 6, speed: 2.2, radius: 0.45,
    cost: { food: 60, timber: 60 }, trainTime: 10, minAge: 2, trainedAt: 'city', military: false,
  },
  general: {
    kind: 'general', names: ['General', 'General', 'General', 'General'],
    hp: 220, damage: 8, range: 0.3, period: 1.2, sight: 9, speed: 2.8, radius: 0.38,
    cost: { food: 100, metal: 100 }, trainTime: 15, minAge: 1, trainedAt: 'city', military: false,
  },
};

// ── Building stats ──────────────────────────────────────────────────────────
export interface BuildingDef {
  kind: BuildingKind;
  name: string;
  size: number; // footprint, tiles square
  hp: number;
  cost: Cost;
  buildTime: number; // seconds for one builder
  minAge: Age;
  /** Gathering: which resource each working citizen produces, and how many may work. */
  resource: ResourceKind | null;
  slots: number;
  trains: readonly UnitKind[];
  /** Defensive fire. */
  attack: { damage: number; range: number; period: number } | null;
}

export const BUILDING_DEFS: Record<BuildingKind, BuildingDef> = {
  city: {
    kind: 'city', name: 'City', size: 3, hp: SMALL_CITY_HP, cost: { food: 100, timber: 200 }, buildTime: 45,
    minAge: 0, resource: null, slots: 0, trains: ['citizen', 'general', 'supply'],
    attack: { damage: 8, range: 7, period: 1.5 },
  },
  farm: {
    kind: 'farm', name: 'Farm', size: 2, hp: 300, cost: { timber: 40 }, buildTime: 10,
    minAge: 0, resource: 'food', slots: 4, trains: [], attack: null,
  },
  woodcutter: {
    kind: 'woodcutter', name: "Woodcutter's Camp", size: 2, hp: 300, cost: { timber: 40 }, buildTime: 10,
    minAge: 0, resource: 'timber', slots: 4, trains: [], attack: null,
  },
  mine: {
    kind: 'mine', name: 'Mine', size: 2, hp: 350, cost: { timber: 60 }, buildTime: 12,
    minAge: 1, resource: 'metal', slots: 4, trains: [], attack: null,
  },
  library: {
    kind: 'library', name: 'Library', size: 2, hp: 500, cost: { timber: 80 }, buildTime: 15,
    minAge: 0, resource: 'knowledge', slots: 3, trains: [], attack: null,
  },
  university: {
    kind: 'university', name: 'University', size: 2, hp: 600, cost: { timber: 100, metal: 50 }, buildTime: 20,
    minAge: 1, resource: 'knowledge', slots: 5, trains: [], attack: null,
  },
  barracks: {
    kind: 'barracks', name: 'Barracks', size: 2, hp: 700, cost: { timber: 100 }, buildTime: 18,
    minAge: 0, resource: null, slots: 0, trains: ['light', 'ranged', 'heavy'], attack: null,
  },
  stable: {
    kind: 'stable', name: 'Stable', size: 2, hp: 700, cost: { timber: 100, metal: 30 }, buildTime: 18,
    minAge: 1, resource: null, slots: 0, trains: ['cavalry'], attack: null,
  },
  siegeWorks: {
    kind: 'siegeWorks', name: 'Siege Works', size: 2, hp: 700, cost: { timber: 120, metal: 50 }, buildTime: 20,
    minAge: 1, resource: null, slots: 0, trains: ['siege'], attack: null,
  },
  fort: {
    kind: 'fort', name: 'Fort', size: 2, hp: 1800, cost: { timber: 150, metal: 150 }, buildTime: 30,
    minAge: 2, resource: null, slots: 0, trains: [], attack: { damage: 14, range: 8, period: 1.2 },
  },
};

export const TRAIN_QUEUE_MAX = 5;
export const START_CITIZENS = 5;

// ── AI ─────────────────────────────────────────────────────────────────────
/**
 * Difficulty changes how often the AI decides and how big an economy it runs
 * (an economic handicap) — never its resources: every AI plays by the same
 * rules and the same validator as a human.
 */
export const AI_DIFFICULTY = {
  easy: { interval: 60, citizens: 20, armyBase: 5, armyPerAge: 3, attackRatio: 2.0 },
  normal: { interval: 30, citizens: 34, armyBase: 7, armyPerAge: 5, attackRatio: 1.5 },
  hard: { interval: 12, citizens: 42, armyBase: 9, armyPerAge: 6, attackRatio: 1.3 },
} as const;
/** The AI trains this many citizens before saving for research. */
export const AI_CORE_CITIZENS = 14;
/** A stockpile above this is a surplus: the AI moves workers off it. */
export const AI_SURPLUS = 300;
