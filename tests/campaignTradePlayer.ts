/** Balance tests: makes peace and trades the way a sensible player would. */
import { neighbourPowers, powerStrength, treatyWith } from '../src/campaign/diplomacy';
import { pactOf } from '../src/campaign/pacts';
import { applyCampaignCommand, validateCampaignCommand } from '../src/campaign/rules';
import { routePays } from '../src/campaign/trade';
import type { Campaign, PeaceTerm } from '../src/campaign/types';

/** The rivals it stays at peace with, at most. */
const FRIENDS = 2;

/**
 * Before the turn's other orders: accepts offers of peace, seeks peace with
 * the strongest neighbours (first those in a pact against the player) while
 * it has fewer than FRIENDS of them, always leaving a neighbour to fight, and
 * opens the routes that pay most.
 */
export function useDiplomacy(c: Campaign): void {
  if (c.pending || c.turn !== 0 || c.outcome !== 'playing') return;
  const order = (cmd: Parameters<typeof applyCampaignCommand>[2]) => applyCampaignCommand(c, 0, cmd).ok;
  const friends = () => c.powers.filter((p) => p.alive && (c.allies.includes(p.id) || treatyWith(c, p.id)));
  for (const a of [...c.peaceOffers]) if (friends().length < FRIENDS) order({ kind: 'answerOffer', power: a, accept: true });
  const foes = neighbourPowers(c, 0).filter((p) => !friends().some((f) => f.id === p));
  if (friends().length < FRIENDS && foes.length > 1) {
    const against = (p: number) => Number(pactOf(c, p)?.against === 0);
    const them = foes.sort((a, b) => against(b) - against(a) || powerStrength(c, b) - powerStrength(c, a))[0]!;
    const term = (['demand', 'peace'] as PeaceTerm[]).find((t) => validateCampaignCommand(c, 0, { kind: 'makePeace', power: them, term: t }).ok);
    if (term) order({ kind: 'makePeace', power: them, term });
  }
  for (const f of friends().sort((a, b) => routePays(c, 0, b.id) - routePays(c, 0, a.id))) order({ kind: 'trade', power: f.id });
}
