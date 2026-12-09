/**
 * World-space overlays: supply radius around wagons and generals, a marker on
 * units bleeding to attrition, the occupation ring on contested cities, and
 * the countdown on a spy's bombs.
 */
import { BOMB_FUSE, CAPTURE_RADIUS, CAPTURE_SECONDS, DT, SUPPLY_RADIUS } from '../../sim/config';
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

/**
 * A spy mission's bombs: over each building with a charge set, a dark disc
 * with a burning fuse ring that shortens as it runs down, and the whole
 * seconds left. Iso space; drawn over the fog, for both sides.
 */
export function drawCharges(ctx: CanvasRenderingContext2D, world: World, zoom: number, now: number): void {
  const charges = world.battle?.spy?.charges;
  if (!charges || charges.length === 0) return;
  const k = 1 / Math.max(0.6, Math.min(1.6, zoom));
  const r = 11 * k;
  for (const c of charges) {
    const b = world.entities.get(c.building);
    if (!b || b.type !== 'building' || b.hp <= 0) continue;
    const left = Math.max(0, (c.at - world.tick) * DT);
    const frac = Math.min(1, left / BOMB_FUSE);
    const centre = buildingCenter(b);
    const s = tileToIso(centre.x, centre.y);
    const x = s.x;
    const y = s.y - 34 - b.size * 6;
    // the disc
    ctx.fillStyle = 'rgba(20,14,8,0.82)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // the fuse: a ring burning down from the top, its spark flickering at the end
    ctx.strokeStyle = 'rgba(214,84,60,0.95)';
    ctx.lineWidth = 2.5 * k;
    ctx.beginPath();
    ctx.arc(x, y, r - 1.5 * k, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
    const end = -Math.PI / 2 + frac * Math.PI * 2;
    const flicker = 0.7 + 0.3 * Math.sin(now / 60);
    ctx.fillStyle = `rgba(255,214,120,${flicker})`;
    ctx.beginPath();
    ctx.arc(x + Math.cos(end) * (r - 1.5 * k), y + Math.sin(end) * (r - 1.5 * k), 2.2 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#efe4c8';
    ctx.font = `600 ${Math.round(11 * k)}px "Palatino Linotype", Palatino, Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.ceil(left)), x, y + 0.5 * k);
  }
}
