/**
 * Procedural art toolkit: cached sprite canvases, colour shading, and
 * isometric solids (boxes, roofs, towers) drawn in a local tile frame.
 *
 * Every object is painted once into an offscreen canvas at SPRITE_SCALE×
 * resolution and then blitted, so the per-frame cost is one drawImage.
 */
import { ISO_HH, ISO_HW } from '../iso';

/** Sprites are painted at this multiple of zoom-1 size so they stay crisp at zoom 2. */
export const SPRITE_SCALE = 2;

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Size in iso pixels (zoom 1). */
  w: number;
  h: number;
  /** The anchor (ground point) inside the sprite, in iso pixels. */
  ax: number;
  ay: number;
  /** Modelled buildings: banner pole tops (iso px from the anchor, banner width) for animated flags. */
  flags?: [number, number, number][];
  /** Modelled buildings: chimney and hearth tops (iso px from the anchor) that smoke. */
  smoke?: [number, number][];
}

/** Paint a sprite. `draw` receives a context whose origin is the anchor, in iso pixels. */
export function makeSprite(w: number, h: number, ax: number, ay: number, draw: (ctx: CanvasRenderingContext2D) => void): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * SPRITE_SCALE);
  canvas.height = Math.ceil(h * SPRITE_SCALE);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(SPRITE_SCALE, SPRITE_SCALE);
    ctx.translate(ax, ay);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    draw(ctx);
  }
  return { canvas, w, h, ax, ay };
}

