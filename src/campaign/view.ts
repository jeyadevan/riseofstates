/**
 * What the campaign screen shows, worked out from the campaign: the top
 * bar, the selected province's panel, and which neighbours an army can go
 * to. DOM-free; every "why not" is the rules' own refusal.
 */
import { AGE_NAMES, RARE_GOODS, UNIT_DEFS } from '../sim/config';
import type { Age } from '../sim/types';
import { cardRefusal, cardTargets } from './cardPlay';
import { CARDS, truceLeft } from './cards';
import { BUILT_DEFENCE, LOOK_PRICE, MAX_BUILT, MAX_CARDS, SCORE_PER_BUILT, SPY_MISSION_PRICE, STRENGTH_BANDS, WONDER_PRICE } from './config';
import { onDuty } from './convoy';
import { allied, atPeace, isFree, treatyWith } from './diplomacy';
import { dealOf, dealText } from './deals';
import { callOffReason, musterArmy, musterOn } from './muster';
import { nationOf } from './nations';
import { partnerIn, pactOf } from './pacts';
import { scoreOf, standings, type Standing } from './score';
import { acceptWhy, ageCost, armySize, buildCost, capOf, fortCost, income, incomeFrom, skipBonus, tributeFor, unitCost, validateCampaignCommand, type CampaignCommand } from './rules';
import { bonusText, holderOf, regionOf } from './regions';
import { goodsFrom, routePays, tradeIncome } from './trade';
import { CAMPAIGN_UNITS, RECRUITABLE, type Army, type Campaign, type CampaignUnit, type CardKind, type DealKind, type PeaceTerm, type Region } from './types';
import { hasWonder, SPACE_CENTRE, wonderAt, wonderEffect, wonderName, wonderOwner, wonderScore } from './wonders';

export interface TopBar {
  turn: number;
  /** With a turn limit: the last turn, your score and everyone's, best first. */
  limit: { turns: number; score: number; place: number; standings: Standing[] } | null;
  treasury: number;
  income: number;
  ageName: string;
  /** `rounds`: until the Treasury covers it at this income (0 now; null with no income). */
  nextAge: { name: string; cost: number; ok: boolean; rounds: number | null } | null;
  attackUsed: boolean;
  /** What ending the turn without an attack pays (0: nothing). */
  skipBonus: number;
  allies: { id: number; name: string }[];
  /** The world's regions (empty without them). */
  regions: RegionView[];
  /** The world's eight wonders, by age (empty without them). */
  wonders: WonderRow[];
  /** Your hand, of at most `most` cards; null without cards. */
  cards: { hand: CardView[]; most: number } | null;
  /** Who you trade with, and what it pays a turn (part of `income`); null while you have no route. */
  trade: { with: string; pays: number } | null;
}

/** A card in hand. `aim`: it is played on a province; `why` it cannot be played now. */
export interface CardView {
  kind: CardKind;
  name: string;
  text: string;
  aim: boolean;
  why: string | null;
}

/** A wonder: who has claimed it and where, and the turns of work left (0 once it stands). */
export interface WonderRow {
  name: string;
  effect: string;
  cost: number;
  score: number;
  /** The age it needs, while yours is earlier. */
  needs: string | null;
  holder: { id: number; name: string; you: boolean } | null;
  place: string;
  left: number;
}

/** A region: its bonus, how many `of` its provinces you hold, and the power holding them all. */
export interface RegionView {
  name: string;
  bonus: string;
  held: number;
  of: number;
  holder: { id: number; name: string; you: boolean } | null;
}

/** `ready`: how many may move or attack this turn; `duty`: how many guard a convoy on the road. */
export interface UnitRow {
  kind: CampaignUnit;
  name: string;
  count: number;
  ready: number;
  duty: number;
}

/** `why`: the refusal when not even one can be recruited. */
export interface RecruitRow {
  kind: CampaignUnit;
  name: string;
  cost: number;
  most: number;
  why: string | null;
}

