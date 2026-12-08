/**
 * Victory (spec §3.8).
 *  - Conquest: a player with no cities and no citizens is eliminated; the last
 *    player standing wins.
 *  - Territorial: hold ≥ 70% of all land tiles continuously for 3 minutes.
 *    The countdown is public; dropping below 70% resets it.
 */
import { DT, TERRITORY_HOLD_SECONDS, TERRITORY_WIN_FRACTION } from './config';
import type { PlayerId } from './types';
import type { Building, World } from './world';
import { destroyCamp } from './economy/rare';
import { updateBattle } from './battle';

export function territoryFraction(world: World, player: PlayerId): number {
  const p = world.players[player];
  return p && world.landTiles > 0 ? p.territory / world.landTiles : 0;
}

export function territorialTimeLeft(world: World): number {
  return world.victory.territorialHolder >= 0 ? Math.max(0, TERRITORY_HOLD_SECONDS - world.victory.territorialTime) : 0;
}

function checkElimination(world: World): void {
  const hasCity = world.players.map(() => false);
  const hasCitizen = world.players.map(() => false);
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e) continue;
    if (e.type === 'building' && e.kind === 'city' && e.progress >= 1) hasCity[e.owner] = true;
    if (e.type === 'unit' && e.kind === 'citizen') hasCitizen[e.owner] = true;
  }
  for (const p of world.players) {
    if (p.eliminated || hasCity[p.id] || hasCitizen[p.id]) continue;
    p.eliminated = true;
    // a fallen nation's trading camps go with it, freeing their sites
    const camps: Building[] = [];
    for (const id of world.ids) {
      const b = world.entities.get(id);
      if (b && b.type === 'building' && b.kind === 'tradingCamp' && b.owner === p.id) camps.push(b);
    }
    for (const b of camps) destroyCamp(world, b);
    for (const o of world.players)
      world.events.push({ kind: 'notice', player: o.id, text: o.id === p.id ? 'You have been eliminated' : `${p.name} has been eliminated` });
  }
}

export function updateVictory(world: World): void {
  if (world.victory.winner >= 0 || world.sandbox) return;
  // a campaign battle has its own goal instead of conquest and territory
  if (world.battle) {
    updateBattle(world);
    return;
  }
  checkElimination(world);
  const alive = world.players.filter((p) => !p.eliminated);
  if (world.players.length > 1 && alive.length === 1 && alive[0]) {
    world.victory.winner = alive[0].id;
    world.victory.reason = 'conquest';
    return;
  }
  // Territorial: at most one player can hold ≥ 70%.
  let holder: PlayerId = -1;
  for (const p of alive) if (territoryFraction(world, p.id) >= TERRITORY_WIN_FRACTION) holder = p.id;
  const v = world.victory;
  if (holder < 0) {
    v.territorialHolder = -1;
    v.territorialTime = 0;
    return;
  }
  if (v.territorialHolder !== holder) {
    v.territorialHolder = holder;
    v.territorialTime = 0;
    for (const o of world.players)
      world.events.push({
        kind: 'notice',
        player: o.id,
        text: o.id === holder ? 'You hold 70% of the land: hold it for 3 minutes to win' : `${world.players[holder]?.name ?? 'A rival'} holds 70% of the land: territorial victory in 3 minutes`,
      });
  }
  v.territorialTime += DT;
  if (v.territorialTime >= TERRITORY_HOLD_SECONDS - 1e-9) {
    v.winner = holder;
    v.reason = 'territorial';
  }
}
