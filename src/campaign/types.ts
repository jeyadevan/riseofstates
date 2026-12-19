/**
 * The World Campaign as plain data: a generated world of provinces shared
 * among powers, played in turns. Everything here is serialisable as is, and
 * every random draw comes from `Campaign.rng`, so a campaign replays exactly.
 */
import type { Rng } from '../sim/rng';
import type { Age, AiDifficulty, NationKind, RareGood } from '../sim/types';

/**
 * The kinds that make up campaign armies: the land military kinds, and the
 * general, who comes only from an ally and cannot be recruited.
 */
export type CampaignUnit = 'light' | 'heavy' | 'ranged' | 'cavalry' | 'siege' | 'general';
export const CAMPAIGN_UNITS: readonly CampaignUnit[] = ['light', 'heavy', 'ranged', 'cavalry', 'siege', 'general'];
/** The kinds a power may recruit. */
export const RECRUITABLE: readonly CampaignUnit[] = ['light', 'heavy', 'ranged', 'cavalry', 'siege'];

/** A count of each unit kind (absent = none). */
export type Army = Partial<Record<CampaignUnit, number>>;

export interface Province {
  id: number;
  name: string;
  owner: number;
  /** 1 an ordinary province, 2 one with a rare site, 3 a capital. */
  level: 1 | 2 | 3;
  good: RareGood | null;
  forts: number;
  /** How many times it has been built up, 0 to MAX_BUILT (the level the player reads is one more), and the round it last was. */
  built: number;
  builtRound: number;
  garrison: Army;
  /** Part of the garrison recruited or moved in this turn: it cannot move or attack until its owner's next turn. */
  fresh: Army;
  /** Neighbours over land, ascending. */
  land: number[];
  /** Neighbours over a sea lane, ascending. */
  sea: number[];
  coastal: boolean;
  /** Supply wagons an ally brought, spent by the next attack from here (0 to MAX_STORES). */
  stores: number;
  /** Seed of the battlefield fought over this province. */
  seed: number;
  /** Centre, in raster cells. */
  cx: number;
  cy: number;
  /** A spy was caught here: no spy may be sent into it while the round is under this (0 for none). */
  alertUntil: number;
  /** The player's newest report of what is in it (null for none); cleared when it changes hands. */
  seen: Report | null;
}

/** What a region gives the power that holds all of it: its provinces earn more, cheaper soldiers, its provinces defend better, or a cheaper next age. */
export type RegionKind = 'market' | 'recruiting' | 'highland' | 'learned';

/** A named group of neighbouring provinces (see regions.ts). */
export interface Region {
  name: string;
  kind: RegionKind;
  /** Ascending. */
  provinces: number[];
  /** The holder the player was last told of in a turn report (-1 for none). */
  told: number;
}

/** A wonder someone has claimed (see wonders.ts): it belongs to whoever holds its province. */
export interface Wonder {
  /** Which one: the age that may build it. */
  age: Age;
  province: number;
  /** Turns of work left; 0 once it stands. */
  left: number;
}

/** The cards (see cards.ts). */
export type CardKind = 'march' | 'arms' | 'sappers' | 'supply' | 'builders' | 'coffers' | 'scholars' | 'truce';

/** Two cards to choose one from, and what earned them. */
export interface CardOffer {
  why: string;
  pick: [CardKind, CardKind];
}

/** The player's cards. The rounds are -1 for never. */
export interface Cards {
  hand: CardKind[];
  /** Choices waiting, the oldest first. */
  offers: CardOffer[];
  /** The provinces, and the regions by index, that have paid their card (or were the player's from the start). */
  paid: number[];
  paidRegions: number[];
  /** The round a card was last played, a Forced March was, and a Gathering of Scholars that has not been used yet was. */
  played: number;
  marched: number;
  scholars: number;
  /** Rivals that make no move against the player while the round is under `until`. */
  truces: { power: number; until: number }[];
}

/** What the player last saw in another power's province, and the round it was seen. */
export interface Report {
  round: number;
  garrison: Army;
  forts: number;
}

