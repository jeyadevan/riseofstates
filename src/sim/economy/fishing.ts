/**
 * Fishing grounds: finding a shoal by a point, and the nearest one with room
 * for another of a player's boats.
 */
import { FISH_SLOTS } from '../config';
import type { PlayerId } from '../types';
import type { World } from '../world';

/** The shoal within `r` tiles of (x, y), nearest first, or -1. */
export function shoalAt(world: World, x: number, y: number, r = 2.5): number {
  let best = -1;
  let bestD = r * r;
  world.shoals.forEach((s, i) => {
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** How many of a player's boats are sent to each shoal. */
export function boatsPerShoal(world: World, owner: PlayerId): number[] {
  const n = world.shoals.map(() => 0);
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.owner === owner && u.order.type === 'fish') n[u.order.shoal] = (n[u.order.shoal] ?? 0) + 1;
  }
  return n;
}

/** The nearest shoal in the same water as (x, y) with room for another boat of `owner`, or -1. */
export function freeShoal(world: World, owner: PlayerId, x: number, y: number, counts = boatsPerShoal(world, owner)): number {
  const { width } = world.map;
  const body = world.waterBody[Math.floor(y) * width + Math.floor(x)];
  let best = -1;
  let bestD = Infinity;
  world.shoals.forEach((s, i) => {
    if (s.body !== body || (counts[i] ?? 0) >= FISH_SLOTS) return;
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
