/**
 * What a power may do in its turn, and what it costs. Commands are validated
 * before they are applied, like the sim's: a refused command changes nothing
 * and says why, in words the player reads.
 */
import { AGE_NAMES, RARE_GOODS, UNIT_DEFS } from '../sim/config';
import { LAST_AGE, type Age } from '../sim/types';
import { addArmy, armySize, capOf, clampFresh, subtractArmy, validArmy } from './army';
import { launchAttack } from './battle';
import { cancelConvoy, convoyArrives, isEnemyBorder, onDuty, troopOffer } from './convoy';
import {
  AGE_PRICE_BASE,
  AGE_PRICE_PER_AGE,
  AI_SPY_TURNS,
  BUILDERS_FORT,
  CONVOY_WAGONS,
  DIFFICULTY_INCOME,
  DISTRUST_TURNS,
  FORT_PRICE,
  HELP_TURNS,
  INCOME,
  INCOME_PER_AGE,
  LEGION_UNIT,
  MAX_ALLIES,
  MAX_FORTS,
  REFUSAL_TURNS,
  LOOK_PRICE,
  SPY_MISSION_PRICE,
  TRADERS_INCOME,
  UNIT_PRICE,
  UNIT_PRICE_PER_AGE,
} from './config';
import { allianceAnswer, allied, checkFinalWar, humanPower } from './diplomacy';
import { CAMPAIGN_UNITS, RECRUITABLE, type Army, type Campaign, type CampaignUnit, type Help, type Province } from './types';

export { armySize, capOf } from './army';

export type CampaignCommand =
  | { kind: 'recruit'; province: number; unit: CampaignUnit; count: number }
  | { kind: 'fortify'; province: number }
  | { kind: 'research' }
  | { kind: 'move'; from: number; to: number; army: Army }
  | { kind: 'attack'; from: number; to: number; army: Army }
  /** The player proposes an alliance to another power, which answers at once. */
  | { kind: 'propose'; power: number }
  | { kind: 'breakAlliance'; power: number }
  /** The player asks an ally for help for a border province; `escort` guards the convoy (none is allowed). */
  | { kind: 'askHelp'; province: number; ally: number; help: Help; escort: Army }
  /** The player sends a spy to overthrow a neighbouring province (a spy mission, fought or auto-resolved). */
  | { kind: 'spy'; to: number }
  /** The player spies on a neighbouring province: its garrison and forts now, as a report. Uses no attack. */
  | { kind: 'look'; to: number }
  | { kind: 'endTurn' };

export type CommandResult = { ok: true } | { ok: false; reason: string };

const OK: CommandResult = { ok: true };
const no = (reason: string): CommandResult => ({ ok: false, reason });
const turns = (n: number, more = '') => `${n} ${more}${n === 1 ? 'turn' : 'turns'}`;

/** Treasury a power banks at the start of its turn. */
export function income(c: Campaign, power: number): number {
  const p = c.powers[power];
  if (!p) return 0;
  let sum = 0;
  for (const q of c.provinces) {
    if (q.owner !== power) continue;
    sum += q.level === 3 ? INCOME[3] : q.good && p.age >= RARE_GOODS[q.good].age ? INCOME[2] : INCOME[1];
  }
  const nation = p.nation === 'traders' ? TRADERS_INCOME : 1;
  const difficulty = p.ai ? DIFFICULTY_INCOME[p.ai] : 1;
  return Math.round(sum * (1 + INCOME_PER_AGE * p.age) * nation * difficulty);
}

export function unitCost(c: Campaign, power: number, unit: CampaignUnit): number {
  const p = c.powers[power];
  if (!p) return 0;
  return Math.round(UNIT_PRICE[unit] * (1 + UNIT_PRICE_PER_AGE * p.age) * (p.nation === 'legion' ? LEGION_UNIT : 1));
}

export function fortCost(c: Campaign, power: number, province: number): number {
  const q = c.provinces[province];
  if (!q) return 0;
  return Math.round(FORT_PRICE * (q.forts + 1) * (c.powers[power]?.nation === 'builders' ? BUILDERS_FORT : 1));
}

/** What the power's next age costs, or null in the last age. */
export function ageCost(c: Campaign, power: number): number | null {
  const p = c.powers[power];
  if (!p || p.age >= LAST_AGE) return null;
  return AGE_PRICE_BASE + AGE_PRICE_PER_AGE * p.age;
}

