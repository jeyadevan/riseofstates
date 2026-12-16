/**
 * Cards: one-off boosts only the player has. The first time the player takes
 * a province with a rare good, a capital, or the last province of a whole
 * region, it is offered two cards and keeps one. The hand, the offers waiting
 * and what has already paid are the campaign's `cards` (null without cards,
 * and then none of this does anything). What each card does is in cardPlay.ts.
 */
import { RARE_GOODS } from '../sim/config';
import { pick } from '../sim/rng';
import { CARD_BONUS } from './config';
import { holderOf } from './regions';
import type { Campaign, CardKind, Cards, Province } from './types';

interface CardText {
  name: string;
  text: string;
  /** Whose province it is played on, if it needs one. */
  on?: 'yours' | 'theirs';
}

export const CARDS: Record<CardKind, CardText> = {
  march: { name: 'Forced March', text: 'Attack, or send a spy to overthrow, a second time this turn.' },
  arms: { name: 'Call to Arms', text: `${CARD_BONUS.soldiers} soldiers join one of your provinces, ready to fight now.`, on: 'yours' },
  sappers: { name: 'Sappers', text: "A rival's province next to yours loses all its forts.", on: 'theirs' },
  supply: { name: 'Supply Train', text: `${CARD_BONUS.wagons} supply wagons for one of your provinces: its next attack is stronger.`, on: 'yours' },
  builders: { name: 'Master Builders', text: 'One of your provinces gains a level.', on: 'yours' },
  coffers: { name: 'Full Coffers', text: "Half a turn's income, straight away." },
  scholars: { name: 'Gathering of Scholars', text: `Your next age costs ${Math.round(100 * CARD_BONUS.age)}% less, if you buy it this turn.` },
  truce: { name: 'Sworn Truce', text: `One rival cannot attack you or send spies for ${CARD_BONUS.truce} turns. Attacking it ends the truce.`, on: 'theirs' },
};
export const CARD_KINDS = Object.keys(CARDS) as CardKind[];
/** What an offer is drawn from: the two cards worth the most come up a third as often as the others. */
const DECK: readonly CardKind[] = CARD_KINDS.flatMap((k) => new Array<CardKind>(k === 'march' || k === 'arms' ? 1 : 3).fill(k));

/** Whether taking the province earns a card. */
const prized = (q: Province) => q.good !== null || q.level === 3;

/** No cards yet; what the player starts with never pays. */
export function newCards(provinces: readonly Province[], me: number): Cards {
  return { hand: [], offers: [], paid: provinces.filter((q) => q.owner === me && prized(q)).map((q) => q.id), paidRegions: [], played: -1, marched: -1, scholars: -1, truces: [] };
}

/** After the player has taken land: a choice of two cards for each prize it holds for the first time. */
export function earnCards(c: Campaign, me: number): void {
  const cards = c.cards;
  if (!cards) return;
  const offer = (why: string) => {
    const first = pick(c.rng, DECK);
    cards.offers.push({ why, pick: [first, pick(c.rng, DECK.filter((k) => k !== first))] });
  };
  for (const q of c.provinces) {
    if (q.owner !== me || !prized(q) || cards.paid.includes(q.id)) continue;
    cards.paid.push(q.id);
    offer(q.good === null || q.level === 3 ? `You took the capital ${q.name}.` : `You took ${q.name} and its ${RARE_GOODS[q.good].name.toLowerCase()}.`);
  }
  c.regions.forEach((r, k) => {
    if (holderOf(c, r) !== me || cards.paidRegions.includes(k)) return;
    cards.paidRegions.push(k);
    offer(`You hold all of ${r.name}.`);
  });
}

/** Turns of `power`'s truce with the player still to run (0: none). */
export function truceLeft(c: Campaign, power: number): number {
  const t = c.cards?.truces.find((u) => u.power === power);
  return t ? Math.max(0, t.until - c.round) : 0;
}

/** The player has moved against `power`: its truce is over. */
export function endTruce(c: Campaign, power: number): void {
  if (c.cards) c.cards.truces = c.cards.truces.filter((t) => t.power !== power);
}
