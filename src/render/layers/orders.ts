/**
 * Feedback for the player's orders:
 *  - a marker that closes in on the spot a right-click sent units to, and fades;
 *  - the building or unit they were sent at: its corners lock on, flashing,
 *    and while selected units are attacking it a red marker hangs over it
 *    (gold corners on a site selected citizens are working);
 *  - where selected units are bound, a small mark on the ground;
 *  - with fishing boats selected, every fishing ground ringed, the one under
 *    the pointer lit and the ones they fish marked;
 *  - while an Oil Well is being placed, every oil seep ringed, the ones it
 *    would draw from lit.
 * Reads world and view state only.
 */
import { BUILDING_DEFS, UNIT_DEFS } from '../../sim/config';
import { oilSeeps, seepFeeds } from '../../sim/map/seeps';
import { UNIT_HEIGHT } from '../art/units';
import { groundEllipse, ISO_HH, tileToIso } from '../iso';
import type { EntityId } from '../../sim/types';
import type { Building, Entity, Shoal, Unit, World } from '../../sim/world';
import type { Fog } from '../fog';
import type { ViewBounds } from './overlays';

export type PingKind = 'move' | 'attack' | 'work' | 'fish';

/** One order given: where, and at what (0 = a spot on the ground). `at` is the frame clock in ms. */
export interface OrderPing {
  kind: PingKind;
  x: number;
  y: number;
  target: EntityId;
  at: number;
}

/** How long an order's marker shows (ms). */
export const PING_MS = 900;

const RGB: Record<PingKind, string> = { move: '150,230,120', attack: '236,78,58', work: '242,200,90', fish: '110,214,236' };
const DARK = 'rgba(10,8,4,';

function rgba(kind: PingKind, a: number): string {
  return `rgba(${RGB[kind]},${Math.max(0, Math.min(1, a))})`;
}

/** Stroke the current path twice: a dark edge under the colour, so it reads on grass, sand and snow alike. */
function edged(ctx: CanvasRenderingContext2D, color: string, width: number, alpha: number): void {
  ctx.strokeStyle = `${DARK}${0.55 * alpha})`;
  ctx.lineWidth = width + 2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// ── Ground marks ─────────────────────────────────────────────────────────────
// All of it is drawn in the upright pass (iso transform), as ellipses lying
// on the ground: a circle drawn in ground space would come out with its line
// half as thick front and back.

/** A ring lying on the ground round tile point (x, y), `r` tiles across. */
function groundRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const p = tileToIso(x, y);
  const e = groundEllipse(r);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, e.rx, e.ry, 0, 0, Math.PI * 2);
}

/** Markers on spots sent to: two rings closing in on the point, and a dot at its heart. Drawn over everything, so trees cannot hide it. */
export function drawGroundPings(ctx: CanvasRenderingContext2D, pings: readonly OrderPing[], zoom: number, now: number): void {
  const w = Math.max(1.8, 2.6 / zoom);
  for (const p of pings) {
    if (p.target) continue; // a target is marked on the thing itself
    const t = (now - p.at) / PING_MS;
    if (t < 0 || t >= 1) continue;
    const fade = 1 - t * t;
    for (const lag of [0, 0.2]) {
      const s = Math.max(0, Math.min(1, (t - lag) / (1 - lag)));
      const close = 1 - (1 - s) ** 3;
      groundRing(ctx, p.x, p.y, 1.3 - 0.85 * close);
      edged(ctx, rgba(p.kind, fade * (lag ? 0.75 : 1)), lag ? w * 0.8 : w, fade);
    }
    groundRing(ctx, p.x, p.y, 0.14);
    ctx.fillStyle = rgba(p.kind, fade);
    ctx.fill();
  }
}

