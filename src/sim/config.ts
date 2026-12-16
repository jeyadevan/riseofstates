/**
 * Every tunable number in the game lives here. Tuning must be a one-file edit.
 * Values marked "spec" come straight from rts-build-plan.md §3; everything
 * else is a v1 choice where the spec was silent.
 */
import type { Age, BuildingKind, Cost, FarmKind, RareGood, ResourceKind, TrackKind, UnitKind } from './types';

// ── Loop ────────────────────────────────────────────────────────────────────
export const TICK_RATE = 20; // spec: ticks/second
export const TICK_MS = 1000 / TICK_RATE;
export const DT = 1 / TICK_RATE; // seconds per tick
export const MAX_TICKS_PER_FRAME = 5; // spec: catch-up cap

// ── Map ─────────────────────────────────────────────────────────────────────
export const MAP_WIDTH = 128; // spec
export const MAP_HEIGHT = 128; // spec
/** Side of the square map for three or four players (one corner each, so more room). */
export const MAP_SIZE_FOUR = 160;
export const TILE_PX = 32; // spec: px per tile at zoom 1
export const MIN_ZOOM = 0.5; // spec
export const MAX_ZOOM = 2.0; // spec
export const START_INSET = 22; // tiles from the corner to each start city
export const SPATIAL_CELL = 4; // tiles per spatial-grid cell

// ── Economy ─────────────────────────────────────────────────────────────────
export const START_STORED: Record<ResourceKind, number> = { food: 300, timber: 300, metal: 0, knowledge: 0, oil: 0 };
export const COMMERCE_BASE = 100; // spec: per resource, per minute
export const COMMERCE_PER_LEVEL = 100; // spec
export const COMMERCE_MAX = 900; // spec: 500 over four ages; +100 per level beyond
/** Knowledge has its own cap, not governed by Commerce (spec). It grows with age. */
export const KNOWLEDGE_CAP_BASE = 100;
export const KNOWLEDGE_CAP_PER_AGE = 50;
/** Per-worker gather rate, resource units per minute. */
export const WORKER_RATE: Record<ResourceKind, number> = { food: 25, timber: 25, metal: 25, knowledge: 20, oil: 25 };
/** Resources unlocked later than Ancient (spec: metal + knowledge at Classical; oil at Industrial). */
export const RESOURCE_MIN_AGE: Record<ResourceKind, Age> = { food: 0, timber: 0, metal: 1, knowledge: 1, oil: 5 };
/** How close (tiles, to the footprint edge) a worker must be to work a site. */
export const WORK_DISTANCE = 1.25;
/** Food per minute from each fishing boat working a shoal. */
export const FISH_RATE = 30;
/** Fishing boats of one player that can work one shoal at once. */
export const FISH_SLOTS = 4;
/** A fishing boat fishes within this distance of the shoal's centre (tiles). */
export const FISH_REACH = 1.6;
/** Land units one transport carries. */
export const TRANSPORT_CAPACITY = 10;
/** A unit boards (or a transport lands its troops) within this gap between the two, past their own sizes (tiles). */
export const BOARD_REACH = 1.5;
/** Shoals lie at least this far apart (tiles). */
export const SHOAL_SPACING = 7;
/** How far from a woodcutter/mine footprint the matching terrain may be. */
export const RESOURCE_ADJACENCY = 2;

