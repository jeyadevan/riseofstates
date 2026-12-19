/**
 * What a power may do in its turn, and what it costs. Commands are validated
 * before they are applied, like the sim's: a refused command changes nothing
 * and says why, in words the player reads.
 */
import { AGE_NAMES, RARE_GOODS, UNIT_DEFS } from '../sim/config';
import { LAST_AGE, type Age } from '../sim/types';
import { addArmy, armySize, capOf, clampFresh, subtractArmy, validArmy } from './army';
import { launchAttack } from './battle';
import { AMBUSH_SHARE } from './config';
import { cardRefusal, playCard } from './cardPlay';
import { endTruce, truceLeft } from './cards';
import { cancelConvoy, convoyArrives, isEnemyBorder, onDuty, troopOffer } from './convoy';
import {
  AGE_PRICE_BASE,
  AGE_PRICE_PER_AGE,
  AI_SPY_TURNS,
  BUILD_PRICE,
  BUILDERS_FORT,
  BUILDERS_LEVEL,
  BUILT_INCOME,
  CARD_BONUS,
  CATCH_UP_CAP,
  CATCH_UP_DISCOUNT,
  CONVOY_WAGONS,
  DIFFICULTY_INCOME,
  DISTRUST_TURNS,
  HUMAN_ATTACKS_PER_ROUND,
  FORT_PRICE,
  HELP_TURNS,
  INCOME,
  INCOME_PER_AGE,
  LEGION_UNIT,
  MAX_ALLIES,
  MAX_BUILT,
  MAX_CARDS,
  MAX_FORTS,
  MAX_ROUTES,
  MIN_PEACE_TURNS,
  OFFER_TURNS,
  RANSOM_TURNS,
  PEACE_REFUSAL_TURNS,
  REFUSAL_TURNS,
  REGION_BONUS,
  RIDERS_CAVALRY,
  SAGES_AGE,
  LOOK_PRICE,
  SKIP_BONUS,
  SPY_MISSION_PRICE,
  TRADERS_INCOME,
  TRIBUTE_SHARE,
  UNIT_PRICE,
  UNIT_PRICE_PER_AGE,
  WONDER_BONUS,
  WONDER_PRICE,
  WONDER_TURNS,
} from './config';
import { allianceAnswer, allied, atPeace, checkFinalWar, firstRaid, humanPower, isFree, neighbourPowers, treatyWith } from './diplomacy';
import { callOffReason, musterArmy, musterOn, warns } from './muster';
import { inPact, leavePact, reviewPacts } from './pacts';
import { peaceAnswer, wouldEndWar } from './peace';
import { decideByScore } from './score';
import { bonusShare, inHeld, reportRegions } from './regions';
import { closeRoutes, routePays, tradeAnswer, tradeIncome } from './trade';
import { dealOf, dealText, declineDeal, dropDeals, lapseDeals } from './deals';
import { CAMPAIGN_UNITS, PEACE_TERMS, RECRUITABLE, type Army, type Campaign, type CampaignUnit, type CardKind, type Deal, type DealKind, type Help, type PeaceTerm, type Power, type Province } from './types';
import { advanceWonder, CATHEDRAL, EXCHANGE, hasWonder, PALACE, RING, risingWonder, wonderAt, wonderName } from './wonders';

export { armySize, capOf } from './army';

export type CampaignCommand =
  | { kind: 'recruit'; province: number; unit: CampaignUnit; count: number }
  | { kind: 'fortify'; province: number }
  /** Raises a province a level: more income, defence and score. */
  | { kind: 'build'; province: number }
  /** Starts the wonder of `age` in a province, which claims it. */
  | { kind: 'wonder'; province: number; age: Age }
  | { kind: 'research' }
  | { kind: 'move'; from: number; to: number; army: Army }
  /** `announced`: the attack a muster announced; its raid was counted then. */
  | { kind: 'attack'; from: number; to: number; army: Army; announced?: true }
  /** The player proposes an alliance to another power, which answers at once. */
  | { kind: 'propose'; power: number }
  | { kind: 'breakAlliance'; power: number }
  /** The player proposes peace to a power at war with it, on one of three terms; it answers at once. */
  | { kind: 'makePeace'; power: number; term: PeaceTerm }
  /** Ends a peace at the start of the breaker's next turn. */
  | { kind: 'breakPeace'; power: number }
  /** The player accepts or declines an AI power's standing offer of peace with tribute. */
  | { kind: 'answerOffer'; power: number; accept: boolean }
  /** An AI power offers the player peace, paying tribute; the offer stands until the end of the player's next turn. */
  | { kind: 'offerPeace' }
  /** The player opens a trade route with a rival it is allied or at peace with, or closes one. */
  | { kind: 'trade' | 'endTrade'; power: number }
  /** The player asks an ally for help for a border province; `escort` guards the convoy (none is allowed). */
  | { kind: 'askHelp'; province: number; ally: number; help: Help; escort: Army }
  /** The player sends a spy to overthrow a neighbouring province (a spy mission, fought or auto-resolved). */
  | { kind: 'spy'; to: number }
  /** The player spies on a neighbouring province: its garrison and forts now, as a report. Uses no attack. */
  | { kind: 'look'; to: number }
  /** The player keeps the first or second card of the oldest offer, or neither (-1); from a full hand, `drop` is the place of the card given up for it. */
  | { kind: 'takeCard'; choice: 0 | 1 | -1; drop?: number }
  /** The player plays a card from its hand, on a province where it needs one. */
  | { kind: 'playCard'; card: CardKind; province?: number }
  /** A rival announces its attack for its next turn (warnings only). */
  | { kind: 'muster'; from: number; to: number; army: Army }
  /** The player answers a warning of attack on `to` (theirs or an ally's) with a relief column from `from`: a rescue battle against the rival's vanguard. */
  | { kind: 'relief'; to: number; from: number; army: Army }
  /** A rival offers the player a trade route or an alliance (deals only); it stands until the end of the player's next turn. */
  | { kind: 'offerDeal'; deal: DealKind }
  /** The player accepts or turns down a rival's standing deal. */
  | { kind: 'answerDeal'; power: number; accept: boolean }
  | { kind: 'endTurn' };

