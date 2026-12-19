/**
 * Every number of the World Campaign, in one place so balance runs can tune
 * them (see tests/campaign-ai.test.ts).
 */
import { UNIT_DEFS } from '../sim/config';
import type { Age, AiDifficulty } from '../sim/types';
import { CAMPAIGN_UNITS, type Army, type CampaignUnit, type RegionKind } from './types';

// ── The world ───────────────────────────────────────────────────────────────

/** The world raster, in cells. */
export const WORLD_W = 160;
export const WORLD_H = 100;
export const PROVINCES_PER_POWER = 6;
/** Easy and normal: the provinces a power starts with (the rest is free land), and the last turn of a campaign with a limit. */
export const REALM_PROVINCES = 3;
export const CAMPAIGN_TURNS = 40;
/** The score of a province, by level (as INCOME), and of each age reached. */
export const SCORE_PROVINCE: Record<1 | 2 | 3, number> = { 1: 10, 2: 15, 3: 30 };
export const SCORE_PER_AGE = 5;
/** The score of each level a province is built up above the first. */
export const SCORE_PER_BUILT = 3;
/** The player's bonus for a turn without an attack, as a share of income: the first in a row, the second, the third and on. */
export const SKIP_BONUS = [0.15, 0.3, 0.45] as const;
/** Building up a province: the price of each level above the first, and what each adds to its income (a share of its own) and defence. */
export const BUILD_PRICE = [120, 240, 360] as const;
export const MAX_BUILT = BUILD_PRICE.length;
export const BUILT_INCOME = 0.5;
export const BUILT_DEFENCE = 0.15;
/** Regions: about how many provinces make one, the score for holding all of one, and each kind's bonus (a share). */
export const PROVINCES_PER_REGION = 4;
export const SCORE_PER_REGION = 10;
export const REGION_BONUS: Record<RegionKind, number> = { market: 0.5, recruiting: 0.1, highland: 0.2, learned: 0.1 };
/** Wonders: the price of each, by its age; the turns it takes; its score (the last one's is higher); and the bonuses (shares, and the room for soldiers). */
export const WONDER_PRICE = [500, 700, 900, 1100, 1300, 1500, 1700, 1900] as const;
export const WONDER_TURNS = 3;
export const SCORE_PER_WONDER = 15;
export const SCORE_ELEVATOR = 40;
export const WONDER_BONUS = { soldiers: 0.1, room: 10, ages: 0.2, defence: 0.15, income: 0.2, works: 0.25 } as const;
/** Cards: the most in hand, and what they give (soldiers, supply wagons, a share of a turn's income, a share off an age, turns of truce). */
export const MAX_CARDS = 5;
export const CARD_BONUS = { soldiers: 4, wagons: 6, income: 0.5, age: 0.3, truce: 3 } as const;
/** The militia guarding a free province: more where there is a rare good. */
export const MILITIA: Army = { light: 3, ranged: 2 };
export const MILITIA_RARE: Army = { light: 4, ranged: 3 };
/** Most units a province holds; a capital holds more. */
export const GARRISON_CAP = 40;
export const CAPITAL_CAP = 60;
export const START_TREASURY = 100;

/** The garrison every province starts with: only kinds the start age can train. */
export function startGarrison(age: Age, capital: boolean): Army {
  const base: Army = capital ? { light: 8, ranged: 6, heavy: 6, cavalry: 4 } : { light: 4, ranged: 4, heavy: 2 };
  const out: Army = {};
  for (const k of CAMPAIGN_UNITS) {
    const n = base[k];
    if (n && UNIT_DEFS[k].minAge <= age) out[k] = n;
  }
  // in the Ancient Age the heavy and mounted shares go to the light infantry
  if (age < 1) out.light = (out.light ?? 0) + (base.heavy ?? 0) + (base.cavalry ?? 0);
  return out;
}

// ── Treasury ────────────────────────────────────────────────────────────────

