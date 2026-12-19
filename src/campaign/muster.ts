/**
 * Warnings of attack (easy and normal): a rival that picks a province of the
 * player's, or an ally's province beside one of the player's, musters first.
 * It names where it attacks from, what it attacks and with what, and attacks
 * on its next turn unless the muster is called off for a reason the turn
 * report states. Attacks between rivals, and on hard, come at once.
 */
import { armySize } from './army';
import { truceLeft } from './cards';
import { allied, atPeace, humanPower } from './diplomacy';
import { inPact } from './pacts';
import { CAMPAIGN_UNITS, type Army, type Campaign, type Muster } from './types';

/** Whether `attacker`'s attack on `to` is announced a turn ahead. */
export function warns(c: Campaign, attacker: number, to: number): boolean {
  const me = humanPower(c);
  const q = c.provinces[to];
  if (!c.setup.warnings || me < 0 || attacker === me || !q || c.powers[attacker]?.ai == null) return false;
  if (q.owner === me) return true;
  return allied(c, me, q.owner) && [...q.land, ...q.sea].some((j) => c.provinces[j]!.owner === me);
}

/** The muster against `to` by a living rival (the lowest attacker id first), if any. */
export function musterOn(c: Campaign, to: number): Muster | undefined {
  return c.musters.filter((m) => m.to === to && c.powers[m.attacker]?.alive).sort((a, b) => a.attacker - b.attacker)[0];
}

/** `attacker`'s muster from an earlier round, due now. */
export function dueMuster(c: Campaign, attacker: number): Muster | undefined {
  return c.musters.find((m) => m.attacker === attacker && m.round < c.round);
}

/** What of the mustered army can still march: in its province, not newly arrived. */
export function musterArmy(c: Campaign, m: Muster): Army {
  const from = c.provinces[m.from]!;
  const out: Army = {};
  for (const k of CAMPAIGN_UNITS) {
    const n = Math.min(m.army[k] ?? 0, (from.garrison[k] ?? 0) - (from.fresh[k] ?? 0));
    if (n > 0) out[k] = n;
  }
  return out;
}

/** Why the muster cannot go ahead now, or null. */
export function callOffReason(c: Campaign, m: Muster): string | null {
  const me = humanPower(c);
  const from = c.provinces[m.from]!;
  const to = c.provinces[m.to]!;
  if (from.owner !== m.attacker) return `${from.name} was lost`;
  if (to.owner !== m.defender) return `${to.name} changed hands`;
  if (m.defender !== me && !allied(c, me, m.defender)) return `${c.powers[m.defender]!.name} is no longer your ally`;
  if (atPeace(c, m.attacker, m.defender)) return 'it is at peace with you';
  if (m.defender === me && truceLeft(c, m.attacker) > 0) return 'your truce holds';
  if (inPact(c, m.attacker, m.defender)) return `it is in a pact with ${c.powers[m.defender]!.name}`;
  if (armySize(musterArmy(c, m)) === 0) return 'it has no army left';
  return null;
}

export function dropMuster(c: Campaign, m: Muster): void {
  c.musters = c.musters.filter((x) => x !== m);
}

/** Drops the muster, saying why in the turn report. */
export function callOff(c: Campaign, m: Muster, reason: string): void {
  dropMuster(c, m);
  c.log.push({ round: c.round, power: m.attacker, kind: 'muster', province: m.to, text: `${c.powers[m.attacker]!.name} called off its attack on ${c.provinces[m.to]!.name}: ${reason}.` });
}
