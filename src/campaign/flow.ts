/**
 * The campaign between the player's decisions: which screen comes next (a
 * `Stage`), and what a settled battle did (a `BattleReport`). DOM-free, so
 * the screens only draw what this decides.
 */
import type { World } from '../sim/world';
import type { Age } from '../sim/types';
import { applyBattleResult, autoResolve, odds, rescueSide } from './battle';
import { allied, humanPower } from './diplomacy';
import { battleResult } from './fought';
import { advance } from './play';
import { applyCampaignCommand, type CampaignCommand } from './rules';
import { addArmy, armySize } from './army';
import type { Army, BattleResult, Campaign, CampaignEvent, CardKind, CardOffer, Help, PendingBattle } from './types';

export { humanPower };

export type Stage =
  | { kind: 'turn'; notice: string | null }
  | { kind: 'report'; events: CampaignEvent[] }
  /** `odds`: the attacker's chance by auto-resolve. */
  | { kind: 'prompt'; battle: PendingBattle; odds: number }
  | { kind: 'result'; report: BattleReport }
  /** A card to choose, with the hand it would join. */
  | { kind: 'card'; offer: CardOffer; hand: CardKind[]; notice: string | null }
  | { kind: 'over'; outcome: 'won' | 'lost' };

export interface BattleReport {
  province: string;
  attacker: string;
  defender: string;
  youAttacked: boolean;
  youWon: boolean;
  fought: boolean;
  headline: string;
  /** [attacker, defender]: the army each brought (the defender's whole garrison) and what is left of it. `power` is -1 for a militia. */
  sides: { power: number; age: Age; before: Army; after: Army }[];
  /** The log lines the battle added: captured or held, and eliminated. */
  changes: string[];
  /** Rescues only: the wagons sent and arrived, and the province's stores after it. */
  rescue?: { help: Help; wagons: number; arrived: number; stores: number };
  /** Won spy missions with any soldiers turned: those the province kept (as many as it holds). */
  spy?: { turned: Army };
}

/** The turn report's lines: the final war first, the rest in order. */
function reportEvents(log: CampaignEvent[]): CampaignEvent[] {
  return [...log.filter((e) => e.kind === 'finalWar'), ...log.filter((e) => e.kind !== 'finalWar')];
}

/** The player's own turn, opening with any card there is to choose. */
function turnStage(c: Campaign, notice: string | null): Stage {
  const offer = c.cards?.offers[0];
  return offer ? { kind: 'card', offer, hand: [...c.cards!.hand], notice } : { kind: 'turn', notice };
}

/** Where a campaign stands, as loaded: changes nothing (a save is only made where the player is needed). */
export function currentStage(c: Campaign): Stage {
  if (c.outcome !== 'playing') return { kind: 'over', outcome: c.outcome };
  if (c.pending) return { kind: 'prompt', battle: c.pending, odds: odds(c, c.pending) };
  return turnStage(c, null);
}

/** Plays the AI powers on until the player is needed, and says for what. */
export function proceed(c: Campaign): Stage {
  const wasAi = c.turn !== humanPower(c);
  advance(c);
  if (c.outcome !== 'playing') return { kind: 'over', outcome: c.outcome };
  // an ambush on the convoy waits behind the turn report (closing it leads to `currentStage`)
  if (c.pending && !(c.pending.kind === 'rescue' && wasAi && c.log.length > 0)) return { kind: 'prompt', battle: c.pending, odds: odds(c, c.pending) };
  if (wasAi && c.log.length > 0) return { kind: 'report', events: reportEvents(c.log) };
  return turnStage(c, null);
}

export function endPlayerTurn(c: Campaign): Stage {
  const r = applyCampaignCommand(c, humanPower(c), { kind: 'endTurn' });
  if (!r.ok) return { kind: 'turn', notice: r.reason };
  return proceed(c);
}

/** The player's order: refused with the reason, or the stage it leads to. */
/**
 * Orders that change more than this turn's own plans, saved as soon as they
 * are given: undoing one by quitting unsaved would gain something (a look's
 * report kept with its price refunded, an attack fought again).
 */
export function savedAtOnce(cmd: CampaignCommand): boolean {
  return ['endTurn', 'attack', 'spy', 'look', 'propose', 'breakAlliance', 'askHelp', 'makePeace', 'breakPeace', 'answerOffer', 'trade', 'endTrade', 'takeCard'].includes(cmd.kind);
}

export function playerOrder(c: Campaign, cmd: CampaignCommand): { stage: Stage } | { refused: string } {
  const logged = c.log.length;
  const r = applyCampaignCommand(c, humanPower(c), cmd);
  if (!r.ok) return { refused: r.reason };
  if (cmd.kind === 'endTurn') return { stage: proceed(c) };
  if (cmd.kind === 'takeCard') return { stage: turnStage(c, null) };
  // diplomacy, help and cards: the answer, or what it did, as a notice
  if (['propose', 'breakAlliance', 'askHelp', 'makePeace', 'breakPeace', 'answerOffer', 'trade', 'endTrade', 'playCard'].includes(cmd.kind))
    return { stage: { kind: 'turn', notice: c.log.slice(logged).map((e) => e.text).join(' ') || null } };
  if (cmd.kind !== 'attack' && cmd.kind !== 'spy') return { stage: { kind: 'turn', notice: null } };
  const stage = proceed(c);
  // an overpowering attack: the province surrendered with no battle
  if (stage.kind === 'turn' || stage.kind === 'card') return { stage: turnStage(c, c.log.slice(logged).map((e) => e.text).join(' ') || null) };
  return { stage };
}

