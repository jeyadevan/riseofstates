/**
 * The World Campaign as plain data: a generated world of provinces shared
 * among powers, played in turns. Everything here is serialisable as is, and
 * every random draw comes from `Campaign.rng`, so a campaign replays exactly.
 */
import type { Rng } from '../sim/rng';
import type { Age, AiDifficulty, NationKind, RareGood } from '../sim/types';

/** The land military kinds that make up campaign armies. */
export type CampaignUnit = 'light' | 'heavy' | 'ranged' | 'cavalry' | 'siege';
export const CAMPAIGN_UNITS: readonly CampaignUnit[] = ['light', 'heavy', 'ranged', 'cavalry', 'siege'];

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
  garrison: Army;
  /** Part of the garrison recruited or moved in this turn: it cannot move or attack until its owner's next turn. */
  fresh: Army;
  /** Neighbours over land, ascending. */
  land: number[];
  /** Neighbours over a sea lane, ascending. */
  sea: number[];
  coastal: boolean;
  /** Seed of the battlefield fought over this province. */
  seed: number;
  /** Centre, in raster cells. */
  cx: number;
  cy: number;
}

export interface Power {
  id: number;
  name: string;
  nation: NationKind;
  /** null for the human player. */
  ai: AiDifficulty | null;
  capital: number;
  age: Age;
  treasury: number;
  alive: boolean;
  /** This turn's attack has been launched. */
  attacked: boolean;
}

export interface CampaignSetup {
  seed: number;
  nation: NationKind;
  rivals: 4 | 5 | 6;
  difficulty: AiDifficulty;
  startAge: 0 | 2 | 5;
  /** Tests: the player's power is played by the AI too. */
  allAi?: boolean;
}

/** An attack waiting to be fought or auto-resolved. */
export interface PendingBattle {
  from: number;
  to: number;
  attacker: number;
  defender: number;
  army: Army;
  /** Conquest when the player attacks (or two AI powers fight); defence when the player is attacked. */
  kind: 'conquest' | 'defence';
}

export interface BattleResult {
  winner: 'attacker' | 'defender';
  attackerSurvivors: Army;
  defenderSurvivors: Army;
  fortsLeft: number;
  retreat?: 'attacker' | 'defender';
}

export interface CampaignEvent {
  round: number;
  power: number;
  kind: 'attack' | 'surrender' | 'captured' | 'held' | 'eliminated' | 'age';
  province: number;
  text: string;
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
}
