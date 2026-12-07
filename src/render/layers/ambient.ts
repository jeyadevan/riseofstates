/**
 * Ambient life drawn live in iso space: banners that ripple in the wind,
 * smoke curling from chimneys and hearths, and birds wheeling over the land.
 */
import { hash01, mix } from '../art/paint';
import { tileToIso } from '../iso';

// ── banners ────────────────────────────────────────────────────────────────

/** A banner hanging from the pole top at (x, y), flying to the right, `w` iso px long. */
export function drawBanner(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, fill: string, seed: number, t: number): void {
  const n = 6;
  const h = w * 0.62;
  const top: number[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    top.push(Math.sin(t * 5.2 + seed - f * 4.2) * 1.4 * f - f * 1.2);
  }
  for (let i = 0; i < n; i++) {
    const x0 = x + (i / n) * w;
    const x1 = x + ((i + 1) / n) * w + 0.3;
    const y0 = y + (top[i] as number);
    const y1 = y + (top[i + 1] as number);
    // the cloth catches the light where it turns towards the sun
    const slope = ((top[i + 1] as number) - (top[i] as number)) * 0.9;
    ctx.fillStyle = slope < 0 ? mix(fill, '#ffffff', Math.min(0.35, -slope * 0.4)) : mix(fill, '#000000', Math.min(0.4, slope * 0.45));
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1, y1 + h);
    ctx.lineTo(x0, y0 + h);
    ctx.closePath();
    ctx.fill();
  }
}

// ── smoke ──────────────────────────────────────────────────────────────────

let puff: HTMLCanvasElement | null = null;

function puffSprite(): HTMLCanvasElement {
  if (puff) return puff;
  puff = document.createElement('canvas');
  puff.width = 32;
  puff.height = 32;
  const ctx = puff.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(206,204,200,0.95)');
    g.addColorStop(0.5, 'rgba(188,186,182,0.55)');
    g.addColorStop(1, 'rgba(170,168,164,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  }
  return puff;
}

/** A thin column of smoke rising from (x, y) and drifting downwind (to the right). */
export function drawChimneySmoke(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number, t: number): void {
  const img = puffSprite();
  const n = 8;
  const a0 = ctx.globalAlpha;
  for (let k = 0; k < n; k++) {
    const ph = (t * 0.16 + k / n + hash01(seed, 3)) % 1;
    const r = 2.2 + ph * 8;
    const px = x + ph * ph * 16 + Math.sin(ph * 5 + seed) * 1.5;
    const py = y - ph * 30;
    ctx.globalAlpha = a0 * 0.75 * (1 - ph) * Math.min(1, ph * 5);
    ctx.drawImage(img, px - r, py - r, r * 2, r * 2);
  }
  ctx.globalAlpha = a0;
}

/** A missile's exhaust trail: puffs that swell and fade along the recent flight path. */
export function drawTrail(ctx: CanvasRenderingContext2D, trail: readonly { x: number; y: number; t: number }[], now: number): void {
  const img = puffSprite();
  const a0 = ctx.globalAlpha;
  for (const p of trail) {
    const age = (now - p.t) / 2200;
    if (age >= 1) continue;
    const r = 3 + age * 14;
    ctx.globalAlpha = a0 * 0.8 * (1 - age);
    ctx.drawImage(img, p.x - r, p.y - r + age * 6, r * 2, r * 2);
  }
  ctx.globalAlpha = a0;
}

// ── birds ──────────────────────────────────────────────────────────────────

interface Flock {
  cx: number;
  cy: number;
  radius: number;
  speed: number;
  phase: number;
  count: number;
  alt: number;
}

/** A few small flocks circling slowly over the map. */
export class Birds {
  private flocks: Flock[] = [];

  constructor(mapW: number, mapH: number, seed = 1) {
    const n = Math.max(3, Math.round((mapW * mapH) / 2600));
    for (let i = 0; i < n; i++) {
      this.flocks.push({
        cx: 10 + hash01(seed, i, 1) * (mapW - 20),
        cy: 10 + hash01(seed, i, 2) * (mapH - 20),
        radius: 8 + hash01(seed, i, 3) * 16,
        speed: (0.018 + hash01(seed, i, 4) * 0.02) * (hash01(seed, i, 5) < 0.5 ? 1 : -1),
        phase: hash01(seed, i, 6) * Math.PI * 2,
        count: 3 + Math.floor(hash01(seed, i, 7) * 4),
        alt: 70 + hash01(seed, i, 8) * 50,
      });
    }
  }

  /** Draw under the iso transform; `view` is the visible iso rectangle. */
  draw(ctx: CanvasRenderingContext2D, view: { x0: number; y0: number; x1: number; y1: number }, t: number): void {
    const birds = new Path2D();
    const shadows = new Path2D();
    for (const f of this.flocks) {
      const a = f.phase + t * f.speed;
      for (let k = 0; k < f.count; k++) {
        // a loose V trailing behind the leader
        const lag = k * 0.035 * Math.sign(f.speed);
        const side = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.6;
        const tx = f.cx + Math.cos(a - lag) * (f.radius + side);
        const ty = f.cy + Math.sin(a - lag) * (f.radius + side);
        const g = tileToIso(tx, ty);
        const bx = g.x;
        const by = g.y - f.alt - Math.sin(t * 0.7 + k) * 3;
        if (bx < view.x0 - 20 || bx > view.x1 + 20 || by < view.y0 - 20 || by > view.y1 + f.alt + 20) continue;
        const flap = Math.sin(t * 9 + k * 1.7 + f.phase) * 2.2;
        birds.moveTo(bx - 4, by - flap);
        birds.quadraticCurveTo(bx - 2, by - 1.2, bx, by);
        birds.quadraticCurveTo(bx + 2, by - 1.2, bx + 4, by - flap);
        shadows.ellipse(g.x + 6, g.y, 2.6, 1.1, 0, 0, Math.PI * 2);
        shadows.closePath();
      }
    }
    ctx.save();
    ctx.fillStyle = 'rgba(20,24,10,0.13)';
    ctx.fill(shadows);
    ctx.strokeStyle = 'rgba(28,26,24,0.85)';
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    ctx.stroke(birds);
    ctx.restore();
  }
}