// ── Territory & cities ─────────────────────────────────────────────────────
export const BORDER_RADIUS_BASE = 12; // spec
export const BORDER_RADIUS_PER_CIVICS = 2; // spec
/** Civics levels past this widen borders by only 1 tile each, so late borders don't swallow the map. */
export const BORDER_FULL_CIVICS_LEVELS = 4;
export const LARGE_CITY_RADIUS_BONUS = 4; // spec
export const CITY_LIMIT_BASE = 2; // spec
export const CITY_LIMIT_PER_CIVICS = 1; // spec
export const CITY_LIMIT_MAX = 8; // spec: 6 over four ages; the later ages allow two more
export const CITY_MIN_SPACING = 8; // tiles between city centres
export const SMALL_CITY_HP = 1500; // spec
export const LARGE_CITY_HP = 2500; // spec
export const SMALL_CITY_GARRISON = 8; // spec
export const LARGE_CITY_GARRISON = 15; // spec
export const LARGE_CITY_KINDS = 5; // spec: distinct building kinds in radius
export const LARGE_CITY_MIN_AGE: Age = 2; // spec: Medieval unlocks the Large City upgrade
export const CITY_TIER_CHECK_TICKS = 20; // how often tiers are re-evaluated
// ── Generals, spies and scouts ──────────────────────────────────────────────
/** A general's reach (tiles): its leadership, and its forced march. */
export const GENERAL_RADIUS = 8;
/** Own soldiers near a general take this much less damage. */
export const LEADERSHIP_REDUCTION = 0.2;
/** Forced march: soldiers near the general move this much faster, for this long; then the general rests. */
export const MARCH_SPEED = 1.4;
export const MARCH_SECONDS = 20;
export const MARCH_COOLDOWN = 90;
/** A spy is seen only this close to a rival's city or fort, scout or spy. */
export const SPY_DETECT_RANGE = 4;
/** Having acted, a spy is seen by everyone for this long. */
export const SPY_REVEAL_SECONDS = 15;
/** How close a spy must come to act (tiles from the target's edge). */
export const SPY_REACH = 2;
/** A sabotaged building trains, gathers and shoots nothing for this long. */
export const SABOTAGE_SECONDS = 30;
/** A spy rests this long after sabotage or a bribe. */
export const SPY_COOLDOWN = 60;
/** A bribe costs this many times the soldier's price, all paid in metal. */
export const BRIBE_COST_FACTOR = 1;
/** Spy missions: a planted bomb goes off this long after it is planted (s). */
export const BOMB_FUSE = 8;
/** Spy missions: a bomb takes this share of a city's or fort's full hit points; any other building it destroys. */
export const BOMB_DAMAGE = 0.4;
/** Spy missions: the player's spy rests this long after each act (s). */
export const SPY_MISSION_COOLDOWN = 15;
/**
 * Spy missions: a spy on a side the AI plays rests this long after each act
 * (s). Tuned so that a careless defender of ten soldiers keeps its city's
 * defences for about 8 minutes, time to group soldiers and hunt the spies.
 */
export const SPY_RAID_COOLDOWN = 90;
/** Spy missions: how long (s) a unit the spy turned goes unnoticed by its old side, unless it strikes first. */
export const TURNED_UNNOTICED_SECONDS = 20;
/** Spy missions: how far (tiles) the player's spy turns a soldier from. */
export const SPY_MISSION_REACH = 6;
/** Spy missions: how near (tiles) an enemy soldier must be to see the player's spy (cities and forts never do). */
export const SPY_MISSION_SIGHT = 4;
/** Spy missions: the spies the player starts with, in front of the hideout; none is trained after. */
export const SPY_MISSION_SPIES = 8;
/** Spy missions: the spies a side the AI plays starts with (fewer, to give the defender a chance). */
export const SPY_RAID_SPIES = 5;
/** Side of the cells the explored map is kept in (tiles). */
export const EXPLORE_CELL = 4;

/** A citizen repairs a damaged building this many times slower than it built it (repair is free). */
export const REPAIR_SLOWDOWN = 2;
export const REDUCED_RECOVER_FRACTION = 0.25; // a reduced city, repaired to this HP fraction with no enemy near, stands again

// ── City capture ───────────────────────────────────────────────────────────
export const CAPTURE_MIN_UNITS = 3; // spec
export const CAPTURE_SECONDS = 10; // spec
/** "Inside its radius" for occupation: the capture zone around the city centre. */
export const CAPTURE_RADIUS = 8;
export const CAPTURED_HP_FRACTION = 0.5; // spec (Legion keeps full HP)

// ── Research & ages ────────────────────────────────────────────────────────
export const TRACKS: readonly TrackKind[] = ['military', 'commerce', 'civics', 'science'];
export const TRACK_MAX_LEVEL = 8; // one level per age
/** Base cost of researching level N (index N-1). Level 1 predates knowledge; oil from level 7. */
export const RESEARCH_COST: readonly Cost[] = [
  { food: 60, timber: 60 },
  { food: 100, knowledge: 120 },
  { food: 160, knowledge: 240 },
  { food: 220, knowledge: 400 },
  { food: 300, knowledge: 560 },
  { food: 380, metal: 150, knowledge: 720 },
  { food: 460, oil: 150, knowledge: 880 },
  { food: 540, oil: 250, knowledge: 1050 },
];
export const SCIENCE_DISCOUNT = 0.85; // spec: −15% per level, compounding
export const POP_BASE = 50; // spec
export const POP_PER_MILITARY = 25; // spec
export const POP_MAX = 200; // spec: 150 over four ages
export const AGE_NAMES = ['Ancient', 'Classical', 'Medieval', 'Gunpowder', 'Enlightenment', 'Industrial', 'Modern', 'Information'] as const;
/** Techs needed to enter each age: the spec's first four, then four more per age (every track one level up, less one). */
export const AGE_TECHS_REQUIRED: readonly number[] = [0, 2, 6, 12, 15, 19, 23, 27];
export const AGE_COST: readonly Cost[] = [
  {},
  { food: 250 },
  { food: 400, knowledge: 400 },
  { food: 800, knowledge: 1200 }, // spec to here
  { food: 1000, metal: 400, knowledge: 1600 },
  { food: 1200, metal: 700, knowledge: 2000 },
  { food: 1400, oil: 600, knowledge: 2400 },
  { food: 1600, oil: 1000, knowledge: 3000 },
];
export const CATCHUP_ONE_AHEAD = { knowledge: 0.8, other: 0.9 }; // spec
export const CATCHUP_TWO_AHEAD = { knowledge: 0.6, other: 0.8 }; // spec
export const ATTRITION_MIN_AGE: Age = 1; // spec: Classical

