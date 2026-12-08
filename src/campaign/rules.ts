/**
 * What a power may do in its turn, and what it costs. Commands are validated
 * before they are applied, like the sim's: a refused command changes nothing
 * and says why, in words the player reads.
 */
import { AGE_NAMES, RARE_GOODS, UNIT_DEFS } from '../sim/config';
import { LAST_AGE, type Age } from '../sim/types';
import { addArmy, armySize, capOf, subtractArmy, validArmy } from './army';
import { launchAttack } from './battle';
import {
  AGE_PRICE_BASE,
  AGE_PRICE_PER_AGE,
  BUILDERS_FORT,
  DIFFICULTY_INCOME,
  FORT_PRICE,
  INCOME,
  INCOME_PER_AGE,
  LEGION_UNIT,
  MAX_FORTS,
  TRADERS_INCOME,
  UNIT_PRICE,
  UNIT_PRICE_PER_AGE,
} from './config';
import { CAMPAIGN_UNITS, type Army, type Campaign, type CampaignUnit, type Province } from './types';

export { armySize, capOf } from './army';

export type CampaignCommand =
  | { kind: 'recruit'; province: number; unit: CampaignUnit; count: number }
  | { kind: 'fortify'; province: number }
  | { kind: 'research' }
  | { kind: 'move'; from: number; to: number; army: Army }
  | { kind: 'attack'; from: number; to: number; army: Army }
  | { kind: 'endTurn' };

export type CommandResult = { ok: true } | { ok: false; reason: string };

const OK: CommandResult = { ok: true };
const no = (reason: string): CommandResult => ({ ok: false, reason });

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
  p.treasury += income(c, power);
  p.attacked = false;
  for (const q of c.provinces) if (q.owner === power) q.fresh = {};
}

const isNeighbour = (a: Province, b: number) => a.land.includes(b) || a.sea.includes(b);

/** Checks an army leaving `from`: whole counts, that many standing there, and none of them fresh. */
function checkLeaving(from: Province, army: Army): CommandResult {
  if (!validArmy(army)) return no('Choose some units');
  for (const k of CAMPAIGN_UNITS) {
    const n = army[k] ?? 0;
    if (n > (from.garrison[k] ?? 0)) return no('Not that many units there');
    if (n > (from.garrison[k] ?? 0) - (from.fresh[k] ?? 0)) return no('Those units have already moved this turn');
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
      if (!(CAMPAIGN_UNITS as readonly string[]).includes(cmd.unit)) return no('Not a unit you can recruit');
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
      const leaving = checkLeaving(from, cmd.army);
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
      const leaving = checkLeaving(from, cmd.army);
      if (!leaving.ok) return leaving;
      if (!isNeighbour(from, to.id)) return no('Not a neighbouring province');
      if (to.owner === power) return no("You can only attack another power's province");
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
}
