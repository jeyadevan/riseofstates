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
import { earnCards } from './cards';
import {
  ALERT_TURNS,
  BUILT_DEFENCE,
  CAPITAL_BONUS,
  FORT_BONUS,
  GENERAL_BONUS,
  LEGION_STRENGTH,
  LUCK,
  MAX_FORTS,
  MAX_STORES,
  OVERPOWER,
  REGION_BONUS,
  RELIEF_REWARD,
  RELIEF_SHARE,
  SHARPNESS,
  SIEGE_PER_FORT,
  SPY_KEEP_LOST,
  SPY_KEEP_WON,
  SPY_ODDS,
  STORES_BONUS,
  WARDENS_DEFENCE,
  WINNER_LOSS,
  WONDER_BONUS,
} from './config';
import { dropMuster, musterOn } from './muster';
import { dropDeals } from './deals';
import { inHeld } from './regions';
import { CAMPAIGN_UNITS, type Army, type BattleResult, type Campaign, type CampaignEvent, type CampaignUnit, type PendingBattle, type Province } from './types';
import { hasWonder, STAR_FORTRESS, wonderTaken } from './wonders';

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
  return s * (p.nation === 'legion' ? LEGION_STRENGTH : 1) * ((army.general ?? 0) > 0 ? GENERAL_BONUS : 1);
}

/** An attack's strength: its army, with the supply wagons it carries from its province's stores. */
export function attackStrength(c: Campaign, b: PendingBattle): number {
  return armyStrength(c, b.attacker, b.army) * (1 + STORES_BONUS * (b.stores ?? 0));
}

/** The forts that count against an attack: every SIEGE_PER_FORT siege engines in it cancel one. */
export function fortsAgainst(forts: number, attack?: Army): number {
  return Math.max(0, forts - Math.floor((attack?.siege ?? 0) / SIEGE_PER_FORT));
}

/** A province's defence against `attack` (or any attack without siege): its garrison under its owner, with forts, the level it is built up to, a highland region held whole, the Star Fortress, the Wardens' power and the capital's walls. */
export function defenceStrength(c: Campaign, province: number, attack?: Army): number {
  const q = c.provinces[province];
  if (!q) return 0;
  const ground = inHeld(c, q.owner, q.id, 'highland') ? 1 + REGION_BONUS.highland : 1;
  const star = hasWonder(c, q.owner, STAR_FORTRESS) ? 1 + WONDER_BONUS.defence : 1;
  const nation = c.powers[q.owner]!.nation === 'wardens' ? WARDENS_DEFENCE : 1;
  return armyStrength(c, q.owner, q.garrison) * nation * (1 + FORT_BONUS * fortsAgainst(q.forts, attack)) * (1 + BUILT_DEFENCE * q.built) * ground * star * (q.level === 3 ? CAPITAL_BONUS : 1);
}

/** A rescue's defending side: the escort and the convoy's troops. */
export function rescueSide(b: PendingBattle): Army {
  const out: Army = {};
  addArmy(out, b.rescue?.escort ?? {});
  addArmy(out, b.rescue?.troops ?? {});
  return out;
}

/** The soldiers a relief column must bring into the city to win: half of it, rounded up. */
export function reliefNeed(column: Army): number {
  return Math.max(1, Math.ceil(RELIEF_SHARE * armySize(column)));
}

/** The defending side's strength: a province's defence, or (a rescue) the convoy's guard, with no forts or walls. */
function guardStrength(c: Campaign, b: PendingBattle): number {
  return b.kind === 'rescue' ? armyStrength(c, b.defender, rescueSide(b)) : defenceStrength(c, b.to, b.army);
}

