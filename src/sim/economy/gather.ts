/**
 * Gathering. Each worker standing at a completed site adds that site's
 * per-worker rate (up to the site's slots). The sum per resource is clamped by
 * the commerce limit, and stored += effectiveRate × dt every tick.
 */
import { BUILDING_DEFS, DT, RESOURCE_MIN_AGE, WORKER_RATE } from '../config';
import { RESOURCES } from '../types';
import type { World } from '../world';
import { capFor, playerEffectiveRate } from './commerce';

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

export function updateEconomy(world: World): void {
  countWorkers(world);
  for (const p of world.players) for (const r of RESOURCES) p.rates[r].raw = 0;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.progress < 1) continue;
    const def = BUILDING_DEFS[b.kind];
    if (!def.resource || b.workers === 0) continue;
    const p = world.players[b.owner];
    if (!p || p.age < RESOURCE_MIN_AGE[def.resource]) continue;
    p.rates[def.resource].raw += Math.min(b.workers, def.slots) * WORKER_RATE[def.resource];
  }
  const minutes = DT / 60;
  for (const p of world.players) {
    if (p.eliminated) continue;
    for (const r of RESOURCES) {
      const info = p.rates[r];
      info.cap = capFor(p, r);
      info.effective = playerEffectiveRate(p, r, info.raw);
      p.stored[r] += info.effective * minutes;
    }
  }
}