/** Blit a sprite with its anchor at iso position (x, y). */
export function blit(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, flip = false): void {
  if (!flip) {
    ctx.drawImage(s.canvas, x - s.ax, y - s.ay, s.w, s.h);
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(-1, 1);
  ctx.drawImage(s.canvas, -s.ax, -s.ay, s.w, s.h);
  ctx.restore();
}

// ── Colour ─────────────────────────────────────────────────────────────────

export type RGB = [number, number, number];

export function hexRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbHex([r, g, b]: RGB): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Lighten (f > 0) towards white or darken (f < 0) towards black. */
export function shade(hex: string, f: number): string {
  const [r, g, b] = hexRgb(hex);
  if (f >= 0) return rgbHex([r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f]);
  return rgbHex([r * (1 + f), g * (1 + f), b * (1 + f)]);
}

export function mix(a: string, b: string, t: number): string {
  const x = hexRgb(a);
  const y = hexRgb(b);
  return rgbHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** Small deterministic hash → [0, 1). Render-only variety; never feeds the sim. */
export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a * 374761393 + b * 668265263 + c * 2246822519, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ── Iso solids in a local tile frame ───────────────────────────────────────
// u runs down-right, v down-left, h straight up (iso pixels). (0, 0, 0) is
// the sprite anchor.

export type Pt = [number, number];

export function P(u: number, v: number, h = 0): Pt {
  return [(u - v) * ISO_HW, (u + v) * ISO_HH - h];
}

export function poly(ctx: CanvasRenderingContext2D, pts: readonly Pt[], fill: string, stroke?: string, lw = 0.6): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function line(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, color: string, lw = 0.8): void {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

const EDGE = 'rgba(30,20,12,0.55)';

/** Soft ground shadow cast down-right from a footprint, `len` tiles long. */
export function shadow(ctx: CanvasRenderingContext2D, u0: number, v0: number, u1: number, v1: number, len: number, alpha = 0.28): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  poly(ctx, [P(u0, v1), P(u1, v1), P(u1 + len, v1 - len * 0.35), P(u1 + len, v0 - len * 0.35), P(u1, v0)], '#1a1408');
  ctx.restore();
}

/** A flat patch of ground over a footprint. */
export function pad(ctx: CanvasRenderingContext2D, u0: number, v0: number, u1: number, v1: number, color: string, edge?: string): void {
  poly(ctx, [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], color, edge, 0.7);
}

export interface BoxColors {
  /** The wall colour: the +v face uses it as-is, the +u face darker, the top lighter. */
  wall: string;
  top?: string;
}

/** A box from (u0, v0) to (u1, v1), between heights h0 and h1. */
export function box(ctx: CanvasRenderingContext2D, u0: number, v0: number, u1: number, v1: number, h0: number, h1: number, c: BoxColors): void {
  poly(ctx, [P(u0, v1, h0), P(u1, v1, h0), P(u1, v1, h1), P(u0, v1, h1)], c.wall, EDGE);
  poly(ctx, [P(u1, v0, h0), P(u1, v1, h0), P(u1, v1, h1), P(u1, v0, h1)], shade(c.wall, -0.26), EDGE);
  poly(ctx, [P(u0, v0, h1), P(u1, v0, h1), P(u1, v1, h1), P(u0, v1, h1)], c.top ?? shade(c.wall, 0.12), EDGE);
}

/** Windows (or doors) along the +v face of a box, between heights h0..h1. */
export function windowsV(ctx: CanvasRenderingContext2D, u0: number, u1: number, v: number, h0: number, h1: number, n: number, color: string): void {
  const span = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + span * (i + 0.3);
    const b = u0 + span * (i + 0.7);
    poly(ctx, [P(a, v, h0), P(b, v, h0), P(b, v, h1), P(a, v, h1)], color);
  }
}

/** Windows along the +u face of a box. */
export function windowsU(ctx: CanvasRenderingContext2D, u: number, v0: number, v1: number, h0: number, h1: number, n: number, color: string): void {
  const span = (v1 - v0) / n;
  for (let i = 0; i < n; i++) {
    const a = v0 + span * (i + 0.3);
    const b = v0 + span * (i + 0.7);
    poly(ctx, [P(u, a, h0), P(u, b, h0), P(u, b, h1), P(u, a, h1)], color);
  }
}

/** Gable roof over a box top at height h; the ridge runs along u (`alongU`) or v. */
export function gable(ctx: CanvasRenderingContext2D, u0: number, v0: number, u1: number, v1: number, h: number, rise: number, color: string, alongU: boolean, eave = 0.08): void {
  const a0 = u0 - eave;
  const a1 = u1 + eave;
  const b0 = v0 - eave;
  const b1 = v1 + eave;
  if (alongU) {
    const vm = (v0 + v1) / 2;
    poly(ctx, [P(a0, b0, h), P(a1, b0, h), P(a1, vm, h + rise), P(a0, vm, h + rise)], shade(color, 0.14), EDGE);
    poly(ctx, [P(a0, vm, h + rise), P(a1, vm, h + rise), P(a1, b1, h), P(a0, b1, h)], color, EDGE);
    poly(ctx, [P(u1, v0, h), P(u1, v1, h), P(u1, vm, h + rise)], shade(color, -0.3), EDGE);
    line(ctx, P(a0, vm, h + rise), P(a1, vm, h + rise), shade(color, -0.35), 0.9);
  } else {
    const um = (u0 + u1) / 2;
    poly(ctx, [P(a0, b0, h), P(um, b0, h + rise), P(um, b1, h + rise), P(a0, b1, h)], shade(color, 0.14), EDGE);
    poly(ctx, [P(um, b0, h + rise), P(a1, b0, h), P(a1, b1, h), P(um, b1, h + rise)], shade(color, -0.22), EDGE);
    poly(ctx, [P(u0, v1, h), P(u1, v1, h), P(um, v1, h + rise)], shade(color, -0.08), EDGE);
    line(ctx, P(um, b0, h + rise), P(um, b1, h + rise), shade(color, -0.4), 0.9);
  }
}

/** Hip roof rising to a ridge (or a point when square). */
export function hip(ctx: CanvasRenderingContext2D, u0: number, v0: number, u1: number, v1: number, h: number, rise: number, color: string, eave = 0.08): void {
  const a0 = u0 - eave;
  const a1 = u1 + eave;
  const b0 = v0 - eave;
  const b1 = v1 + eave;
  const du = (a1 - a0) / 2;
  const dv = (b1 - b0) / 2;
  const inset = Math.min(du, dv);
  const r0: Pt = P(a0 + inset, b0 + inset, h + rise);
  const r1: Pt = P(a1 - inset, b1 - inset, h + rise);
  const rA: Pt = P(a1 - inset, b0 + inset, h + rise);
  const rB: Pt = P(a0 + inset, b1 - inset, h + rise);
  poly(ctx, [P(a0, b0, h), P(a1, b0, h), rA, r0], shade(color, 0.16), EDGE);
  poly(ctx, [P(a0, b0, h), r0, rB, P(a0, b1, h)], shade(color, 0.08), EDGE);
  poly(ctx, [P(a1, b0, h), P(a1, b1, h), r1, rA], shade(color, -0.26), EDGE);
  poly(ctx, [P(a0, b1, h), P(a1, b1, h), r1, rB], color, EDGE);
}

/** Crenellations along the visible top edges of a box. */
export function crenels(ctx: CanvasRenderingContext2D, u0: number, v0: number, u1: number, v1: number, h: number, color: string, step = 0.25): void {
  const t = 0.07;
  for (let u = u0; u < u1 - 0.01; u += step * 2) box(ctx, u, v1 - t, Math.min(u1, u + step), v1, h, h + 4, { wall: color });
  for (let v = v0; v < v1 - 0.01; v += step * 2) box(ctx, u1 - t, v, u1, Math.min(v1, v + step), h, h + 4, { wall: color });
}

/** Upright cylinder centred on (u, v) with ground radius r tiles. */
export function tower(ctx: CanvasRenderingContext2D, u: number, v: number, r: number, h0: number, h1: number, wall: string): void {
  const [cx, cy] = P(u, v);
  const rx = r * ISO_HW * Math.SQRT2;
  const ry = r * ISO_HH * Math.SQRT2;
  const g = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  g.addColorStop(0, shade(wall, 0.12));
  g.addColorStop(0.45, wall);
  g.addColorStop(1, shade(wall, -0.34));
  ctx.beginPath();
  ctx.ellipse(cx, cy - h0, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rx, cy - h1);
  ctx.ellipse(cx, cy - h1, rx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy - h1, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = shade(wall, 0.1);
  ctx.fill();
  ctx.stroke();
}

/** Conical roof on a tower top. */
export function cone(ctx: CanvasRenderingContext2D, u: number, v: number, r: number, h: number, rise: number, color: string): void {
  const [cx, cy] = P(u, v);
  const rx = r * ISO_HW * Math.SQRT2 * 1.12;
  const ry = r * ISO_HH * Math.SQRT2 * 1.12;
  const g = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
  g.addColorStop(0, shade(color, 0.15));
  g.addColorStop(0.5, color);
  g.addColorStop(1, shade(color, -0.35));
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy - h);
  ctx.ellipse(cx, cy - h, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx, cy - h - rise);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 0.6;
  ctx.stroke();
}

/** Dome on a drum top. */
export function dome(ctx: CanvasRenderingContext2D, u: number, v: number, r: number, h: number, color: string): void {
  const [cx, cy] = P(u, v);
  const rx = r * ISO_HW * Math.SQRT2;
  const ry = r * ISO_HH * Math.SQRT2;
  const g = ctx.createRadialGradient(cx - rx * 0.35, cy - h - rx * 0.6, rx * 0.1, cx, cy - h, rx * 1.2);
  g.addColorStop(0, shade(color, 0.35));
  g.addColorStop(0.6, color);
  g.addColorStop(1, shade(color, -0.4));
  ctx.beginPath();
  ctx.ellipse(cx, cy - h, rx, ry, 0, 0, Math.PI);
  ctx.ellipse(cx, cy - h, rx, rx * 0.95, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 0.6;
  ctx.stroke();
}

/** A pole with a pennant in `color`. */
export function flag(ctx: CanvasRenderingContext2D, u: number, v: number, h0: number, pole: number, color: string, wave = 0): void {
  const [x, y] = P(u, v, h0);
  line(ctx, [x, y], [x, y - pole], '#3a2c1e', 1);
  ctx.beginPath();
  ctx.moveTo(x, y - pole);
  ctx.quadraticCurveTo(x + 6, y - pole + 1 + wave, x + 11, y - pole + 2);
  ctx.lineTo(x + 10, y - pole + 7);
  ctx.quadraticCurveTo(x + 5, y - pole + 6 - wave, x, y - pole + 7);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = shade(color, -0.45);
  ctx.lineWidth = 0.5;
  ctx.stroke();
}

/** Columns along the +v face (a portico). */
export function columnsV(ctx: CanvasRenderingContext2D, u0: number, u1: number, v: number, h: number, n: number, color: string): void {
  for (let i = 0; i < n; i++) {
    const u = u0 + ((u1 - u0) * (i + 0.5)) / n;
    const [x, y] = P(u, v);
    ctx.fillStyle = shade(color, -0.2);
    ctx.fillRect(x - 1.6, y - h, 3.2, h);
    ctx.fillStyle = color;
    ctx.fillRect(x - 1.6, y - h, 1.8, h);
  }
}

/** A stack of logs lying along u. */
export function logs(ctx: CanvasRenderingContext2D, u: number, v: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const row = i < 3 ? 0 : 1;
    const k = row === 0 ? i : i - 3;
    const [x0, y0] = P(u, v + k * 0.13 + row * 0.06, 2.5 + row * 4);
    const [x1, y1] = P(u + 0.55, v + k * 0.13 + row * 0.06, 2.5 + row * 4);
    line(ctx, [x0, y0], [x1, y1], '#6b4a2b', 4);
    line(ctx, [x0, y0 - 0.8], [x1, y1 - 0.8], '#8d6840', 1.6);
    ctx.fillStyle = '#c9a872';
    ctx.beginPath();
    ctx.ellipse(x1, y1, 2, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A heap of rocks or ore. */
export function rocks(ctx: CanvasRenderingContext2D, u: number, v: number, color: string, n: number, seed: number): void {
  for (let i = 0; i < n; i++) {
    const du = (hash01(seed, i, 1) - 0.5) * 0.4;
    const dv = (hash01(seed, i, 2) - 0.5) * 0.4;
    const [x, y] = P(u + du, v + dv);
    const r = 2 + hash01(seed, i, 3) * 2.5;
    ctx.fillStyle = shade(color, -0.25);
    ctx.beginPath();
    ctx.ellipse(x + 0.6, y, r, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shade(color, hash01(seed, i, 4) * 0.2);
    ctx.beginPath();
    ctx.ellipse(x, y - 0.8, r * 0.85, r * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