/** Income per turn of a province, by level (1 ordinary, 2 rare site in an open age, 3 capital). */
export const INCOME: Record<1 | 2 | 3, number> = { 1: 20, 2: 35, 3: 60 };
/** Income grows by this share per age. */
export const INCOME_PER_AGE = 0.1;
/** Price of one unit, by kind, before age and nation (a general is not for sale: allies send them). */
export const UNIT_PRICE: Record<CampaignUnit, number> = { light: 30, ranged: 36, heavy: 42, cavalry: 54, siege: 72, general: 0 };
export const UNIT_PRICE_PER_AGE = 0.15;
/** A fort costs this times the number it makes. */
export const FORT_PRICE = 60;
export const MAX_FORTS = 3;
/** The next age costs base + per age × the current age. */
export const AGE_PRICE_BASE = 300;
export const AGE_PRICE_PER_AGE = 150;
/** AI powers' income, by difficulty. */
export const DIFFICULTY_INCOME: Record<AiDifficulty, number> = { easy: 0.8, normal: 1, hard: 1.2 };
/** Nation perks on the campaign map. */
export const TRADERS_INCOME = 1.15;
export const BUILDERS_FORT = 2 / 3;
export const BUILDERS_LEVEL = 2 / 3;
export const LEGION_UNIT = 0.9;
export const SAGES_AGE = 0.85;
export const RIDERS_CAVALRY = 0.75;
export const WARDENS_DEFENCE = 1.15;

// ── Battles ─────────────────────────────────────────────────────────────────

/** An attack this many times the defence takes the province without a battle. */
export const OVERPOWER = 3;
/** Each fort adds this share to a province's defence. */
export const FORT_BONUS = 0.25;
/** A capital's defence is multiplied by this. */
export const CAPITAL_BONUS = 1.2;
/** Legion's strength in auto-resolve. */
export const LEGION_STRENGTH = 1.1;
/** Luck swings each side's strength by up to this share, either way. */
export const LUCK = 0.2;
/** How sharply the odds favour the stronger side: A^k / (A^k + D^k). */
export const SHARPNESS = 2.5;
/** The winner of an auto-resolve loses this share × the loser's strength over its own (at most 90%). */
export const WINNER_LOSS = 0.4;
/** Siege engines in an attack that cancel one of the defender's forts. */
export const SIEGE_PER_FORT = 3;

// ── AI powers ───────────────────────────────────────────────────────────────

/** The least auto-resolve odds an AI power attacks at, by difficulty. */
export const AI_ATTACK_ODDS: Record<AiDifficulty, number> = { easy: 0.75, normal: 0.6, hard: 0.5 };
/** The player's breathing period: before this round no AI power attacks or spies on the player (0: none). */
export const GRACE_ROUNDS: Record<AiDifficulty, number> = { easy: 12, normal: 5, hard: 0 };
/** With free land, realms start small: the breathing period is at least this long. */
export const GRACE_FREE_LAND = 10;
/** The player's next age costs this share less for each age it is behind the most advanced power (0: no discount). */
export const CATCH_UP_DISCOUNT: Record<AiDifficulty, number> = { easy: 0.3, normal: 0.2, hard: 0 };
/** The most the catch-up discount takes off an age's price. */
export const CATCH_UP_CAP = 0.6;
/** At most this many AI attacks and spy missions on the player a round. */
export const HUMAN_ATTACKS_PER_ROUND: Record<AiDifficulty, number> = { easy: 1, normal: 2, hard: Infinity };
/** Share of its Treasury an AI power keeps back. */
export const AI_RESERVE = 0.3;
/** Share of the next age's price an AI power sets aside before it spends on troops and forts. */
export const AI_AGE_SAVING = 0.45;
/** How much more an AI power wants a capital than another province. */
export const AI_CAPITAL_WANT = 1.5;
/** How much an AI power wants a free province (another power's ordinary one is about 1.2). */
export const AI_FREE_WANT = 1.4;
/** How much more an AI power wants a province the more of its region it holds (this share at all of it); never the player's. */
export const AI_REGION_WANT = 0.2;
/** How much more an AI power wants a province one step from the enemy's capital than one far from it (falls off with each step). */
export const AI_PUSH = 0.5;
/** How much more an AI power wants a province of the power its pact is against. */
export const AI_PACT_WANT = 1.25;
/** Share of the movable units an attack leaves behind (more from a capital). */
export const AI_KEEP = 0.1;
export const AI_KEEP_CAPITAL = 0.3;
/** An AI power that could pay to replace the army it sends attacks at odds this much lower. */
export const AI_RICH_DARING = 0.2;
/** A stalled war: an AI power hoarding more than HOARD_FROM turns of income grows bolder, up to HOARD_DARING at HOARD_FULL turns. */
export const HOARD_FROM = 10;
export const HOARD_FULL = 50;
export const HOARD_DARING = 0.25;
/** The most of what it has to spend that an AI power puts into building up a province in one turn. */
export const AI_BUILD_SHARE = 0.5;
/** Most units an AI power recruits of one kind in one province in one turn. */
export const AI_BATCH = 4;

// ── Alliances and help ──────────────────────────────────────────────────────

