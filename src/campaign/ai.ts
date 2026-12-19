/**
 * An AI power's turn, by simple readable rules (difficulty changes the
 * amounts, not the rules): save for the next age and research it,
 * fortify the capital and the most threatened border, raise a wonder when
 * rich, recruit where the
 * danger is, march idle troops to the borders, then attack where the odds
 * are best, if they are good enough.
 *
 * Every action goes through `applyCampaignCommand`, so the AI plays by the
 * player's rules; a refused command is counted (tests expect none).
 */
import { CAPTURE_MIN_UNITS, UNIT_DEFS } from '../sim/config';
import type { Age, AiDifficulty } from '../sim/types';
import { armySize, capOf } from './army';
import { armyStrength, defenceStrength, odds, unitStrength } from './battle';
import { truceLeft } from './cards';
import {
  AI_AGE_SAVING,
  AI_ATTACK_ODDS,
  AI_BATCH,
  AI_BUILD_SHARE,
  AI_CAPITAL_WANT,
  AI_FREE_WANT,
  AI_PACT_WANT,
  AI_PUSH,
  AI_REGION_WANT,
  AI_KEEP,
  AI_KEEP_CAPITAL,
  AI_RESERVE,
  AI_RICH_DARING,
  AI_SPY_ODDS,
  BREAK_RATIO,
  HOARD_DARING,
  HOARD_FROM,
  HOARD_FULL,
  MAX_BUILT,
  MAX_FORTS,
  MIN_PEACE_TURNS,
  SPY_MISSION_PRICE,
  TRIBUTE_RATIO,
  WONDER_PRICE,
} from './config';
import { allied, atPeace, humanPower, isFree, neighbourPowers, powerStrength, treatyWith } from './diplomacy';
import { callOff, callOffReason, dropMuster, dueMuster, musterArmy, warns } from './muster';
import { inPact, pactOf } from './pacts';
import { ageCost, applyCampaignCommand, buildCost, fortCost, income, incomeFrom, mayRaidPlayer, unitCost, validateCampaignCommand, type CampaignCommand } from './rules';
import { regionOf } from './regions';
import { CAMPAIGN_UNITS, RECRUITABLE, type Army, type Campaign, type CampaignUnit, type Province } from './types';
import { wonderAt } from './wonders';

let refusals = 0;

/** Commands AI powers issued that were refused, since the module loaded. */
export function aiRefusals(): number {
  return refusals;
}

function issue(c: Campaign, power: number, cmd: CampaignCommand): boolean {
  const r = applyCampaignCommand(c, power, cmd);
  if (!r.ok) refusals++;
  return r.ok;
}

const links = (p: Province) => [...p.land, ...p.sea];

/** Units that may leave the province this turn. */
function movable(p: Province): Army {
  const out: Army = {};
  for (const k of CAMPAIGN_UNITS) {
    const n = (p.garrison[k] ?? 0) - (p.fresh[k] ?? 0);
    if (n > 0) out[k] = n;
  }
  return out;
}

/** Whether a province next door is a friend's: its own owner's, an ally's or a pact partner's. */
const friendly = (c: Campaign, p: Province, j: number) => {
  const owner = c.provinces[j]!.owner;
  return owner === p.owner || allied(c, p.owner, owner) || inPact(c, p.owner, owner);
};

/** The strongest enemy force next door over this province's defence (0 inland). */
function threat(c: Campaign, p: Province): number {
  let worst = 0;
  for (const j of links(p)) {
    const q = c.provinces[j]!;
    // a militia never attacks
    if (friendly(c, p, j) || isFree(c, q.owner)) continue;
    worst = Math.max(worst, armyStrength(c, q.owner, q.garrison));
  }
  return worst / Math.max(1, defenceStrength(c, p.id));
}

/** Whether the province has an enemy, or free land to take, next door (an ally's province is neither). */
export const isBorder = (c: Campaign, p: Province) => links(p).some((j) => !friendly(c, p, j));

