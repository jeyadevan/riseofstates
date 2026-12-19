/**
 * Deals: on easy and normal, rivals come to the player with a trade route,
 * an alliance, or a demand for payment before they break a peace. A deal
 * stands until the end of the player's next turn, like an offer of peace. A
 * campaign without deals has an empty list, and none of this does anything.
 */
import { PEACE_REFUSAL_TURNS } from './config';
import { humanPower } from './diplomacy';
import { routePays } from './trade';
import type { Campaign, Deal } from './types';

/** The rival's standing deal with the player, if any. */
export function dealOf(c: Campaign, power: number): Deal | undefined {
  return c.deals.find((d) => d.power === power);
}

/** What the rival offers or demands, in the player's words. */
export function dealText(c: Campaign, d: Deal): string {
  const name = c.powers[d.power]!.name;
  if (d.kind === 'trade') return `${name} offers you a trade route: it would pay you ${routePays(c, humanPower(c), d.power)} a turn.`;
  if (d.kind === 'alliance') return `${name} offers you an alliance.`;
  return `${name} grows restless. Pay ${d.price} and it keeps the peace; otherwise it ends the peace at the start of its next turn.`;
}

/** The player turned the deal down (or let it lapse): an offer waits a while, a refused demand leads to the break. */
export function declineDeal(c: Campaign, d: Deal): void {
  const them = c.powers[d.power]!;
  if (d.kind === 'demand') them.refusedDemand = true;
  else them.dealFrom = Math.max(them.dealFrom, c.round + PEACE_REFUSAL_TURNS);
  c.deals = c.deals.filter((x) => x !== d);
}

/** At the end of the player's turn: every deal left unanswered is turned down. */
export function lapseDeals(c: Campaign): void {
  for (const d of [...c.deals]) declineDeal(c, d);
}

/** A rival's deal goes (it fell, or its peace is over). */
export function dropDeals(c: Campaign, power: number): void {
  c.deals = c.deals.filter((d) => d.power !== power);
}
