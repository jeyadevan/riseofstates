/** Balance tests: keeps and plays the player's cards the way a sensible player would. */
import { isBorder } from '../src/campaign/ai';
import { armySize } from '../src/campaign/army';
import { cardTargets } from '../src/campaign/cardPlay';
import { neighbourPowers, powerStrength } from '../src/campaign/diplomacy';
import { ageCost, applyCampaignCommand } from '../src/campaign/rules';
import type { Campaign, CardKind } from '../src/campaign/types';

/** The cards worth most first. */
const WORTH: readonly CardKind[] = ['march', 'arms', 'coffers', 'scholars', 'builders', 'sappers', 'supply', 'truce'];

/** Takes the better card of each offer (a full hand gives up its worst for a better one). */
function takeCards(c: Campaign): void {
  const cards = c.cards!;
  const worth = (k: CardKind) => WORTH.indexOf(k);
  while (cards.offers.length > 0) {
    const [a, b] = cards.offers[0]!.pick;
    const choice = worth(a) <= worth(b) ? 0 : 1;
    const worst = cards.hand.reduce((w, k, i) => (worth(k) > worth(cards.hand[w]!) ? i : w), 0);
    const keep = cards.hand.length < 5 || worth(cards.offers[0]!.pick[choice]) < worth(cards.hand[worst]!);
    applyCampaignCommand(c, 0, { kind: 'takeCard', choice: keep ? choice : -1, drop: worst });
  }
}

/** Plays the first card worth playing now, before the turn's other orders (or, for a Forced March, after the attack). True if one was played. */
export function useCards(c: Campaign): boolean {
  if (!c.cards || c.pending || c.turn !== 0 || c.outcome !== 'playing') return false;
  takeCards(c);
  const me = c.powers[0]!;
  const play = (card: CardKind, province?: number) => applyCampaignCommand(c, 0, { kind: 'playCard', card, province }).ok;
  if (me.attacked) return play('march');
  // the largest army on a border is the one that attacks
  const best = (card: CardKind) =>
    cardTargets(c, card)
      .map((id) => c.provinces[id]!)
      .filter((q) => isBorder(c, q))
      .sort((a, b) => armySize(b.garrison) - armySize(a.garrison))[0]?.id;
  const cost = ageCost(c, 0);
  if (cost !== null && me.treasury < cost && me.treasury >= cost * 0.7 && play('scholars')) return true;
  for (const card of ['arms', 'supply'] as const) {
    const at = best(card);
    if (at !== undefined && play(card, at)) return true;
  }
  const walled = cardTargets(c, 'sappers').sort((a, b) => c.provinces[b]!.forts - c.provinces[a]!.forts)[0];
  if (walled !== undefined && c.provinces[walled]!.forts > 1 && play('sappers', walled)) return true;
  if (play('builders', cardTargets(c, 'builders')[0]) || play('coffers')) return true;
  const strongest = neighbourPowers(c, 0).sort((a, b) => powerStrength(c, b) - powerStrength(c, a))[0];
  if (c.round < 10 || strongest === undefined || powerStrength(c, strongest) < powerStrength(c, 0)) return false;
  return play('truce', c.powers[strongest]!.capital);
}
