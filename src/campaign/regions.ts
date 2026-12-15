/**
 * Regions: the world's provinces in named groups of about four. A power that
 * holds every province of one has its bonus, and scores for it. Who holds a
 * region is always worked out from the provinces, never stored. A campaign
 * without regions has an empty list, and none of this does anything.
 */
import { nextInt, pick, type Rng } from '../sim/rng';
import { PROVINCES_PER_REGION, REGION_BONUS } from './config';
import type { Campaign, Province, Region, RegionKind } from './types';

/** The fewest provinces in a region. */
const MIN_REGION = 3;
/** The fewest provinces any power still has to win for a whole region when the campaign starts. */
const TO_WIN = 2;
/** The fault of a region that breaks either rule, and how many groupings to try for one without. */
const BAD = 20;
const TRIES = 20;

export const REGION_KINDS: readonly RegionKind[] = ['market', 'recruiting', 'highland', 'learned'];

const FIRST = ['Amber', 'Silver', 'Grey', 'Green', 'Windy', 'Golden', 'Misty', 'Stony', 'Copper', 'Salt', 'Hollow', 'Crimson', 'White', 'Quiet', 'Thorn', 'Willow'];
const SECOND: Record<RegionKind, readonly string[]> = {
  market: ['Vale', 'Fairlands', 'Crossings'],
  recruiting: ['Plains', 'Marches', 'Steppe'],
  highland: ['Hills', 'Highlands', 'Crags'],
  learned: ['Groves', 'Meadows', 'Waters'],
};

