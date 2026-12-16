/**
 * Help from an ally: the player asks for supplies or troops for a border
 * province, and the ally's convoy sets out, to arrive at the start of the
 * player's next turn. The player's escort stays in the province's garrison
 * (it defends it) but may not move or attack while the convoy is on the road.
 */
import { UNIT_DEFS } from '../sim/config';
import { addArmy, armySize, capOf, clampFresh, subtractArmy, trimArmy } from './army';
import { armyStrength, deliver, troopsReached } from './battle';
import { truceLeft } from './cards';
import { ALLY_KEEP, AMBUSH_SHARE, CONVOY_TROOPS } from './config';
import { allied, atPeace, humanPower, isFree } from './diplomacy';
import { CAMPAIGN_UNITS, RECRUITABLE, type Army, type Campaign } from './types';

/** Whether a neighbour of the province, over land or sea, belongs to a power that is neither its owner nor allied with it (free land is no enemy). */
export function isEnemyBorder(c: Campaign, province: number): boolean {
  const q = c.provinces[province];
  if (!q) return false;
  return [...q.land, ...q.sea].some((j) => {
    const owner = c.provinces[j]!.owner;
    return owner !== q.owner && !isFree(c, owner) && !allied(c, q.owner, owner);
  });
}

/**
 * The soldiers an ally can send to the player's province `to`: from its
 * largest garrison by count, only kinds the player's age can field, at most
 * CONVOY_TROOPS. null when none can come, or when sending them would leave
 * that garrison under ALLY_KEEP of its cap.
 */
export function troopOffer(c: Campaign, ally: number, to: number): { source: number; soldiers: Army } | null {
  const age = c.powers[c.provinces[to]?.owner ?? -1]?.age;
  if (age === undefined) return null;
  let source = null;
  for (const q of c.provinces) if (q.owner === ally && (!source || armySize(q.garrison) > armySize(source.garrison))) source = q;
  if (!source) return null;
  const fit: Army = {};
  for (const k of RECRUITABLE) if (UNIT_DEFS[k].minAge <= age && (source.garrison[k] ?? 0) > 0) fit[k] = source.garrison[k];
  const soldiers = trimArmy(fit, CONVOY_TROOPS);
  const sent = armySize(soldiers);
  if (sent === 0 || armySize(source.garrison) - sent < capOf(c, source) * ALLY_KEEP) return null;
  return { source: source.id, soldiers };
}

/** The province's units guarding the convoy bound for it (as many as are still there), or none. */
export function onDuty(c: Campaign, province: number): Army {
  const v = c.convoy;
  const q = c.provinces[province];
  if (!v || !q || v.province !== province) return {};
  const out: Army = {};
  for (const k of CAMPAIGN_UNITS) {
    const n = Math.min(v.escort[k] ?? 0, q.garrison[k] ?? 0);
    if (n > 0) out[k] = n;
  }
  return out;
}

/** Turns the convoy back: nothing arrives, the ally gets its soldiers back (as far as there is room) and the escort is free. */
export function cancelConvoy(c: Campaign): void {
  const v = c.convoy;
  if (!v) return;
  c.convoy = null;
  const src = c.provinces[v.source];
  if (src && src.owner === v.ally) {
    const soldiers: Army = { ...v.troops };
    delete soldiers.general;
    addArmy(src.garrison, trimArmy(soldiers, capOf(c, src) - armySize(src.garrison)));
    clampFresh(src);
  }
  const ally = c.powers[v.ally]!;
  c.log.push({ round: c.round, power: ally.id, kind: 'convoy', province: v.province, text: `${ally.name}'s convoy to ${c.provinces[v.province]!.name} turned back.` });
}

/**
 * The start of the player's turn: the convoy due now reaches its province.
 * It turns back if the province is lost or the alliance is over. Otherwise
 * the enemy next door with the strongest garrison ambushes it with part of
 * that garrison, and a rescue battle waits; with no enemy troops next door it
 * arrives safely.
 */
export function convoyArrives(c: Campaign): void {
  const v = c.convoy;
  if (!v || c.round < v.arrives) return;
  const me = humanPower(c);
  const q = c.provinces[v.province]!;
  const ally = c.powers[v.ally]!;
  if (q.owner !== me || !ally.alive || !allied(c, me, ally.id)) {
    cancelConvoy(c);
    return;
  }
  let lurk = null;
  let worst = 0;
  for (const j of [...q.land, ...q.sea].sort((a, b) => a - b)) {
    const r = c.provinces[j]!;
    if (r.owner === me || isFree(c, r.owner) || allied(c, me, r.owner) || atPeace(c, me, r.owner) || truceLeft(c, r.owner) > 0 || armySize(r.garrison) === 0) continue;
    const s = armyStrength(c, r.owner, r.garrison);
    if (!lurk || s > worst) {
      lurk = r;
      worst = s;
    }
  }
  if (!lurk) {
    c.convoy = null;
    const joined = deliver(c, q.id, v.troops, v.wagons);
    const text = v.help === 'supplies' ? `${ally.name}'s supplies reached ${q.name}.` : troopsReached(ally.name, q.name, joined);
    c.log.push({ round: c.round, power: ally.id, kind: 'convoy', province: q.id, text });
    return;
  }
  const army: Army = {};
  for (const k of CAMPAIGN_UNITS) {
    const n = Math.ceil((lurk.garrison[k] ?? 0) * AMBUSH_SHARE);
    if (n > 0) army[k] = n;
  }
  subtractArmy(lurk.garrison, army);
  clampFresh(lurk);
  const escort = onDuty(c, q.id);
  subtractArmy(q.garrison, escort);
  clampFresh(q);
  c.convoy = null;
  c.pending = {
    from: lurk.id,
    to: q.id,
    attacker: lurk.owner,
    defender: me,
    army,
    kind: 'rescue',
    rescue: { ally: ally.id, help: v.help, wagons: v.wagons, troops: { ...v.troops }, escort },
  };
  c.log.push({ round: c.round, power: lurk.owner, kind: 'convoy', province: q.id, text: `${c.powers[lurk.owner]!.name} ambushed ${ally.name}'s convoy near ${q.name}.` });
}