export interface ProvinceView {
  id: number;
  name: string;
  owner: string;
  ownerId: number;
  mine: boolean;
  level: 'Capital' | 'Rare site' | 'Province';
  /** "Spice", or "Spice (pays from the Classical Age)" while the owner's age has not opened it. */
  good: string | null;
  /** null when the province is too far to see. */
  forts: number | null;
  /** Empty unless the player can see it (`sight` full). */
  garrison: UnitRow[];
  /** full: yours or an ally's, or any with the Space Centre; border: an enemy's next to yours (band and forts); far: an enemy's further away. */
  sight: 'full' | 'border' | 'far';
  /** A border province's troops: "11 to 20 troops". */
  band: string | null;
  /** An enemy province: the player's newest report of it, `ago` turns old. */
  report: { round: number; ago: number; units: UnitRow[]; forts: number } | null;
  /** An enemy province: spying on it, its price, and the `reason` it cannot be done now ('' when it can). */
  look: { price: number; ok: boolean; reason: string } | null;
  /** Your provinces only: the kinds your age allows. */
  recruit: RecruitRow[];
  /** null on another power's province. */
  fortify: { cost: number; why: string | null } | null;
  /** How far it is built up: its level of `most`, what it pays you, and the next level (yours only; null at the highest). null where provinces cannot be built up. */
  growth: {
    level: number;
    most: number;
    earns: number | null;
    next: { cost: number; income: number; defence: number; score: number; why: string | null } | null;
  } | null;
  /** The region it is in; null without regions. */
  region: RegionView | null;
  /** The wonder standing or being built here (`left` turns of work). */
  wonder: { name: string; effect: string; left: number } | null;
  /** Your province, with room for one: the wonders your age allows and nobody has claimed, `why` each cannot be started now. */
  raise: { age: Age; name: string; effect: string; cost: number; score: number; why: string | null }[];
  relation: 'yours' | 'ally' | 'peace' | 'war';
  /** Turns its owner's truce with you has left (0: none). */
  truce: number;
  /** Supply wagons stored here. */
  stores: number;
  /** Another living AI power's province: propose an alliance, or break one; `why` it cannot be done now. */
  diplomacy: { action: 'propose' | 'break'; power: number; why: string | null } | null;
  /**
   * Your province: asking an ally for help. Each ally's `why` it cannot help
   * now; `why` the reason none can (when it is the same for all); `convoy` a
   * convoy on its way here.
   */
  help: { allies: { id: number; name: string; why: string | null }[]; why: string | null; convoy: string | null } | null;
  /** Another power's province: sending a spy, its price, and the `reason` it cannot be done now ('' when it can). */
  spy: { price: number; ok: boolean; reason: string } | null;
  /**
   * A province of a power at war with you: your provinces next to it (by land
   * or sea) with units ready, and `why` it cannot be attacked now (null when
   * it can). Null on your own, an ally's or a peace partner's.
   */
  attack: { from: ReadyFrom[]; why: string | null } | null;
  /** Your province or an ally's, warned of attack: "Shathene attacks from Hisvale next turn with 11 to 20 troops."; null when none is coming. */
  threat: string | null;
  /**
   * The province warned of attack: your provinces next to it with units
   * ready to send as a relief column, `why` it cannot be sent now (null when
   * it can), and the rival who attacks. Null with no warning.
   */
  relief: { from: ReadyFrom[]; why: string | null; attacker: string } | null;
  /**
   * Another living AI power's province, not an ally's: at war, the three
   * peace terms (each with `why` it cannot be proposed now); at peace, the
   * tribute `line`, the break that is under way (`ending`), and `why` the
   * peace cannot be broken now.
   */
  peace:
    | { state: 'war'; terms: { term: PeaceTerm; label: string; why: string | null }[] }
    | { state: 'peace'; line: string; ending: string | null; why: string | null }
    | null;
  /**
   * A rival's province, where the campaign has trade: the route you have or
   * could have with it (`goods`: the rare goods it has and you do not), and
   * `why` one cannot be opened now. `state` war: only after peace.
   */
  trade: { state: 'war' } | { state: 'open' | 'none'; pays: number; theirs: number; goods: string[]; why: string | null } | null;
  /** A rival's province, where rivals are of all six nations: its owner's, and what that does. */
  nation: { name: string; power: string } | null;
  /** The pact its owner is in: with whom, and against whom ("you", or a name). */
  pact: { partner: string; against: string } | null;
  /** The owner's offer of peace to you, while it stands; `why` accepting it is refused now. */
  offer: { power: number; text: string; why: string | null } | null;
  /** The owner's standing offer of a trade route or an alliance, or its demand; `why` accepting (or paying) is refused now. */
  deal: { power: number; kind: DealKind; text: string; why: string | null } | null;
}

