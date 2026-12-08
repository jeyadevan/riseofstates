/**
 * Fought battles: a pending battle that involves the player becomes a match
 * set up from the campaign (the province's ground, both powers' ages and
 * nations, the defender's city, forts and garrison, the attacker's army), and
 * the finished match becomes a `BattleResult` for `applyBattleResult`.
 * The human's side is always the match's player 0.
 *
 * Generals sit fought battles out for now: they are left off the field and
 * come back with their side's survivors, wherever those go.
 */
import { BATTLE_LIMIT } from '../sim/battle';
import { borderRadius } from '../sim/territory/borders';
import { buildingCenter, type World, type WorldSetup } from '../sim/world';
import { MAX_FORTS } from './config';
import { type Army, type BattleResult, type Campaign, type PendingBattle } from './types';

/** The army without its generals (who are not placed on a battlefield yet). */
function onField(army: Army): Army {
  const out: Army = { ...army };
  delete out.general;
  return out;
}

export function battleSetup(c: Campaign, b: PendingBattle): WorldSetup {
  if (b.kind === 'rescue') throw new Error('A rescue is not fought yet');
  const goal = b.kind;
  const att = c.powers[b.attacker];
  const def = c.powers[b.defender];
  const to = c.provinces[b.to];
  if (!att || !def || !to) throw new Error('No such battle');
  const human = att.ai === null ? att : def.ai === null ? def : null;
  if (!human) throw new Error('Only a battle with the player can be fought');
  const ai = human === att ? def : att;
  const attacker = human === att ? 0 : 1;
  const attackSide = { age: att.age, army: onField(b.army) };
  const defenceSide = { age: def.age, army: onField(to.garrison) };
  return {
    seed: to.seed,
    players: [
      { name: human.name, nation: human.nation },
      { name: ai.name, nation: ai.nation, ai: ai.ai },
    ],
    battle: {
      goal,
      attacker,
      place: to.name,
      limit: BATTLE_LIMIT[goal],
      ground: to.coastal ? 'coastal' : 'inland',
      level: to.level,
      forts: to.forts,
      good: to.good,
      sides: attacker === 0 ? [attackSide, defenceSide] : [defenceSide, attackSide],
    },
  };
}

export function battleResult(c: Campaign, b: PendingBattle, world: World): BattleResult {
  const battle = world.battle;
  if (!battle || battle.place !== c.provinces[b.to]?.name) throw new Error('That world is not this battle');
  if (world.victory.winner < 0) throw new Error('The battle is not over');
  // only the starting units still standing, and still their own side's, go back
  const survivors = (player: number): Army => {
    const out: Army = {};
    for (const v of battle.veterans) {
      if (v.owner !== player) continue;
      const u = world.entities.get(v.id);
      if (!u || u.type !== 'unit' || u.owner !== v.owner || u.hp <= 0) continue;
      out[v.kind] = (out[v.kind] ?? 0) + 1;
    }
    return out;
  };
  // the forts standing in the province: within the defended city's borders, whoever holds them
  const city = world.entities.get(battle.city);
  let forts = 0;
  if (city && city.type === 'building') {
    const c = buildingCenter(city);
    const reach = borderRadius(world, city);
    for (const id of world.ids) {
      const e = world.entities.get(id);
      if (!e || e.type !== 'building' || e.kind !== 'fort' || e.progress < 1 || e.hp <= 0) continue;
      const f = buildingCenter(e);
      if (Math.hypot(f.x - c.x, f.y - c.y) <= reach) forts++;
    }
  }
  // generals sat the battle out: they come back with their side
  const withGenerals = (army: Army, from: Army): Army => ((from.general ?? 0) > 0 ? { ...army, general: from.general } : army);
  const r: BattleResult = {
    winner: world.victory.winner === battle.attacker ? 'attacker' : 'defender',
    attackerSurvivors: withGenerals(survivors(battle.attacker), b.army),
    defenderSurvivors: withGenerals(survivors(battle.defender), c.provinces[b.to]?.garrison ?? {}),
    fortsLeft: Math.min(MAX_FORTS, forts),
  };
  if (battle.retreated === battle.defender) r.retreat = 'defender';
  return r;
}
