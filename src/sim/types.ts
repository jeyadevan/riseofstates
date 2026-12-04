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

export type ResourceKind = 'food' | 'timber' | 'metal' | 'knowledge';
export const RESOURCES: readonly ResourceKind[] = ['food', 'timber', 'metal', 'knowledge'];
/** Resources governed by the commerce limit. Knowledge has its own cap. */
export const COMMERCE_RESOURCES: readonly ResourceKind[] = ['food', 'timber', 'metal'];

export type Cost = Partial<Record<ResourceKind, number>>;

export type TrackKind = 'military' | 'commerce' | 'civics' | 'science';

export type Age = 0 | 1 | 2 | 3;

export type UnitKind = 'citizen' | 'light' | 'heavy' | 'ranged' | 'cavalry' | 'siege' | 'supply' | 'general';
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
  | 'fort';
export const BUILDING_KINDS: readonly BuildingKind[] = [
  'city', 'farm', 'woodcutter', 'mine', 'library', 'university', 'barracks', 'stable', 'siegeWorks', 'fort',
];

export type NationKind = 'traders' | 'builders' | 'legion';
export type AiDifficulty = 'easy' | 'normal' | 'hard';