/** The peace terms in the order the panel shows them. */
const TERM_ORDER: readonly PeaceTerm[] = ['peace', 'demand', 'offer'];

export type Mark = 'move' | 'attack';

/** A province of yours with units ready to march (to attack, or to relieve a neighbour). */
export interface ReadyFrom {
  id: number;
  name: string;
  units: UnitRow[];
  stores: number;
}

/** What the map marks besides owners. */
export type Badge = { province: number; kind: 'ally' | 'convoy' | 'seen' | 'threat' };

/** Rounds of `perRound` until `short` more is in hand: 0 when nothing is short, null when nothing comes in. */
function roundsTo(short: number, perRound: number): number | null {
  if (short <= 0) return 0;
  return perRound > 0 ? Math.ceil(short / perRound) : null;
}

export function topBar(c: Campaign, power: number): TopBar {
  const p = c.powers[power]!;
  const cost = ageCost(c, power);
  const table = standings(c);
  return {
    turn: c.round,
    limit: c.setup.turns === undefined ? null : { turns: c.setup.turns, score: scoreOf(c, power), place: table.findIndex((r) => r.id === power) + 1, standings: table },
    treasury: p.treasury,
    income: income(c, power),
    ageName: AGE_NAMES[p.age],
    nextAge: cost === null ? null : { name: AGE_NAMES[p.age + 1]!, cost, ok: p.treasury >= cost, rounds: roundsTo(cost - p.treasury, income(c, power)) },
    attackUsed: p.attacked,
    skipBonus: p.ai === null ? skipBonus(c) : 0,
    allies: c.allies.map((id) => ({ id, name: c.powers[id]!.name })),
    regions: c.regions.map((r) => regionView(c, power, r)),
    wonders: c.setup.wonders ? AGES.map((age) => wonderRow(c, power, age)) : [],
    cards: c.cards && { hand: c.cards.hand.map((k) => cardView(c, k)), most: MAX_CARDS },
    trade: c.routes.length > 0 ? { with: c.routes.map((a) => c.powers[a]!.name).join(' and '), pays: tradeIncome(c, power) } : null,
  };
}

function cardView(c: Campaign, kind: CardKind): CardView {
  const { name, text, on } = CARDS[kind];
  const spent = c.cards!.played === c.round;
  const nowhere = cardTargets(c, kind).length === 0 ? 'No province to play it on now' : null;
  return { kind, name, text, aim: on !== undefined, why: on === undefined || spent ? cardRefusal(c, kind) : nowhere };
}

/** The provinces a card can be played on, marked as the map marks an army's. */
export function cardMarks(c: Campaign, kind: CardKind): Map<number, Mark> {
  return new Map(cardTargets(c, kind).map((id) => [id, CARDS[kind].on === 'yours' ? 'move' : 'attack']));
}

const AGES = WONDER_PRICE.map((_, age) => age as Age);

function wonderRow(c: Campaign, power: number, age: Age): WonderRow {
  const w = c.wonders.find((x) => x.age === age);
  const id = w ? wonderOwner(c, w) : -1;
  return {
    name: wonderName(age),
    effect: wonderEffect(age),
    cost: WONDER_PRICE[age]!,
    score: wonderScore(age),
    needs: c.powers[power]!.age < age ? AGE_NAMES[age]! : null,
    holder: w ? { id, name: c.powers[id]!.name, you: id === power } : null,
    place: w ? c.provinces[w.province]!.name : '',
    left: w?.left ?? 0,
  };
}

function regionView(c: Campaign, power: number, r: Region): RegionView {
  const id = holderOf(c, r);
  return {
    name: r.name,
    bonus: bonusText(r.kind),
    held: r.provinces.filter((p) => c.provinces[p]!.owner === power).length,
    of: r.provinces.length,
    holder: id < 0 ? null : { id, name: c.powers[id]!.name, you: id === power },
  };
}

const LEVEL = { 1: 'Province', 2: 'Rare site', 3: 'Capital' } as const;

