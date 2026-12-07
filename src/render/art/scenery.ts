/** Scenery sprites: conifers, broadleaf trees, bushes, boulders and mountain peaks. */
import { hash01, makeSprite, shade, type Sprite } from './paint';
import { scenerySprite3d } from '../studio';

export type SceneryKind = 'pine' | 'oak' | 'bush' | 'boulder' | 'peak';
export const VARIANTS: Record<SceneryKind, number> = { pine: 5, oak: 4, bush: 3, boulder: 4, peak: 9 };

const cache = new Map<string, Sprite>();

export function scenerySprite(kind: SceneryKind, variant: number): Sprite {
  const key = `${kind}|${variant}`;
  let s = cache.get(key);
  if (!s) {
    s = scenerySprite3d(kind, variant) ?? paint(kind, variant);
    cache.set(key, s);
  }
  return s;
}

function paint(kind: SceneryKind, v: number): Sprite {
  switch (kind) {
    case 'pine':
      return makeSprite(44, 70, 22, 62, (ctx) => pine(ctx, v));
    case 'oak':
      return makeSprite(50, 62, 25, 54, (ctx) => oak(ctx, v));
    case 'bush':
      return makeSprite(26, 20, 13, 14, (ctx) => bush(ctx, v));
    case 'boulder':
      return makeSprite(34, 26, 17, 18, (ctx) => boulder(ctx, v));
    case 'peak':
      return makeSprite(170, 136, 80, 100, (ctx) => peak(ctx, v));
  }
}

function treeShadow(ctx: CanvasRenderingContext2D, w: number): void {
  ctx.fillStyle = 'rgba(16,24,8,0.3)';
  ctx.beginPath();
  ctx.ellipse(w * 0.55, 1, w * 0.85, w * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
}

function pine(ctx: CanvasRenderingContext2D, v: number): void {
  const h = 34 + hash01(v, 1) * 18;
  const w = 9 + hash01(v, 2) * 3.5;
  const base = hash01(v, 3) > 0.5 ? '#2f5229' : '#35592b';
  treeShadow(ctx, w);
  ctx.fillStyle = '#4a3423';
  ctx.fillRect(-1.3, -7, 2.6, 7);
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const y0 = -5 - t * (h - 8);
    const tw = w * (1 - t * 0.7);
    const th = (h / tiers) * 1.55;
    ctx.fillStyle = shade(base, -0.2 + t * 0.12);
    ctx.beginPath();
    ctx.moveTo(-tw, y0);
    ctx.quadraticCurveTo(0, y0 + 2.5, tw, y0);
    ctx.lineTo(0.5, y0 - th);
    ctx.closePath();
    ctx.fill();
    // sunlit left flank
    ctx.fillStyle = shade(base, 0.12 + t * 0.12);
    ctx.beginPath();
    ctx.moveTo(-tw, y0);
    ctx.quadraticCurveTo(-tw * 0.4, y0 + 1.5, -tw * 0.05, y0 + 0.8);
    ctx.lineTo(0.3, y0 - th);
    ctx.closePath();
    ctx.fill();
  }
}

