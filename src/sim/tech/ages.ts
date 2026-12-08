/**
 * Ages and the age gate (spec §3.4).
 * To advance to age N: every track at level ≥ N−1, at least two tracks at
 * level ≥ N, at least AGE_TECHS_REQUIRED[N] techs in total, and the cost —
 * discounted if an opponent is already ahead (catch-up).
 */
import { AGE_COST, AGE_NAMES, AGE_TECHS_REQUIRED, CATCHUP_ONE_AHEAD, CATCHUP_TWO_AHEAD, TRACKS } from '../config';
import { canAfford, missing, pay, scaleCost } from '../economy/resources';
import { ageCostFactor } from '../economy/goods';
import { LAST_AGE, type Age, type Cost, type TrackKind } from '../types';
import type { Player, World } from '../world';
import { applyUnitTiers } from './tracks';

export function techCount(levels: Record<TrackKind, number>): number {
  return TRACKS.reduce((s, t) => s + levels[t], 0);
}

/** The structural gate alone: breadth across all four tracks. */
export function ageGateOk(levels: Record<TrackKind, number>, target: number): boolean {
  if (target <= 0) return true;
  if (!TRACKS.every((t) => levels[t] >= target - 1)) return false;
  return TRACKS.filter((t) => levels[t] >= target).length >= 2;
}

/** How many ages the furthest-ahead living opponent leads this player by. */
export function agesBehind(world: World, player: Player): number {
  let lead = 0;
  for (const o of world.players) {
    if (o.id === player.id || o.eliminated) continue; // v1 has no alliances: every other player is non-allied
    lead = Math.max(lead, o.age - player.age);
  }
  return lead;
}

export function catchUpMultipliers(world: World, player: Player): { knowledge: number; other: number } {
  const behind = agesBehind(world, player);
  if (behind >= 2) return CATCHUP_TWO_AHEAD;
  if (behind >= 1) return CATCHUP_ONE_AHEAD;
  return { knowledge: 1, other: 1 };
}

export function ageAdvanceCost(world: World, player: Player): Cost | null {
  const target = player.age + 1;
  const base = AGE_COST[target];
  if (!base) return null;
  const m = catchUpMultipliers(world, player);
  const goods = ageCostFactor(player); // Jade, Rare Earths
  return scaleCost(base, (r) => (r === 'knowledge' ? m.knowledge : m.other) * goods);
}

export function ageBlocker(world: World, player: Player): string | null {
  const target = player.age + 1;
  if (target > LAST_AGE) return 'Already in the final age';
  const need = AGE_TECHS_REQUIRED[target] ?? Infinity;
  const have = techCount(player.research);
  if (have < need) return `Research ${need - have} more technolog${need - have === 1 ? 'y' : 'ies'}`;
  if (!TRACKS.every((t) => player.research[t] >= target - 1)) return `Every track must reach level ${target - 1}`;
  if (TRACKS.filter((t) => player.research[t] >= target).length < 2) return `Two tracks must reach level ${target}`;
  const cost = ageAdvanceCost(world, player);
  if (!cost) return 'Already in the final age';
  if (!canAfford(player, cost)) return missing(player, cost);
  return null;
}

export function advanceAge(world: World, player: Player): void {
  const cost = ageAdvanceCost(world, player);
  if (!cost) return;
  pay(player, cost);
  player.age = Math.min(LAST_AGE, player.age + 1) as Age;
  applyUnitTiers(world, player);
  for (const p of world.players)
    world.events.push({
      kind: 'notice',
      player: p.id,
      text: p.id === player.id ? `You entered the ${AGE_NAMES[player.age]} Age` : `${player.name} entered the ${AGE_NAMES[player.age]} Age`,
    });
}