/** The start of a power's turn: bank its income; its units may move again, and it may attack again. */
export function startTurn(c: Campaign, power: number): void {
  const p = c.powers[power];
  if (!p) return;
  checkFinalWar(c);
  p.treasury += income(c, power);
  p.attacked = false;
  for (const q of c.provinces) if (q.owner === power) q.fresh = {};
}

const isNeighbour = (a: Province, b: number) => a.land.includes(b) || a.sea.includes(b);

/** The lowest-id province of `power` beside `to`, which a spy sets out from; -1 for none. */
function spyFrom(c: Campaign, power: number, to: number): number {
  return c.provinces.find((p) => p.owner === power && isNeighbour(p, to))?.id ?? -1;
}

/**
 * Checks an army leaving `from` (or, for an escort, `allowEmpty`, set aside
 * there): whole counts, that many standing there, and none of them fresh or
 * guarding a convoy.
 */
function checkLeaving(c: Campaign, from: Province, army: Army, allowEmpty = false): CommandResult {
  const empty = Object.values(army).every((n) => n === 0);
  if (!(allowEmpty && empty) && !validArmy(army)) return no('Choose some units');
  const duty = onDuty(c, from.id);
  for (const k of CAMPAIGN_UNITS) {
    const n = army[k] ?? 0;
    if (n > (from.garrison[k] ?? 0)) return no('Not that many units there');
    if (n > (from.garrison[k] ?? 0) - (from.fresh[k] ?? 0) - (duty[k] ?? 0)) return no('Those units have already moved this turn');
  }
  return OK;
}

