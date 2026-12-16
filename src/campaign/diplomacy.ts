/**
 * Alliances: only the player has allies. An AI power answers a proposal by
 * readable rules: it will not ally with its greatest threat, and it wants an
 * ally only against a neighbour stronger than itself.
 */
import { armyStrength } from './battle';
import { GRACE_FREE_LAND, GRACE_ROUNDS } from './config';
import type { Campaign, Treaty } from './types';

export type Answer = { ok: true } | { ok: false; reason: string };

/** The player's power, -1 in an AI-only campaign. */
export function humanPower(c: Campaign): number {
  return c.powers.findIndex((p) => p.ai === null);
}

/** Whether `power` is the militia of the free land, which is no one's enemy until attacked. */
export function isFree(c: Campaign, power: number): boolean {
  return c.powers[power]?.free === true;
}

/** Whether `a` and `b` are allies: one of them is the player, the other in the player's alliances. */
export function allied(c: Campaign, a: number, b: number): boolean {
  const me = humanPower(c);
  if (me < 0) return false;
  return (a === me && c.allies.includes(b)) || (b === me && c.allies.includes(a));
}

/** The player's treaty of peace with `power`, if any (one being broken too). */
export function treatyWith(c: Campaign, power: number): Treaty | undefined {
  return c.treaties.find((t) => t.power === power);
}

/** Whether `a` and `b` are at peace: one of them is the player, with a treaty with the other (one being broken too). */
export function atPeace(c: Campaign, a: number, b: number): boolean {
  const me = humanPower(c);
  if (me < 0) return false;
  return (a === me && treatyWith(c, b) !== undefined) || (b === me && treatyWith(c, a) !== undefined);
}

/** The first round a rival may attack or spy on the player (the breathing period is over). */
export function firstRaid(c: Campaign): number {
  return Math.max(GRACE_ROUNDS[c.setup.difficulty], c.setup.realm === undefined ? 0 : GRACE_FREE_LAND);
}

/** Every unit a power holds, by its auto-resolve strength. */
export function powerStrength(c: Campaign, power: number): number {
  let s = 0;
  for (const p of c.provinces) if (p.owner === power) s += armyStrength(c, power, p.garrison);
  return s;
}

/** The powers holding a province next to one of `power`'s, over land or sea, ascending (free land is no power's). */
export function neighbourPowers(c: Campaign, power: number): number[] {
  const out = new Set<number>();
  for (const p of c.provinces) {
    if (p.owner !== power) continue;
    for (const j of [...p.land, ...p.sea]) {
      const owner = c.provinces[j]!.owner;
      if (owner !== power && !isFree(c, owner)) out.add(owner);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** How `power` answers the player's proposal of an alliance. */
export function allianceAnswer(c: Campaign, power: number): Answer {
  const name = c.powers[power]!.name;
  const me = humanPower(c);
  const near = neighbourPowers(c, power);
  const others = near.filter((n) => n !== me);
  const mine = powerStrength(c, me);
  if (near.includes(me) && others.every((n) => mine >= powerStrength(c, n))) return { ok: false, reason: `${name} sees you as its greatest threat.` };
  const own = powerStrength(c, power);
  if (!others.some((n) => powerStrength(c, n) > own)) return { ok: false, reason: `${name} fears no one enough to need allies.` };
  return { ok: true };
}

/**
 * The final war: when every living power is the player, an ally, or at a
 * peace with the player that is not being broken (and at least two live),
 * every alliance and treaty ends, so one conqueror is left to win.
 */
export function checkFinalWar(c: Campaign): void {
  if (c.allies.length === 0 && c.treaties.length === 0) return;
  const me = humanPower(c);
  const alive = c.powers.filter((p) => p.alive);
  const friend = (id: number) => id === me || c.allies.includes(id) || c.treaties.some((t) => t.power === id && t.breaker < 0);
  if (alive.length < 2 || !alive.every((p) => friend(p.id))) return;
  c.allies = [];
  c.treaties = [];
  c.log.push({ round: c.round, power: me, kind: 'finalWar', province: c.powers[me]!.capital, text: 'The last alliances and treaties end. The final war begins.' });
}