export type CommandResult = { ok: true } | { ok: false; reason: string };

const OK: CommandResult = { ok: true };
const no = (reason: string): CommandResult => ({ ok: false, reason });
const turns = (n: number, more = '') => `${n} ${more}${n === 1 ? 'turn' : 'turns'}`;

/** Treasury a power banks at the start of its turn: what its provinces and its trade routes pay. */
export function income(c: Campaign, power: number): number {
  return incomeFrom(c, power, c.provinces.filter((q) => q.owner === power)) + tradeIncome(c, power);
}

/** What these provinces pay `power` each turn. */
export function incomeFrom(c: Campaign, power: number, provinces: readonly Pick<Province, 'id' | 'level' | 'good' | 'built'>[]): number {
  const p = c.powers[power];
  if (!p) return 0;
  let sum = 0;
  for (const q of provinces) sum += (q.level === 3 ? INCOME[3] : q.good && p.age >= RARE_GOODS[q.good].age ? INCOME[2] : INCOME[1]) * (1 + BUILT_INCOME * q.built) * (inHeld(c, power, q.id, 'market') ? 1 + REGION_BONUS.market : 1);
  const nation = p.nation === 'traders' ? TRADERS_INCOME : 1;
  const difficulty = p.ai ? DIFFICULTY_INCOME[p.ai] : 1;
  return Math.round(sum * (1 + INCOME_PER_AGE * p.age) * nation * difficulty * (hasWonder(c, power, EXCHANGE) ? 1 + WONDER_BONUS.income : 1));
}

/** Whether the power has attacked this turn (an attack used and won back by a Forced March counts). */
const hasAttacked = (c: Campaign, power: number) => c.powers[power]!.attacked || c.cards?.marched === c.round;

/** What the player is paid for ending this turn now: a share of income, more the more turns in a row without an attack (0 once the attack is used). */
export function skipBonus(c: Campaign): number {
  const me = humanPower(c);
  if (!c.setup.growth || me < 0 || hasAttacked(c, me)) return 0;
  return Math.round(income(c, me) * SKIP_BONUS[Math.min(c.skips, SKIP_BONUS.length - 1)]!);
}

/** Forts and levels are cheaper for the power with the Exhibition Palace. */
const works = (c: Campaign, power: number) => (hasWonder(c, power, PALACE) ? 1 - WONDER_BONUS.works : 1);

/** What the province's next level costs its owner; null at the highest. */
export function buildCost(c: Campaign, province: number): number | null {
  const q = c.provinces[province];
  const price = BUILD_PRICE[q?.built ?? 0];
  // with all six nations, the Builders' power covers levels as well as forts
  const nation = c.setup.nations && c.powers[q?.owner ?? -1]?.nation === 'builders' ? BUILDERS_LEVEL : 1;
  return price === undefined ? null : Math.round(price * nation * works(c, q?.owner ?? -1));
}

/** The tribute `payer` pays each turn while a peace holds: a share of its income now. */
export function tributeFor(c: Campaign, payer: number): number {
  return Math.round(TRIBUTE_SHARE * income(c, payer));
}

export function unitCost(c: Campaign, power: number, unit: CampaignUnit): number {
  const p = c.powers[power];
  if (!p) return 0;
  return Math.round(UNIT_PRICE[unit] * (1 + UNIT_PRICE_PER_AGE * p.age) * (p.nation === 'legion' ? LEGION_UNIT : p.nation === 'riders' && unit === 'cavalry' ? RIDERS_CAVALRY : 1) * (1 - bonusShare(c, power, 'recruiting')) * (hasWonder(c, power, RING) ? 1 - WONDER_BONUS.soldiers : 1));
}

