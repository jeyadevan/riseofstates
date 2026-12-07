/**
 * Picking and box selection — pure functions over world state.
 *
 * In the isometric view units stand up off the ground and buildings rise
 * above their footprints, so picking works in screen space: each figure's
 * body and each building's silhouette are tested where they are drawn.
 * `project` maps tile coordinates to screen pixels.
 */
import type { EntityId, UnitKind } from '../sim/types';
import type { Entity, World } from '../sim/world';

export type Project = (x: number, y: number) => { x: number; y: number };
/** Screen-space half-width and height of a unit's figure. */
export type Figure = (kind: UnitKind) => { hw: number; h: number };

/** The frontmost own-or-other entity drawn under screen point (sx, sy); units before buildings. */
export function pickOnScreen(
  world: World,
  sx: number,
  sy: number,
  project: Project,
  figure: Figure,
  buildingHeight: (kind: string) => number,
  shown: (e: Entity) => boolean = () => true,
): EntityId {
  let best = 0;
  let bestDepth = -Infinity;
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'unit' || e.garrisonedIn || !shown(e)) continue;
    const f = project(e.x, e.y);
    const { hw, h } = figure(e.kind);
    if (sx < f.x - hw - 2 || sx > f.x + hw + 2 || sy < f.y - h - 2 || sy > f.y + 4) continue;
    const depth = e.x + e.y;
    if (depth > bestDepth) {
      bestDepth = depth;
      best = id;
    }
  }
  if (best) return best;
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'building' || !shown(e)) continue;
    const top = project(e.tx, e.ty);
    const right = project(e.tx + e.size, e.ty);
    const bottom = project(e.tx + e.size, e.ty + e.size);
    const left = project(e.tx, e.ty + e.size);
    const lift = buildingHeight(e.kind);
    const hull: [number, number][] = [
      [left.x, left.y],
      [left.x, left.y - lift],
      [top.x, top.y - lift],
      [right.x, right.y - lift],
      [right.x, right.y],
      [bottom.x, bottom.y],
    ];
    if (!inConvex(hull, sx, sy)) continue;
    const depth = e.tx + e.ty + e.size;
    if (depth > bestDepth) {
      bestDepth = depth;
      best = id;
    }
  }
  return best;
}

/** Own units whose figures overlap a screen rectangle. */
export function unitsInScreenRect(
  world: World,
  owner: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  project: Project,
  figure: Figure,
): EntityId[] {
  const lx = Math.min(x0, x1);
  const hx = Math.max(x0, x1);
  const ly = Math.min(y0, y1);
  const hy = Math.max(y0, y1);
  const out: EntityId[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'unit' || e.owner !== owner || e.garrisonedIn) continue;
    const f = project(e.x, e.y);
    const { hw, h } = figure(e.kind);
    if (f.x + hw >= lx && f.x - hw <= hx && f.y >= ly && f.y - h * 0.6 <= hy) out.push(id);
  }
  return out;
}

function inConvex(pts: readonly [number, number][], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] as [number, number];
    const b = pts[(i + 1) % pts.length] as [number, number];
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (c === 0) continue;
    const s = c > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** Drop selected ids that no longer exist, changed owner, or went out of sight. */
export function pruneSelection(world: World, selection: Set<EntityId>, owner: number, shown: (e: Entity) => boolean = () => true): void {
  for (const id of selection) {
    const e = world.entities.get(id);
    if (!e || (e.type === 'unit' && e.garrisonedIn) || !shown(e)) selection.delete(id);
    else if (e.owner !== owner && selection.size > 1) selection.delete(id);
  }
}
