/**
 * Attacks and their results. An attack either takes the province outright
 * (overpower), waits as a pending battle for the player to fight or
 * auto-resolve, or (between AI powers) is auto-resolved at once. Every
 * outcome, fought or not, is applied through `applyBattleResult`.
 */
import { UNIT_DEFS } from '../sim/config';
import { nextFloat } from '../sim/rng';
import type { Age } from '../sim/types';
import { tierScale } from '../sim/units/kinds';
import { addArmy, armySize, capOf, clampFresh, subtractArmy, trimArmy } from './army';
import { CAPITAL_BONUS, FORT_BONUS, LEGION_STRENGTH, LUCK, MAX_FORTS, OVERPOWER, SHARPNESS, SIEGE_PER_FORT, WINNER_LOSS } from './config';
import { CAMPAIGN_UNITS, type Army, type BattleResult, type Campaign, type CampaignEvent, type CampaignUnit, type PendingBattle } from './types';

/** One unit's fighting worth: hit points against damage dealt, at the age's tier. */
export function unitStrength(unit: CampaignUnit, age: Age): number {
  const d = UNIT_DEFS[unit];
  return Math.sqrt((d.hp * d.damage) / d.period) * tierScale(age);
}

export function armyStrength(c: Campaign, power: number, army: Army): number {
  const p = c.powers[power];
  if (!p) return 0;
  let s = 0;
  for (const k of CAMPAIGN_UNITS) s += (army[k] ?? 0) * unitStrength(k, p.age);
  return s * (p.nation === 'legion' ? LEGION_STRENGTH : 1);
}

/** The forts that count against an attack: every SIEGE_PER_FORT siege engines in it cancel one. */
export function fortsAgainst(forts: number, attack?: Army): number {
  return Math.max(0, forts - Math.floor((attack?.siege ?? 0) / SIEGE_PER_FORT));
}

/** A province's defence against `attack` (or any attack without siege): its garrison under its owner, with forts and the capital's walls. */
export function defenceStrength(c: Campaign, province: number, attack?: Army): number {
  const q = c.provinces[province];
  if (!q) return 0;
  return armyStrength(c, q.owner, q.garrison) * (1 + FORT_BONUS * fortsAgainst(q.forts, attack)) * (q.level === 3 ? CAPITAL_BONUS : 1);
}

/** The attacker's chance to win an auto-resolve. */
export function odds(c: Campaign, b: PendingBattle): number {
  const a = armyStrength(c, b.attacker, b.army);
  const d = defenceStrength(c, b.to, b.army);
  if (d <= 0) return 1;
  if (a <= 0) return 0;
  return a ** SHARPNESS / (a ** SHARPNESS + d ** SHARPNESS);
}

const isHuman = (c: Campaign, power: number) => c.powers[power]?.ai === null;

function log(c: Campaign, power: number, kind: CampaignEvent['kind'], province: number, text: string): void {
  c.log.push({ round: c.round, power, kind, province, text });
}

export function launchAttack(c: Campaign, power: number, cmd: { from: number; to: number; army: Army }): void {
  const from = c.provinces[cmd.from]!;
  const to = c.provinces[cmd.to]!;
  subtractArmy(from.garrison, cmd.army);
  clampFresh(from);
  c.powers[power]!.attacked = true;
  const army: Army = {};
  addArmy(army, cmd.army);
  const b: PendingBattle = { from: from.id, to: to.id, attacker: power, defender: to.owner, army, kind: isHuman(c, to.owner) ? 'defence' : 'conquest' };
  if (armyStrength(c, power, army) >= OVERPOWER * defenceStrength(c, to.id, army)) {
    settle(c, b, { winner: 'attacker', attackerSurvivors: army, defenderSurvivors: {}, fortsLeft: Math.max(0, to.forts - 1) }, 'surrender');
    return;
  }
  if (isHuman(c, power) || isHuman(c, to.owner)) {
    c.pending = b;
    return;
  }
  c.pending = b;
  resolvePending(c);
}

/**
 * Works out a battle without fighting it. The winner is drawn at exactly the
 * odds the player is shown; the losses come from the strengths with the
 * campaign's luck on each side.
 */
export function autoResolve(c: Campaign, b: PendingBattle): BattleResult {
  const to = c.provinces[b.to]!;
  const attackerWins = nextFloat(c.rng) < odds(c, b);
  const luck = () => 1 + LUCK * (2 * nextFloat(c.rng) - 1);
  const a = armyStrength(c, b.attacker, b.army) * luck();
  const d = defenceStrength(c, b.to, b.army) * luck();
  const loses = (army: Army, share: number): Army => {
    const out: Army = {};
    for (const k of CAMPAIGN_UNITS) {
      const n = army[k] ?? 0;
      const left = n - Math.round(n * share);
      if (left > 0) out[k] = left;
    }
    return out;
  };
  const keep = (army: Army, share: number): Army => loses(army, 1 - share);
  if (attackerWins) {
    return {
      winner: 'attacker',
      attackerSurvivors: loses(b.army, a > 0 ? Math.min(0.9, (WINNER_LOSS * d) / a) : 0),
      defenderSurvivors: {},
      fortsLeft: Math.max(0, to.forts - 1),
    };
  }
  // a beaten attacker loses more the closer it came; the defender loses in step with the fight the attacker put up
  const attackerLost = d > 0 ? Math.min(1, (1.3 * a) / d) : 0;
  return {
    winner: 'defender',
    attackerSurvivors: keep(b.army, 1 - attackerLost),
    defenderSurvivors: loses(to.garrison, d > 0 ? Math.min(0.9, ((WINNER_LOSS * a) / d) * attackerLost) : 0),
    fortsLeft: to.forts,
  };
}