function oak(ctx: CanvasRenderingContext2D, v: number): void {
  const r = 9 + hash01(v, 4) * 4;
  const trunk = 9 + hash01(v, 5) * 5;
  const base = ['#4c6e2c', '#557530', '#4a6a34', '#5d7a2e'][v % 4] ?? '#4c6e2c';
  treeShadow(ctx, r);
  ctx.strokeStyle = '#4e3725';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0.4, -trunk);
  ctx.stroke();
  const blobs = 7;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < blobs; i++) {
      const a = (i / blobs) * Math.PI * 2 + v;
      const d = r * 0.55;
      const x = Math.cos(a) * d;
      const y = -trunk - r * 0.6 + Math.sin(a) * d * 0.7;
      const br = r * (0.5 + hash01(v, i, 7) * 0.2);
      ctx.fillStyle = pass === 0 ? shade(base, -0.25) : shade(base, 0.02 + (Math.cos(a + 2.3) + 1) * 0.1);
      ctx.beginPath();
      ctx.arc(x - pass * 1.2, y - pass * 1.4, br * (pass ? 0.78 : 1), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = shade(base, 0.28);
  ctx.beginPath();
  ctx.arc(-r * 0.3, -trunk - r * 1.05, r * 0.35, 0, Math.PI * 2);
  ctx.fill();
}

function bush(ctx: CanvasRenderingContext2D, v: number): void {
  const base = ['#5a7a32', '#6b8236', '#4f6e2e'][v % 3] ?? '#5a7a32';
  ctx.fillStyle = 'rgba(16,24,8,0.25)';
  ctx.beginPath();
  ctx.ellipse(2, 0.5, 6.5, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = shade(base, -0.15 + i * 0.09);
    ctx.beginPath();
    ctx.arc(-3 + i * 2 - (i === 3 ? 3 : 0), -2.5 - (i % 2) * 2 - (i === 3 ? 1.5 : 0), 3.2 - i * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function boulder(ctx: CanvasRenderingContext2D, v: number): void {
  const base = ['#968a72', '#8a8272', '#a08f6c', '#857a68'][v % 4] ?? '#968a72';
  ctx.fillStyle = 'rgba(20,16,8,0.28)';
  ctx.beginPath();
  ctx.ellipse(3, 0.5, 10, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const n = 2 + (v % 3);
  for (let i = 0; i < n; i++) {
    const x = (hash01(v, i, 1) - 0.5) * 14;
    const y = (hash01(v, i, 2) - 0.5) * 4;
    const r = 3.5 + hash01(v, i, 3) * 4;
    ctx.fillStyle = shade(base, -0.3);
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - r * 0.6, y - r * 1.1);
    ctx.lineTo(x + r * 0.3, y - r * 1.35);
    ctx.lineTo(x + r, y - r * 0.3);
    ctx.lineTo(x + r * 0.7, y + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = shade(base, 0.12);
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - r * 0.6, y - r * 1.1);
    ctx.lineTo(x + r * 0.3, y - r * 1.35);
    ctx.lineTo(x, y - r * 0.4);
    ctx.closePath();
    ctx.fill();
  }
}

function peak(ctx: CanvasRenderingContext2D, v: number): void {
  const rock = ['#8a8274', '#80796f', '#8e8373'][v % 3] ?? '#8a8274';
  const w = 50 + hash01(v, 2) * 12;
  ctx.fillStyle = 'rgba(20,16,10,0.22)';
  ctx.beginPath();
  ctx.ellipse(16, 4, w * 1.15, w * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  // two or three crags, back ones first
  const crags = 2 + (v % 2);
  for (let c = 0; c < crags; c++) {
    const main = c === crags - 1;
    const cx = main ? (hash01(v, 9) - 0.5) * 8 : (c === 0 ? -1 : 1) * (16 + hash01(v, c, 4) * 12);
    const h = main ? 46 + hash01(v, 1) * 40 : 28 + hash01(v, c, 5) * 20;
    const cw = main ? w * 0.9 : w * 0.6;
    crag(ctx, cx, main ? 6 : 0, cw, h, rock, v * 7 + c, h > 64);
  }
}

function crag(ctx: CanvasRenderingContext2D, cx: number, base: number, w: number, h: number, rock: string, seed: number, snow: boolean): void {
  const tip = cx + (hash01(seed, 3) - 0.5) * w * 0.25;
  const n = 9;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const j = i === 0 || i === n ? 0 : (hash01(seed, i, 6) - 0.5) * 6;
    // convex shoulders: the slope steepens away from the summit
    left.push([tip + (cx - w - tip) * t + j * 0.5, -h + (h + base) * Math.pow(t, 1.45) + j]);
    right.push([tip + (cx + w - tip) * t - j * 0.5, -h + (h + base) * Math.pow(t, 1.55) + j]);
  }
  const foot: [number, number] = [tip + (cx - tip) * 0.5 + w * 0.12, base + 3];
  const face = (pts: [number, number][], fill: CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineTo(foot[0], foot[1]);
    ctx.closePath();
    ctx.fill();
  };
  const gl = ctx.createLinearGradient(cx - w, -h, tip, base);
  gl.addColorStop(0, shade(rock, 0.2));
  gl.addColorStop(1, shade(rock, -0.02));
  face(left, gl);
  const gr = ctx.createLinearGradient(tip, -h, cx + w, base);
  gr.addColorStop(0, shade(rock, -0.25));
  gr.addColorStop(1, shade(rock, -0.42));
  face(right, gr);
  // gullies down the faces
  ctx.strokeStyle = 'rgba(40,34,28,0.3)';
  ctx.lineWidth = 0.9;
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    const sx = tip + (hash01(seed, i, 8) - 0.5) * 8;
    const sy = -h + h * 0.22 * t + 4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + (t - 0.5) * w * 0.7, sy + h * 0.45, sx + (t - 0.5) * w * 1.5, base - 3);
    ctx.stroke();
  }
  if (!snow) return;
  // snow follows the ridge down to an uneven line
  const k = 4;
  const lowL = left.slice(0, k + 1);
  const lowR = right.slice(0, k + 1);
  ctx.fillStyle = '#eef1f2';
  ctx.beginPath();
  lowL.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  const [lx, ly] = lowL[k] as [number, number];
  const [rx, ry] = lowR[k] as [number, number];
  const steps = 6;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = lx + (rx - lx) * t;
    const y = ly + (ry - ly) * t - (i % 2 ? h * 0.12 : -h * 0.04) - Math.sin(t * Math.PI) * h * 0.05;
    ctx.lineTo(x, y);
  }
  for (let i = k; i >= 0; i--) {
    const p = lowR[i] as [number, number];
    ctx.lineTo(p[0], p[1]);
  }
  ctx.closePath();
  ctx.fill();
  // the shaded side of the snow
  ctx.fillStyle = 'rgba(140,156,172,0.5)';
  ctx.beginPath();
  ctx.moveTo(tip, -h);
  for (let i = 1; i <= k; i++) {
    const p = lowR[i] as [number, number];
    ctx.lineTo(p[0], p[1]);
  }
  ctx.lineTo(tip + (rx - tip) * 0.3, ry - h * 0.12);
  ctx.closePath();
  ctx.fill();
}