/** The attacker's chance to win an auto-resolve. */
export function odds(c: Campaign, b: PendingBattle): number {
  if (b.kind === 'spy') {
    const to = c.provinces[b.to]!;
    const o = SPY_ODDS.base - SPY_ODDS.perUnit * armySize(to.garrison) - SPY_ODDS.perFort * to.forts;
    return Math.min(SPY_ODDS.max, Math.max(SPY_ODDS.min, o));
  }
  const a = attackStrength(c, b);
  const d = guardStrength(c, b);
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
  // the province's stores go with the attack, win or lose
  if (from.stores > 0) {
    b.stores = from.stores;
    from.stores = 0;
  }
  if (attackStrength(c, b) >= OVERPOWER * defenceStrength(c, to.id, army)) {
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
  if (b.kind === 'spy') {
    // an overthrow turns part of the garrison and costs a fort; a caught spy costs the garrison a little
    const share = (keep: number, round: (x: number) => number): Army => {
      const out: Army = {};
      for (const k of CAMPAIGN_UNITS) {
        const n = round(keep * (to.garrison[k] ?? 0));
        if (n > 0) out[k] = n;
      }
      return out;
    };
    return attackerWins
      ? { winner: 'attacker', attackerSurvivors: share(SPY_KEEP_WON, Math.ceil), defenderSurvivors: {}, fortsLeft: Math.max(0, to.forts - 1) }
      : { winner: 'defender', attackerSurvivors: {}, defenderSurvivors: share(SPY_KEEP_LOST, Math.floor), fortsLeft: to.forts };
  }
  const luck = () => 1 + LUCK * (2 * nextFloat(c.rng) - 1);
  const a = attackStrength(c, b) * luck();
  const d = guardStrength(c, b) * luck();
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
  if (b.kind === 'rescue' && b.rescue!.help === 'relief') {
    // a relief column: its soldiers are its guard; a won relief arrives with its losses, a lost one goes home with what is left
    const column = b.rescue!.troops;
    if (attackerWins)
      return {
        winner: 'attacker',
        attackerSurvivors: loses(b.army, a > 0 ? Math.min(0.9, (WINNER_LOSS * d) / a) : 0),
        defenderSurvivors: loses(column, a > 0 ? Math.min(1, (1.3 * d) / a) : 1),
        fortsLeft: to.forts,
        arrived: { wagons: 0, troops: {} },
      };
    const vanguardLost = d > 0 ? Math.min(1, (1.3 * a) / d) : 0;
    return {
      winner: 'defender',
      attackerSurvivors: loses(b.army, vanguardLost),
      defenderSurvivors: {},
      fortsLeft: to.forts,
      arrived: { wagons: 0, troops: loses(column, d > 0 ? Math.min(0.9, ((WINNER_LOSS * a) / d) * vanguardLost) : 0) },
    };
  }
  if (b.kind === 'rescue') {
    // an ambush: the beaten side loses more the closer it came, as a beaten attacker does; a won rescue arrives whole
    const cargo = b.rescue!;
    if (attackerWins)
      return {
        winner: 'attacker',
        attackerSurvivors: loses(b.army, a > 0 ? Math.min(0.9, (WINNER_LOSS * d) / a) : 0),
        defenderSurvivors: loses(cargo.escort, a > 0 ? Math.min(1, (1.3 * d) / a) : 1),
        fortsLeft: to.forts,
        arrived: { wagons: 0, troops: {} },
      };
    const ambushLost = d > 0 ? Math.min(1, (1.3 * a) / d) : 0;
    return {
      winner: 'defender',
      attackerSurvivors: loses(b.army, ambushLost),
      defenderSurvivors: loses(cargo.escort, d > 0 ? Math.min(0.9, ((WINNER_LOSS * a) / d) * ambushLost) : 0),
      fortsLeft: to.forts,
      arrived: { wagons: cargo.wagons, troops: { ...cargo.troops } },
    };
  }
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
  if (b.kind === 'spy') {
    // the turned soldiers were never the attacker's army: whole counts, then the province's cap
    const whole = (army: Army): Army => {
      const out: Army = {};
      for (const k of CAMPAIGN_UNITS) {
        const n = Math.max(0, Math.floor(army[k] ?? 0));
        if (n > 0) out[k] = n;
      }
      return out;
    };
    const spied: BattleResult = {
      ...r,
      attackerSurvivors: whole(r.attackerSurvivors),
      defenderSurvivors: whole(r.defenderSurvivors),
      fortsLeft: Math.min(MAX_FORTS, Math.max(0, Math.floor(r.fortsLeft))),
    };
    settleSpy(c, b, spied);
    return spied;
  }
  if (b.kind === 'rescue' && b.rescue!.help === 'relief') {
    // no soldier of the column both arrives and goes home
    const column = b.rescue!.troops;
    const arrived = upTo(r.arrived?.troops ?? {}, column);
    const rest = { ...column };
    subtractArmy(rest, arrived);
    const relieved: BattleResult = {
      ...r,
      attackerSurvivors: upTo(r.attackerSurvivors, b.army),
      defenderSurvivors: upTo(r.defenderSurvivors, rest),
      fortsLeft: to.forts,
      arrived: { wagons: 0, troops: arrived },
    };
    settleRelief(c, b, relieved);
    return relieved;
  }
  if (b.kind === 'rescue') {
    const cargo = b.rescue!;
    const rescued: BattleResult = {
      ...r,
      attackerSurvivors: upTo(r.attackerSurvivors, b.army),
      defenderSurvivors: upTo(r.defenderSurvivors, cargo.escort),
      fortsLeft: to.forts,
      arrived: { wagons: Math.min(cargo.wagons, Math.max(0, Math.floor(r.arrived?.wagons ?? 0))), troops: upTo(r.arrived?.troops ?? {}, cargo.troops) },
    };
    settleRescue(c, b, rescued);
    return rescued;
  }
  const applied: BattleResult = {
    ...r,
    attackerSurvivors: upTo(r.attackerSurvivors, b.army),
    defenderSurvivors: upTo(r.defenderSurvivors, to.garrison),
    fortsLeft: Math.min(MAX_FORTS, Math.max(0, Math.floor(r.fortsLeft))),
  };
  settle(c, b, applied, null);
  return applied;
}

/** A province taken from its power loses a level of what was built there. */
function sacked(q: Province): void {
  q.built = Math.max(0, q.built - 1);
}

/** Units beaten back return to the province they set out from; they stood there before, so they always fit. */
function goHome(q: Province, army: Army): void {
  addArmy(q.garrison, army);
  addArmy(q.fresh, army);
}

/** What is left of a garrison that held: all of it stays, even one over the limit. */
function stays(c: Campaign, q: Province, left: Army): Army {
  return trimArmy(left, Math.max(capOf(c, q), armySize(q.garrison)));
}

function settle(c: Campaign, b: PendingBattle, r: BattleResult, how: 'surrender' | null): void {
  c.pending = null;
  const from = c.provinces[b.from]!;
  const to = c.provinces[b.to]!;
  const att = c.powers[b.attacker]!;
  const def = c.powers[b.defender]!;
  if (r.winner === 'attacker') {
    // a beaten militia goes home
    if (r.retreat === 'defender' && !def.free) withdraw(c, b.defender, to.id, r.defenderSurvivors);
    to.owner = b.attacker;
    sacked(to);
    to.seen = null;
    to.stores = 0;
    to.garrison = trimArmy(r.attackerSurvivors, capOf(c, to));
    to.fresh = { ...to.garrison };
    // survivors the province cannot hold go back where they came from, as far as there is room
    const rest: Army = { ...r.attackerSurvivors };
    subtractArmy(rest, to.garrison);
    if (from.owner === b.attacker) {
      const back = trimArmy(rest, capOf(c, from) - armySize(from.garrison));
      addArmy(from.garrison, back);
      addArmy(from.fresh, back);
    }
    to.forts = r.fortsLeft;
    if (how === 'surrender') log(c, b.attacker, 'surrender', to.id, `${to.name} surrendered to ${att.name}`);
    else log(c, b.attacker, 'captured', to.id, def.free ? `${att.name} took ${to.name}.` : `${att.name} took ${to.name} from ${def.name}`);
    wonderTaken(c, to.id);
    if (def.capital === to.id) eliminate(c, b.defender, b.attacker);
    if (isHuman(c, b.attacker)) earnCards(c, b.attacker);
  } else {
    if (from.owner === b.attacker) goHome(from, r.attackerSurvivors);
    to.garrison = stays(c, to, r.defenderSurvivors);
    clampFresh(to);
    to.forts = r.fortsLeft;
    log(c, b.defender, 'held', to.id, def.free ? `The militia held ${to.name} against ${att.name}.` : `${def.name} held ${to.name} against ${att.name}`);
  }
}

/**
 * After a spy mission: an overthrow hands the province to the attacker with
 * the soldiers it turned (as many as the province holds; the rest are lost);
 * a caught spy leaves it to its owner, on alert. The province the spy set out
 * from is never touched.
 */
function settleSpy(c: Campaign, b: PendingBattle, r: BattleResult): void {
  c.pending = null;
  const to = c.provinces[b.to]!;
  const def = c.powers[b.defender]!.name;
  // an AI power's spies against the player: the lines read from the player's side
  const theirs = isHuman(c, b.defender) ? c.powers[b.attacker]!.name : null;
  if (r.winner === 'attacker') {
    // a defender who retreated takes its survivors next door
    if (r.retreat === 'defender') withdraw(c, b.defender, to.id, r.defenderSurvivors);
    to.owner = b.attacker;
    sacked(to);
    to.seen = null;
    to.stores = 0;
    to.garrison = trimArmy(r.attackerSurvivors, capOf(c, to));
    to.fresh = { ...to.garrison };
    to.forts = r.fortsLeft;
    log(c, b.attacker, 'overthrow', to.id, theirs ? `${theirs}'s spies overthrew your rule in ${to.name}.` : `Your spy overthrew ${def}'s rule in ${to.name}.`);
    wonderTaken(c, to.id);
    if (isHuman(c, b.attacker)) earnCards(c, b.attacker);
  } else {
    to.garrison = stays(c, to, r.defenderSurvivors);
    clampFresh(to);
    to.forts = r.fortsLeft;
    // the turn it was caught in, then ALERT_TURNS more
    to.alertUntil = c.round + ALERT_TURNS + 1;
    log(c, b.defender, 'caught', to.id, theirs ? `You caught ${theirs}'s spies in ${to.name}.` : `${def} caught your spy in ${to.name}.`);
  }
}

/**
 * Units arriving in a province join its garrison as far as there is room,
 * the general first (the rest are lost); wagons join its stores. Returns the
 * units that joined.
 */
export function deliver(c: Campaign, province: number, troops: Army, wagons: number): Army {
  const q = c.provinces[province]!;
  const joined = trimArmy(troops, capOf(c, q) - armySize(q.garrison));
  addArmy(q.garrison, joined);
  q.stores = Math.min(MAX_STORES, q.stores + Math.max(0, wagons));
  return joined;
}

/** The log line for a troop convoy that reached `place`: as it is, unless the general found no room. */
export function troopsReached(ally: string, place: string, joined: Army): string {
  return (joined.general ?? 0) > 0 ? `${ally}'s general and soldiers reached ${place}.` : `${ally}'s general and soldiers reached ${place}, but ${place} had no room for them.`;
}

/** After an ambush: both sides' survivors go home, and what arrived stays (the wagons only if the rescue was won). */
function settleRescue(c: Campaign, b: PendingBattle, r: BattleResult): void {
  c.pending = null;
  const cargo = b.rescue!;
  const from = c.provinces[b.from]!;
  const to = c.provinces[b.to]!;
  if (from.owner === b.attacker) addArmy(from.garrison, r.attackerSurvivors);
  addArmy(to.garrison, r.defenderSurvivors);
  const won = r.winner === 'defender';
  const wagons = won ? (r.arrived?.wagons ?? 0) : 0;
  // what arrived is, from here on, what found room
  const joined = deliver(c, to.id, r.arrived?.troops ?? {}, wagons);
  r.arrived = { wagons: r.arrived?.wagons ?? 0, troops: joined };
  const ally = c.powers[cargo.ally]!;
  const text = !won
    ? `${c.powers[b.attacker]!.name} destroyed ${ally.name}'s convoy near ${to.name}.`
    : cargo.help === 'supplies'
      ? `${ally.name}'s convoy reached ${to.name}: ${wagons} of ${cargo.wagons} wagons.`
      : troopsReached(ally.name, to.name, joined);
  log(c, won ? cargo.ally : b.attacker, 'convoy', to.id, text);
}

/**
 * After a relief battle: the vanguard's survivors go back, and its losses come
 * off the rival's muster. Won, the soldiers who reached the city join it (what
 * finds no room goes home), an ally pays for them, and the muster is broken;
 * lost, nothing arrives. The column's survivors go home, unless home fell.
 * None of the column may march again this turn.
 * The result keeps what reached the city, whether it stayed or went home.
 */
function settleRelief(c: Campaign, b: PendingBattle, r: BattleResult): void {
  c.pending = null;
  const cargo = b.rescue!;
  const from = c.provinces[b.from]!;
  const to = c.provinces[b.to]!;
  const source = c.provinces[cargo.source ?? -1];
  const human = b.defender;
  const m = musterOn(c, b.to);
  if (from.owner === b.attacker) addArmy(from.garrison, r.attackerSurvivors);
  if (m) {
    const lost = { ...b.army };
    subtractArmy(lost, r.attackerSurvivors);
    subtractArmy(m.army, lost);
  }
  const home: Army = { ...r.defenderSurvivors };
  const won = r.winner === 'defender';
  const held = to.owner === human || to.owner === cargo.ally;
  const att = c.powers[b.attacker]!.name;
  if (won && held) {
    const came = r.arrived?.troops ?? {};
    const joined = deliver(c, to.id, came, 0);
    // they marched this turn, as a move does
    addArmy(to.fresh, joined);
    const extra = { ...came };
    subtractArmy(extra, joined);
    addArmy(home, extra);
    if (m) dropMuster(c, m);
    let text = `Your relief reached ${to.name}. ${att}'s attack is broken.`;
    if (to.owner !== human) {
      const paid = RELIEF_REWARD * armySize(came);
      c.powers[human]!.treasury += paid;
      text += ` ${c.powers[to.owner]!.name} paid you ${paid} for it.`;
      // the ally answers the help it was given: it may help the player again at once (deals only)
      if (c.setup.deals) c.powers[to.owner]!.helpFrom = Math.min(c.powers[to.owner]!.helpFrom, c.round);
    }
    log(c, human, 'convoy', to.id, text);
  } else {
    addArmy(home, r.arrived?.troops ?? {});
    log(c, b.attacker, 'convoy', to.id, `${att} turned back your relief column near ${to.name}.`);
  }
  if (source && source.owner === human) goHome(source, home);
}

/** A beaten defender's survivors fall back to its neighbour with the most room; what does not fit is lost. */
function withdraw(c: Campaign, power: number, from: number, army: Army): void {
  const p = c.provinces[from]!;
  let best = -1;
  let room = 0;
  for (const j of [...p.land, ...p.sea]) {
    const q = c.provinces[j]!;
    if (q.owner !== power) continue;
    const free = capOf(c, q) - armySize(q.garrison);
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
  c.allies = c.allies.filter((a) => a !== loser);
  c.treaties = c.treaties.filter((t) => t.power !== loser);
  c.peaceOffers = c.peaceOffers.filter((a) => a !== loser);
  dropDeals(c, loser);
  c.routes = c.routes.filter((a) => a !== loser);
  c.pacts = c.pacts.filter((p) => !p.members.includes(loser));
  for (const q of c.provinces) {
    if (q.owner !== loser) continue;
    q.owner = captor;
    sacked(q);
    q.seen = null;
    q.garrison = {};
    q.fresh = {};
    wonderTaken(c, q.id);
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