/** The troop band a neighbouring enemy province shows: fixed edges, never centred on the count. */
export function strengthBand(n: number): string {
  const band = bandOf(n);
  return band ? `${band[0]} to ${band[1]} troops` : 'No troops';
}

/** The band's first and last count; null for no troops. */
function bandOf(n: number): [number, number] | null {
  if (n <= 0) return null;
  for (let i = 1; i < STRENGTH_BANDS.length; i++) {
    const top = STRENGTH_BANDS[i]!;
    if (n <= top || i === STRENGTH_BANDS.length - 1) return [STRENGTH_BANDS[i - 1]! + 1, top];
  }
  return null;
}

/**
 * The map's label of each province as the player `power` sees it: the troop
 * count of yours and your allies', the band of an enemy's beside you ("11–20"),
 * and "?" further away, where the forts are unknown too (null).
 */
export function mapLabels(c: Campaign, power: number): Map<number, { troops: string; forts: number | null }> {
  const out = new Map<number, { troops: string; forts: number | null }>();
  for (const q of c.provinces) {
    const sight = sightOf(c, power, q.id);
    const n = armySize(q.garrison);
    const band = bandOf(n);
    if (sight === 'full') out.set(q.id, { troops: String(n), forts: q.forts });
    else if (sight === 'border') out.set(q.id, { troops: band ? `${band[0]}–${band[1]}` : '0', forts: q.forts });
    else out.set(q.id, { troops: '?', forts: null });
  }
  return out;
}

/** How much of province `id` the player `power` sees. */
function sightOf(c: Campaign, power: number, id: number): ProvinceView['sight'] {
  const q = c.provinces[id]!;
  if (q.owner === power || allied(c, power, q.owner) || hasWonder(c, power, SPACE_CENTRE)) return 'full';
  return [...q.land, ...q.sea].some((j) => c.provinces[j]!.owner === power) ? 'border' : 'far';
}

/** Rows of an army, named for `age` (none of them moving). */
function rowsOf(army: Army, age: Age): UnitRow[] {
  const out: UnitRow[] = [];
  for (const k of CAMPAIGN_UNITS) {
    const n = army[k] ?? 0;
    if (n > 0) out.push({ kind: k, name: UNIT_DEFS[k].names[age], count: n, ready: n, duty: 0 });
  }
  return out;
}

/** The player's provinces next to `id` (by land or sea) with units ready, and their ready units. */
function readyBeside(c: Campaign, power: number, id: number): ReadyFrom[] {
  const near = c.provinces.filter((q) => q.owner === power && (q.land.includes(id) || q.sea.includes(id)));
  const age = c.powers[power]!.age;
  const from: ReadyFrom[] = [];
  for (const q of near) {
    const duty = onDuty(c, q.id);
    const units: UnitRow[] = [];
    for (const k of CAMPAIGN_UNITS) {
      const n = q.garrison[k] ?? 0;
      const d = duty[k] ?? 0;
      const ready = Math.max(0, n - (q.fresh[k] ?? 0) - d);
      if (ready > 0) units.push({ kind: k, name: UNIT_DEFS[k].names[age], count: n, ready, duty: d });
    }
    if (units.length > 0) from.push({ id: q.id, name: q.name, units, stores: q.stores });
  }
  return from;
}

/** What another power's province can be attacked from: the player's neighbouring provinces with ready units, or why not. */
function attackFrom(c: Campaign, power: number, id: number): NonNullable<ProvinceView['attack']> {
  if (!c.provinces.some((q) => q.owner === power && (q.land.includes(id) || q.sea.includes(id)))) return { from: [], why: 'None of your provinces borders it' };
  const from = readyBeside(c, power, id);
  const first = from[0];
  if (!first) return { from, why: 'No units are ready next to it' };
  // the rules' own refusal (attack used, an ally, at peace, a battle waiting), tried with one ready unit
  const check = validateCampaignCommand(c, power, { kind: 'attack', from: first.id, to: id, army: { [first.units[0]!.kind]: 1 } });
  return { from, why: check.ok ? null : check.reason };
}

/** The warning of attack on province `id` the player `power` sees (its own or an ally's), if one stands. */
function warningOn(c: Campaign, power: number, id: number) {
  const m = musterOn(c, id);
  const owner = c.provinces[id]!.owner;
  return m && !callOffReason(c, m) && (owner === power || allied(c, power, owner)) ? m : null;
}