export interface Power {
  id: number;
  name: string;
  nation: NationKind;
  /** The local militia that holds the free land: always last in `powers`, never alive, no capital (-1); it takes no turn. */
  free?: true;
  /** null for the human player. */
  ai: AiDifficulty | null;
  capital: number;
  age: Age;
  treasury: number;
  alive: boolean;
  /** This turn's attack has been launched. */
  attacked: boolean;
  /** The round from which the player may propose an alliance to it again (after it refused). */
  refusedUntil: number;
  /** The round from which, as the player's ally, it may send help again. */
  helpFrom: number;
  /** An AI power: the round from which it may send spies into the player's provinces again. */
  spyFrom: number;
  /** Per peace term (`PEACE_TERMS` order), the round from which the player may propose it to this power again. */
  peaceFrom: [number, number, number];
  /** An AI power: the round from which it may offer the player peace again. */
  offerFrom: number;
  /** An AI power: the round from which it may offer the player a trade route or an alliance again. */
  dealFrom: number;
  /** An AI power: it makes no demand of the player and does not break their peace while round < this (after the player paid). */
  quietUntil: number;
  /** An AI power: the player refused (or let lapse) its demand, so it breaks the peace in its next turn. */
  refusedDemand: boolean;
}

/** The terms of a peace the player proposes, hardest on the other power first: it pays tribute, no tribute, the player pays. */
export type PeaceTerm = 'demand' | 'peace' | 'offer';
export const PEACE_TERMS: readonly PeaceTerm[] = ['demand', 'peace', 'offer'];

/** A peace between the player and an AI power. */
export interface Treaty {
  power: number;
  /** The power paying tribute each turn: the AI power, the player, or -1 for none. */
  payer: number;
  /** The round it was made. */
  since: number;
  /** -1, or the power that broke it: the peace ends at the start of that power's next turn. */
  breaker: number;
}

/** Two rivals that do not attack each other, and go for a stronger third first (see pacts.ts). */
export interface Pact {
  /** Ascending. */
  members: [number, number];
  against: number;
  /** The round it was made. */
  since: number;
}

export interface CampaignSetup {
  seed: number;
  nation: NationKind;
  rivals: 4 | 5 | 6;
  difficulty: AiDifficulty;
  startAge: 0 | 2 | 5;
  /** Provinces each power starts with; the rest is free land (absent: the powers share out the whole world). */
  realm?: number;
  /** Provinces can be built up, and the player is paid for turns without an attack (absent: neither). */
  growth?: true;
  /** Provinces are grouped into regions with a bonus for holding all of one (absent: no regions). */
  regions?: true;
  /** Wonders can be raised in the provinces (absent: no wonders). */
  wonders?: true;
  /** The player earns cards (absent: no cards). */
  cards?: true;
  /** The player may trade with rivals it is at peace or allied with (absent: no trade). */
  trade?: true;
  /** Rivals make pacts against a stronger neighbour (absent: they never do). */
  pacts?: true;
  /** Rivals are drawn from all six nations (absent: from the first three). */
  nations?: true;
  /** A rival's attack on the player, or on an ally beside the player, is announced a turn ahead (absent: attacks come at once). */
  warnings?: true;
  /** Rivals offer the player trade routes and alliances, and demand a payment before breaking a peace (absent: they never do). */
  deals?: true;
  /** The last turn: when it ends the highest score wins (absent: no limit). */
  turns?: number;
  /** Tests: the player's power is played by the AI too. */
  allAi?: boolean;
}

/** What an ally sends: supply wagons, or a general with soldiers. */
export type Help = 'supplies' | 'troops';

/** An ally's convoy on the road to one of the player's provinces. */
export interface Convoy {
  ally: number;
  /** The ally's province the soldiers came from; -1 for supplies. */
  source: number;
  province: number;
  help: Help;
  wagons: number;
  /** The general and the ally's soldiers (troops only). */
  troops: Army;
  /** The player's units guarding it: they stay in the province's garrison, but may not move or attack. */
  escort: Army;
  /** The round it reaches the province, at the start of the player's turn. */
  arrives: number;
}

/** A rival's attack, announced: it attacks `to` from `from` with `army` on its next turn. */
export interface Muster {
  attacker: number;
  from: number;
  to: number;
  /** The owner of `to` when the muster began. */
  defender: number;
  army: Army;
  round: number;
}

