/**
 * Farm looks and their animals. A farm's kind is sim state; how it looks is
 * the renderer's: a crop field beside water is a flooded paddy, inland a
 * grain field. Poultry and cattle farms have hens and cows drawn live each
 * frame, wandering their yard: pure functions of the farm and the clock, so
 * they hold no state and touch nothing in the sim.
 */
import { farmKindOf } from '../../sim/economy/farms';
import { hash01 } from '../art/paint';
import { ISO_HH, ISO_HW } from '../iso';
import { T_WATER } from '../../sim/map/tiles';
import type { Building, World } from '../../sim/world';

export type FarmVariant = 'grain' | 'paddy' | 'poultry' | 'cattle';

/** How a farm looks: its kind, and for a crop field whether water lies alongside it. */
export function farmVariant(world: World, b: Building): FarmVariant {
  const kind = farmKindOf(b);
  if (kind !== 'crops') return kind;
  const { width, height, terrain } = world.map;
  for (let y = b.ty - 1; y <= b.ty + b.size; y++)
    for (let x = b.tx - 1; x <= b.tx + b.size; x++) {
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const inside = x >= b.tx && x < b.tx + b.size && y >= b.ty && y < b.ty + b.size;
      if (!inside && terrain[y * width + x] === T_WATER) return 'paddy';
    }
  return 'grain';
}

/** The model to build for a look key: anything unknown (no key: an icon or ghost) is a grain field. */
export function farmLookOf(variant: string): FarmVariant {
  return variant === 'paddy' || variant === 'poultry' || variant === 'cattle' ? variant : 'grain';
}

// ── animals ─────────────────────────────────────────────────────────────────

type Herd = 'poultry' | 'cattle';

/** Where each kind's animals may roam, in tiles from the farm's corner (its model leaves this ground clear). */
export const LIVESTOCK_YARD: Record<Herd, { x0: number; z0: number; x1: number; z1: number }> = {
  poultry: { x0: 0.15, z0: 0.6, x1: 1.2, z1: 1.85 },
  cattle: { x0: 0.15, z0: 0.55, x1: 1.85, z1: 1.85 },
};

/** How each kind moves: a leg is a pause (pecking, grazing) then a walk to the next spot near home. */
const GAIT: Record<Herd, { leg: number; pause: number; reach: number; inset: number }> = {
  poultry: { leg: 2.6, pause: 0.55, reach: 0.3, inset: 0.05 },
  cattle: { leg: 9, pause: 0.7, reach: 0.42, inset: 0.14 },
};

/** How many animals are out: none until the farm stands; a few more for every hand at work. */
export function livestockCount(variant: FarmVariant, workers: number, progress: number): number {
  if (progress < 1) return 0;
  const w = Math.max(0, Math.min(workers, 4));
  if (variant === 'poultry') return 5 + 2 * w;
  if (variant === 'cattle') return 2 + w;
  return 0;
}

export interface AnimalPose {
  /** Position in tiles from the farm's corner. */
  x: number;
  z: number;
  /** Facing screen-left. */
  left: boolean;
  /** Head down: pecking or grazing. */
  feeding: boolean;
}

/** Animal `i` of the farm `seed`, at time `t` seconds: a pure function, so no state is kept between frames. */
export function animalAt(variant: Herd, seed: number, i: number, t: number): AnimalPose {
  const yard = LIVESTOCK_YARD[variant];
  const g = GAIT[variant];
  const lo = { x: yard.x0 + g.inset, z: yard.z0 + g.inset };
  const hi = { x: yard.x1 - g.inset, z: yard.z1 - g.inset };
  const home = { x: lo.x + hash01(seed, i, 1) * (hi.x - lo.x), z: lo.z + hash01(seed, i, 2) * (hi.z - lo.z) };
  const spot = (leg: number) => ({
    x: Math.min(hi.x, Math.max(lo.x, home.x + (hash01(seed, i, leg * 2 + 11) - 0.5) * 2 * g.reach)),
    z: Math.min(hi.z, Math.max(lo.z, home.z + (hash01(seed, i, leg * 2 + 12) - 0.5) * 2 * g.reach)),
  });
  const u = t / g.leg + hash01(seed, i, 3) * 7;
  const leg = Math.floor(u);
  const f = u - leg;
  const from = spot(leg);
  const to = spot(leg + 1);
  if (f < g.pause) return { x: from.x, z: from.z, left: from.x - from.z > to.x - to.z, feeding: true };
  const s = (f - g.pause) / (1 - g.pause);
  const e = s * s * (3 - 2 * s);
  return { x: from.x + (to.x - from.x) * e, z: from.z + (to.z - from.z) * e, left: to.x - to.z < from.x - from.z, feeding: false };
}