/** A power's turn by the AI's rules, at `level`: its own difficulty (tests play the player's turn at one, too). */
export function aiTurn(c: Campaign, power: number, level: AiDifficulty | null = c.powers[power]!.ai): void {
  const me = c.powers[power]!;
  const mine = () => c.provinces.filter((p) => p.owner === power);

  // 0. peace with the player: break one once much stronger, offer one (paying tribute) when losing badly
  const peaceMove = peaceMoves(c, power);
  // and, on easy and normal, an offer of a trade route or an alliance
  if (!peaceMove) dealMoves(c, power);

  // 1. the next age once the Treasury covers it; until then part of its price is set aside
  const age = ageCost(c, power);
  if (age !== null && age <= me.treasury) issue(c, power, { kind: 'research' });
  const saving = (ageCost(c, power) ?? 0) * AI_AGE_SAVING;

  let budget = Math.max(0, me.treasury - saving) * (1 - AI_RESERVE);
  const spend = (cost: number) => {
    budget -= cost;
  };
  // spies, if the player has a province worth them next door: their price is set aside before anything is spent
  // a power that has just offered the player peace makes no move against it this turn
  const offering = c.peaceOffers.includes(power);
  // (the player's turn played by these rules, in tests, never spies on itself)
  const spyAt = level && !offering && power !== humanPower(c) ? spyTarget(c, power, AI_SPY_ODDS[level]) : -1;
  if (spyAt >= 0) spend(SPY_MISSION_PRICE);

  // 2. forts: the capital to two, then the most threatened border to one
  const capital = c.provinces[me.capital]!;
  while (capital.forts < 2 && capital.owner === power && fortCost(c, power, capital.id) <= budget) {
    spend(fortCost(c, power, capital.id));
    if (!issue(c, power, { kind: 'fortify', province: capital.id })) break;
  }
  const borders = mine()
    .filter((p) => isBorder(c, p))
    .sort((a, b) => threat(c, b) - threat(c, a) || a.id - b.id);
  const worst = borders[0];
  if (worst && worst.forts < 1 && worst.forts < MAX_FORTS && fortCost(c, power, worst.id) <= budget) {
    spend(fortCost(c, power, worst.id));
    issue(c, power, { kind: 'fortify', province: worst.id });
  }

  // the cheapest wonder nobody has claimed, in the province least in danger
  if (c.setup.wonders) {
    const age = WONDER_PRICE.findIndex((_, k) => k <= me.age && !c.wonders.some((w) => w.age === k)) as Age;
    const at = mine()
      .filter((q) => q.level !== 3 && !wonderAt(c, q.id))
      .sort((a, b) => threat(c, a) - threat(c, b) || a.id - b.id)[0];
    const cmd: CampaignCommand | null = age >= 0 && at ? { kind: 'wonder', province: at.id, age } : null;
    if (cmd && WONDER_PRICE[age]! <= budget && validateCampaignCommand(c, power, cmd).ok) {
      spend(WONDER_PRICE[age]!);
      issue(c, power, cmd);
    }
  }

  // the cheapest level to build, where it pays most: one province a turn, out of a share of the budget
  if (c.setup.growth) {
    const pays = (q: Province) => incomeFrom(c, power, [{ ...q, built: 0 }]);
    const next = mine()
      .filter((q) => q.built < MAX_BUILT)
      .sort((a, b) => a.built - b.built || pays(b) - pays(a) || a.id - b.id)[0];
    if (next && buildCost(c, next.id)! <= budget * AI_BUILD_SHARE) {
      spend(buildCost(c, next.id)!);
      issue(c, power, { kind: 'build', province: next.id });
    }
  }

  // 3. recruits: the capital, then the most threatened borders; the strongest kind, then the cheap ones
  const kinds = RECRUITABLE.filter((k) => UNIT_DEFS[k].minAge <= me.age);
  const best = [...kinds].sort((a, b) => unitStrength(b, me.age) - unitStrength(a, me.age))[0] as CampaignUnit;
  const mix = [...new Set<CampaignUnit>([best, 'siege', 'ranged', 'light'])].filter((k) => kinds.includes(k));
  const targets = [...new Set<Province>([capital, ...borders.slice(0, 2)])].filter((p) => p.owner === power);
  for (const p of targets)
    for (const k of mix) {
      const cost = unitCost(c, power, k);
      const n = Math.min(AI_BATCH, capOf(c, p) - armySize(p.garrison), Math.floor(budget / cost));
      if (n < 1) continue;
      spend(cost * n);
      issue(c, power, { kind: 'recruit', province: p.id, unit: k, count: n });
    }

  // 4. idle troops inland march one step towards the nearest border
  const step = towardsBorder(c, power);
  for (const p of mine()) {
    if (isBorder(c, p)) continue;
    const next = step.get(p.id);
    if (next === undefined) continue;
    const to = c.provinces[next]!;
    // an inland capital keeps half its room filled and sends the rest on
    const spare = p.id === me.capital ? armySize(p.garrison) - Math.floor(capOf(c, p) / 2) : Infinity;
    if (spare <= 0) continue;
    const army = trimTo(trimTo(movable(p), spare), capOf(c, to) - armySize(to.garrison));
    if (armySize(army) > 0) issue(c, power, { kind: 'move', from: p.id, to: to.id, army });
  }

  // 5. the attack announced last turn, if it can go ahead; else one attack, where the odds are best, if they are good enough
  const due = level ? dueMuster(c, power) : undefined;
  let marched = false;
  if (due) {
    const why = callOffReason(c, due);
    if (why) callOff(c, due, why);
    else {
      dropMuster(c, due);
      marched = issue(c, power, { kind: 'attack', from: due.from, to: due.to, army: musterArmy(c, due), announced: true });
      if (!marched) callOff(c, due, 'it could not attack');
    }
  }
  // after an announced attack, only the next announcement: the turn's attack is spent
  if (level) {
    const hoard = me.treasury / Math.max(1, income(c, power));
    const stalled = HOARD_DARING * Math.min(1, Math.max(0, (hoard - HOARD_FROM) / (HOARD_FULL - HOARD_FROM)));
    const foe = pactOf(c, power)?.against;
    let pick: { from: number; to: number; army: Army; score: number } | null = null;
    for (const p of mine()) {
      const free = movable(p);
      const keep = p.id === me.capital ? AI_KEEP_CAPITAL : AI_KEEP;
      const army: Army = {};
      for (const k of CAMPAIGN_UNITS) {
        const n = (free[k] ?? 0) - Math.ceil((free[k] ?? 0) * keep);
        if (n > 0) army[k] = n;
      }
      if (armySize(army) === 0) continue;
      for (const j of links(p)) {
        const q = c.provinces[j]!;
        if (q.owner === power || allied(c, power, q.owner) || atPeace(c, power, q.owner) || inPact(c, power, q.owner)) continue;
        if (marched && !warns(c, power, q.id)) continue;
        if ((offering || !mayRaidPlayer(c) || truceLeft(c, power) > 0) && q.owner === humanPower(c)) continue;
        const o = odds(c, { from: p.id, to: q.id, attacker: power, defender: q.owner, army, kind: 'conquest' });
        const rich = CAMPAIGN_UNITS.reduce((s, k) => s + (army[k] ?? 0) * unitCost(c, power, k), 0) <= me.treasury;
        if (o < AI_ATTACK_ODDS[level] - (rich ? AI_RICH_DARING : 0) - stalled) continue;
        if (isFree(c, q.owner)) {
          const score = o * AI_FREE_WANT * regionPull(c, power, q.id);
          if (!pick || score > pick.score) pick = { from: p.id, to: q.id, army, score };
          continue;
        }
        const held = c.provinces.filter((r) => r.owner === q.owner).length;
        const weak = 0.5 + mine().length / (mine().length + held); // the weaker the target power, the more it is wanted
        const score = o * (q.level === 3 ? AI_CAPITAL_WANT : 1) * (1 + AI_PUSH / (1 + hopsTo(c, q.id, c.powers[q.owner]!.capital))) * weak * regionPull(c, power, q.id) * (q.owner === foe ? AI_PACT_WANT : 1);
        if (!pick || score > pick.score) pick = { from: p.id, to: q.id, army, score };
      }
    }
    if (pick) issue(c, power, { kind: warns(c, power, pick.to) ? 'muster' : 'attack', from: pick.from, to: pick.to, army: pick.army });
    // no attack worth making: spies into the player's most weakly held province beside it, if the odds are good enough
    else if (spyAt >= 0 && !marched) issue(c, power, { kind: 'spy', to: spyAt });
  }

  // 6. done, unless the attack waits for the player
  if (!c.pending && c.outcome === 'playing' && c.turn === power) issue(c, power, { kind: 'endTurn' });
}

