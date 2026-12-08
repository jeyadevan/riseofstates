/**
 * Rare resources: Merchants (`factor`) set up trading camps on rare sites.
 *
 * A Merchant given `deploy` walks to its site; once there (`working`), the
 * camp step turns it into a finished trading camp on the site's footprint —
 * unless someone else's camp got there first. A camp stands until it is
 * destroyed: in battle, when the city whose borders hold it is captured, or
 * when its owner is eliminated. Its site is then free again.
 *
 * Deterministic: Merchants in ascending id order; the world is changed only
 * after they are all collected, never while `ids` is being walked.
 */
import { CAMP_INCOME_BASE, CAMP_INCOME_PER_AGE, RARE_GOODS, WORK_DISTANCE } from '../config';
import { disabled } from '../units/agents';
import { goodBit } from './goods';
import { navigate, resetNav, unitRadius } from '../units/movement';
import { RESOURCES, type PlayerId, type RareSite, type ResourceKind } from '../types';
import { distToBuilding, placeBuilding, removeEntity, siteCamp, type Building, type Unit, type World } from '../world';

/** The site's footprint as a building-like box, for distances. */
function siteBox(s: RareSite): Building {
  return { tx: s.tx, ty: s.ty, size: 2 } as Building;
}

function idle(world: World, u: Unit): void {
  u.order = { type: 'idle' };
  u.working = false;
  u.vx = 0;
  u.vy = 0;
  u.homeX = u.x;
  u.homeY = u.y;
  resetNav(world, u);
}

/** A Merchant on its way to set up camp: walk to the site and wait there for the camp step. */
export function stepDeploy(world: World, u: Unit, site: number): void {
  const s = world.sites[site];
  if (!s) {
    idle(world, u);
    return;
  }
  if (distToBuilding(siteBox(s), u.x, u.y) <= unitRadius(u) + WORK_DISTANCE + 0.3) {
    u.working = true;
    u.vx = 0;
    u.vy = 0;
    return;
  }
  u.working = false;
  if (!navigate(world, u, s.tx + 1, s.ty + 1, true)) idle(world, u);
}

/** Merchants that have reached their site set up camp there, or stop if it was taken. */
export function updateCamps(world: World): void {
  const arrived: Unit[] = [];
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.kind === 'factor' && u.order.type === 'deploy' && u.working) arrived.push(u);
  }
  for (const u of arrived) {
    if (u.order.type !== 'deploy') continue;
    const s = world.sites[u.order.site];
    if (!s) continue;
    if (siteCamp(world, u.order.site)) {
      idle(world, u);
      world.events.push({ kind: 'notice', player: u.owner, text: 'That site is already taken' });
      continue;
    }
    removeEntity(world, u.id);
    const camp = placeBuilding(world, u.owner, 'tradingCamp', s.tx, s.ty, true);
    camp.good = s.good;
    world.events.push({ kind: 'notice', player: u.owner, text: `Trading camp set up (${RARE_GOODS[s.good].name})` });
  }
}

/** What the owner is told when a camp is lost. */
export function campLostText(b: Building): string {
  return `Your trading camp (${b.good ? RARE_GOODS[b.good].name : 'unknown'}) was destroyed`;
}

/** Remove a camp, freeing its site, and tell its owner. */
export function destroyCamp(world: World, b: Building): void {
  world.events.push({ kind: 'notice', player: b.owner, text: campLostText(b) });
  removeEntity(world, b.id);
}

export { goodFactor, hasGood } from './goods';

/** Recount the goods each player holds: a finished, standing camp (sabotaged or not) on that good. */
export function updateGoods(world: World): void {
  for (const p of world.players) p.goods = 0;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.kind !== 'tradingCamp' || !b.good || b.progress < 1 || b.hp <= 0) continue;
    const p = world.players[b.owner];
    if (p) p.goods |= goodBit(b.good);
  }
}

/** What a player's camps pay a minute, of each resource (sabotaged camps pay nothing). */
export function campIncome(world: World, player: PlayerId): Record<ResourceKind, number> {
  const out: Record<ResourceKind, number> = { food: 0, timber: 0, metal: 0, knowledge: 0, oil: 0 };
  const p = world.players[player];
  if (!p) return out;
  const each = CAMP_INCOME_BASE + CAMP_INCOME_PER_AGE * p.age;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.kind !== 'tradingCamp' || b.owner !== player || !b.good || b.progress < 1 || disabled(world, b)) continue;
    const shares = RARE_GOODS[b.good].income;
    for (const r of RESOURCES) out[r] += each * (shares[r] ?? 0);
  }
  return out;
}