// ── Combat ─────────────────────────────────────────────────────────────────
export const COUNTER_BONUS = 1.5; // spec
export const COUNTER_PENALTY = 0.67; // spec
export const SIEGE_VS_BUILDING = 4; // spec
export const SIEGE_VS_UNIT = 0.3; // spec
/** Air war. Fighters hunt aircraft; bombers hit what is on the ground, buildings hardest. */
export const FIGHTER_VS_AIR = 2;
export const FIGHTER_VS_GROUND = 0.6;
export const BOMBER_VS_BUILDING = 3;
export const BOMBER_VS_UNIT = 0.7;
/** Gunship helicopters hover over troops: steady fire on soldiers, hardest on siege and armour, little use on walls. */
export const HELI_VS_GROUND = 1;
export const HELI_VS_SIEGE = 1.6;
/** Ranged infantry and defensive buildings can shoot at aircraft, less effectively. */
export const GROUND_VS_AIR = 0.7;
/** Anti-aircraft fires only at aircraft, and hard. */
export const AA_VS_AIR = 2.5;

// ── Nuclear missiles ───────────────────────────────────────────────────────
export const NUKE_RADIUS = 5; // tiles
export const NUKE_UNIT_DAMAGE = 1200; // at ground zero, falling to a third at the edge
export const NUKE_BUILDING_DAMAGE = 3200;
/** How far a Modern missile can fly from where it is launched; an Information ICBM has no limit. */
export const NUKE_RANGE = 40;
/** Missiles a player may hold at once, built or queued. */
export const NUKE_LIMIT = 2;
// ── Naval warfare ──────────────────────────────────────────────────────────
/** Battleships shell the shore: heavy guns against buildings. */
export const BATTLESHIP_VS_BUILDING = 2.5;
/** Warships hunt submarines with depth charges; submarines torpedo big ships. */
export const WARSHIP_VS_SUB = 2;
export const SUB_VS_BATTLESHIP = 2;
export const SUB_VS_WARSHIP = 0.6;
/** Troops and guns ashore do less against a ship's hull. */
export const SHORE_VS_SHIP = 0.6;
/** A harbour needs open water: a dock's water must have at least this many tiles. */
export const DOCK_MIN_WATER = 60;
/** Non-siege units barely scratch buildings: siege is the way to reduce a city. */
export const NON_SIEGE_VS_BUILDING = 0.25;
export const FOCUS_FIRE_STEP = 0.25; // spec: 1 / (1 + 0.25 (n-1))
export const UNIT_TIER_SCALE = 1.25; // stat multiplier per tier (age upgrade), up to tier 3
/** Gentler growth from tier 4 on, so late armies don't make buildings paper. */
export const UNIT_TIER_SCALE_LATE = 1.15;
export const LEASH_FACTOR = 1.6; // idle units give up a chase beyond sight × this

// ── Attrition & supply ─────────────────────────────────────────────────────
export const ATTRITION_DPS = 2; // spec: HP per second
export const ATTRITION_FLOOR = 0.2; // spec: never below 20% HP
export const SUPPLY_RADIUS = 8; // spec: tiles
/** A supply wagon heals its side's hurt land units within SUPPLY_RADIUS by this share of their full HP a second (wagons do not stack). */
export const WAGON_HEAL_RATE = 0.02;

// ── Victory ────────────────────────────────────────────────────────────────
export const TERRITORY_WIN_FRACTION = 0.7; // spec
export const TERRITORY_HOLD_SECONDS = 180; // spec