/** How much more a power wants a province for its region: the more of the region it already holds (1 without regions, and for the player's provinces, so rivals do not gang up on the player for them). */
export function regionPull(c: Campaign, power: number, province: number): number {
  const r = c.provinces[province]!.owner === humanPower(c) ? null : regionOf(c, province);
  return r ? 1 + (AI_REGION_WANT * r.provinces.filter((p) => c.provinces[p]!.owner === power).length) / r.provinces.length : 1;
}

/** An AI power's offer to the player of an alliance or, failing that, a trade route (deals only), issued only when the rules allow it. */
function dealMoves(c: Campaign, power: number): void {
  if (!c.setup.deals || c.powers[power]!.ai === null) return;
  for (const deal of ['alliance', 'trade'] as const) if (validateCampaignCommand(c, power, { kind: 'offerDeal', deal }).ok) return void issue(c, power, { kind: 'offerDeal', deal });
}

/** An AI power's peace moves towards the player, issued only when the rules allow them; whether it made one. */
function peaceMoves(c: Campaign, power: number): boolean {
  const human = humanPower(c);
  if (human < 0 || c.powers[power]!.ai === null || !neighbourPowers(c, power).includes(human)) return false;
  const own = powerStrength(c, power);
  const theirs = powerStrength(c, human);
  const t = treatyWith(c, power);
  let cmd: CampaignCommand | null = null;
  if (t) {
    const wants = t.breaker < 0 && c.round - t.since >= MIN_PEACE_TURNS && own >= BREAK_RATIO * theirs;
    const me = c.powers[power]!;
    if (!c.setup.deals) {
      if (wants) cmd = { kind: 'breakPeace', power: human };
    } else if (!wants) me.refusedDemand = false;
    else {
      // on easy and normal: a demand first, and the break only once the player refused it (none while a payment holds)
      if (c.round >= me.quietUntil) {
        const next: CampaignCommand = me.refusedDemand ? { kind: 'breakPeace', power: human } : { kind: 'offerDeal', deal: 'demand' };
        if (validateCampaignCommand(c, power, next).ok && issue(c, power, next) && next.kind === 'breakPeace') me.refusedDemand = false;
      }
      // a rival that means to break the peace offers nothing else
      return true;
    }
  } else if (theirs > 0 && own * TRIBUTE_RATIO <= theirs) cmd = { kind: 'offerPeace' };
  if (cmd && validateCampaignCommand(c, power, cmd).ok) return issue(c, power, cmd);
  return false;
}

