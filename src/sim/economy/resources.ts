/** Cost arithmetic. Resources are fractional floats; display rounds. */
import { RESOURCES, type Cost, type ResourceKind } from '../types';
import type { Player } from '../world';

const EPS = 1e-9;

export function canAfford(player: Player, cost: Cost): boolean {
  for (const r of RESOURCES) {
    const c = cost[r] ?? 0;
    if (c > 0 && player.stored[r] + EPS < c) return false;
  }
  return true;
}

export function pay(player: Player, cost: Cost): void {
  for (const r of RESOURCES) {
    const c = cost[r] ?? 0;
    if (c > 0) player.stored[r] = Math.max(0, player.stored[r] - c);
  }
}

export function refund(player: Player, cost: Cost): void {
  for (const r of RESOURCES) {
    const c = cost[r] ?? 0;
    if (c > 0) player.stored[r] += c;
  }
}

export function scaleCost(cost: Cost, f: (r: ResourceKind) => number): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) {
    const c = cost[r];
    if (c !== undefined) out[r] = c * f(r);
  }
  return out;
}

export function missing(player: Player, cost: Cost): string {
  const parts: string[] = [];
  for (const r of RESOURCES) {
    const c = cost[r] ?? 0;
    if (c > 0 && player.stored[r] + EPS < c) parts.push(`${Math.ceil(c - player.stored[r])} ${r}`);
  }
  return parts.length ? `Need ${parts.join(', ')}` : '';
}