export function fortCost(c: Campaign, power: number, province: number): number {
  const q = c.provinces[province];
  if (!q) return 0;
  return Math.round(FORT_PRICE * (q.forts + 1) * (c.powers[power]?.nation === 'builders' ? BUILDERS_FORT : 1) * works(c, power));
}

/**
 * What the power's next age costs, or null in the last age. The player's is
 * cheaper for each age it is behind the most advanced power still in the
 * game (easy and normal) and after a Gathering of Scholars, and any power's for each learned region it
 * holds, for the Great Cathedral and as the Sages.
 */
export function ageCost(c: Campaign, power: number): number | null {
  const p = c.powers[power];
  if (!p || p.age >= LAST_AGE) return null;
  const base = (AGE_PRICE_BASE + AGE_PRICE_PER_AGE * p.age) * (p.nation === 'sages' ? SAGES_AGE : 1) * (1 - bonusShare(c, power, 'learned')) * (hasWonder(c, power, CATHEDRAL) ? 1 - WONDER_BONUS.ages : 1);
  if (p.ai !== null) return Math.round(base);
  const leader = Math.max(...c.powers.filter((q) => q.alive).map((q) => q.age));
  const off = Math.min(CATCH_UP_CAP, CATCH_UP_DISCOUNT[c.setup.difficulty] * Math.max(0, leader - p.age));
  return Math.round(base * (1 - off) * (c.cards?.scholars === c.round ? 1 - CARD_BONUS.age : 1));
}

