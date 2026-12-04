/** Picking and box selection — pure functions over world state. */
import { UNIT_DEFS } from '../sim/config';
import type { EntityId } from '../sim/types';
import type { World } from '../sim/world';

/** Topmost entity at a world tile position (units before buildings). */
export function pickAt(world: World, x: number, y: number): EntityId {
  let best = 0;
  let bestD = Infinity;
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'unit' || e.garrisonedIn) continue;
    const r = UNIT_DEFS[e.kind].radius + 0.15;
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d <= r * r && d < bestD) {
      bestD = d;
      best = id;
    }
  }
  if (best) return best;
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'building') continue;
    if (x >= e.tx && y >= e.ty && x < e.tx + e.size && y < e.ty + e.size) return id;
  }
  return 0;
}

/** Own units inside a world-space rectangle. */
export function unitsInRect(world: World, owner: number, x0: number, y0: number, x1: number, y1: number): EntityId[] {
  const lx = Math.min(x0, x1);
  const hx = Math.max(x0, x1);
  const ly = Math.min(y0, y1);
  const hy = Math.max(y0, y1);
  const out: EntityId[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'unit' || e.owner !== owner || e.garrisonedIn) continue;
    const r = UNIT_DEFS[e.kind].radius;
    if (e.x + r >= lx && e.x - r <= hx && e.y + r >= ly && e.y - r <= hy) out.push(id);
  }
  return out;
}

/** Drop selected ids that no longer exist or changed owner. */
export function pruneSelection(world: World, selection: Set<EntityId>, owner: number): void {
  for (const id of selection) {
    const e = world.entities.get(id);
    if (!e || (e.type === 'unit' && e.garrisonedIn)) selection.delete(id);
    else if (e.owner !== owner && selection.size > 1) selection.delete(id);
  }
}