/** Where the selected units are bound (a move or an attack-move): a small diamond on the ground, one per destination. */
export function drawDestinations(ctx: CanvasRenderingContext2D, world: World, selection: ReadonlySet<number>, localPlayer: number, zoom: number): void {
  const seen = new Set<string>();
  for (const id of selection) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.owner !== localPlayer || u.garrisonedIn) continue;
    const o = u.order;
    if (o.type !== 'move' && o.type !== 'attackMove') continue;
    if ((o.x - u.x) ** 2 + (o.y - u.y) ** 2 < 1) continue; // there already
    const key = `${o.x},${o.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const kind: PingKind = o.type === 'move' ? 'move' : 'attack';
    const r = 0.36;
    const pts = [tileToIso(o.x - r, o.y - r), tileToIso(o.x + r, o.y - r), tileToIso(o.x + r, o.y + r), tileToIso(o.x - r, o.y + r)];
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.fillStyle = rgba(kind, 0.25);
    ctx.fill();
    edged(ctx, rgba(kind, 0.75), Math.max(1.3, 1.8 / zoom), 0.75);
  }
}

/** The ring round a fishing ground (tiles). */
const SHOAL_RING = 1.7;

/**
 * With fishing boats selected: every fishing ground in view ringed (dashed),
 * the ones the selected boats fish marked solid with a ring at the heart, the
 * one under the pointer lit. Drawn under the fish and the boats.
 */
export function drawShoalMarks(
  ctx: CanvasRenderingContext2D,
  world: World,
  selection: ReadonlySet<number>,
  localPlayer: number,
  hover: number,
  view: ViewBounds,
  zoom: number,
  now: number,
): void {
  const fished = new Set<number>();
  let boats = 0;
  for (const id of selection) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.owner !== localPlayer || u.kind !== 'fishingBoat') continue;
    boats++;
    if (u.order.type === 'fish') fished.add(u.order.shoal);
  }
  if (boats === 0) return;
  const w = Math.max(1.5, 2.2 / zoom);
  const pulse = 0.5 + 0.5 * Math.sin(now / 220);
  for (let i = 0; i < world.shoals.length; i++) {
    const s = world.shoals[i] as Shoal;
    if (s.x < view.x0 - 2 || s.x > view.x1 + 2 || s.y < view.y0 - 2 || s.y > view.y1 + 2) continue;
    const lit = i === hover;
    const mine = fished.has(i);
    groundRing(ctx, s.x, s.y, SHOAL_RING * (lit ? 1.08 : 1));
    if (lit || mine) {
      ctx.fillStyle = rgba('fish', lit ? 0.16 + 0.1 * pulse : 0.12);
      ctx.fill();
      edged(ctx, rgba('fish', lit ? 0.75 + 0.25 * pulse : 0.9), lit ? w * 1.5 : w * 1.2, 1);
    } else {
      ctx.setLineDash([8, 6]);
      edged(ctx, rgba('fish', 0.7), w, 0.6);
      ctx.setLineDash([]);
    }
    if (mine) {
      // a small ring at the heart: the ground these boats are working
      groundRing(ctx, s.x, s.y, 0.45);
      edged(ctx, rgba('fish', 0.95), w, 1);
    }
  }
}

/** The ring round an oil seep, beyond its own size (tiles). */
const SEEP_MARGIN = 0.8;
const OIL_RGB = '240,150,60';

/**
 * While an Oil Well is being placed (`ghost`): every oil seep the player has
 * seen ringed (dashed), and those the well where it stands would draw from
 * lit, so the seeps are easy to find. Drawn under the buildings and units.
 */
export function drawSeepMarks(
  ctx: CanvasRenderingContext2D,
  world: World,
  fog: Fog,
  ghost: { kind: string; tx: number; ty: number } | null,
  view: ViewBounds,
  zoom: number,
  now: number,
): void {
  if (!ghost || ghost.kind !== 'oilWell') return;
  const size = BUILDING_DEFS.oilWell.size;
  const w = Math.max(1.5, 2.2 / zoom);
  const pulse = 0.5 + 0.5 * Math.sin(now / 220);
  for (const s of oilSeeps(world.map)) {
    const reach = s.r + SEEP_MARGIN;
    if (s.x < view.x0 - reach || s.x > view.x1 + reach || s.y < view.y0 - reach || s.y > view.y1 + reach) continue;
    if (fog.enabled && !s.tiles.some((i) => fog.explored[i])) continue;
    const lit = seepFeeds(world.map, s, ghost.tx, ghost.ty, size);
    groundRing(ctx, s.x, s.y, reach * (lit ? 1.08 : 1));
    if (lit) {
      ctx.fillStyle = `rgba(${OIL_RGB},${0.16 + 0.1 * pulse})`;
      ctx.fill();
      edged(ctx, `rgba(${OIL_RGB},${0.75 + 0.25 * pulse})`, w * 1.5, 1);
    } else {
      ctx.setLineDash([8, 6]);
      edged(ctx, `rgba(${OIL_RGB},0.8)`, w, 0.7);
      ctx.setLineDash([]);
    }
  }
}

// ── Targets ────────────────────────────────────────────────────────────────

/** Corner brackets round a building's footprint (left, right and front corners: the back one is behind it), pushed out by `spread`. */
function footprintBrackets(ctx: CanvasRenderingContext2D, b: Building, spread: number, color: string, width: number, alpha: number): void {
  const n = b.size;
  const c = tileToIso(b.tx + n / 2, b.ty + n / 2);
  const corners = [tileToIso(b.tx + n, b.ty), tileToIso(b.tx + n, b.ty + n), tileToIso(b.tx, b.ty + n)];
  const k = 0.3; // bracket arm, a share of the edge
  for (const p of corners) {
    const px = c.x + (p.x - c.x) * spread;
    const py = c.y + (p.y - c.y) * spread;
    // arms run along the two edges meeting at this corner, toward the corners either side of it:
    // in iso space those lie at the centre ± (the corner's offset turned a quarter, x doubled, y halved)
    const toCentreX = c.x - px;
    const toCentreY = c.y - py;
    const ax = (toCentreX + toCentreY * 2) * k;
    const ay = (toCentreY - toCentreX / 2) * k;
    const bx = (toCentreX - toCentreY * 2) * k;
    const by = (toCentreY + toCentreX / 2) * k;
    ctx.beginPath();
    ctx.moveTo(px + ax, py + ay);
    ctx.lineTo(px, py);
    ctx.lineTo(px + bx, py + by);
    edged(ctx, color, width, alpha);
  }
}

/** A ring on the ground under a unit, a little wider than its selection ring, times `spread`. */
function unitRing(ctx: CanvasRenderingContext2D, u: Unit, x: number, y: number, spread: number, color: string, width: number, alpha: number): void {
  const p = tileToIso(x, y);
  const r = groundEllipse(Math.max(0.45, UNIT_DEFS[u.kind].radius) * 1.75 * spread);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, r.rx, r.ry, 0, 0, Math.PI * 2);
  edged(ctx, color, width, alpha);
}

/** A downward chevron hanging over a target, bobbing. */
function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, alpha: number, now: number): void {
  const bob = Math.sin(now / 200) * 3;
  const top = y - 10 + bob;
  const s = 10.5; // half its width
  ctx.beginPath();
  ctx.moveTo(x - s, top - s);
  ctx.lineTo(x, top);
  ctx.lineTo(x + s, top - s);
  ctx.lineTo(x + s * 0.45, top - s);
  ctx.lineTo(x, top - s * 0.55);
  ctx.lineTo(x - s * 0.45, top - s);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.fill();
  ctx.strokeStyle = `${DARK}0.75)`;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Above a target: over a building's health bar, or a unit's head. */
function above(e: Building | Unit, ux: number, uy: number): { x: number; y: number } {
  if (e.type === 'building') {
    const n = e.size;
    const p = tileToIso(e.tx, e.ty);
    return { x: p.x, y: p.y + n * ISO_HH - (e.kind === 'farm' ? 22 : 44 + n * 4) - 8 };
  }
  const p = tileToIso(ux, uy);
  return { x: p.x, y: p.y - UNIT_HEIGHT[e.kind] - 14 };
}

/**
 * The things orders were given against: each new target locks on (its
 * corners close in, flashing); while selected own units attack something, it
 * keeps red corners and a red marker over it; a site selected citizens work
 * keeps gold corners.
 */
export function drawTargetMarks(
  ctx: CanvasRenderingContext2D,
  world: World,
  pings: readonly OrderPing[],
  selection: ReadonlySet<number>,
  localPlayer: number,
  alpha: number,
  zoom: number,
  now: number,
  shows: (e: Entity) => boolean,
): void {
  const w = Math.max(1.8, 2.6 / zoom);
  const pos = (e: Unit) => ({ x: e.px + (e.x - e.px) * alpha, y: e.py + (e.y - e.py) * alpha });
  const mark = (e: Entity, kind: PingKind, spread: number, a: number) => {
    if (e.type === 'building') footprintBrackets(ctx, e, spread, rgba(kind, a), w, a);
    else {
      const p = pos(e);
      unitRing(ctx, e, p.x, p.y, spread, rgba(kind, a), w, a);
    }
  };
  // standing orders of the selection
  const held = new Map<EntityId, PingKind>();
  for (const id of selection) {
    const u = world.entities.get(id);
    if (!u || u.type !== 'unit' || u.owner !== localPlayer) continue;
    const o = u.order;
    if (o.type === 'attack' || o.type === 'sabotage' || o.type === 'bribe') held.set(o.target, 'attack');
    else if ((o.type === 'gather' || o.type === 'construct') && !held.has(o.site)) held.set(o.site, 'work');
  }
  for (const [id, kind] of held) {
    const e = world.entities.get(id);
    if (!e || (e.type === 'unit' && e.garrisonedIn) || !shows(e)) continue;
    mark(e, kind, 1.12, kind === 'attack' ? 0.9 : 0.75);
    if (kind === 'attack') {
      const p = e.type === 'unit' ? pos(e) : { x: 0, y: 0 };
      const top = above(e, p.x, p.y);
      chevron(ctx, top.x, top.y, rgba('attack', 1), 0.95, now);
    }
  }
  // fresh orders: the target's corners close in from wide, flashing three times
  for (const p of pings) {
    if (!p.target) continue;
    const t = (now - p.at) / PING_MS;
    if (t < 0 || t >= 1) continue;
    const e = world.entities.get(p.target);
    if (!e || (e.type === 'unit' && e.garrisonedIn) || !shows(e)) continue;
    const close = 1 - (1 - Math.min(1, t * 2.2)) ** 3;
    const flash = Math.floor(t * 6) % 2 === 0 ? 1 : 0.35;
    mark(e, p.kind, 1.7 - 0.55 * close, flash * (1 - t * 0.6));
  }
}