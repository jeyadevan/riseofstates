/** Playing cards: where each can be played, why not, and what it does. The player only (see cards.ts). */
import { UNIT_DEFS } from '../sim/config';
import { LAST_AGE } from '../sim/types';
import { addArmy, armySize, capOf } from './army';
import { CARDS, endTruce, truceLeft } from './cards';
import { CARD_BONUS, MAX_BUILT, MAX_STORES } from './config';
import { allied, atPeace, humanPower, isFree } from './diplomacy';
import type { Campaign, CardKind, Province } from './types';

/** Why the card cannot be played on this province now (or at all, for a card that needs none); null when it can. */
export function cardRefusal(c: Campaign, card: CardKind, province?: number): string | null {
  const cards = c.cards;
  const me = c.powers[humanPower(c)];
  if (!cards || !me) return 'There are no cards in this campaign';
  if (!cards.hand.includes(card)) return 'That card is not in your hand';
  if (cards.played === c.round) return 'You have already played a card this turn';
  const on = CARDS[card].on;
  if (!on) {
    if (card === 'march' && !me.attacked) return 'Use your first attack first';
    if (card === 'scholars' && me.age >= LAST_AGE) return 'Already in the last age';
    return null;
  }
  const q = c.provinces[province ?? -1];
  if (on === 'yours') return !q || q.owner !== me.id ? 'Not your province' : ownRefusal(c, card, q);
  if (!q || q.owner === me.id || isFree(c, q.owner)) return "Not a rival's province";
  const them = c.powers[q.owner]!.name;
  if (allied(c, me.id, q.owner)) return `You are allied with ${them}`;
  if (atPeace(c, me.id, q.owner)) return `You are at peace with ${them}`;
  if (card === 'truce') return truceLeft(c, q.owner) > 0 ? `You already have a truce with ${them}` : null;
  if (![...q.land, ...q.sea].some((j) => c.provinces[j]!.owner === me.id)) return 'Not a neighbouring province';
  return q.forts === 0 ? `${q.name} has no forts` : null;
}

function ownRefusal(c: Campaign, card: CardKind, q: Province): string | null {
  if (card === 'arms' && armySize(q.garrison) + CARD_BONUS.soldiers > capOf(c, q)) return `${q.name} has no room for ${CARD_BONUS.soldiers} more`;
  if (card === 'supply' && q.stores >= MAX_STORES) return `${q.name} can store no more wagons`;
  if (card === 'builders' && q.built >= MAX_BUILT) return `${q.name} is at the highest level`;
  return null;
}

/** The provinces a card that needs one can be played on now, ascending. */
export function cardTargets(c: Campaign, card: CardKind): number[] {
  return CARDS[card].on ? c.provinces.filter((q) => cardRefusal(c, card, q.id) === null).map((q) => q.id) : [];
}

/** Plays a card that may be played. `pay`: the player's income a turn now. */
export function playCard(c: Campaign, card: CardKind, province: number | undefined, pay: number): void {
  const cards = c.cards!;
  const me = c.powers[humanPower(c)]!;
  // a card that needs no province reads none
  const q = c.provinces[province ?? me.capital]!;
  cards.hand.splice(cards.hand.indexOf(card), 1);
  cards.played = c.round;
  const did = (): string => {
    switch (card) {
      case 'march':
        me.attacked = false;
        cards.marched = c.round;
        return 'you may attack again this turn.';
      case 'arms':
        addArmy(q.garrison, { [me.age >= UNIT_DEFS.heavy.minAge ? 'heavy' : 'light']: CARD_BONUS.soldiers });
        return `${CARD_BONUS.soldiers} soldiers joined ${q.name}.`;
      case 'sappers':
        endTruce(c, q.owner);
        q.forts = 0;
        return `${q.name} has lost its forts.`;
      case 'supply':
        q.stores = Math.min(MAX_STORES, q.stores + CARD_BONUS.wagons);
        return `${q.name} has ${q.stores} supply wagons for its next attack.`;
      case 'builders':
        q.built++;
        return `${q.name} is now at level ${q.built + 1}.`;
      case 'coffers':
        me.treasury += Math.round(pay * CARD_BONUS.income);
        return `${Math.round(pay * CARD_BONUS.income)} for the Treasury.`;
      case 'scholars':
        cards.scholars = c.round;
        return `the next age costs ${Math.round(100 * CARD_BONUS.age)}% less this turn.`;
      case 'truce':
        // an old truce with it has run out
        endTruce(c, q.owner);
        cards.truces.push({ power: q.owner, until: c.round + CARD_BONUS.truce });
        return `${c.powers[q.owner]!.name} will not attack you for ${CARD_BONUS.truce} turns.`;
    }
  };
  c.log.push({ round: c.round, power: me.id, kind: 'card', province: q.id, text: `${CARDS[card].name}: ${did()}` });
}
