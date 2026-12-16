/**
 * The Library's four research tracks (spec §3.4), four levels each.
 *  Military  +25 population limit; unlocks the age's unit tier
 *  Commerce  +100 commerce limit on every capped resource
 *  Civics    +1 city limit, +2 border radius
 *  Science   −15% cost on all research, compounding
 * A track can be researched at most one level beyond the current age index,
 * so level 8 is only reachable in the Information Age.
 */
import {
  AGE_NAMES,
  LEGION_MILITARY_DISCOUNT,
  RESEARCH_COST,
  SAGES_RESEARCH,
  SCIENCE_DISCOUNT,
  TRACK_MAX_LEVEL,
  TRACKS,
} from '../config';
import { canAfford, missing, pay, scaleCost } from '../economy/resources';
import { researchFactor } from '../economy/goods';
import { LAST_AGE, type Cost, type PlayerId, type TrackKind } from '../types';
import { unitMaxHp, type Player, type World } from '../world';
import { trainTier } from '../units/kinds';

export const TRACK_INFO: Record<TrackKind, { name: string; effect: string }> = {
  military: { name: 'Military', effect: '+25 population limit and the age’s stronger units' },
  commerce: { name: 'Commerce', effect: '+100 commerce limit on food, timber, metal and oil' },
  civics: { name: 'Civics', effect: '+1 city limit and +2 border radius' },
  science: { name: 'Science', effect: '15% off all future research' },
};

export function scienceMultiplier(scienceLevel: number): number {
  return Math.pow(SCIENCE_DISCOUNT, scienceLevel);
}

/** Cost of researching the next level of `track` for this player. */
export function researchCost(player: Player, track: TrackKind): Cost | null {
  const level = player.research[track];
  const base = RESEARCH_COST[level];
  if (!base) return null;
  let mult = scienceMultiplier(player.research.science);
  if (track === 'military' && player.nation === 'legion') mult *= LEGION_MILITARY_DISCOUNT;
  if (player.nation === 'sages') mult *= SAGES_RESEARCH;
  mult *= researchFactor(player); // Papyrus
  return scaleCost(base, () => mult);
}

/** Highest level a track may reach in the player's current age. */
export function maxLevelForAge(age: number): number {
  return Math.min(TRACK_MAX_LEVEL, age + 1);
}

export function hasLibrary(world: World, player: PlayerId): boolean {
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (b && b.type === 'building' && b.owner === player && b.kind === 'library' && b.progress >= 1) return true;
  }
  return false;
}

export function researchBlocker(world: World, player: Player, track: TrackKind): string | null {
  if (!TRACKS.includes(track)) return 'Unknown track';
  const level = player.research[track];
  if (level >= TRACK_MAX_LEVEL) return 'Fully researched';
  if (level + 1 > maxLevelForAge(player.age)) return `Advance to the ${AGE_NAMES[Math.min(LAST_AGE, player.age + 1)]} Age first`;
  if (!hasLibrary(world, player.id)) return 'Build a Library first';
  const cost = researchCost(player, track);
  if (!cost) return 'Fully researched';
  if (!canAfford(player, cost)) return missing(player, cost);
  return null;
}

/** Bring every military unit of the player up to its current tier, keeping HP fraction. */
export function applyUnitTiers(world: World, player: Player): void {
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.owner !== player.id) continue;
    const tier = trainTier(player, u.kind);
    if (tier <= u.tier) continue;
    const frac = u.hp / u.maxHp;
    u.tier = tier;
    u.maxHp = unitMaxHp(u.kind, tier);
    u.hp = u.maxHp * frac;
  }
}

export function applyResearch(world: World, player: Player, track: TrackKind): void {
  const cost = researchCost(player, track);
  if (!cost) return;
  pay(player, cost);
  player.research[track]++;
  if (track === 'civics') world.bordersDirty = true;
  if (track === 'military') applyUnitTiers(world, player);
  world.events.push({ kind: 'notice', player: player.id, text: `${TRACK_INFO[track].name} ${player.research[track]} researched` });
}