const HEN_COATS = ['#f2efe6', '#f2efe6', '#a8653a', '#7d6a58'];
const COW_COATS = ['#7a4a2c', '#2d2a27', '#c49a6a', '#8a5a36'];

/** Draw a farm's animals; (isoX, isoY) is the farm's corner tile in iso pixels. */
export function drawLivestock(ctx: CanvasRenderingContext2D, variant: FarmVariant, isoX: number, isoY: number, count: number, seed: number, t: number): void {
  if (count <= 0 || (variant !== 'poultry' && variant !== 'cattle')) return;
  const herd: { sx: number; sy: number; a: AnimalPose; i: number }[] = [];
  for (let i = 0; i < count; i++) {
    const a = animalAt(variant, seed, i, t);
    herd.push({ sx: isoX + (a.x - a.z) * ISO_HW, sy: isoY + (a.x + a.z) * ISO_HH, a, i });
  }
  herd.sort((p, q) => p.sy - q.sy);
  for (const h of herd) {
    if (variant === 'poultry') drawHen(ctx, h.sx, h.sy, h.a, HEN_COATS[Math.floor(hash01(seed, h.i, 4) * HEN_COATS.length)] ?? '#f2efe6', t + h.i);
    else drawCow(ctx, h.sx, h.sy, h.a, COW_COATS[Math.floor(hash01(seed, h.i, 4) * COW_COATS.length)] ?? '#7a4a2c', hash01(seed, h.i, 5) < 0.5, t + h.i * 1.7);
  }
}

function drawHen(ctx: CanvasRenderingContext2D, x: number, y: number, a: AnimalPose, coat: string, t: number): void {
  const d = a.left ? -1 : 1;
  ctx.fillStyle = 'rgba(20,14,6,0.25)';
  ctx.beginPath();
  ctx.ellipse(x, y, 2.6, 1.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.ellipse(x, y - 2.2, 2.3, 1.7, 0, 0, Math.PI * 2);
  ctx.fill();
  // tail up behind, head forward: bobbing down to the ground while pecking
  ctx.beginPath();
  ctx.ellipse(x - d * 2, y - 3.4, 0.9, 1.2, d * 0.5, 0, Math.PI * 2);
  ctx.fill();
  const peck = a.feeding ? Math.max(0, Math.sin(t * 9)) : 0;
  const hx = x + d * (2.1 + peck * 0.4);
  const hy = y - 3.6 + peck * 2.6;
  ctx.beginPath();
  ctx.arc(hx, hy, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c8392c';
  ctx.fillRect(hx - 0.4, hy - 1.6, 0.9, 0.8);
  ctx.fillStyle = '#e0a640';
  ctx.fillRect(hx + d * 0.8 - (d < 0 ? 0.7 : 0), hy - 0.2, 0.7, 0.5);
}

function drawCow(ctx: CanvasRenderingContext2D, x: number, y: number, a: AnimalPose, coat: string, patched: boolean, t: number): void {
  const d = a.left ? -1 : 1;
  ctx.fillStyle = 'rgba(20,14,6,0.28)';
  ctx.beginPath();
  ctx.ellipse(x, y, 7, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  // legs, a little apart, swinging while it walks
  const step = a.feeding ? 0 : Math.sin(t * 6) * 1;
  ctx.strokeStyle = '#2a211a';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [lx, sw] of [[-3.8, step], [-2.6, -step], [2.6, step], [3.8, -step]] as const) {
    ctx.moveTo(x + lx * d, y - 3);
    ctx.lineTo(x + lx * d + sw * 0.5, y - 0.2);
  }
  ctx.stroke();
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.ellipse(x, y - 5, 5.6, 2.8, 0, 0, Math.PI * 2);
  ctx.fill();
  if (patched) {
    ctx.fillStyle = '#efebe2';
    ctx.beginPath();
    ctx.ellipse(x - d * 1.5, y - 5.4, 2, 1.4, 0.3, 0, Math.PI * 2);
    ctx.ellipse(x + d * 2.4, y - 4.4, 1.3, 1, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // head: down in the grass while grazing, up while walking
  const hy = a.feeding ? y - 2.2 + Math.sin(t * 1.3) * 0.4 : y - 6.4;
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.ellipse(x + d * 6.3, hy, 1.9, 1.4, d * (a.feeding ? 0.8 : 0.2), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d9c9b4';
  ctx.fillRect(x + d * 7.2 - (d < 0 ? 1.3 : 0), hy - 2, 1.3, 0.9);
  // the tail, flicking now and then
  const flick = Math.sin(t * 0.9) > 0.85 ? Math.sin(t * 14) * 1.6 : 0;
  ctx.strokeStyle = coat;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x - d * 5.5, y - 5.6);
  ctx.lineTo(x - d * (6.1 + flick * 0.3), y - 2.6 + flick * 0.2);
  ctx.stroke();
}