// ── Nations ────────────────────────────────────────────────────────────────
export const TRADERS_STEP = 20; // spec: +1 rate per 20 held above start
export const TRADERS_MAX_OVER_CAP = 50; // spec
export const BUILDERS_RADIUS_BONUS = 4; // spec
export const BUILDERS_LARGE_CITY_KINDS = 4; // spec
export const LEGION_MILITARY_DISCOUNT = 0.75; // spec: −25%
// the World Campaign's other three (docs/superpowers/specs/2026-12-16-nations-design.md)
export const SAGES_RESEARCH = 0.9;
export const RIDERS_TRAINING = 1.2;
export const WARDENS_WALLS = 1.15;

// ── Movement ───────────────────────────────────────────────────────────────
export const ARRIVE_EPSILON = 0.25; // tiles
export const SEPARATION_STRENGTH = 6; // tiles/s per tile of overlap
export const SEPARATION_MAX = 3; // tiles/s
/**
 * Acceleration (tiles/s²): soldiers start and stop at once, horses, engines
 * and aircraft take a moment, and ships carry their way. A missile is 0: it
 * flies at full speed from launch.
 */
export const UNIT_ACCEL: Record<UnitKind, number> = {
  citizen: 14, light: 14, heavy: 12, ranged: 14, cavalry: 6, siege: 3.5, supply: 4, general: 7, scout: 7, spy: 14,
  fighter: 6, bomber: 3.5, helicopter: 5, antiAir: 4, missile: 0, warship: 1.8, battleship: 1.1, submarine: 1.5, fishingBoat: 2.2, transport: 1.6, caravan: 5, merchant: 1.7, factor: 7,
};
/** Gap between files and ranks of a formation, beyond the units' own size (tiles). */
export const FORMATION_GAP = 0.3;
/** How hard a marching unit closes on its place in the line (per second). */
export const FORMATION_GAIN = 1.6;
/** Further than this from its place (tiles), a unit makes its own way to the destination. */
export const FORMATION_LOOSE = 4;
export const FLOW_FIELD_CACHE = 24;
export const REPATH_TICKS = 30;