/** Auto-resolves the pending battle and applies it. */
export function resolvePending(c: Campaign): void {
  const b = c.pending;
  if (!b) return;
  applyBattleResult(c, b, autoResolve(c, b));
}

/**
 * Applies a battle's result to the map: the battle must be the one waiting,
 * and no side gets back more of a kind than it took into the battle, nor the
 * province more forts than it can hold. Returns the result as applied.
 */
export function applyBattleResult(c: Campaign, b: PendingBattle, r: BattleResult): BattleResult {
  if (!c.pending || JSON.stringify(c.pending) !== JSON.stringify(b)) throw new Error('That battle is not the one waiting');
  const to = c.provinces[b.to]!;
  const upTo = (army: Army, most: Army): Army => {
    const out: Army = {};
    for (const k of CAMPAIGN_UNITS) {
      const n = Math.min(Math.max(0, Math.floor(army[k] ?? 0)), most[k] ?? 0);
      if (n > 0) out[k] = n;
    }
    return out;
  };
  const applied: BattleResult = {
    ...r,
    attackerSurvivors: upTo(r.attackerSurvivors, b.army),
    defenderSurvivors: upTo(r.defenderSurvivors, to.garrison),
    fortsLeft: Math.min(MAX_FORTS, Math.max(0, Math.floor(r.fortsLeft))),
  };
  settle(c, b, applied, null);
  return applied;
}

function settle(c: Campaign, b: PendingBattle, r: BattleResult, how: 'surrender' | null): void {
  c.pending = null;
  const from = c.provinces[b.from]!;
  const to = c.provinces[b.to]!;
  const att = c.powers[b.attacker]!;
  const def = c.powers[b.defender]!;
  if (r.winner === 'attacker') {
    if (r.retreat === 'defender') withdraw(c, b.defender, to.id, r.defenderSurvivors);
    to.owner = b.attacker;
    to.garrison = trimArmy(r.attackerSurvivors, capOf(to));
    to.fresh = { ...to.garrison };
    // survivors the province cannot hold go back where they came from, as far as there is room
    const rest: Army = { ...r.attackerSurvivors };
    subtractArmy(rest, to.garrison);
    if (from.owner === b.attacker) {
      const back = trimArmy(rest, capOf(from) - armySize(from.garrison));
      addArmy(from.garrison, back);
      addArmy(from.fresh, back);
    }
    to.forts = r.fortsLeft;
    if (how === 'surrender') log(c, b.attacker, 'surrender', to.id, `${to.name} surrendered to ${att.name}`);
    else log(c, b.attacker, 'captured', to.id, `${att.name} took ${to.name} from ${def.name}`);
    if (def.capital === to.id) eliminate(c, b.defender, b.attacker);
  } else {
    if (from.owner === b.attacker) {
      const back = trimArmy(r.attackerSurvivors, capOf(from) - armySize(from.garrison));
      addArmy(from.garrison, back);
      addArmy(from.fresh, back);
    }
    to.garrison = trimArmy(r.defenderSurvivors, capOf(to));
    clampFresh(to);
    to.forts = r.fortsLeft;
    log(c, b.defender, 'held', to.id, `${def.name} held ${to.name} against ${att.name}`);
  }
}

/** A beaten defender's survivors fall back to its neighbour with the most room; what does not fit is lost. */
function withdraw(c: Campaign, power: number, from: number, army: Army): void {
  const p = c.provinces[from]!;
  let best = -1;
  let room = 0;
  for (const j of [...p.land, ...p.sea]) {
    const q = c.provinces[j]!;
    if (q.owner !== power) continue;
    const free = capOf(q) - armySize(q.garrison);
    if (free > room) {
      room = free;
      best = j;
    }
  }
  if (best < 0) return;
  const q = c.provinces[best]!;
  const moved = trimArmy(army, room);
  addArmy(q.garrison, moved);
  addArmy(q.fresh, moved);
}

/** A power whose capital fell: out of the war, its land to the captor with its garrisons disbanded. */
function eliminate(c: Campaign, loser: number, captor: number): void {
  const out = c.powers[loser]!;
  out.alive = false;
  for (const q of c.provinces) {
    if (q.owner !== loser) continue;
    q.owner = captor;
    q.garrison = {};
    q.fresh = {};
  }
  log(c, captor, 'eliminated', out.capital, `${out.name} fell with its capital`);
  if (out.ai === null) c.outcome = 'lost';
  const alive = c.powers.filter((p) => p.alive);
  if (alive.length === 1) {
    const last = alive[0]!;
    c.winner = last.id;
    if (last.ai === null || c.setup.allAi) c.outcome = 'won';
  }
}