function shuffled<T>(rng: Rng, list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = nextInt(rng, i + 1);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/**
 * Groups the provinces. Every capital starts a region of its own, the others
 * start far from those; the smallest grows first, then neighbours trade border
 * provinces until no trade makes them better. Each region stays in one piece
 * (by land and sea lanes), every power has TO_WIN or more still to win for a
 * whole one wherever the map allows, and the kinds are shared out evenly.
 */
export function makeRegions(rng: Rng, provinces: readonly Province[], capitals: readonly number[]): Region[] {
  const n = provinces.length;
  const links = (p: number) => [...provinces[p]!.land, ...provinces[p]!.sea];
  const hops = (from: number): number[] => {
    const d = new Array<number>(n).fill(Infinity);
    d[from] = 0;
    const q = [from];
    for (let i = 0; i < q.length; i++)
      for (const r of links(q[i]!))
        if (d[r] === Infinity) {
          d[r] = d[q[i]!]! + 1;
          q.push(r);
        }
    return d;
  };

  const steps = provinces.map((_, p) => hops(p));
  const inOnePiece = (list: readonly number[]): boolean => {
    const seen = new Set(list.slice(0, 1));
    for (const at of seen) for (const r of links(at)) if (list.includes(r)) seen.add(r);
    return list.length > 0 && seen.size === list.length;
  };
  /** How far a region is from a good one: of the usual size, not tiny, and with enough still to win for every power. */
  const fault = (list: readonly number[]): number => {
    const most = Math.max(...capitals.map((_, power) => list.filter((p) => provinces[p]!.owner === power).length));
    return (list.length - PROVINCES_PER_REGION) ** 2 + BAD * Math.max(0, MIN_REGION - list.length) + BAD * Math.max(0, TO_WIN - (list.length - most));
  };
  const moveable = (from: readonly number[], to: readonly number[]) => from.filter((p) => !capitals.includes(p) && links(p).some((r) => to.includes(r)));

  const group = (anywhere: boolean): number[][] => {
    const seeds = [...capitals];
    const from = seeds.map((s) => steps[s]!);
    const count = Math.max(seeds.length, Math.round(n / PROVINCES_PER_REGION));
    while (seeds.length < count) {
      let best = 0;
      let bestD = -1;
      for (let p = 0; p < n; p++) {
        const d = Math.min(...from.map((h) => h[p]!));
        if (d > bestD) [best, bestD] = [p, d];
      }
      // a later try starts them anywhere free
      if (anywhere) best = pick(rng, steps.flatMap((_, p) => (seeds.includes(p) ? [] : [p])));
      seeds.push(best);
      from.push(steps[best]!);
    }

    // the smallest region that can grow takes the free province nearest its start
    const of = new Array<number>(n).fill(-1);
    const groups = seeds.map((s, k) => {
      of[s] = k;
      return [s];
    });
    for (let grown = true; grown; ) {
      grown = false;
      for (const k of groups.map((_, i) => i).sort((a, b) => groups[a]!.length - groups[b]!.length || a - b)) {
        const next = groups[k]!.flatMap(links).filter((p) => of[p] === -1).sort((a, b) => from[k]![a]! - from[k]![b]! || a - b)[0];
        if (next === undefined) continue;
        of[next] = k;
        groups[k]!.push(next);
        grown = true;
        break;
      }
    }

    // then border provinces change region, one at a time or two swapped, while that makes the grouping better
    for (;;) {
      let best: { a: number; b: number; newA: number[]; newB: number[] } | null = null;
      let gain = 0;
      const consider = (a: number, b: number, newA: number[], newB: number[]) => {
        const g = fault(groups[a]!) + fault(groups[b]!) - fault(newA) - fault(newB);
        if (g <= gain || !inOnePiece(newA) || !inOnePiece(newB)) return;
        best = { a, b, newA, newB };
        gain = g;
      };
      for (const swap of [false, true]) {
        if (best) break;
        groups.forEach((A, a) =>
          groups.forEach((B, b) => {
            if (a === b) return;
            for (const p of moveable(A, B)) {
              const without = A.filter((r) => r !== p);
              if (!swap) consider(a, b, without, [...B, p]);
              else for (const q of moveable(B, A)) consider(a, b, [...without, q], [...B.filter((r) => r !== q), p]);
            }
          }),
        );
      }
      if (!best) break;
      const { a, b, newA, newB } = best as { a: number; b: number; newA: number[]; newB: number[] };
      groups[a] = newA;
      groups[b] = newB;
    }
    return groups;
  };

  // the first grouping without a bad region, or the best of a few
  let groups: number[][] = [];
  let least = Infinity;
  for (let t = 0; t < TRIES && least >= BAD; t++) {
    const next = group(t > 0);
    const worst = Math.max(...next.map(fault));
    if (worst < least) [groups, least] = [next, worst];
  }

  const names = shuffled(rng, FIRST);
  const kinds: RegionKind[] = [];
  while (kinds.length < groups.length) kinds.push(...shuffled(rng, REGION_KINDS));
  return groups.map((list, k) => {
    const kind = kinds[k]!;
    const second = SECOND[kind];
    return { name: `${names[k % names.length]} ${second[nextInt(rng, second.length)]}`, kind, provinces: list.sort((a, b) => a - b), told: -1 };
  });
}

/** The power that holds every province of the region; -1 for none (the militia of the free land holds none). */
export function holderOf(c: Campaign, r: Region): number {
  const owner = c.provinces[r.provinces[0] ?? -1]?.owner ?? -1;
  return owner >= 0 && !c.powers[owner]?.free && r.provinces.every((p) => c.provinces[p]!.owner === owner) ? owner : -1;
}

export function regionOf(c: Campaign, province: number): Region | null {
  return c.regions.find((r) => r.provinces.includes(province)) ?? null;
}

/** The power's bonus of a kind that counts everywhere (recruiting, learned): its share for each such region held. */
export function bonusShare(c: Campaign, power: number, kind: RegionKind): number {
  return REGION_BONUS[kind] * c.regions.filter((r) => r.kind === kind && holderOf(c, r) === power).length;
}

/** Whether the province has its region's bonus of this kind (market, highland): `power` owns it and the rest of the region. */
export function inHeld(c: Campaign, power: number, province: number, kind: RegionKind): boolean {
  const r = regionOf(c, province);
  return r !== null && r.kind === kind && holderOf(c, r) === power;
}

/** What holding a region of this kind does, to follow a colon. */
export function bonusText(kind: RegionKind): string {
  const n = `${Math.round(100 * REGION_BONUS[kind])}%`;
  return {
    market: `its provinces earn ${n} more`,
    recruiting: `soldiers cost ${n} less`,
    highland: `its provinces defend ${n} better`,
    learned: `the next age costs ${n} less`,
  }[kind];
}

/** Tells the player, in the turn report, which regions changed hands since it was last told. */
export function reportRegions(c: Campaign, me: number): void {
  for (const r of c.regions) {
    const now = holderOf(c, r);
    if (now === r.told) continue;
    const say = (power: number, text: string) => c.log.push({ round: c.round, power, kind: 'region', province: r.provinces[0]!, text });
    if (r.told === me) say(me, `You no longer hold all of ${r.name}.`);
    if (now === me) say(me, `You hold all of ${r.name}: ${bonusText(r.kind)}.`);
    else if (now >= 0) say(now, `${c.powers[now]!.name} holds all of ${r.name}.`);
    r.told = now;
  }
}