// ── Unit stats (tier 0); each tier multiplies hp and damage by UNIT_TIER_SCALE ──
export interface UnitDef {
  kind: UnitKind;
  /** One name per age tier: Ancient … Information. */
  names: readonly [string, string, string, string, string, string, string, string];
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
    kind: 'citizen', names: ['Citizen', 'Citizen', 'Citizen', 'Citizen', 'Citizen', 'Citizen', 'Citizen', 'Citizen'],
    hp: 40, damage: 2, range: 0.3, period: 1.5, sight: 5, speed: 2.4, radius: 0.3,
    cost: { food: 50 }, trainTime: 6, minAge: 0, trainedAt: 'city', military: false,
  },
  light: {
    kind: 'light', names: ['Slinger', 'Peltast', 'Skirmisher', 'Fusilier', 'Light Infantry', 'Rifleman', 'Infantry', 'Assault Trooper'],
    hp: 70, damage: 6, range: 0.3, period: 1.0, sight: 8, speed: 2.8, radius: 0.32,
    cost: { food: 35, timber: 25 }, trainTime: 6, minAge: 0, trainedAt: 'barracks', military: true,
  },
  heavy: {
    kind: 'heavy', names: ['Spearman', 'Hoplite', 'Pikeman', 'Musketeer', 'Grenadier', 'Anti-Tank Rifle', 'Anti-Tank Team', 'Missile Infantry'],
    hp: 130, damage: 9, range: 0.3, period: 1.2, sight: 6, speed: 1.9, radius: 0.36,
    cost: { food: 30, metal: 40 }, trainTime: 8, minAge: 1, trainedAt: 'barracks', military: true,
  },
  ranged: {
    kind: 'ranged', names: ['Archer', 'Composite Archer', 'Crossbowman', 'Arquebusier', 'Sharpshooter', 'Machine Gunner', 'Heavy Gunner', 'Rail Gunner'],
    hp: 65, damage: 9, range: 5, period: 1.4, sight: 7, speed: 2.1, radius: 0.32,
    cost: { food: 30, timber: 40 }, trainTime: 7, minAge: 0, trainedAt: 'barracks', military: true,
  },
  cavalry: {
    kind: 'cavalry', names: ['Rider', 'Horseman', 'Knight', 'Cuirassier', 'Hussar', 'Tank', 'Battle Tank', 'Hover Tank'],
    hp: 120, damage: 11, range: 0.3, period: 1.1, sight: 8, speed: 3.8, radius: 0.42,
    cost: { food: 50, metal: 35 }, trainTime: 9, minAge: 1, trainedAt: 'stable', military: true,
  },
  siege: {
    kind: 'siege', names: ['Ram', 'Catapult', 'Trebuchet', 'Cannon', 'Howitzer', 'Field Artillery', 'Self-Propelled Gun', 'Rocket Artillery'],
    hp: 100, damage: 30, range: 6, period: 3.0, sight: 7, speed: 1.4, radius: 0.48,
    cost: { timber: 70, metal: 60 }, trainTime: 12, minAge: 1, trainedAt: 'siegeWorks', military: true,
  },
  supply: {
    kind: 'supply', names: ['Supply Wagon', 'Supply Wagon', 'Supply Wagon', 'Supply Wagon', 'Supply Wagon', 'Supply Truck', 'Supply Truck', 'Supply Truck'],
    hp: 160, damage: 0, range: 0, period: 1, sight: 6, speed: 2.2, radius: 0.45,
    cost: { food: 60, timber: 60 }, trainTime: 10, minAge: 2, trainedAt: 'city', military: false,
  },
  general: {
    kind: 'general', names: ['General', 'General', 'General', 'General', 'General', 'General', 'General', 'General'],
    hp: 220, damage: 8, range: 0.3, period: 1.2, sight: 9, speed: 2.8, radius: 0.38,
    cost: { food: 100, metal: 100 }, trainTime: 15, minAge: 2, trainedAt: 'fort', military: false,
  },
  scout: {
    kind: 'scout', names: ['Scout', 'Scout', 'Scout', 'Explorer', 'Explorer', 'Motorcycle Scout', 'Recon Jeep', 'Recon Jeep'],
    hp: 90, damage: 0, range: 0, period: 1, sight: 13, speed: 2.8, radius: 0.38,
    cost: { food: 50 }, trainTime: 12, minAge: 0, trainedAt: 'city', military: false,
  },
  spy: {
    kind: 'spy', names: ['Spy', 'Spy', 'Spy', 'Spy', 'Spy', 'Agent', 'Agent', 'Agent'],
    hp: 70, damage: 0, range: 0, period: 1, sight: 9, speed: 2.6, radius: 0.32,
    cost: { food: 50, metal: 80 }, trainTime: 15, minAge: 2, trainedAt: 'fort', military: false,
  },
  fighter: {
    kind: 'fighter', names: ['Biplane', 'Biplane', 'Biplane', 'Biplane', 'Biplane', 'Biplane', 'Jet Fighter', 'Stealth Fighter'],
    hp: 55, damage: 7, range: 3, period: 0.9, sight: 10, speed: 5.5, radius: 0.4,
    cost: { metal: 60, oil: 70 }, trainTime: 12, minAge: 5, trainedAt: 'airfield', military: true,
  },
  bomber: {
    kind: 'bomber', names: ['Bomber', 'Bomber', 'Bomber', 'Bomber', 'Bomber', 'Bomber', 'Bomber', 'Stealth Bomber'],
    hp: 80, damage: 24, range: 0.6, period: 3.0, sight: 9, speed: 4.2, radius: 0.5,
    cost: { metal: 100, oil: 110 }, trainTime: 16, minAge: 6, trainedAt: 'airfield', military: true,
  },
  helicopter: {
    kind: 'helicopter', names: ['Gunship', 'Gunship', 'Gunship', 'Gunship', 'Gunship', 'Gunship', 'Gunship', 'Attack Helicopter'],
    hp: 95, damage: 9, range: 2.5, period: 1.0, sight: 9, speed: 3.6, radius: 0.45,
    cost: { metal: 90, oil: 80 }, trainTime: 15, minAge: 6, trainedAt: 'airfield', military: true,
  },
  antiAir: {
    kind: 'antiAir', names: ['Flak Gun', 'Flak Gun', 'Flak Gun', 'Flak Gun', 'Flak Gun', 'Flak Gun', 'Flak Half-track', 'Missile Truck'],
    hp: 120, damage: 10, range: 6, period: 1.2, sight: 9, speed: 2.4, radius: 0.45,
    cost: { metal: 80, oil: 40 }, trainTime: 14, minAge: 5, trainedAt: 'siegeWorks', military: true,
  },
  missile: {
    kind: 'missile', names: ['Nuclear Missile', 'Nuclear Missile', 'Nuclear Missile', 'Nuclear Missile', 'Nuclear Missile', 'Nuclear Missile', 'Nuclear Missile', 'ICBM'],
    hp: 50, damage: 0, range: 0, period: 1, sight: 4, speed: 7, radius: 0.35,
    cost: { metal: 400, oil: 400, knowledge: 300 }, trainTime: 40, minAge: 6, trainedAt: 'missileSilo', military: true,
  },
  fishingBoat: {
    kind: 'fishingBoat', names: ['Fishing Skiff', 'Fishing Boat', 'Fishing Boat', 'Fishing Ketch', 'Fishing Smack', 'Steam Trawler', 'Trawler', 'Factory Trawler'],
    hp: 60, damage: 0, range: 0, period: 1, sight: 6, speed: 2.6, radius: 0.42,
    cost: { timber: 60 }, trainTime: 10, minAge: 1, trainedAt: 'dock', military: false,
  },
  transport: {
    kind: 'transport', names: ['Troop Barge', 'Troop Galley', 'Transport Galley', 'Transport Cog', 'Troopship', 'Steam Transport', 'Landing Ship', 'Assault Transport'],
    hp: 220, damage: 0, range: 0, period: 1, sight: 7, speed: 2.5, radius: 0.62,
    cost: { timber: 110, metal: 20 }, trainTime: 14, minAge: 1, trainedAt: 'dock', military: false,
  },
  caravan: {
    kind: 'caravan', names: ['Pack Train', 'Caravan', 'Caravan', 'Merchant Wagons', 'Merchant Wagons', 'Freight Truck', 'Freight Truck', 'Cargo Truck'],
    hp: 90, damage: 0, range: 0, period: 1, sight: 6, speed: 2.5, radius: 0.42,
    cost: { food: 50, timber: 50 }, trainTime: 10, minAge: 1, trainedAt: 'market', military: false,
  },
  factor: {
    kind: 'factor', names: ['Merchant', 'Merchant', 'Merchant', 'Merchant', 'Merchant', 'Merchant', 'Merchant', 'Merchant'],
    hp: 60, damage: 0, range: 0, period: 1, sight: 6, speed: 2.6, radius: 0.42,
    cost: { food: 80, timber: 60 }, trainTime: 12, minAge: 1, trainedAt: 'market', military: false,
  },
  merchant: {
    kind: 'merchant', names: ['Merchant Galley', 'Merchantman', 'Merchant Cog', 'Fluyt', 'Clipper', 'Steamer', 'Freighter', 'Container Ship'],
    hp: 160, damage: 0, range: 0, period: 1, sight: 7, speed: 2.8, radius: 0.58,
    cost: { timber: 100, metal: 20 }, trainTime: 14, minAge: 1, trainedAt: 'dock', military: false,
  },
  warship: {
    kind: 'warship', names: ['War Galley', 'Trireme', 'War Cog', 'Galleon', 'Frigate', 'Destroyer', 'Guided Missile Destroyer', 'Stealth Destroyer'],
    hp: 170, damage: 10, range: 5, period: 1.6, sight: 9, speed: 2.9, radius: 0.6,
    cost: { timber: 90, metal: 30 }, trainTime: 14, minAge: 1, trainedAt: 'dock', military: true,
  },
  battleship: {
    kind: 'battleship', names: ['Ship of the Line', 'Ship of the Line', 'Ship of the Line', 'Ship of the Line', 'Man-of-War', 'Dreadnought', 'Battleship', 'Missile Cruiser'],
    hp: 400, damage: 32, range: 8, period: 3.2, sight: 10, speed: 1.9, radius: 0.85,
    cost: { timber: 160, metal: 140 }, trainTime: 24, minAge: 3, trainedAt: 'dock', military: true,
  },
  submarine: {
    kind: 'submarine', names: ['Submarine', 'Submarine', 'Submarine', 'Submarine', 'Submarine', 'Submarine', 'Attack Submarine', 'Nuclear Submarine'],
    hp: 140, damage: 26, range: 3.5, period: 2.4, sight: 7, speed: 2.6, radius: 0.55,
    cost: { metal: 120, oil: 80 }, trainTime: 18, minAge: 5, trainedAt: 'dock', military: true,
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
  /** Defensive fire; `airOnly` fires only at aircraft, and grows with the owner's age. */
  attack: { damage: number; range: number; period: number; airOnly?: true } | null;
  /** How far it sees (tiles from its edge), where that is more than a building's usual. */
  sight?: number;
}