export function validateCampaignCommand(c: Campaign, power: number, cmd: CampaignCommand): CommandResult {
  if (c.outcome !== 'playing') return no('The campaign is over');
  if (c.pending) return no('A battle is waiting to be fought');
  if (c.turn !== power) return no('Not your turn');
  const me = c.powers[power];
  if (!me || !me.alive) return no('Not your turn');
  switch (cmd.kind) {
    case 'recruit': {
      const q = c.provinces[cmd.province];
      if (!q || q.owner !== power) return no('Not your province');
      if (!(RECRUITABLE as readonly string[]).includes(cmd.unit)) return no('Not a unit you can recruit');
      if (!Number.isInteger(cmd.count) || cmd.count < 1) return no('Choose how many to recruit');
      const def = UNIT_DEFS[cmd.unit];
      if (me.age < def.minAge) return no(`${def.names[def.minAge]}s need the ${AGE_NAMES[def.minAge]} Age`);
      if (armySize(q.garrison) + cmd.count > capOf(q)) return no(`${q.name} can hold no more than ${capOf(q)} units`);
      if (unitCost(c, power, cmd.unit) * cmd.count > me.treasury) return no('Not enough Treasury');
      return OK;
    }
    case 'fortify': {
      const q = c.provinces[cmd.province];
      if (!q || q.owner !== power) return no('Not your province');
      if (q.forts >= MAX_FORTS) return no(`${q.name} has all the forts it can hold`);
      if (fortCost(c, power, q.id) > me.treasury) return no('Not enough Treasury');
      return OK;
    }
    case 'research': {
      const cost = ageCost(c, power);
      if (cost === null) return no('Already in the last age');
      if (cost > me.treasury) return no('Not enough Treasury');
      return OK;
    }
    case 'move': {
      const from = c.provinces[cmd.from];
      const to = c.provinces[cmd.to];
      if (!from || from.owner !== power || !to) return no('Not your province');
      const leaving = checkLeaving(c, from, cmd.army);
      if (!leaving.ok) return leaving;
      if (!isNeighbour(from, to.id)) return no('Not a neighbouring province');
      if (to.owner !== power) return no('You can only move into your own provinces');
      if (armySize(to.garrison) + armySize(cmd.army) > capOf(to)) return no(`${to.name} can hold no more than ${capOf(to)} units`);
      return OK;
    }
    case 'attack': {
      const from = c.provinces[cmd.from];
      const to = c.provinces[cmd.to];
      if (!from || from.owner !== power || !to) return no('Not your province');
      if (me.attacked) return no('You have already attacked this turn');
      const leaving = checkLeaving(c, from, cmd.army);
      if (!leaving.ok) return leaving;
      if (!isNeighbour(from, to.id)) return no('Not a neighbouring province');
      if (to.owner === power) return no("You can only attack another power's province");
      if (allied(c, power, to.owner)) return no(`You are allied with ${c.powers[to.owner]!.name}`);
      return OK;
    }
    case 'propose': {
      const them = c.powers[cmd.power];
      if (me.ai !== null || !them || !them.alive || them.ai === null) return no('Not a power you can ally with');
      if (c.allies.includes(them.id)) return no(`${them.name} is already your ally`);
      if (c.allies.length >= MAX_ALLIES) return no(`You already have ${MAX_ALLIES} allies`);
      if (c.proposedRound === c.round) return no('You have already proposed an alliance this turn');
      if (c.round < c.distrustUntil) return no(`No power will ally with you for ${turns(c.distrustUntil - c.round, 'more ')}: you broke an alliance`);
      if (c.round < them.refusedUntil) return no(`${them.name} refused you lately: ask again in ${turns(them.refusedUntil - c.round)}`);
      return OK;
    }
    case 'breakAlliance':
      if (!allied(c, power, cmd.power)) return no('Not your ally');
      return OK;
    case 'askHelp': {
      const q = c.provinces[cmd.province];
      if (!q || q.owner !== power) return no('Not your province');
      const them = c.powers[cmd.ally];
      if (!them || !allied(c, power, them.id)) return no('Not your ally');
      if (c.convoy) return no('A convoy is already on the road');
      if (!isEnemyBorder(c, q.id)) return no('Only a province with an enemy next door can ask for help');
      if (c.round < them.helpFrom) return no(`${them.name} can help again in ${turns(them.helpFrom - c.round)}`);
      if (cmd.help !== 'supplies' && cmd.help !== 'troops') return no('Choose supplies or troops');
      const escort = checkLeaving(c, q, cmd.escort, true);
      if (!escort.ok) return escort;
      if (cmd.help === 'troops' && !troopOffer(c, them.id, q.id)) return no(`${them.name} cannot spare troops`);
      return OK;
    }
    case 'spy': {
      const to = c.provinces[cmd.to];
      // an AI power sends spies only into the player's provinces
      if (me.ai !== null && (!to || to.owner !== humanPower(c))) return no('Only you send spies');
      if (!to || to.owner === power) return no("You can only send a spy into another power's province");
      if (me.ai !== null && c.round < me.spyFrom) return no(`Its spies are not ready for ${turns(me.spyFrom - c.round, 'more ')}`);
      if (allied(c, power, to.owner)) return no(`You are allied with ${c.powers[to.owner]!.name}`);
      if (spyFrom(c, power, to.id) < 0) return no('Not a neighbouring province');
      if (me.attacked) return no('You have already attacked this turn');
      if (to.level === 3) return no('A capital cannot be overthrown');
      if (c.round < to.alertUntil) return no(`${to.name} is on alert for ${turns(to.alertUntil - c.round, 'more ')}`);
      if (me.treasury < SPY_MISSION_PRICE) return no(`You need ${SPY_MISSION_PRICE} in the treasury`);
      return OK;
    }
    case 'look': {
      const to = c.provinces[cmd.to];
      if (me.ai !== null) return no('Only you send spies');
      if (!to || to.owner === power) return no("You can only spy on another power's province");
      if (allied(c, power, to.owner)) return no(`You are allied with ${c.powers[to.owner]!.name}`);
      if (spyFrom(c, power, to.id) < 0) return no('Not a neighbouring province');
      if (c.round < to.alertUntil) return no(`${to.name} is on alert for ${turns(to.alertUntil - c.round, 'more ')}`);
      if (to.seen?.round === c.round) return no(`You have already spied on ${to.name} this turn`);
      if (me.treasury < LOOK_PRICE) return no(`You need ${LOOK_PRICE} in the treasury`);
      return OK;
    }
    case 'endTurn':
      return OK;
  }
}

