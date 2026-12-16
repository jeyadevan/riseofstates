/**
 * Pacts between rivals: two that both border one much stronger power stop
 * attacking each other and go for it first. A rival is in one pact at most,
 * and in none while it is the player's ally or at peace with the player, so
 * the player's diplomacy breaks them up. On easy no pact is ever made against
 * the player. A campaign without pacts has an empty list, and none of this
 * does anything.
 */
import { PACT_RATIO, PACT_RATIO_PLAYER, PACT_TURNS } from './config';
import { allied, firstRaid, humanPower, neighbourPowers, powerStrength, treatyWith } from './diplomacy';
import type { Campaign, Pact } from './types';

export function pactOf(c: Campaign, power: number): Pact | undefined {
  return c.pacts.find((p) => p.members.includes(power));
}

/** Whether the two rivals are in a pact with each other. */
export function inPact(c: Campaign, a: number, b: number): boolean {
  return a !== b && pactOf(c, a)?.members.includes(b) === true;
}

/** The other member of a rival's pact. */
export const partnerIn = (p: Pact, power: number): number => (p.members[0] === power ? p.members[1] : p.members[0]);

const say = (c: Campaign, power: number, text: string) => c.log.push({ round: c.round, power, kind: 'pact', province: c.powers[power]!.capital, text });

/** A rival the player has made peace or an alliance with leaves its pact, which ends it. */
export function leavePact(c: Campaign, power: number): void {
  const p = pactOf(c, power);
  if (!p) return;
  c.pacts = c.pacts.filter((x) => x !== p);
  say(c, power, `${c.powers[power]!.name} left its pact with ${c.powers[partnerIn(p, power)]!.name}.`);
}

/** At the start of a round: pacts whose threat has passed end, and rivals under a common threat make new ones. */
export function reviewPacts(c: Campaign): void {
  if (!c.setup.pacts) return;
  const me = humanPower(c);
  const strength = c.powers.map((p) => (p.alive ? powerStrength(c, p.id) : 0));
  const near = c.powers.map((p) => (p.alive ? neighbourPowers(c, p.id) : []));
  const stronger = (p: Pact, by: number) => strength[p.against]! >= by * Math.max(...p.members.map((m) => strength[m]!));

  for (const p of c.pacts) {
    const [a, b] = p.members;
    if (c.powers[p.against]!.alive && (c.round - p.since < PACT_TURNS || (stronger(p, 1) && p.members.some((m) => near[m]!.includes(p.against))))) continue;
    c.pacts = c.pacts.filter((x) => x !== p);
    say(c, a, `The pact between ${c.powers[a]!.name} and ${c.powers[b]!.name} is over.`);
  }

  const free = (id: number) => c.powers[id]!.alive && id !== me && !pactOf(c, id) && !allied(c, me, id) && !treatyWith(c, id);
  for (const a of c.powers.map((p) => p.id))
    for (const b of near[a]!) {
      if (b < a || !free(a) || !free(b)) continue;
      // the strongest power beside both, if it is strong enough to fear
      const against = near[a]!
        .filter((t) => near[b]!.includes(t) && stronger({ members: [a, b], against: t, since: 0 }, t === me ? PACT_RATIO_PLAYER : PACT_RATIO))
        .filter((t) => t !== me || (c.setup.difficulty !== 'easy' && c.round >= firstRaid(c)))
        .sort((s, t) => strength[t]! - strength[s]! || s - t)[0];
      if (against === undefined) continue;
      c.pacts.push({ members: [a, b], against, since: c.round });
      say(c, a, `${c.powers[a]!.name} and ${c.powers[b]!.name} made a pact against ${against === me ? 'you' : c.powers[against]!.name}.`);
    }
}