export const BUILDING_DEFS: Record<BuildingKind, BuildingDef> = {
  city: {
    kind: 'city', name: 'City', size: 3, hp: SMALL_CITY_HP, cost: { food: 100, timber: 200 }, buildTime: 45,
    minAge: 0, resource: null, slots: 0, trains: ['citizen', 'scout', 'supply'],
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
    minAge: 1, resource: null, slots: 0, trains: ['siege', 'antiAir'], attack: null,
  },
  fort: {
    kind: 'fort', name: 'Fort', size: 2, hp: 1800, cost: { timber: 150, metal: 150 }, buildTime: 30,
    minAge: 2, resource: null, slots: 0, trains: ['general', 'spy'], attack: { damage: 14, range: 8, period: 1.2 },
  },
  oilWell: {
    kind: 'oilWell', name: 'Oil Well', size: 2, hp: 400, cost: { timber: 120, metal: 60 }, buildTime: 14,
    minAge: 5, resource: 'oil', slots: 4, trains: [], attack: null,
  },
  airfield: {
    kind: 'airfield', name: 'Airfield', size: 3, hp: 1000, cost: { timber: 200, metal: 150 }, buildTime: 26,
    minAge: 5, resource: null, slots: 0, trains: ['fighter', 'bomber', 'helicopter'], attack: null,
  },
  missileSilo: {
    kind: 'missileSilo', name: 'Missile Silo', size: 2, hp: 1200, cost: { metal: 300, oil: 200 }, buildTime: 30,
    minAge: 6, resource: null, slots: 0, trains: ['missile'], attack: null,
  },
  samSite: {
    kind: 'samSite', name: 'SAM Site', size: 2, hp: 2000, cost: { metal: 300, oil: 200 }, buildTime: 24,
    minAge: 6, resource: null, slots: 0, trains: [], attack: { damage: 40, range: 12, period: 1.5, airOnly: true }, sight: 13,
  },
  dock: {
    kind: 'dock', name: 'Dock', size: 2, hp: 800, cost: { timber: 120 }, buildTime: 18,
    minAge: 1, resource: null, slots: 0, trains: ['fishingBoat', 'transport', 'merchant', 'warship', 'battleship', 'submarine'], attack: null,
  },
  market: {
    kind: 'market', name: 'Market', size: 2, hp: 900, cost: { timber: 150, metal: 50 }, buildTime: 22,
    minAge: 1, resource: null, slots: 0, trains: ['caravan', 'factor'], attack: null,
  },
  tradingCamp: {
    kind: 'tradingCamp', name: 'Trading Camp', size: 2, hp: 500, cost: {}, buildTime: 1,
    minAge: 1, resource: null, slots: 0, trains: [], attack: null,
  },
  wonder: {
    kind: 'wonder', name: 'Wonder', size: 3, hp: 3000, cost: { food: 300, timber: 300, metal: 200 }, buildTime: 120,
    minAge: 0, resource: null, slots: 0, trains: [], attack: null,
  },
};

