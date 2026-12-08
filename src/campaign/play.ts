/**
 * Moving the campaign along between the player's decisions: AI powers take
 * their turns until it is the player's turn again, a battle needs the
 * player, or the campaign is over.
 */
import { aiTurn } from './ai';
import { resolvePending } from './battle';
import { applyCampaignCommand } from './rules';
import type { Campaign } from './types';

/** Safety stop for AI-only play with no end in sight. */
const ROUND_LIMIT = 1000;

/** One AI step: the power whose turn it is plays it, or ends it if its attack already happened. */
function step(c: Campaign): void {
  const p = c.powers[c.turn]!;
  // back from a battle that interrupted this power's turn: its attack is spent, so the turn ends
  if (p.attacked) applyCampaignCommand(c, p.id, { kind: 'endTurn' });
  else aiTurn(c, p.id);
}

export function advance(c: Campaign): void {
  while (c.outcome === 'playing' && !c.pending && c.round <= ROUND_LIMIT) {
    if (c.powers[c.turn]!.ai === null) return;
    step(c);
  }
}

/** Tests: plays on (auto-resolving every battle, ending the player's turns) until the campaign ends or `maxRounds` is passed. */
export function playUntil(c: Campaign, maxRounds: number): void {
  while (c.outcome === 'playing' && c.round <= maxRounds) {
    if (c.pending) resolvePending(c);
    else if (c.powers[c.turn]!.ai === null) applyCampaignCommand(c, c.turn, { kind: 'endTurn' });
    else step(c);
  }
}