/** The convoy an ambush falls on. */
/**
 * A rescue's convoy: an ally's wagons or troops the player escorts, or (help
 * `'relief'`) the player's own soldiers marching from `source` to hold a
 * province, its own or `ally`'s, warned of an attack.
 */
export interface RescueCargo {
  ally: number;
  help: Help | 'relief';
  wagons: number;
  troops: Army;
  escort: Army;
  /** Relief only: the player's province the column set out from. */
  source?: number;
}

/** An attack waiting to be fought or auto-resolved. */
export interface PendingBattle {
  from: number;
  to: number;
  attacker: number;
  defender: number;
  army: Army;
  /**
   * Conquest when the player attacks (or two AI powers fight); defence when
   * the player is attacked; rescue when an enemy ambushes an ally's convoy to
   * the player (the ambusher is the attacker); spy when the player sends a spy
   * to overthrow a province (the army is empty).
   */
  kind: 'conquest' | 'defence' | 'rescue' | 'spy';
  /** Rescues only: the convoy. */
  rescue?: RescueCargo;
  /** Supply wagons the attack carries from its province's stores (only when some). */
  stores?: number;
}

export interface BattleResult {
  winner: 'attacker' | 'defender';
  attackerSurvivors: Army;
  defenderSurvivors: Army;
  fortsLeft: number;
  retreat?: 'attacker' | 'defender';
  /** Rescues only: what reached the province. */
  arrived?: { wagons: number; troops: Army };
}

export interface CampaignEvent {
  round: number;
  power: number;
  kind: 'attack' | 'surrender' | 'captured' | 'held' | 'eliminated' | 'age' | 'alliance' | 'finalWar' | 'convoy' | 'overthrow' | 'caught' | 'peace' | 'peaceOffer' | 'bonus' | 'region' | 'wonder' | 'card' | 'trade' | 'pact' | 'muster' | 'deal';
  province: number;
  text: string;
  /** A 'deal' event: what the rival offered or demanded. */
  deal?: DealKind;
}

/** What a rival offers the player: a trade route, an alliance, or a payment to keep the peace. */
export type DealKind = 'trade' | 'alliance' | 'demand';

/** A rival's standing offer to the player; it lapses at the end of the player's next turn. */
export interface Deal {
  power: number;
  kind: DealKind;
  /** What a demand asks; 0 for the others. */
  price: number;
}

export interface Campaign {
  version: 1;
  setup: CampaignSetup;
  rng: Rng;
  round: number;
  /** Id of the power taking its turn. */
  turn: number;
  powers: Power[];
  provinces: Province[];
  /** Province id per raster cell, row by row; -1 for sea. */
  grid: { w: number; h: number; cells: number[] };
  pending: PendingBattle | null;
  outcome: 'playing' | 'won' | 'lost';
  /** The last power standing, -1 until decided. */
  winner: number;
  /** What happened since the player's last turn began (the turn report). */
  log: CampaignEvent[];
  /** The player's allies, ascending. Only the player has allies. */
  allies: number[];
  /** No power accepts an alliance from the player while round < this (after the player broke one). */
  distrustUntil: number;
  /** The round of the player's last alliance proposal; -1 for none. */
  proposedRound: number;
  /** An ally's convoy on the road; at most one. */
  convoy: Convoy | null;
  /** The player's treaties of peace, one per power at most. */
  treaties: Treaty[];
  /** AI powers whose offer of peace to the player stands, ascending. */
  peaceOffers: number[];
  /** AI attacks and spy missions on the player in `round` (the cap on easy and normal). */
  raidsOnPlayer: { round: number; count: number };
  /** The player's turns in a row ended without an attack. */
  skips: number;
  /** The world's regions; empty without them. */
  regions: Region[];
  /** The wonders claimed so far, in the order they were begun. */
  wonders: Wonder[];
  /** The player's cards; null without them. */
  cards: Cards | null;
  /** The rivals the player has a trade route with, in the order they were opened. */
  routes: number[];
  /** The pacts between rivals. */
  pacts: Pact[];
  /** Rivals' attacks announced for their next turn. */
  musters: Muster[];
  /** The round of the player's last relief; -1 for none. */
  rescuedRound: number;
  /** Rivals' standing offers and demands to the player, one per rival at most. */
  deals: Deal[];
  /** The round a rival last offered the player a trade route or an alliance; -1 for none. */
  dealRound: number;
}