// ── Trade ──────────────────────────────────────────────────────────────────
/**
 * A caravan (between two own cities) or merchant ship (between two own
 * docks) is paid on each arrival TRADE_K × d² of food, timber and metal,
 * d being the route's length in tiles: income per minute grows with the
 * length of the route. Ships carry more.
 */
export const TRADE_K = 0.0025;
export const TRADE_SHIP_FACTOR = 1.3;
export const TRADE_MIN_DIST = 15;
/** Routes longer than this pay as if this long. */
export const TRADE_MAX_DIST = 80;

// ── Farms ──────────────────────────────────────────────────────────────────
/** Farms come up crops three times in five, poultry or cattle once each; the animals yield more food per worker. */
export const FARM_WEIGHTS: Record<FarmKind, number> = { crops: 3, poultry: 1, cattle: 1 };
export const FARM_YIELD: Record<FarmKind, number> = { crops: 1, poultry: 1.2, cattle: 1.3 };
export const FARM_NAMES: Record<Exclude<FarmKind, 'crops'>, string> = { poultry: 'Poultry Farm', cattle: 'Cattle Pasture' };

// ── Rare resources ─────────────────────────────────────────────────────────
/**
 * Goods of the rare sites. A Merchant sets up a trading camp on a site once
 * its owner reaches the good's age; while the camp stands it pays
 * CAMP_INCOME_BASE + CAMP_INCOME_PER_AGE × age a minute (split by `income`),
 * outside the commerce limit, and its owner has the good's bonus.
 */