/** Most allies the player may have at once. */
export const MAX_ALLIES = 2;
/** A power that refused an alliance is not asked again for this many turns. */
export const REFUSAL_TURNS = 3;
/** After the player breaks an alliance, no power accepts one for this many turns. */
export const DISTRUST_TURNS = 10;
/** Share of its income a power at peace pays in tribute each turn. */
export const TRIBUTE_SHARE = 0.2;
/** A power pays tribute (and offers peace with it) only to a player this many times as strong. */
export const TRIBUTE_RATIO = 2;
/** An AI power this many times as strong as the player breaks a peace with it. */
export const BREAK_RATIO = 2;
/** An AI power this many times as strong as the player makes no peace with it. */
export const ACCEPT_RATIO = 1.5;
/** An AI power keeps a peace at least this many rounds before it breaks it. */
export const MIN_PEACE_TURNS = 5;
/** A refused peace term (or a declined offer of peace) is not asked again for this many turns. */
export const PEACE_REFUSAL_TURNS = 3;
/** A rival offers the player a trade route or an alliance at most once in this many turns. */
export const OFFER_TURNS = 4;
/** A rival's demand before it breaks a peace: this many turns of the tribute the player would pay it. */
export const RANSOM_TURNS = 5;
/** Trade routes: the most the player may have, what one pays each side a turn, what each rare good only the other has adds, and the share both grow by per age. */
export const MAX_ROUTES = 1;
export const TRADE_BASE = 10;
export const TRADE_GOOD = 10;
export const TRADE_PER_AGE = 0.3;
/** On normal, a rival will not trade with a player whose score is this many times its own. */
export const TRADE_LEAD = 1.5;
/** Two rivals make a pact against a neighbour of both this many times as strong as either (the player has to be stronger still), and keep it at least PACT_TURNS rounds. */
export const PACT_RATIO = 1.5;
export const PACT_RATIO_PLAYER = 2.5;
export const PACT_TURNS = 5;
/** An ally helps at most once in this many turns. */
export const HELP_TURNS = 3;
/** Supply wagons in a supply convoy. */
export const CONVOY_WAGONS = 6;
/** Most soldiers with the general in a troop convoy. */
export const CONVOY_TROOPS = 6;
/** An ally keeps at least this share of a garrison's cap when it sends troops. */
export const ALLY_KEEP = 0.25;
/** Share of its garrison, by kind and rounded up, an enemy ambushes a convoy with. */
export const AMBUSH_SHARE = 0.4;
/** Share of its soldiers, rounded up, a relief column must bring into the city to win. */
export const RELIEF_SHARE = 0.5;
/** Treasury an ally pays the player for each soldier of a relief column that reached its city. */
export const RELIEF_REWARD = 15;
/** Share of the wagons that must arrive to win a supply rescue. */
export const RESCUE_SHARE = 0.6;
/** Most supply wagons a province stores. */
export const MAX_STORES = 12;
/** Each stored wagon adds this share to the next attack's strength. */
export const STORES_BONUS = 0.03;
/** An army with a general is this much stronger (a second adds nothing). */
export const GENERAL_BONUS = 1.1;

/** Spy missions: what sending a spy costs. */
export const SPY_MISSION_PRICE = 120;
/** Spy missions: the turns after the one it caught a spy in that a province stays on alert (no spy may be sent into it). */
export const ALERT_TURNS = 3;
/** Spy missions: the auto-resolve odds, less for each soldier and fort, within min..max. */
export const SPY_ODDS = { base: 0.75, perUnit: 0.025, perFort: 0.1, min: 0.1, max: 0.75 };
/** Spy missions, auto-resolved: a win turns this share of each kind of the garrison (rounded up). */
export const SPY_KEEP_WON = 0.4;
/** Spy missions, auto-resolved: a loss leaves this share of each kind of the garrison (rounded down). */
export const SPY_KEEP_LOST = 0.8;
/** AI powers' spy missions: the least spy odds an AI power sends spies at, by difficulty. */
export const AI_SPY_ODDS: Record<AiDifficulty, number> = { easy: 0.6, normal: 0.5, hard: 0.4 };
/** AI powers' spy missions: an AI power sends spies at most once in this many turns. */
export const AI_SPY_TURNS = 4;

// ── Hidden strength ─────────────────────────────────────────────────────────

/** What spying on a neighbouring province costs. */
export const LOOK_PRICE = 40;
/** The edges of the troop bands a neighbouring enemy province shows: 0, 1 to 5, 6 to 10, ... 46 to 60. */
export const STRENGTH_BANDS: readonly number[] = [0, 5, 10, 20, 30, 45, 60];
