/**
 * Trade: the player may open a route with a rival it is allied or at peace
 * with. Both sides are paid each turn, and more for each rare good the other
 * has that they do not. A route closes when the peace or alliance does. A
 * campaign without trade has an empty list, and none of this does anything.
 */
import { RARE_GOODS } from '../sim/config';
import type { RareGood } from '../sim/types';
import { TRADE_BASE, TRADE_GOOD, TRADE_LEAD, TRADE_PER_AGE } from './config';
import { allied, humanPower, treatyWith } from './diplomacy';
import { scoreOf } from './score';
import type { Campaign } from './types';

/** The rare goods a power has: those in its provinces that its age can use. */
export function goodsOf(c: Campaign, power: number): Set<RareGood> {
  const age = c.powers[power]!.age;
  return new Set(c.provinces.flatMap((q) => (q.owner === power && q.good && age >= RARE_GOODS[q.good].age ? [q.good] : [])));
}

/** The rare goods `partner` has that `power` does not. */
export function goodsFrom(c: Campaign, power: number, partner: number): RareGood[] {
  const own = goodsOf(c, power);
  return [...goodsOf(c, partner)].filter((g) => !own.has(g));
}

/** What a route with `partner` pays `power` each turn: more in later ages. */
export function routePays(c: Campaign, power: number, partner: number): number {
  return Math.round((TRADE_BASE + TRADE_GOOD * goodsFrom(c, power, partner).length) * (1 + TRADE_PER_AGE * c.powers[power]!.age));
}

/** What all its routes pay a power each turn. */
export function tradeIncome(c: Campaign, power: number): number {
  const me = humanPower(c);
  if (power === me) return c.routes.reduce((sum, a) => sum + routePays(c, me, a), 0);
  return c.routes.includes(power) ? routePays(c, power, me) : 0;
}

/** Why `power` would not trade with the player now; null if it would. Easy rivals always would. */
export function tradeAnswer(c: Campaign, power: number): string | null {
  if (c.setup.difficulty === 'easy' || scoreOf(c, humanPower(c)) < TRADE_LEAD * scoreOf(c, power)) return null;
  return `${c.powers[power]!.name} will not make you richer: your score is too far ahead of its own`;
}

/** Closes the routes whose peace or alliance is over. */
export function closeRoutes(c: Campaign): void {
  const me = humanPower(c);
  for (const a of c.routes) {
    if (allied(c, me, a) || treatyWith(c, a)) continue;
    c.routes = c.routes.filter((b) => b !== a);
    c.log.push({ round: c.round, power: a, kind: 'trade', province: c.powers[a]!.capital, text: `Your trade route with ${c.powers[a]!.name} closed.` });
  }
}
