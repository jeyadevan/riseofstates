/** Shared primitive types for the simulation. Plain data only. */

export type EntityId = number;
export type PlayerId = number;
export const NO_PLAYER: PlayerId = -1;

export interface Vec2 {
  x: number;
  y: number;
}

export interface TilePos {
  tx: number;
  ty: number;
}

export type ResourceKind = 'food' | 'timber' | 'metal' | 'knowledge' | 'oil';
export const RESOURCES: readonly ResourceKind[] = ['food', 'timber', 'metal', 'knowledge', 'oil'];
/** Resources governed by the commerce limit. Knowledge has its own cap. */
export const COMMERCE_RESOURCES: readonly ResourceKind[] = ['food', 'timber', 'metal', 'oil'];

export type Cost = Partial<Record<ResourceKind, number>>;

export type TrackKind = 'military' | 'commerce' | 'civics' | 'science';

/** Ancient, Classical, Medieval, Gunpowder, Enlightenment, Industrial, Modern, Information. */
export type Age = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const LAST_AGE: Age = 7;

export type UnitKind =
  | 'citizen'
  | 'light'
  | 'heavy'
  | 'ranged'
  | 'cavalry'
  | 'siege'
  | 'supply'
  | 'general'
  | 'scout'
  | 'spy'
  | 'fighter'
  | 'bomber'
  | 'helicopter'
  /** Anti-aircraft: a flak gun, then a flak half-track, then a missile truck; it fires only at aircraft. */
  | 'antiAir'
  | 'missile'
  | 'warship'
  | 'battleship'
  | 'submarine'
  | 'fishingBoat'
  | 'transport'
  | 'caravan'
  | 'merchant'
  /** A land merchant ("Merchant" in play) who sets up a trading camp on a rare site. */
  | 'factor';
/** Units that fly: they ignore terrain, and only some units can hit them. */
export const AIR_UNITS: ReadonlySet<UnitKind> = new Set<UnitKind>(['fighter', 'bomber', 'helicopter', 'missile']);
/** Units that sail: they move only on water, and only some units can hit them. */
export const NAVAL_UNITS: ReadonlySet<UnitKind> = new Set<UnitKind>(['warship', 'battleship', 'submarine', 'fishingBoat', 'transport', 'merchant']);
/** What a farm raises: the kind is drawn at random when it is placed. */
export type FarmKind = 'crops' | 'poultry' | 'cattle';
export const FARM_KINDS: readonly FarmKind[] = ['crops', 'poultry', 'cattle'];
/** Goods found on rare sites (our own list; see the rare resources design). */
export type RareGood = 'spice' | 'ironwood' | 'horses' | 'tin' | 'papyrus' | 'jade' | 'saltpetre' | 'gold' | 'rareEarths' | 'lithium';
export const RARE_GOODS_LIST: readonly RareGood[] = ['spice', 'ironwood', 'horses', 'tin', 'papyrus', 'jade', 'saltpetre', 'gold', 'rareEarths', 'lithium'];
/** A rare site: a 2×2 deposit whose top-left tile is (tx, ty). */
export interface RareSite {
  good: RareGood;
  tx: number;
  ty: number;
}
export type MilitaryRole = 'light' | 'heavy' | 'ranged' | 'cavalry' | 'siege';
export const MILITARY_ROLES: readonly MilitaryRole[] = ['light', 'heavy', 'ranged', 'cavalry', 'siege'];

export type BuildingKind =
  | 'city'
  | 'farm'
  | 'woodcutter'
  | 'mine'
  | 'library'
  | 'university'
  | 'barracks'
  | 'stable'
  | 'siegeWorks'
  | 'fort'
  | 'oilWell'
  | 'airfield'
  | 'missileSilo'
  /** A SAM site: missiles that fire only at aircraft. */
  | 'samSite'
  | 'dock'
  | 'market'
  | 'wonder'
  /** Set up on a rare site by a Merchant: it pays the site's good and gives its bonus. */
  | 'tradingCamp';
export const BUILDING_KINDS: readonly BuildingKind[] = [
  'city', 'farm', 'woodcutter', 'mine', 'library', 'university', 'barracks', 'stable', 'siegeWorks', 'fort', 'oilWell', 'airfield', 'missileSilo', 'dock', 'market', 'wonder', 'tradingCamp',
];

export type NationKind = 'traders' | 'builders' | 'legion' | 'sages' | 'riders' | 'wardens';
export type AiDifficulty = 'easy' | 'normal' | 'hard';