/** A relief for the warned province `id`: the player's neighbouring provinces with ready units, or why not. */
function reliefFrom(c: Campaign, power: number, id: number, attacker: string): NonNullable<ProvinceView['relief']> {
  const from = readyBeside(c, power, id);
  const first = from[0];
  if (!first) return { from, why: 'No units are ready next to it', attacker };
  // the rules' own refusal (relief sent, a battle waiting), tried with one ready unit
  const check = validateCampaignCommand(c, power, { kind: 'relief', to: id, from: first.id, army: { [first.units[0]!.kind]: 1 } });
  return { from, why: check.ok ? null : check.reason, attacker };
}

export function provinceView(c: Campaign, power: number, id: number): ProvinceView {
  const q = c.provinces[id]!;
  const owner = c.powers[q.owner]!;
  const mine = q.owner === power;
  const free = isFree(c, q.owner);
  const sight = sightOf(c, power, id);
  const garrison: UnitRow[] = [];
  const duty = mine ? onDuty(c, id) : {};
  for (const k of sight === 'full' ? CAMPAIGN_UNITS : []) {
    const n = q.garrison[k] ?? 0;
    const d = duty[k] ?? 0;
    if (n > 0) garrison.push({ kind: k, name: UNIT_DEFS[k].names[owner.age], count: n, ready: Math.max(0, n - (q.fresh[k] ?? 0) - d), duty: d });
  }
  let good: string | null = null;
  if (q.good) {
    const g = RARE_GOODS[q.good];
    good = owner.age >= g.age ? g.name : `${g.name} (pays from the ${AGE_NAMES[g.age]} Age)`;
  }
  const me = c.powers[power]!;
  const recruit: RecruitRow[] = [];
  if (mine)
    for (const k of RECRUITABLE) {
      if (UNIT_DEFS[k].minAge > me.age) continue;
      const cost = unitCost(c, power, k);
      const most = Math.max(0, Math.min(Math.floor(me.treasury / cost), capOf(c, q) - armySize(q.garrison)));
      const check = validateCampaignCommand(c, power, { kind: 'recruit', province: id, unit: k, count: 1 });
      recruit.push({ kind: k, name: UNIT_DEFS[k].names[me.age], cost, most, why: most < 1 && !check.ok ? check.reason : null });
    }
  let fortify: ProvinceView['fortify'] = null;
  if (mine) {
    const check = validateCampaignCommand(c, power, { kind: 'fortify', province: id });
    fortify = { cost: fortCost(c, power, id), why: check.ok ? null : check.reason };
  }
  let growth: ProvinceView['growth'] = null;
  if (c.setup.growth) {
    const earns = incomeFrom(c, power, [q]);
    const cost = buildCost(c, id);
    let next: NonNullable<ProvinceView['growth']>['next'] = null;
    if (mine && cost !== null) {
      const check = validateCampaignCommand(c, power, { kind: 'build', province: id });
      const more = incomeFrom(c, power, [{ ...q, built: q.built + 1 }]) - earns;
      next = { cost, income: more, defence: Math.round(100 * BUILT_DEFENCE), score: SCORE_PER_BUILT, why: check.ok ? null : check.reason };
    }
    growth = { level: q.built + 1, most: MAX_BUILT + 1, earns: mine ? earns : null, next };
  }
  const region = regionOf(c, id);
  const w = wonderAt(c, id);
  const raise: ProvinceView['raise'] = [];
  if (c.setup.wonders && mine && !w && q.level !== 3)
    for (const age of AGES) {
      if (age > me.age || c.wonders.some((x) => x.age === age)) continue;
      const check = validateCampaignCommand(c, power, { kind: 'wonder', province: id, age });
      raise.push({ age, name: wonderName(age), effect: wonderEffect(age), cost: WONDER_PRICE[age]!, score: wonderScore(age), why: check.ok ? null : check.reason });
    }
  const relation = mine ? 'yours' : allied(c, power, owner.id) ? 'ally' : atPeace(c, power, owner.id) ? 'peace' : 'war';
  let diplomacy: ProvinceView['diplomacy'] = null;
  if (!mine && owner.alive && owner.ai !== null) {
    const cmd: CampaignCommand = relation === 'ally' ? { kind: 'breakAlliance', power: owner.id } : { kind: 'propose', power: owner.id };
    const check = validateCampaignCommand(c, power, cmd);
    diplomacy = { action: relation === 'ally' ? 'break' : 'propose', power: owner.id, why: check.ok ? null : check.reason };
  }
  let peace: ProvinceView['peace'] = null;
  const treaty = treatyWith(c, owner.id);
  if (!mine && owner.alive && owner.ai !== null && relation === 'war') {
    const terms = TERM_ORDER.map((term) => {
      const check = validateCampaignCommand(c, power, { kind: 'makePeace', power: owner.id, term });
      const label = term === 'peace' ? 'Offer peace' : term === 'demand' ? 'Demand tribute' : `Offer tribute (${tributeFor(c, power)} a turn)`;
      return { term, label, why: check.ok ? null : check.reason };
    });
    peace = { state: 'war', terms };
  } else if (!mine && relation === 'peace' && treaty) {
    const line =
      treaty.payer === owner.id
        ? `At peace. ${owner.name} pays you ${tributeFor(c, owner.id)} a turn.`
        : treaty.payer === power
          ? `At peace. You pay ${tributeFor(c, power)} a turn.`
          : 'At peace.';
    const ending = treaty.breaker < 0 ? null : treaty.breaker === power ? 'The peace ends at the start of your next turn.' : 'The peace ends at the start of its next turn.';
    const check = validateCampaignCommand(c, power, { kind: 'breakPeace', power: owner.id });
    peace = { state: 'peace', line, ending, why: check.ok ? null : check.reason };
  }
  let trade: ProvinceView['trade'] = null;
  if (c.setup.trade && !mine && owner.alive && owner.ai !== null) {
    const check = validateCampaignCommand(c, power, { kind: 'trade', power: owner.id });
    const open = c.routes.includes(owner.id);
    trade =
      relation === 'war'
        ? { state: 'war' }
        : {
            state: open ? 'open' : 'none',
            pays: routePays(c, power, owner.id),
            theirs: routePays(c, owner.id, power),
            goods: goodsFrom(c, power, owner.id).map((g) => RARE_GOODS[g].name.toLowerCase()),
            why: open || check.ok ? null : check.reason,
          };
  }
  const p = pactOf(c, owner.id);
  const pact = p ? { partner: c.powers[partnerIn(p, owner.id)]!.name, against: p.against === power ? 'you' : c.powers[p.against]!.name } : null;
  let offer: ProvinceView['offer'] = null;
  if (!mine && c.peaceOffers.includes(owner.id)) {
    const check = validateCampaignCommand(c, power, { kind: 'answerOffer', power: owner.id, accept: true });
    offer = { power: owner.id, text: `${owner.name} offers peace, and ${tributeFor(c, owner.id)} a turn in tribute.`, why: check.ok ? null : check.reason };
  }
  const d = mine ? undefined : dealOf(c, owner.id);
  const deal: ProvinceView['deal'] = d ? { power: d.power, kind: d.kind, text: dealText(c, d), why: acceptWhy(c, d) } : null;
  let help: ProvinceView['help'] = null;
  if (mine) {
    const allies = c.allies.map((a) => {
      const check = validateCampaignCommand(c, power, { kind: 'askHelp', province: id, ally: a, help: 'supplies', escort: {} });
      return { id: a, name: c.powers[a]!.name, why: check.ok ? null : check.reason };
    });
    const first = allies[0]?.why ?? null;
    const why = allies.length === 0 ? 'You have no allies' : first !== null && allies.every((a) => a.why === first) ? first : null;
    const convoy = c.convoy && c.convoy.province === id ? `${c.powers[c.convoy.ally]!.name}'s convoy arrives next turn.` : null;
    help = { allies, why, convoy };
  }
  // only a power at war with you: an ally's or a peace partner's province offers no attack
  const attack = relation === 'war' ? attackFrom(c, power, id) : null;
  const warning = warningOn(c, power, id);
  const att = warning && c.powers[warning.attacker]!.name;
  const threat = warning && `${att} attacks from ${c.provinces[warning.from]!.name} next turn with ${strengthBand(armySize(musterArmy(c, warning)))}.`;
  const relief = warning && reliefFrom(c, power, id, att!);
  let spy: ProvinceView['spy'] = null;
  if (!mine && !free) {
    const check = validateCampaignCommand(c, power, { kind: 'spy', to: id });
    spy = { price: SPY_MISSION_PRICE, ok: check.ok, reason: check.ok ? '' : check.reason };
  }
  let look: ProvinceView['look'] = null;
  let report: ProvinceView['report'] = null;
  if (sight !== 'full') {
    const check = validateCampaignCommand(c, power, { kind: 'look', to: id });
    if (!free) look = { price: LOOK_PRICE, ok: check.ok, reason: check.ok ? '' : check.reason };
    if (q.seen) report = { round: q.seen.round, ago: c.round - q.seen.round, units: rowsOf(q.seen.garrison, owner.age), forts: q.seen.forts };
  }
  return {
    id,
    name: q.name,
    owner: free ? 'Free land' : owner.name,
    ownerId: free ? -1 : owner.id,
    mine,
    level: LEVEL[q.level],
    good,
    forts: sight === 'far' ? null : q.forts,
    garrison,
    sight,
    band: sight === 'border' ? strengthBand(armySize(q.garrison)) : null,
    report,
    look,
    recruit,
    fortify,
    growth,
    region: region && regionView(c, power, region),
    wonder: w && { name: wonderName(w.age), effect: wonderEffect(w.age), left: w.left },
    raise,
    relation,
    truce: mine ? 0 : truceLeft(c, owner.id),
    stores: q.stores,
    diplomacy,
    peace,
    trade,
    nation: c.setup.nations && !mine && !free ? nationOf(owner.nation) : null,
    pact,
    offer,
    deal,
    help,
    spy,
    attack,
    threat,
    relief,
  };
}

