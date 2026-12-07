/** Terrain codes and tile helpers. Tiles are stored row-major: i = ty * width + tx. */
import type { ResourceKind } from '../types';

export const T_GRASS = 0;
export const T_FOREST = 1;
export const T_HILLS = 2;
export const T_MOUNTAIN = 3;
export const T_WATER = 4;
/** Oil seeps: open, passable ground that an oil well can tap (Industrial Age on). */
export const T_OIL = 5;

export const TERRAIN_NAMES = ['grass', 'forest', 'hills', 'mountain', 'water', 'oil'] as const;
export type TerrainName = (typeof TERRAIN_NAMES)[number];

export interface TileMap {
  width: number;
  height: number;
  terrain: Uint8Array;
}

export function tileIndex(map: { width: number }, tx: number, ty: number): number {
  return ty * map.width + tx;
}

export function inBounds(map: { width: number; height: number }, tx: number, ty: number): boolean {
  return tx >= 0 && ty >= 0 && tx < map.width && ty < map.height;
}

/**
 * Mountain, water and forest are impassable to land units: armies go round
 * woods by open ground (and woodcutters work them from their camp at the edge).
 */
export function terrainPassable(t: number): boolean {
  return t !== T_MOUNTAIN && t !== T_WATER && t !== T_FOREST;
}

export function isLand(t: number): boolean {
  return t !== T_WATER;
}

/** The resource a terrain kind supports. Nodes never deplete (spec §3.1). */
export function terrainResource(t: number): ResourceKind | null {
  if (t === T_FOREST) return 'timber';
  if (t === T_HILLS) return 'metal';
  if (t === T_GRASS) return 'food';
  if (t === T_OIL) return 'oil';
  return null;
}