/** The start of a power's turn: bank its income; its units may move again, and it may attack again. */
export function startTurn(c: Campaign, power: number): void {
  const p = c.powers[power];
  if (!p) return;
  checkFinalWar(c);
  // a peace this power broke ends now
  const me = humanPower(c);
  for (const t of c.treaties.filter((t) => t.breaker === power)) {
    c.treaties = c.treaties.filter((u) => u !== t);
    dropDeals(c, t.power);
    c.log.push({ round: c.round, power: t.power, kind: 'peace', province: c.powers[t.power]!.capital, text: `The peace between you and ${c.powers[t.power]!.name} is over.` });
  }
  closeRoutes(c);
  // a wonder finished now pays at once
  advanceWonder(c, power);
  p.treasury += income(c, power);
  // tribute comes out of the income just banked, so it can always be paid
  for (const t of c.treaties) {
    if (t.payer !== power || t.breaker >= 0) continue;
    const to = c.powers[t.payer === me ? t.power : me]!;
    const n = tributeFor(c, power);
    p.treasury -= n;
    to.treasury += n;
    const text = power === me ? `You paid ${to.name} ${n} in tribute.` : `${p.name} paid you ${n} in tribute.`;
    c.log.push({ round: c.round, power: t.power, kind: 'peace', province: c.powers[t.power]!.capital, text });
  }
  p.attacked = false;
  for (const q of c.provinces) if (q.owner === power) q.fresh = {};
  if (power === me) reportRegions(c, me);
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

/** Whether `power` is a rival kept from the player's province by a truce. */
const sworn = (c: Campaign, power: number, to: Province) => to.owner === humanPower(c) && truceLeft(c, power) > 0;

const answer = (why: string | null): CommandResult => (why === null ? OK : no(why));

/** Why the player could not open a trade route with `partner` now (whoever's turn it is); null if it could. */
function tradeWhy(c: Campaign, partner: number): string | null {
  const them = c.powers[partner];
  if (!c.setup.trade) return 'There is no trade in this campaign';
  if (!them || !them.alive || them.ai === null) return 'Not a power you can trade with';
  if (c.routes.includes(them.id)) return `You already trade with ${them.name}`;
  const treaty = treatyWith(c, them.id);
  if (!allied(c, humanPower(c), them.id) && !treaty) return 'Only a power at peace with you trades';
  if (treaty && treaty.breaker >= 0) return 'The peace is ending';
  if (c.routes.length >= MAX_ROUTES) return `You already trade with ${c.routes.map((a) => c.powers[a]!.name).join(' and ')}: close that route first`;
  return tradeAnswer(c, them.id);
}

/** Why the player could not ally with `them` now, whoever asked; null if it could. */
function allianceWhy(c: Campaign, them: Power): string | null {
  if (c.allies.includes(them.id)) return `${them.name} is already your ally`;
  if (c.allies.length >= MAX_ALLIES) return `You already have ${MAX_ALLIES} allies`;
  if (c.round < c.distrustUntil) return `No power will ally with you for ${turns(c.distrustUntil - c.round, 'more ')}: you broke your word`;
  return null;
}

/** Why accepting the rival's deal is refused now; null if it is not. */
export function acceptWhy(c: Campaign, d: Deal): string | null {
  const them = c.powers[d.power]!;
  if (!them.alive) return 'Not a power you can deal with';
  if (d.kind === 'trade') return tradeWhy(c, d.power);
  // an alliance or a demand is made by a power at peace with the player, and stands only while that peace does
  const t = treatyWith(c, d.power);
  if (!t) return 'Not at peace with them';
  if (d.kind === 'alliance') return t.breaker >= 0 ? 'The peace is ending' : allianceWhy(c, them);
  const have = c.powers[humanPower(c)]!.treasury;
  return have < d.price ? `You have only ${have} in the Treasury` : null;
}

/** What a rival demands of the player to keep the peace: RANSOM_TURNS turns of the tribute the player would pay it. */
export function ransomFor(c: Campaign): number {
  return RANSOM_TURNS * tributeFor(c, humanPower(c));
}

/** The player and `them` become allies: the alliance replaces a peace, and its tribute, and any offer of one. */
function makeAlliance(c: Campaign, them: Power): void {
  c.allies = [...c.allies, them.id].sort((a, b) => a - b);
  c.treaties = c.treaties.filter((t) => t.power !== them.id);
  c.peaceOffers = c.peaceOffers.filter((a) => a !== them.id);
  leavePact(c, them.id);
}

/** The player opens a trade route with `them`. */
function openRoute(c: Campaign, them: Power): void {
  c.routes.push(them.id);
  c.log.push({ round: c.round, power: them.id, kind: 'trade', province: them.capital, text: `You opened a trade route with ${them.name}: it pays you ${routePays(c, humanPower(c), them.id)} a turn.` });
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
      if (armySize(q.garrison) + cmd.count > capOf(c, q)) return no(`${q.name} can hold no more than ${capOf(c, q)} units`);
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
    case 'build': {
      const q = c.provinces[cmd.province];
      if (!c.setup.growth) return no('Provinces cannot be built up in this campaign');
      if (!q || q.owner !== power) return no('Not your province');
      if (q.built >= MAX_BUILT) return no(`${q.name} is at the highest level`);
      if (q.builtRound === c.round) return no(`${q.name} has already been built up this turn`);
      if (buildCost(c, q.id)! > me.treasury) return no('Not enough Treasury');
      return OK;
    }
    case 'wonder': {
      const q = c.provinces[cmd.province];
      const price = WONDER_PRICE[cmd.age];
      if (!c.setup.wonders) return no('There are no wonders in this campaign');
      if (price === undefined) return no('No such wonder');
      if (!q || q.owner !== power) return no('Not your province');
      if (q.level === 3) return no('A wonder cannot stand in a capital');
      if (c.wonders.some((w) => w.age === cmd.age)) return no(`The ${wonderName(cmd.age)} has been claimed`);
      if (me.age < cmd.age) return no(`The ${wonderName(cmd.age)} needs the ${AGE_NAMES[cmd.age]} Age`);
      const rising = risingWonder(c, power);
      if (rising) return no(`You are still building the ${wonderName(rising.age)} in ${c.provinces[rising.province]!.name}`);
      if (wonderAt(c, q.id)) return no(`${q.name} already has a wonder`);
      if (price > me.treasury) return no('Not enough Treasury');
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
      if (armySize(to.garrison) + armySize(cmd.army) > capOf(c, to)) return no(`${to.name} can hold no more than ${capOf(c, to)} units`);
      return OK;
    }
    case 'attack':
    case 'muster': {
      const from = c.provinces[cmd.from];
      const to = c.provinces[cmd.to];
      if (!from || from.owner !== power || !to) return no('Not your province');
      // a muster is not an attack: a rival may carry out last turn's and announce the next in one turn
      if (cmd.kind === 'muster') {
        if (!warns(c, power, cmd.to)) return no('No warning is given of this attack');
        if (c.musters.some((m) => m.attacker === power && m.round === c.round)) return no('An attack is already announced this turn');
      } else if (me.attacked) return no('You have already attacked this turn');
      const leaving = checkLeaving(c, from, cmd.army);
      if (!leaving.ok) return leaving;
      if (!isNeighbour(from, to.id)) return no('Not a neighbouring province');
      if (to.owner === power) return no("You can only attack another power's province");
      if (allied(c, power, to.owner)) return no(`You are allied with ${c.powers[to.owner]!.name}`);
      if (atPeace(c, power, to.owner)) return no(`You are at peace with ${c.powers[to.owner]!.name}`);
      if (sworn(c, power, to)) return no('Its truce with the player holds');
      if (inPact(c, power, to.owner)) return no('Its pact holds');
      return OK;
    }
    case 'propose': {
      const them = c.powers[cmd.power];
      if (me.ai !== null || !them || !them.alive || them.ai === null) return no('Not a power you can ally with');
      if (c.allies.includes(them.id)) return no(`${them.name} is already your ally`);
      if (c.allies.length >= MAX_ALLIES) return no(`You already have ${MAX_ALLIES} allies`);
      if (c.proposedRound === c.round) return no('You have already made a proposal this turn');
      if (c.round < c.distrustUntil) return no(`No power will ally with you for ${turns(c.distrustUntil - c.round, 'more ')}: you broke your word`);
      if (c.round < them.refusedUntil) return no(`${them.name} refused you lately: ask again in ${turns(them.refusedUntil - c.round)}`);
      return OK;
    }
    case 'breakAlliance':
      if (!allied(c, power, cmd.power)) return no('Not your ally');
      return OK;
    case 'breakPeace': {
      const t = c.treaties.find((u) => (me.ai === null ? u.power === cmd.power : u.power === power && cmd.power === humanPower(c)));
      if (!t) return no('Not at peace with them');
      if (t.breaker >= 0) return no('The peace is already ending');
      return OK;
    }
    case 'offerPeace': {
      const human = humanPower(c);
      if (me.ai === null || human < 0) return no('Only an AI power offers peace');
      const name = c.powers[human]!.name;
      if (allied(c, power, human) || treatyWith(c, power)) return no(`Already at peace with ${name}`);
      if (!neighbourPowers(c, power).includes(human)) return no(`Not a neighbour of ${name}`);
      if (c.peaceOffers.includes(power)) return no('Its offer already stands');
      if (c.round < me.offerFrom) return no('Its offer was declined lately');
      if (c.round < c.distrustUntil) return no(`No power will make peace with ${name} for ${turns(c.distrustUntil - c.round, 'more ')}`);
      if (wouldEndWar(c, power)) return no(`Peace with ${name} would end the war`);
      return OK;
    }
    case 'answerOffer': {
      const them = c.powers[cmd.power];
      if (me.ai !== null || !them) return no('Not a power you can make peace with');
      if (!c.peaceOffers.includes(them.id)) return no(`${them.name} has no offer standing`);
      if (allied(c, power, them.id)) return no(`${them.name} is already your ally`);
      if (treatyWith(c, them.id)) return no(`You are already at peace with ${them.name}`);
      if (cmd.accept && c.round < c.distrustUntil) return no(`No power will make peace with you for ${turns(c.distrustUntil - c.round, 'more ')}: you broke your word`);
      if (cmd.accept && wouldEndWar(c, them.id)) return no(`Peace with ${them.name} would end the war; only one conqueror can win.`);
      return OK;
    }
    case 'makePeace': {
      const them = c.powers[cmd.power];
      if (me.ai !== null || !them || !them.alive || them.ai === null) return no('Not a power you can make peace with');
      if (allied(c, power, them.id)) return no(`${them.name} is already your ally`);
      if (treatyWith(c, them.id)) return no(`You are already at peace with ${them.name}`);
      const step = PEACE_TERMS.indexOf(cmd.term);
      if (step < 0) return no('Choose the terms');
      if (c.proposedRound === c.round) return no('You have already made a proposal this turn');
      if (c.round < c.distrustUntil) return no(`No power will make peace with you for ${turns(c.distrustUntil - c.round, 'more ')}: you broke your word`);
      if (c.round < them.peaceFrom[step]!) return no(`${them.name} refused that lately: ask again in ${turns(them.peaceFrom[step]! - c.round)}`);
      if (wouldEndWar(c, them.id)) return no(`Peace with ${them.name} would end the war; only one conqueror can win.`);
      return OK;
    }
    case 'trade':
      if (!c.setup.trade) return no('There is no trade in this campaign');
      if (me.ai !== null) return no('Not a power you can trade with');
      return answer(tradeWhy(c, cmd.power));
    case 'endTrade':
      if (me.ai !== null || !c.routes.includes(cmd.power)) return no('You do not trade with them');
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
    case 'offerDeal': {
      if (me.ai === null || humanPower(c) < 0) return no('Only an AI power makes offers');
      if (!c.setup.deals) return no('There are no offers in this campaign');
      if (dealOf(c, power) || c.peaceOffers.includes(power)) return no('An offer of its own already stands');
      if (cmd.deal === 'demand') {
        const t = treatyWith(c, power);
        if (!t) return no('Not at peace with you');
        if (t.breaker >= 0) return no('The peace is ending');
        return c.round < me.quietUntil ? no('It keeps the peace for now') : OK;
      }
      if (c.dealRound === c.round) return no('Another power has made an offer this round');
      if (c.round < me.dealFrom) return no('It made an offer lately');
      if (cmd.deal === 'trade') return answer(tradeWhy(c, power));
      const t = treatyWith(c, power);
      if (!t) return no('Not at peace with you');
      if (t.breaker >= 0) return no('The peace is ending');
      const why = allianceWhy(c, me);
      if (why) return no(why);
      const yes = allianceAnswer(c, power);
      return yes.ok ? OK : no(yes.reason);
    }
    case 'answerDeal': {
      if (me.ai !== null) return no('Only you can answer an offer');
      const d = dealOf(c, cmd.power);
      if (!d) return no('No offer standing');
      return cmd.accept ? answer(acceptWhy(c, d)) : OK;
    }
    case 'relief': {
      if (me.ai !== null) return no('Only you can send relief');
      const m = musterOn(c, cmd.to);
      if (!m || callOffReason(c, m)) return no('No warning of attack here');
      if (c.rescuedRound === c.round) return no('You have already sent relief this turn');
      const to = c.provinces[cmd.to]!;
      if (to.owner !== power && !allied(c, power, to.owner)) return no("Not your province or an ally's");
      const from = c.provinces[cmd.from];
      if (!from || from.owner !== power) return no('Not your province');
      if (!isNeighbour(from, to.id)) return no('Not a neighbouring province');
      return checkLeaving(c, from, cmd.army);
    }
    case 'spy': {
      const to = c.provinces[cmd.to];
      // an AI power sends spies only into the player's provinces
      if (me.ai !== null && (!to || to.owner !== humanPower(c))) return no('Only you send spies');
      if (!to || to.owner === power || isFree(c, to.owner)) return no("You can only send a spy into another power's province");
      if (me.ai !== null && c.round < me.spyFrom) return no(`Its spies are not ready for ${turns(me.spyFrom - c.round, 'more ')}`);
      if (allied(c, power, to.owner)) return no(`You are allied with ${c.powers[to.owner]!.name}`);
      if (spyFrom(c, power, to.id) < 0) return no('Not a neighbouring province');
      if (atPeace(c, power, to.owner)) return no(`You are at peace with ${c.powers[to.owner]!.name}`);
      if (sworn(c, power, to)) return no('Its truce with the player holds');
      if (me.attacked) return no('You have already attacked this turn');
      if (to.level === 3) return no('A capital cannot be overthrown');
      if (c.round < to.alertUntil) return no(`${to.name} is on alert for ${turns(to.alertUntil - c.round, 'more ')}`);
      if (me.treasury < SPY_MISSION_PRICE) return no(`You need ${SPY_MISSION_PRICE} in the treasury`);
      return OK;
    }
    case 'look': {
      const to = c.provinces[cmd.to];
      if (me.ai !== null) return no('Only you send spies');
      if (!to || to.owner === power || isFree(c, to.owner)) return no("You can only spy on another power's province");
      if (allied(c, power, to.owner)) return no(`You are allied with ${c.powers[to.owner]!.name}`);
      if (spyFrom(c, power, to.id) < 0) return no('Not a neighbouring province');
      if (c.round < to.alertUntil) return no(`${to.name} is on alert for ${turns(to.alertUntil - c.round, 'more ')}`);
      if (to.seen?.round === c.round) return no(`You have already spied on ${to.name} this turn`);
      if (me.treasury < LOOK_PRICE) return no(`You need ${LOOK_PRICE} in the treasury`);
      return OK;
    }
    case 'takeCard': {
      const offer = me.ai === null ? c.cards?.offers[0] : undefined;
      if (!offer) return no('No card to choose');
      if (cmd.choice === -1) return OK;
      if (offer.pick[cmd.choice] === undefined) return no('No such card');
      if (c.cards!.hand.length >= MAX_CARDS && c.cards!.hand[cmd.drop ?? -1] === undefined) return no('Your hand is full: choose a card to give up');
      return OK;
    }
    case 'playCard': {
      if (me.ai !== null) return no('Only the player has cards');
      const why = cardRefusal(c, cmd.card, cmd.province);
      return why === null ? OK : no(why);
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
    case 'build': {
      const q = c.provinces[cmd.province]!;
      me.treasury -= buildCost(c, q.id)!;
      q.built++;
      q.builtRound = c.round;
      break;
    }
    case 'wonder': {
      const q = c.provinces[cmd.province]!;
      me.treasury -= WONDER_PRICE[cmd.age]!;
      c.wonders.push({ age: cmd.age, province: q.id, left: WONDER_TURNS });
      c.log.push({ round: c.round, power, kind: 'wonder', province: q.id, text: `${me.ai === null ? 'You' : me.name} began the ${wonderName(cmd.age)} in ${q.name}.` });
      break;
    }
    case 'research': {
      me.treasury -= ageCost(c, power)!;
      me.age = (me.age + 1) as Age;
      // the scholars' help is for one age
      if (me.ai === null && c.cards) c.cards.scholars = -1;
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
    case 'muster': {
      const to = c.provinces[cmd.to]!;
      c.musters = [...c.musters, { attacker: power, from: cmd.from, to: cmd.to, defender: to.owner, army: { ...cmd.army }, round: c.round }];
      countRaid(c, power, cmd.to);
      let text = `${me.name} is massing troops at ${c.provinces[cmd.from]!.name} to attack ${to.name} next turn.`;
      // an ally's province: the ally asks the player for help (deals only)
      if (c.setup.deals && to.owner !== humanPower(c) && allied(c, humanPower(c), to.owner)) text += ` ${c.powers[to.owner]!.name} asks for your help.`;
      c.log.push({ round: c.round, power, kind: 'muster', province: to.id, text });
      break;
    }
    case 'attack':
      if (!cmd.announced) countRaid(c, power, cmd.to);
      if (me.ai === null) endTruce(c, c.provinces[cmd.to]!.owner);
      launchAttack(c, power, { from: cmd.from, to: cmd.to, army: cmd.army });
      break;
    case 'propose': {
      const them = c.powers[cmd.power]!;
      c.proposedRound = c.round;
      const answer = allianceAnswer(c, them.id);
      if (answer.ok) {
        makeAlliance(c, them);
        c.log.push({ round: c.round, power: them.id, kind: 'alliance', province: them.capital, text: `${them.name} agreed to an alliance with you.` });
      } else {
        them.refusedUntil = c.round + REFUSAL_TURNS;
        c.log.push({ round: c.round, power: them.id, kind: 'alliance', province: them.capital, text: `${them.name} refused an alliance. ${answer.reason}` });
      }
      break;
    }
    case 'makePeace': {
      const them = c.powers[cmd.power]!;
      c.proposedRound = c.round;
      const answer = peaceAnswer(c, them.id, cmd.term);
      if (answer.ok) {
        const payer = cmd.term === 'demand' ? them.id : cmd.term === 'offer' ? power : -1;
        c.treaties.push({ power: them.id, payer, since: c.round, breaker: -1 });
        // the power's own offer is answered by this peace
        c.peaceOffers = c.peaceOffers.filter((a) => a !== them.id);
        const n = payer < 0 ? 0 : tributeFor(c, payer);
        const text =
          payer < 0
            ? `${them.name} agreed to peace with you.`
            : payer === them.id
              ? `${them.name} agreed to peace, and pays you ${n} a turn.`
              : `${them.name} agreed to peace, for ${n} a turn from you.`;
        c.log.push({ round: c.round, power: them.id, kind: 'peace', province: them.capital, text });
        leavePact(c, them.id);
      } else {
        // this term and every harder one wait; softer ones stay open
        const step = PEACE_TERMS.indexOf(cmd.term);
        for (let j = 0; j <= step; j++) them.peaceFrom[j] = c.round + PEACE_REFUSAL_TURNS;
        c.log.push({ round: c.round, power: them.id, kind: 'peace', province: them.capital, text: `${them.name} refused peace. ${answer.reason}` });
      }
      break;
    }
    case 'offerPeace': {
      c.peaceOffers = [...c.peaceOffers, power].sort((a, b) => a - b);
      const text = `${me.name} offers peace, and ${tributeFor(c, power)} a turn in tribute.`;
      c.log.push({ round: c.round, power, kind: 'peaceOffer', province: me.capital, text });
      break;
    }
    case 'answerOffer': {
      const them = c.powers[cmd.power]!;
      c.peaceOffers = c.peaceOffers.filter((a) => a !== them.id);
      if (cmd.accept) {
        c.treaties.push({ power: them.id, payer: them.id, since: c.round, breaker: -1 });
        const text = `You made peace with ${them.name}; it pays you ${tributeFor(c, them.id)} a turn.`;
        c.log.push({ round: c.round, power: them.id, kind: 'peace', province: them.capital, text });
        leavePact(c, them.id);
      } else them.offerFrom = c.round + PEACE_REFUSAL_TURNS;
      break;
    }
    case 'breakPeace': {
      const human = me.ai === null;
      const t = c.treaties.find((u) => u.power === (human ? cmd.power : power))!;
      t.breaker = power;
      const them = c.powers[t.power]!;
      if (human) c.distrustUntil = c.round + DISTRUST_TURNS;
      const text = human ? `You will end the peace with ${them.name} at the start of your next turn.` : `${them.name} will end the peace at the start of its next turn.`;
      c.log.push({ round: c.round, power: them.id, kind: 'peace', province: them.capital, text });
      break;
    }
    case 'breakAlliance': {
      const them = c.powers[cmd.power]!;
      c.allies = c.allies.filter((a) => a !== them.id);
      c.distrustUntil = c.round + DISTRUST_TURNS;
      c.log.push({ round: c.round, power: them.id, kind: 'alliance', province: them.capital, text: `You broke your alliance with ${them.name}.` });
      closeRoutes(c);
      if (c.convoy?.ally === them.id) cancelConvoy(c);
      break;
    }
    case 'trade':
      openRoute(c, c.powers[cmd.power]!);
      break;
    case 'offerDeal': {
      const d: Deal = { power, kind: cmd.deal, price: cmd.deal === 'demand' ? ransomFor(c) : 0 };
      c.deals.push(d);
      // a demand takes the place of a break, so it holds back no one's offers
      if (d.kind !== 'demand') {
        me.dealFrom = c.round + OFFER_TURNS;
        c.dealRound = c.round;
      }
      c.log.push({ round: c.round, power, kind: 'deal', province: me.capital, text: dealText(c, d), deal: d.kind });
      break;
    }
    case 'answerDeal': {
      const d = dealOf(c, cmd.power)!;
      const them = c.powers[d.power]!;
      if (!cmd.accept) {
        declineDeal(c, d);
        if (d.kind === 'demand') c.log.push({ round: c.round, power: them.id, kind: 'peace', province: them.capital, text: `You refused ${them.name}'s demand.` });
      } else {
        c.deals = c.deals.filter((x) => x !== d);
        if (d.kind === 'trade') openRoute(c, them);
        else if (d.kind === 'alliance') {
          makeAlliance(c, them);
          c.log.push({ round: c.round, power: them.id, kind: 'alliance', province: them.capital, text: `You made an alliance with ${them.name}.` });
        } else {
          me.treasury -= d.price;
          them.treasury += d.price;
          them.quietUntil = c.round + MIN_PEACE_TURNS;
          c.log.push({ round: c.round, power: them.id, kind: 'peace', province: them.capital, text: `You paid ${them.name} ${d.price}. It keeps the peace.` });
        }
      }
      break;
    }
    case 'endTrade': {
      const them = c.powers[cmd.power]!;
      c.routes = c.routes.filter((a) => a !== them.id);
      c.log.push({ round: c.round, power: them.id, kind: 'trade', province: them.capital, text: `You closed your trade route with ${them.name}.` });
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
    case 'relief': {
      // not an attack: the turn's attack and the bonus for holding back stay as they were
      const m = musterOn(c, cmd.to)!;
      const to = c.provinces[cmd.to]!;
      c.rescuedRound = c.round;
      subtractArmy(c.provinces[cmd.from]!.garrison, cmd.army);
      const ready = musterArmy(c, m);
      const vanguard: Army = {};
      for (const k of CAMPAIGN_UNITS) {
        const n = Math.ceil((ready[k] ?? 0) * AMBUSH_SHARE);
        if (n > 0) vanguard[k] = n;
      }
      subtractArmy(c.provinces[m.from]!.garrison, vanguard);
      c.pending = {
        from: m.from,
        to: to.id,
        attacker: m.attacker,
        defender: power,
        army: vanguard,
        kind: 'rescue',
        rescue: { ally: to.owner, help: 'relief', wagons: 0, troops: { ...cmd.army }, escort: {}, source: cmd.from },
      };
      break;
    }
    case 'spy': {
      const to = c.provinces[cmd.to]!;
      countRaid(c, power, to.id);
      if (me.ai === null) endTruce(c, to.owner);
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
    case 'takeCard': {
      const cards = c.cards!;
      const { pick } = cards.offers.shift()!;
      if (cmd.choice === -1) break;
      if (cards.hand.length >= MAX_CARDS) cards.hand.splice(cmd.drop!, 1);
      cards.hand.push(pick[cmd.choice]);
      break;
    }
    case 'playCard':
      playCard(c, cmd.card, cmd.province, income(c, power));
      break;
    case 'endTurn':
      // the turn report: what the others do between the player's turns
      // offers the player left unanswered lapse, as if declined
      if (me.ai === null) {
        for (const a of c.peaceOffers) c.powers[a]!.offerFrom = c.round + PEACE_REFUSAL_TURNS;
        c.peaceOffers = [];
        lapseDeals(c);
      }
      if (power === 0) c.log = [];
      if (me.ai === null) {
        const bonus = skipBonus(c);
        c.skips = hasAttacked(c, power) ? 0 : c.skips + 1;
        if (bonus > 0) {
          me.treasury += bonus;
          c.log.push({ round: c.round, power, kind: 'bonus', province: me.capital, text: `You held back your attack and saved ${bonus} for the Treasury.` });
        }
      }
      endTurn(c);
      break;
  }
  return OK;
}

/**
 * Whether an AI power may attack or send spies into the player's provinces
 * now: not in the breathing period, nor once this round's attacks on the
 * player are used up (easy and normal; hard has neither).
 */
export function mayRaidPlayer(c: Campaign): boolean {
  if (humanPower(c) < 0) return true;
  const d = c.setup.difficulty;
  if (c.round < firstRaid(c)) return false;
  const r = c.raidsOnPlayer;
  return r.round !== c.round || r.count < HUMAN_ATTACKS_PER_ROUND[d];
}

/** Counts an AI power's attack or spy mission into a province of the player's, for this round's cap. */
function countRaid(c: Campaign, power: number, to: number): void {
  const human = humanPower(c);
  if (human < 0 || power === human || c.provinces[to]?.owner !== human) return;
  if (c.raidsOnPlayer.round !== c.round) c.raidsOnPlayer = { round: c.round, count: 0 };
  c.raidsOnPlayer.count++;
}

/** Hands the turn to the next living power, starting a new round after the last (or ending the campaign after its last turn). */
function endTurn(c: Campaign): void {
  const n = c.powers.length;
  let next = c.turn;
  for (let step = 0; step < n; step++) {
    next = (next + 1) % n;
    if (next === 0) {
      // the last turn is over: the score decides
      if (c.setup.turns !== undefined && c.round >= c.setup.turns) return decideByScore(c);
      c.round++;
      reviewPacts(c);
    }
    if (c.powers[next]?.alive) break;
  }
  c.turn = next;
  startTurn(c, next);
  // the player's turn opens with the convoy that is due (after the final-war check in startTurn)
  if (c.powers[next]?.ai === null) convoyArrives(c);
}