/** The neighbours of your province `from` an army could go to: your own to move, others' to attack (until the turn's attack is used). */
export function neighbourMarks(c: Campaign, power: number, from: number): Map<number, Mark> {
  const marks = new Map<number, Mark>();
  const q = c.provinces[from];
  if (!q || q.owner !== power) return marks;
  const attacked = c.powers[power]!.attacked;
  for (const j of [...q.land, ...q.sea]) {
    const owner = c.provinces[j]!.owner;
    if (owner === power) marks.set(j, 'move');
    else if (!attacked && !allied(c, power, owner) && !atPeace(c, power, owner)) marks.set(j, 'attack');
  }
  return marks;
}

/** What the map marks besides owners: every province of your allies, the province a convoy is bound for, and those warned of attack. */
export function mapBadges(c: Campaign, power: number): Badge[] {
  const out: Badge[] = [];
  for (const q of c.provinces) {
    if (q.owner === power) continue;
    if (allied(c, power, q.owner)) out.push({ province: q.id, kind: 'ally' });
    else if (q.seen && sightOf(c, power, q.id) !== 'full') out.push({ province: q.id, kind: 'seen' });
  }
  if (c.convoy && c.provinces[c.convoy.province]?.owner === power) out.push({ province: c.convoy.province, kind: 'convoy' });
  for (const to of new Set(c.musters.map((m) => m.to))) if (warningOn(c, power, to)) out.push({ province: to, kind: 'threat' });
  return out;
}

export function orderFor(c: Campaign, power: number, from: number, to: number, army: Army): CampaignCommand | null {
  const q = c.provinces[from];
  const t = c.provinces[to];
  if (!q || !t || (!q.land.includes(to) && !q.sea.includes(to))) return null;
  return t.owner === power ? { kind: 'move', from, to, army } : { kind: 'attack', from, to, army };
}

/** The line that describes a saved campaign: "Turn 12, Medieval Age, 8 provinces". */
export function saveLine(c: Campaign): string {
  const human = Math.max(0, c.powers.findIndex((p) => p.ai === null));
  const held = c.provinces.filter((p) => p.owner === human).length;
  return `Turn ${c.round}, ${AGE_NAMES[c.powers[human]!.age]} Age, ${held} ${held === 1 ? 'province' : 'provinces'}`;
}

/** The province on grid cell (x, y); -1 for sea or outside the world. */
export function provinceAt(c: Campaign, x: number, y: number): number {
  const { w, h, cells } = c.grid;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= w || cy >= h) return -1;
  return cells[cy * w + cx] ?? -1;
}
