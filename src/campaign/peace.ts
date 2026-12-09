/**
 * Peace between the player and an AI power: how the power answers the
 * player's terms, by readable rules on strength, and which peace would leave
 * no one at war with the player (the campaign needs one conqueror).
 */
import { ACCEPT_RATIO, TRIBUTE_RATIO } from './config';
import { allied, humanPower, neighbourPowers, powerStrength, type Answer } from './diplomacy';
import type { Campaign, PeaceTerm } from './types';

/** How `power` answers the player's proposal of peace on `term`. */
export function peaceAnswer(c: Campaign, power: number, term: PeaceTerm): Answer {
  const name = c.powers[power]!.name;
  const me = humanPower(c);
  const mine = powerStrength(c, me);
  const own = powerStrength(c, power);
  if (own >= ACCEPT_RATIO * mine) return { ok: false, reason: `${name} wants your land, not your gold.` };
  if (term === 'demand') return mine >= TRIBUTE_RATIO * own ? { ok: true } : { ok: false, reason: `${name} will not pay you tribute.` };
  if (term === 'peace') {
    const pressed = neighbourPowers(c, power).some((n) => n !== me && powerStrength(c, n) > own);
    return mine >= own || pressed ? { ok: true } : { ok: false, reason: `${name} expects to win this war.` };
  }
  return { ok: true };
}

/** Whether peace with `power` would leave no living power at war with the player (a peace being broken counts as war). */
export function wouldEndWar(c: Campaign, power: number): boolean {
  const me = humanPower(c);
  return c.powers.every((w) => !w.alive || w.id === me || w.id === power || allied(c, me, w.id) || c.treaties.some((t) => t.power === w.id && t.breaker < 0));
}
