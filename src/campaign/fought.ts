/**
 * Fought battles: a pending battle that involves the player becomes a match
 * set up from the campaign (the province's ground, both powers' ages and
 * nations, the defender's city, forts and garrison, the attacker's army), and
 * the finished match becomes a `BattleResult` for `applyBattleResult`.
 * The human's side is always the match's player 0.
 *
 * Generals fight beside their army and come back only if they survive; an
 * attack carrying stores brings them as supply wagons, with richer stockpiles.
 * A rescue is the player's escort and the ally's convoy against the ambush.
 * A spy mission (the generic set-up, with an empty army) is the player's
 * hideout and spy against the province; the soldiers it turned are its
 * survivors.
 */
import { BATTLE_LIMIT, type BattleArmy, type BattleSide } from '../sim/battle';
import { borderRadius } from '../sim/territory/borders';
import { buildingCenter, type World, type WorldSetup } from '../sim/world';
import { reliefNeed } from './battle';
import { MAX_FORTS, RESCUE_SHARE } from './config';
import { inHeld } from './regions';
import { RECRUITABLE, type Army, type BattleResult, type Campaign, type CampaignUnit, type PendingBattle } from './types';
import { hasWonder, STAR_FORTRESS } from './wonders';

/** A campaign army without its generals. */
function soldiersOf(army: Army): BattleArmy {
  const soldiers: Army = { ...army };
  delete soldiers.general;
  return soldiers;
}

/** A side from a campaign army: its soldiers, and its generals beside them. */
function sideOf(age: BattleSide['age'], army: Army): BattleSide {
  const side: BattleSide = { age, army: soldiersOf(army) };
  if ((army.general ?? 0) > 0) side.generals = army.general;
  return side;
}

export function battleSetup(c: Campaign, b: PendingBattle): WorldSetup {
  if (b.kind === 'rescue') return rescueSetup(c, b);
  const goal = b.kind;
  const att = c.powers[b.attacker];
  const def = c.powers[b.defender];
  const to = c.provinces[b.to];
  if (!att || !def || !to) throw new Error('No such battle');
  const human = att.ai === null ? att : def.ai === null ? def : null;
  if (!human) throw new Error('Only a battle with the player can be fought');
  const ai = human === att ? def : att;
  const attacker = human === att ? 0 : 1;
  const attackSide = sideOf(att.age, b.army);
  if ((b.stores ?? 0) > 0) {
    attackSide.wagons = b.stores;
    attackSide.supplied = true;
  }
  const defenceSide = sideOf(def.age, to.garrison);
  // a highland region held whole, and the Star Fortress, each stand a level higher on the field
  const built = to.built + (inHeld(c, to.owner, to.id, 'highland') ? 1 : 0) + (hasWonder(c, to.owner, STAR_FORTRESS) ? 1 : 0);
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
      ...(built > 0 ? { built } : {}),
      good: to.good,
      sides: attacker === 0 ? [attackSide, defenceSide] : [defenceSide, attackSide],
    },
  };
}

/** A rescue: the player (the defender, player 0) escorts the ally's convoy, or marches a relief column; the ambusher (player 1) attacks it. */
function rescueSetup(c: Campaign, b: PendingBattle): WorldSetup {
  const cargo = b.rescue;
  const att = c.powers[b.attacker];
  const def = c.powers[b.defender];
  const to = c.provinces[b.to];
  if (!cargo || !att || !def || !to) throw new Error('No such battle');
  if (def.ai !== null || att.ai === null) throw new Error('Only a rescue of the player can be fought');
  return {
    seed: to.seed,
    players: [
      { name: def.name, nation: def.nation },
      { name: att.name, nation: att.nation, ai: att.ai },
    ],
    battle: {
      goal: 'rescue',
      attacker: 1,
      place: to.name,
      limit: BATTLE_LIMIT.rescue,
      ground: to.coastal ? 'coastal' : 'inland',
      level: to.level,
      forts: 0,
      good: null,
      sides: [sideOf(def.age, cargo.escort), sideOf(att.age, b.army)],
      rescue: {
        cargo: cargo.help,
        wagons: cargo.wagons,
        generals: cargo.troops.general ?? 0,
        troops: soldiersOf(cargo.troops),
        need: cargo.help === 'supplies' ? Math.ceil(RESCUE_SHARE * cargo.wagons) : cargo.help === 'relief' ? reliefNeed(cargo.troops) : 1,
      },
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
  // a spy mission: every soldier the attacker holds was turned, so all of them count
  const turned = (): Army => {
    const out: Army = {};
    for (const id of world.ids) {
      const u = world.entities.get(id);
      if (!u || u.type !== 'unit' || u.owner !== battle.attacker || u.hp <= 0 || !(RECRUITABLE as readonly string[]).includes(u.kind)) continue;
      const k = u.kind as CampaignUnit;
      out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  };
  const r: BattleResult = {
    winner: world.victory.winner === battle.attacker ? 'attacker' : 'defender',
    attackerSurvivors: battle.goal === 'spy' ? turned() : survivors(battle.attacker),
    defenderSurvivors: survivors(battle.defender),
    fortsLeft: Math.min(MAX_FORTS, forts),
  };
  if (battle.rescue) {
    // a rescue has no forts on its field: the province keeps its own; what entered the city arrived
    r.fortsLeft = c.provinces[b.to]?.forts ?? 0;
    const troops: Army = {};
    let wagons = 0;
    for (const a of battle.rescue.arrived) {
      if (a.kind === 'supply') wagons++;
      else troops[a.kind] = (troops[a.kind] ?? 0) + 1;
    }
    r.arrived = { wagons, troops };
  }
  if (battle.retreated === battle.defender) r.retreat = 'defender';
  return r;
}