export function applyCampaignCommand(c: Campaign, power: number, cmd: CampaignCommand): CommandResult {
  const check = validateCampaignCommand(c, power, cmd);
  if (!check.ok) return check;
  const me = c.powers[power]!;
  switch (cmd.kind) {
    case 'recruit': {
      const q = c.provinces[cmd.province]!;
      me.treasury -= unitCost(c, power, cmd.unit) * cmd.count;
      addArmy(q.garrison, { [cmd.unit]: cmd.count });
      addArmy(q.fresh, { [cmd.unit]: cmd.count });
      break;
    }
    case 'fortify': {
      const q = c.provinces[cmd.province]!;
      me.treasury -= fortCost(c, power, q.id);
      q.forts++;
      break;
    }
    case 'research': {
      me.treasury -= ageCost(c, power)!;
      me.age = (me.age + 1) as Age;
      c.log.push({ round: c.round, power, kind: 'age', province: me.capital, text: `${me.name} reached the ${AGE_NAMES[me.age]} Age` });
      break;
    }
    case 'move': {
      const from = c.provinces[cmd.from]!;
      const to = c.provinces[cmd.to]!;
      subtractArmy(from.garrison, cmd.army);
      addArmy(to.garrison, cmd.army);
      addArmy(to.fresh, cmd.army);
      break;
    }
    case 'attack':
      launchAttack(c, power, { from: cmd.from, to: cmd.to, army: cmd.army });
      break;
    case 'propose': {
      const them = c.powers[cmd.power]!;
      c.proposedRound = c.round;
      const answer = allianceAnswer(c, them.id);
      if (answer.ok) {
        c.allies = [...c.allies, them.id].sort((a, b) => a - b);
        c.log.push({ round: c.round, power: them.id, kind: 'alliance', province: them.capital, text: `${them.name} agreed to an alliance with you.` });
      } else {
        them.refusedUntil = c.round + REFUSAL_TURNS;
        c.log.push({ round: c.round, power: them.id, kind: 'alliance', province: them.capital, text: `${them.name} refused an alliance. ${answer.reason}` });
      }
      break;
    }
    case 'breakAlliance': {
      const them = c.powers[cmd.power]!;
      c.allies = c.allies.filter((a) => a !== them.id);
      c.distrustUntil = c.round + DISTRUST_TURNS;
      c.log.push({ round: c.round, power: them.id, kind: 'alliance', province: them.capital, text: `You broke your alliance with ${them.name}.` });
      if (c.convoy?.ally === them.id) cancelConvoy(c);
      break;
    }
    case 'askHelp': {
      const q = c.provinces[cmd.province]!;
      const them = c.powers[cmd.ally]!;
      let source = -1;
      let troops: Army = {};
      if (cmd.help === 'troops') {
        const offer = troopOffer(c, them.id, q.id)!;
        const src = c.provinces[offer.source]!;
        subtractArmy(src.garrison, offer.soldiers);
        clampFresh(src);
        source = src.id;
        troops = { ...offer.soldiers, general: 1 };
      }
      const escort: Army = {};
      addArmy(escort, cmd.escort);
      c.convoy = { ally: them.id, source, province: q.id, help: cmd.help, wagons: cmd.help === 'supplies' ? CONVOY_WAGONS : 0, troops, escort, arrives: c.round + 1 };
      them.helpFrom = c.round + HELP_TURNS;
      const what = cmd.help === 'supplies' ? `${CONVOY_WAGONS} supply wagons` : `a general and ${armySize(troops) - 1} soldiers`;
      c.log.push({ round: c.round, power: them.id, kind: 'convoy', province: q.id, text: `${them.name} sent ${what} towards ${q.name}.` });
      break;
    }
    case 'spy': {
      const to = c.provinces[cmd.to]!;
      me.treasury -= SPY_MISSION_PRICE;
      me.attacked = true;
      c.pending = { from: spyFrom(c, power, to.id), to: to.id, attacker: power, defender: to.owner, army: {}, kind: 'spy' };
      if (me.ai !== null) me.spyFrom = c.round + AI_SPY_TURNS;
      const text = me.ai === null ? `You sent a spy into ${to.name}.` : `${me.name} sent spies into ${to.name}.`;
      c.log.push({ round: c.round, power, kind: 'attack', province: to.id, text });
      break;
    }
    case 'look': {
      const to = c.provinces[cmd.to]!;
      me.treasury -= LOOK_PRICE;
      to.seen = { round: c.round, garrison: { ...to.garrison }, forts: to.forts };
      break;
    }
    case 'endTurn':
      // the turn report: what the others do between the player's turns
      if (power === 0) c.log = [];
      endTurn(c);
      break;
  }
  return OK;
}

/** Hands the turn to the next living power, starting a new round after the last. */
function endTurn(c: Campaign): void {
  const n = c.powers.length;
  let next = c.turn;
  for (let step = 0; step < n; step++) {
    next = (next + 1) % n;
    if (next === 0) c.round++;
    if (c.powers[next]?.alive) break;
  }
  c.turn = next;
  startTurn(c, next);
  // the player's turn opens with the convoy that is due (after the final-war check in startTurn)
  if (c.powers[next]?.ai === null) convoyArrives(c);
}