/** The player's province beside `power`, with soldiers enough to take it with, with the best spy odds of at least `least` (then the lowest id), that it may send spies into now; -1 for none. */
function spyTarget(c: Campaign, power: number, least: number): number {
  const human = humanPower(c);
  if (human < 0 || !mayRaidPlayer(c)) return -1;
  let best = -1;
  let bestOdds = -1;
  // provinces in id order, so the first of equal odds stays
  for (const q of c.provinces) {
    if (q.owner !== human || !links(q).some((j) => c.provinces[j]!.owner === power)) continue;
    // the spies win only by turning soldiers enough to take the city
    if (armySize(q.garrison) - (q.garrison.general ?? 0) < CAPTURE_MIN_UNITS) continue;
    if (!validateCampaignCommand(c, power, { kind: 'spy', to: q.id }).ok) continue;
    const o = odds(c, { from: -1, to: q.id, attacker: power, defender: human, army: {}, kind: 'spy' });
    if (o >= least && o > bestOdds) {
      best = q.id;
      bestOdds = o;
    }
  }
  return best;
}

/** For each of the power's provinces, its next step on a shortest path to a border province (own land only). */
function towardsBorder(c: Campaign, power: number): Map<number, number> {
  const next = new Map<number, number>();
  const queue: number[] = [];
  for (const p of c.provinces)
    if (p.owner === power && isBorder(c, p)) {
      next.set(p.id, p.id);
      queue.push(p.id);
    }
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i] as number;
    for (const j of links(c.provinces[at]!)) {
      const q = c.provinces[j]!;
      if (q.owner !== power || next.has(j)) continue;
      next.set(j, at);
      queue.push(j);
    }
  }
  for (const [k, v] of [...next]) if (k === v) next.delete(k);
  return next;
}

function trimTo(a: Army, room: number): Army {
  const out: Army = {};
  let left = Math.max(0, room);
  for (const k of CAMPAIGN_UNITS) {
    const n = Math.min(a[k] ?? 0, left);
    if (n > 0) out[k] = n;
    left -= n;
  }
  return out;
}

/** Steps from province `from` to `to` over land and sea (Infinity if cut off). */
function hopsTo(c: Campaign, from: number, to: number): number {
  if (from === to) return 0;
  const seen = new Set([from]);
  let ring = [from];
  for (let d = 1; ring.length; d++) {
    const next: number[] = [];
    for (const i of ring)
      for (const j of links(c.provinces[i]!)) {
        if (seen.has(j)) continue;
        if (j === to) return d;
        seen.add(j);
        next.push(j);
      }
    ring = next;
  }
  return Infinity;
}
