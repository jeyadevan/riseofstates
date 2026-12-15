/**
 * Wonders: eight great works, one for each age, only one of each in the
 * world. Whoever starts one first has claimed it; it takes a few turns, and
 * once it stands its owner has its bonus and its score. A wonder belongs to
 * whoever holds its province. A campaign without wonders has an empty list,
 * and none of this does anything.
 */
import { WONDERS } from '../sim/config';
import type { Age } from '../sim/types';
import { SCORE_ELEVATOR, SCORE_PER_WONDER, WONDER_BONUS } from './config';
import type { Campaign, Wonder } from './types';

/** Each wonder by the age that may build it. */
export const RING = 0;
export const AMPHITHEATRE = 1;
export const CATHEDRAL = 2;
export const STAR_FORTRESS = 3;
export const EXCHANGE = 4;
export const PALACE = 5;
export const SPACE_CENTRE = 6;
export const ELEVATOR = 7;

const pct = (share: number) => `${Math.round(100 * share)}%`;

/** What each wonder does for its owner, to follow a colon. */
const EFFECTS: readonly string[] = [
  `soldiers cost ${pct(WONDER_BONUS.soldiers)} less`,
  `each province holds ${WONDER_BONUS.room} more soldiers`,
  `new ages cost ${pct(WONDER_BONUS.ages)} less`,
  `provinces defend ${pct(WONDER_BONUS.defence)} better`,
  `income is ${pct(WONDER_BONUS.income)} higher`,
  `forts and levels cost ${pct(WONDER_BONUS.works)} less`,
  "every province's troops are seen",
  'the highest score of any wonder',
];

export const wonderName = (age: Age): string => WONDERS[age]!.name;
export const wonderEffect = (age: Age): string => EFFECTS[age]!;
export const wonderScore = (age: Age): number => (age === ELEVATOR ? SCORE_ELEVATOR : SCORE_PER_WONDER);

/** The power a wonder belongs to: its province's owner. */
export const wonderOwner = (c: Campaign, w: Wonder): number => c.provinces[w.province]!.owner;

/** The wonder in the province, finished or not. */
export function wonderAt(c: Campaign, province: number): Wonder | null {
  return c.wonders.find((w) => w.province === province) ?? null;
}

/** Whether the power has the finished wonder of this age. */
export function hasWonder(c: Campaign, power: number, age: number): boolean {
  return c.wonders.some((w) => w.age === age && w.left === 0 && wonderOwner(c, w) === power);
}

/** The wonder the power is building now. */
export function risingWonder(c: Campaign, power: number): Wonder | null {
  return c.wonders.find((w) => w.left > 0 && wonderOwner(c, w) === power) ?? null;
}

const say = (c: Campaign, power: number, province: number, text: string) => c.log.push({ round: c.round, power, kind: 'wonder', province, text });

/** Work on the power's wonder goes on, at the start of its turn. */
export function advanceWonder(c: Campaign, power: number): void {
  const w = risingWonder(c, power);
  if (!w || --w.left > 0) return;
  const where = `the ${wonderName(w.age)} in ${c.provinces[w.province]!.name}`;
  const p = c.powers[power]!;
  say(c, power, w.province, p.ai === null ? `You finished ${where}: ${wonderEffect(w.age)}.` : `${p.name} finished ${where}.`);
}

/** The province has just changed hands: its finished wonder goes to the new owner, one still being built is lost. */
export function wonderTaken(c: Campaign, province: number): void {
  const w = wonderAt(c, province);
  if (!w) return;
  const q = c.provinces[province]!;
  const p = c.powers[q.owner]!;
  if (w.left > 0) {
    c.wonders = c.wonders.filter((x) => x !== w);
    say(c, q.owner, province, `The unfinished ${wonderName(w.age)} in ${q.name} was destroyed.`);
  } else say(c, q.owner, province, p.ai === null ? `The ${wonderName(w.age)} is now yours.` : `The ${wonderName(w.age)} now belongs to ${p.name}.`);
}
