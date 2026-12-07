/**
 * World-space overlays: supply radius around wagons and generals, a marker on
 * units bleeding to attrition, and the occupation ring on contested cities.
 */
import { CAPTURE_RADIUS, CAPTURE_SECONDS, SUPPLY_RADIUS } from '../../sim/config';
import { suffersAttrition, isSupplyProvider } from '../../sim/territory/attrition';
import { buildingCenter, type World } from '../../sim/world';
import { palette } from '../colors';
import { UNIT_HEIGHT } from '../art/units';
import { tileToIso } from '../iso';
import type { Unit } from '../../sim/world';

export interface ViewBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function lerpPos(u: Unit, alpha: number): { x: number; y: number } {
  return { x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha };
}

export function drawSupplyRadius(
  ctx: CanvasRenderingContext2D,
  world: World,
  alpha: number,
  tile: number,
  view: ViewBounds,
  localPlayer: number,
  selection: ReadonlySet<number>,
  zoom: number,
): void {
  const r = SUPPLY_RADIUS * tile;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.garrisonedIn || !isSupplyProvider(u)) continue;
    if (u.owner !== localPlayer && !selection.has(id)) continue;
    const p = lerpPos(u, alpha);
    if (p.x + SUPPLY_RADIUS < view.x0 || p.x - SUPPLY_RADIUS > view.x1 || p.y + SUPPLY_RADIUS < view.y0 || p.y - SUPPLY_RADIUS > view.y1)
      continue;
    const sel = selection.has(id);
    ctx.fillStyle = sel ? 'rgba(201,164,86,0.14)' : 'rgba(201,164,86,0.07)';
    ctx.strokeStyle = sel ? 'rgba(232,200,120,0.95)' : 'rgba(232,200,120,0.55)';
    ctx.lineWidth = Math.max(1.5, 2 / zoom);
    ctx.setLineDash([10 / zoom, 7 / zoom]);
    ctx.beginPath();
    ctx.arc(p.x * tile, p.y * tile, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** A small madder drop above each own unit currently losing HP to attrition. Iso space. */
export function drawAttritionMarks(
  ctx: CanvasRenderingContext2D,
  world: World,
  alpha: number,
  view: ViewBounds,
  localPlayer: number,
  now: number,
): void {
  const pulse = 0.6 + 0.4 * Math.sin(now / 180);
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.owner !== localPlayer || u.garrisonedIn) continue;
    const p = lerpPos(u, alpha);
    if (p.x < view.x0 || p.y < view.y0 || p.x > view.x1 || p.y > view.y1) continue;
    if (u.hp <= u.maxHp * 0.2 + 1e-6 || !suffersAttrition(world, u)) continue;
    const s = tileToIso(p.x, p.y);
    const x = s.x + 8;
    const y = s.y - UNIT_HEIGHT[u.kind] - 4;
    ctx.fillStyle = `rgba(214,84,60,${pulse})`;
    ctx.beginPath();
    ctx.moveTo(x, y - 6);
    ctx.quadraticCurveTo(x + 4.5, y + 1, x, y + 3);
    ctx.quadraticCurveTo(x - 4.5, y + 1, x, y - 6);
    ctx.fill();
  }
}

/** Occupation progress around reduced cities, in the occupier's colour. */
export function drawCaptureRings(ctx: CanvasRenderingContext2D, world: World, tile: number, zoom: number): void {
  for (const id of world.ids) {
    const c = world.entities.get(id);
    if (!c || c.type !== 'building' || c.kind !== 'city' || !c.reduced) continue;
    const { x, y } = buildingCenter(c);
    ctx.strokeStyle = 'rgba(236,226,203,0.35)';
    ctx.lineWidth = Math.max(1, 1.5 / zoom);
    ctx.setLineDash([6 / zoom, 6 / zoom]);
    ctx.beginPath();
    ctx.arc(x * tile, y * tile, CAPTURE_RADIUS * tile, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (c.captureBy < 0) continue;
    const frac = Math.min(1, c.captureTime / CAPTURE_SECONDS);
    ctx.strokeStyle = palette(c.captureBy).line;
    ctx.lineWidth = Math.max(4, 6 / zoom);
    ctx.beginPath();
    ctx.arc(x * tile, y * tile, tile * 2.4, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
  }
}