export const RARE_GOODS: Record<RareGood, { name: string; age: Age; income: Partial<Record<ResourceKind, number>>; bonus: string }> = {
  spice: { name: 'Spice', age: 1, income: { food: 1 }, bonus: '+10% food' },
  ironwood: { name: 'Ironwood', age: 1, income: { timber: 1 }, bonus: 'Buildings cost 10% less timber' },
  horses: { name: 'Wild Horses', age: 1, income: { food: 1 }, bonus: 'Cavalry 15% cheaper' },
  tin: { name: 'Tin', age: 2, income: { metal: 1 }, bonus: '+10% metal' },
  papyrus: { name: 'Papyrus', age: 2, income: { knowledge: 1 }, bonus: 'Research 10% cheaper' },
  jade: { name: 'Jade', age: 3, income: { knowledge: 1 }, bonus: 'New ages 10% cheaper' },
  saltpetre: { name: 'Saltpetre', age: 3, income: { metal: 1 }, bonus: 'Siege +10% damage' },
  gold: { name: 'Gold', age: 4, income: { food: 1 / 3, timber: 1 / 3, metal: 1 / 3 }, bonus: 'Commerce limit +10%' },
  rareEarths: { name: 'Rare Earths', age: 5, income: { metal: 0.5, oil: 0.5 }, bonus: 'New ages 15% cheaper' },
  lithium: { name: 'Lithium', age: 6, income: { oil: 1 }, bonus: 'Aircraft 10% cheaper' },
};
export const CAMP_INCOME_BASE = 30; // per minute
export const CAMP_INCOME_PER_AGE = 5;

// ── Wonders ────────────────────────────────────────────────────────────────
/** A wonder takes the look, name and power of the age it was founded in: one per age. */
export const WONDERS: readonly { name: string; effect: string }[] = [
  { name: 'Megalith Ring', effect: '+20% food' },
  { name: 'Grand Amphitheatre', effect: '+10 population limit' },
  { name: 'Great Cathedral', effect: '+25% knowledge' },
  { name: 'Star Fortress', effect: 'City and fort fire +50%' },
  { name: 'Royal Exchange', effect: 'Trade income +50%, commerce limit +50' },
  { name: 'Exhibition Palace', effect: '+20% timber and metal' },
  { name: 'Space Centre', effect: '+20% oil and knowledge' },
  { name: 'Orbital Elevator', effect: '+25% to every resource' },
];
export const WONDER_POP = 10;
export const WONDER_CAP = 50;

/** A wonder's cost grows with the age it is founded in. */
export function wonderCost(era: number): Cost {
  const k = 1 + era * 0.45;
  const c: Cost = { food: Math.round(300 * k), timber: Math.round(300 * k), metal: Math.round(200 * k) };
  if (era >= 1) c.knowledge = 100 * era;
  if (era >= 5) c.oil = 150 * (era - 4);
  return c;
}

/** Some buildings change their trade as the ages turn: stables build tanks, siege works build guns. */
export function buildingName(kind: BuildingKind, age: number): string {
  if (age >= 5) {
    if (kind === 'stable') return 'Tank Factory';
    if (kind === 'siegeWorks') return 'Artillery Factory';
    if (kind === 'woodcutter') return 'Lumber Mill';
  }
  if (age >= 4 && kind === 'siegeWorks') return 'Foundry';
  if (kind === 'dock') return age >= 6 ? 'Naval Base' : age >= 4 ? 'Shipyard' : 'Dock';
  if (kind === 'market') return age >= 6 ? 'Trade Centre' : age >= 4 ? 'Exchange' : 'Market';
  if (kind === 'wonder') return WONDERS[Math.max(0, Math.min(7, age))]?.name ?? 'Wonder';
  return BUILDING_DEFS[kind].name;
}

export const TRAIN_QUEUE_MAX = 5;
export const START_CITIZENS = 5;

// ── AI ─────────────────────────────────────────────────────────────────────
/**
 * Difficulty changes how often the AI decides and how big an economy it runs
 * (an economic handicap) — never its resources: every AI plays by the same
 * rules and the same validator as a human. `generals` and `spies` are how
 * many of each it keeps once it has a fort.
 */
export const AI_DIFFICULTY = {
  easy: { interval: 60, citizens: 20, armyBase: 5, armyPerAge: 3, attackRatio: 2.0, patience: 420, generals: 1, spies: 1 },
  normal: { interval: 30, citizens: 34, armyBase: 7, armyPerAge: 5, attackRatio: 1.5, patience: 240, generals: 1, spies: 1 },
  hard: { interval: 12, citizens: 42, armyBase: 9, armyPerAge: 6, attackRatio: 1.3, patience: 150, generals: 1, spies: 2 },
} as const;
/**
 * An AI whose army is built but not stronger by `attackRatio` attacks anyway
 * after waiting `patience` seconds, if it is at least this strong against
 * the enemy (so it does not sit at home for ever against an equal army).
 */
export const AI_FORCED_RATIO = 0.8;
/** An attacking army falls back when it is weaker than this against the enemy. */
export const AI_RETREAT_RATIO = 0.5;
/** The AI trains this many citizens before saving for research. */
export const AI_CORE_CITIZENS = 14;
/** A stockpile above this is a surplus: the AI moves workers off it. */
export const AI_SURPLUS = 300;
