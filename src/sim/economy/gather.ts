/**
 * Gathering. Each worker standing at a completed site adds that site's
 * per-worker rate (up to the site's slots); each fishing boat at a shoal adds
 * FISH_RATE food (up to FISH_SLOTS boats per shoal and player). The sum per resource is clamped by
 * the commerce limit, and stored += effectiveRate × dt every tick.
 */
import { BUILDING_DEFS, DT, FISH_RATE, FISH_SLOTS, RESOURCE_MIN_AGE, WORKER_RATE } from '../config';
import { RESOURCES } from '../types';
import type { World } from '../world';
import { capFor, playerEffectiveRate } from './commerce';
import { updateWonders, W_ALL, W_FOOD, W_INDUSTRY, W_KNOWLEDGE, W_SPACE } from './trade';
import { disabled } from '../units/agents';
import { farmYield } from './farms';
import { goodFactor } from './goods';
import { campIncome, updateGoods } from './rare';

export function countWorkers(world: World): void {
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'building') e.workers = 0;
  }
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || !u.working || u.order.type !== 'gather') continue;
    const site = world.entities.get(u.order.site);
    if (site && site.type === 'building' && site.progress >= 1 && site.owner === u.owner) site.workers++;
  }
}

/** What a player's wonders multiply the gathering of a resource by. */
export function wonderFactor(wonders: number, r: string): number {
  let k = 1;
  if (wonders & W_FOOD && r === 'food') k *= 1.2;
  if (wonders & W_KNOWLEDGE && r === 'knowledge') k *= 1.25;
  if (wonders & W_INDUSTRY && (r === 'timber' || r === 'metal')) k *= 1.2;
  if (wonders & W_SPACE && (r === 'oil' || r === 'knowledge')) k *= 1.2;
  if (wonders & W_ALL) k *= 1.25;
  return k;
}

export function updateEconomy(world: World): void {
  updateWonders(world);
  updateGoods(world);
  countWorkers(world);
  for (const p of world.players) for (const r of RESOURCES) p.rates[r].raw = 0;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.progress < 1) continue;
    const def = BUILDING_DEFS[b.kind];
    if (!def.resource || b.workers === 0 || disabled(world, b)) continue;
    const p = world.players[b.owner];
    if (!p || p.age < RESOURCE_MIN_AGE[def.resource]) continue;
    p.rates[def.resource].raw += Math.min(b.workers, def.slots) * WORKER_RATE[def.resource] * farmYield(b);
  }
  // fishing boats at their grounds: each shoal feeds up to FISH_SLOTS boats of each player
  const boats = new Map<number, number>();
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || !u.working || u.order.type !== 'fish') continue;
    const key = u.order.shoal * 64 + u.owner;
    const n = (boats.get(key) ?? 0) + 1;
    boats.set(key, n);
    const p = world.players[u.owner];
    if (p && n <= FISH_SLOTS) p.rates.food.raw += FISH_RATE;
  }
  const minutes = DT / 60;
  for (const p of world.players) {
    if (p.eliminated) continue;
    for (const r of RESOURCES) {
      const info = p.rates[r];
      info.raw *= wonderFactor(p.wonders, r) * goodFactor(p, r);
      info.cap = capFor(p, r);
      info.effective = playerEffectiveRate(p, r, info.raw);
      p.stored[r] += info.effective * minutes;
    }
    // trading camps pay straight into the stores, outside the commerce limit
    const camps = campIncome(world, p.id);
    for (const r of RESOURCES) p.stored[r] += camps[r] * minutes;
  }
}