/** Settles the waiting battle with `r` and describes it from the player's side. */
export function settleBattle(c: Campaign, r: BattleResult, fought: boolean): BattleReport {
  const b = c.pending;
  if (!b) throw new Error('No battle is waiting');
  if (b.kind === 'rescue') return settleRescueReport(c, b, r, fought);
  const to = c.provinces[b.to]!;
  const att = c.powers[b.attacker]!;
  const def = c.powers[b.defender]!;
  const held: Army = { ...to.garrison };
  const logged = c.log.length;
  const human = humanPower(c);
  const applied = applyBattleResult(c, b, r);
  // the province fought over, if it is still an enemy's: the player saw what is left in it
  if (to.owner !== human && !allied(c, human, to.owner)) to.seen = { round: c.round, garrison: { ...to.garrison }, forts: to.forts };
  const youAttacked = b.attacker === human;
  const youWon = (applied.winner === 'attacker') === youAttacked;
  const place = to.name;
  const headline =
    b.kind === 'spy'
      ? youAttacked
        ? youWon
          ? `Your spy overthrew ${def.name}'s rule in ${place}.`
          : `${def.name} caught your spy in ${place}.`
        : youWon
          ? `You caught ${att.name}'s spies in ${place}.`
          : `${att.name}'s spies overthrew your rule in ${place}.`
      : youAttacked
        ? youWon
          ? def.free
            ? `You took ${place}.`
            : `You took ${place} from ${def.name}.`
          : `${def.free ? 'The militia' : def.name} held ${place}.`
        : youWon
          ? `You held ${place} against ${att.name}.`
          : `${att.name} took ${place}.`;
  return {
    province: place,
    attacker: att.name,
    defender: def.name,
    youAttacked,
    youWon,
    fought,
    headline,
    sides: [
      { power: att.id, age: att.age, before: { ...b.army }, after: applied.attackerSurvivors },
      { power: def.free ? -1 : def.id, age: def.age, before: held, after: applied.defenderSurvivors },
    ],
    changes: c.log.slice(logged).map((e) => e.text),
    // what the province kept of them: the rest found no room
    ...(b.kind === 'spy' && youAttacked && youWon && armySize(to.garrison) > 0 ? { spy: { turned: { ...to.garrison } } } : {}),
  };
}

/** Settles an ambush on an ally's convoy and describes it from the player's (the escort's) side. */
function settleRescueReport(c: Campaign, b: PendingBattle, r: BattleResult, fought: boolean): BattleReport {
  const to = c.provinces[b.to]!;
  const enemy = c.powers[b.attacker]!;
  const you = c.powers[b.defender]!;
  const cargo = b.rescue!;
  const logged = c.log.length;
  const applied = applyBattleResult(c, b, r);
  const youWon = applied.winner === 'defender';
  const arrived = youWon ? (applied.arrived?.wagons ?? 0) : 0;
  const after: Army = { ...applied.defenderSurvivors };
  addArmy(after, applied.arrived?.troops ?? {});
  const headline = !youWon
    ? `The convoy to ${to.name} was lost.`
    : cargo.help === 'supplies'
      ? `${arrived} of ${cargo.wagons} wagons reached ${to.name}.`
      : (applied.arrived?.troops.general ?? 0) > 0
        ? `The general reached ${to.name}.`
        : `The general reached ${to.name}, but ${to.name} had no room for him.`;
  return {
    province: to.name,
    attacker: enemy.name,
    defender: you.name,
    youAttacked: false,
    youWon,
    fought,
    headline,
    sides: [
      { power: enemy.id, age: enemy.age, before: { ...b.army }, after: applied.attackerSurvivors },
      { power: you.id, age: you.age, before: rescueSide(b), after },
    ],
    changes: c.log.slice(logged).map((e) => e.text),
    rescue: { help: cargo.help, wagons: cargo.wagons, arrived, stores: to.stores },
  };
}

export function autoBattle(c: Campaign): Stage {
  const b = c.pending;
  if (!b) throw new Error('No battle is waiting');
  return { kind: 'result', report: settleBattle(c, autoResolve(c, b), false) };
}

export function foughtBattle(c: Campaign, world: World): Stage {
  const b = c.pending;
  if (!b) throw new Error('No battle is waiting');
  return { kind: 'result', report: settleBattle(c, battleResult(c, b, world), true) };
}

/**
 * Where a campaign opens: as it stands, unless it stopped in an AI power's
 * turn (saved at a battle's result, when the attacking AI's turn has not
 * ended yet), in which case the AI powers play on first. Call it from an
 * event handler, once: it may change the campaign.
 */
export function openingStage(c: Campaign): Stage {
  if (c.outcome === 'playing' && !c.pending && c.turn !== humanPower(c)) return proceed(c);
  return currentStage(c);
}
