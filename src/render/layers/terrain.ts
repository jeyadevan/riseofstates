/**
 * Terrain layer: the ground plane is painted once into an offscreen image —
 * soft, noise-warped transitions between terrain kinds, beaches and depth
 * shading on water, sunlit relief on hills and mountains — then drawn each
 * frame under the isometric ground transform with a fine grain texture laid
 * over it so the ground stays crisp when zoomed in.
 */
import { T_FOREST, T_GRASS, T_HILLS, T_MOUNTAIN, T_OIL, T_WATER, type TileMap } from '../../sim/map/tiles';
import { hash01, hexRgb, type RGB } from '../art/paint';

/** Pixels per tile in the baked image. */
const BAKE_PX = 8;

/** Flat colours per terrain, used by the minimap and start-screen preview. */
export const TERRAIN_COLORS: Record<number, string> = {
  [T_GRASS]: '#879a48',
  [T_FOREST]: '#3f6230',
  [T_HILLS]: '#a3936a',
  [T_MOUNTAIN]: '#7e786e',
  [T_WATER]: '#3a77a0',
  [T_OIL]: '#5a5240',
};

/** Oil seeps: dry, tar-stained earth with dark pools. */
const OIL_DIRT: RGB = [128, 116, 84];
const OIL_TAR: RGB = [34, 31, 27];

// ── Value noise (render-only) ──────────────────────────────────────────────
const LATTICE = (() => {
  const a = new Float32Array(256 * 256);
  for (let i = 0; i < a.length; i++) a[i] = hash01(i, 917);
  return a;
})();

function vnoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255;
  const y0 = (yi & 255) << 8;
  const x1 = (xi + 1) & 255;
  const y1 = ((yi + 1) & 255) << 8;
  const a = LATTICE[y0 + x0] as number;
  const b = LATTICE[y0 + x1] as number;
  const c = LATTICE[y1 + x0] as number;
  const d = LATTICE[y1 + x1] as number;
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function smooth01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

const C = {
  lush: hexRgb('#6f8d38'),
  dry: hexRgb('#a8a057'),
  meadow: hexRgb('#87a046'),
  forest: hexRgb('#3c5a29'),
  forest2: hexRgb('#55692f'),
  hills: hexRgb('#b3a06a'),
  hillRock: hexRgb('#a39478'),
  mountain: hexRgb('#7c7569'),
  sand: hexRgb('#cdbd8c'),
  shallow: hexRgb('#5fa3ad'),
  deep: hexRgb('#22557d'),
};

/** Bilinear sample of a per-tile field at tile coordinates (x, y), tile centres at +0.5. */
function sampleField(f: Float32Array, W: number, H: number, x: number, y: number): number {
  const gx = x - 0.5;
  const gy = y - 0.5;
  let x0 = Math.floor(gx);
  let y0 = Math.floor(gy);
  const tx = gx - x0;
  const ty = gy - y0;
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  x0 = x0 < 0 ? 0 : x0 >= W ? W - 1 : x0;
  x1 = x1 < 0 ? 0 : x1 >= W ? W - 1 : x1;
  y0 = y0 < 0 ? 0 : y0 >= H ? H - 1 : y0;
  y1 = y1 < 0 ? 0 : y1 >= H ? H - 1 : y1;
  const a = f[y0 * W + x0] as number;
  const b = f[y0 * W + x1] as number;
  const c = f[y1 * W + x0] as number;
  const d = f[y1 * W + x1] as number;
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Scratch output of the colour helpers below (kept module-level so the bake loop stays fast). */
const OUT: [number, number, number] = [0, 0, 0];

/** Colour of a land terrain at a pixel, into OUT. */
function landColor(t: number, nLow: number, nMid: number, nHi: number): void {
  let a: RGB;
  let b: RGB;
  let k: number;
  if (t === T_FOREST) {
    a = C.forest;
    b = C.forest2;
    k = nMid * 0.8;
  } else if (t === T_HILLS) {
    a = C.hills;
    b = C.hillRock;
    k = smooth01(nMid * 1.4 - 0.4) * 0.7;
  } else if (t === T_MOUNTAIN) {
    a = C.mountain;
    b = C.hillRock;
    k = nHi * 0.6;
  } else if (t === T_OIL) {
    a = OIL_DIRT;
    b = OIL_TAR;
    k = smooth01((nMid * 0.85 + nLow * 0.4 - 0.7) * 3.2) * 0.9;
  } else {
    const d = smooth01((nLow - 0.42) * 3.2);
    const m = smooth01((nMid - 0.6) * 4) * 0.5;
    OUT[0] = (C.lush[0] + (C.dry[0] - C.lush[0]) * d) * (1 - m) + C.meadow[0] * m;
    OUT[1] = (C.lush[1] + (C.dry[1] - C.lush[1]) * d) * (1 - m) + C.meadow[1] * m;
    OUT[2] = (C.lush[2] + (C.dry[2] - C.lush[2]) * d) * (1 - m) + C.meadow[2] * m;
    return;
  }
  OUT[0] = a[0] + (b[0] - a[0]) * k;
  OUT[1] = a[1] + (b[1] - a[1]) * k;
  OUT[2] = a[2] + (b[2] - a[2]) * k;
}

/** Water colour from distance to shore (tiles) and the shoreline share `edge`, into OUT. */
function waterColor(dist: number, fx: number, fy: number, edge: number): void {
  const depth = smooth01((dist - 0.6) / 3.2);
  const ripple = 1 + (vnoise(fx * 1.6, fy * 4.5) - 0.5) * 0.12;
  const foam = (1 - smooth01((edge - 0.5) / 0.09)) * 0.55;
  let r = (C.shallow[0] + (C.deep[0] - C.shallow[0]) * depth) * ripple;
  let g = (C.shallow[1] + (C.deep[1] - C.shallow[1]) * depth) * ripple;
  let b = (C.shallow[2] + (C.deep[2] - C.shallow[2]) * depth) * ripple;
  r += (236 - r) * foam;
  g += (240 - g) * foam;
  b += (232 - b) * foam;
  OUT[0] = r;
  OUT[1] = g;
  OUT[2] = b;
}

/** Direction towards the sun on the ground (x, y) and up, matching the model studio. */
const SUN_X = -0.62;
const SUN_Y = 0.32;
const SUN_UP = 0.95;

/**
 * Per-pixel light for the baked ground. A height field is built from the
 * terrain (rolling hills, raised mountain flanks, banks sloping down into
 * water), lit with the studio's sun, and shadowed by marching towards the sun.
 * Flat open ground comes out at 1.
 */
function reliefShade(W: number, H: number, terrain: Uint8Array | number[], relief: Float32Array, waterDist: Float32Array): Float32Array {
  const PW = W * BAKE_PX;
  const PH = H * BAKE_PX;
  // distance from water, in tiles, for the banks
  const landDist = new Float32Array(W * H).fill(99);
  const queue: number[] = [];
  for (let i = 0; i < W * H; i++)
    if (terrain[i] === T_WATER) {
      landDist[i] = 0;
      queue.push(i);
    }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q] as number;
    const x = i % W;
    const y = (i / W) | 0;
    const d = (landDist[i] as number) + 1;
    for (const [nx, ny] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ] as const) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if ((landDist[j] as number) > d) {
        landDist[j] = d;
        queue.push(j);
      }
    }
  }
  const height = new Float32Array(PW * PH);
  let maxH = 0;
  for (let py = 0; py < PH; py++) {
    const fy = (py + 0.5) / BAKE_PX;
    for (let px = 0; px < PW; px++) {
      const fx = (px + 0.5) / BAKE_PX;
      const rel = sampleField(relief, W, H, fx, fy);
      let h = rel * 0.55;
      if (rel > 0.02) {
        // rolling ground on hills, crags on mountains
        const k = Math.min(1, rel * 1.4);
        h += (vnoise(fx * 0.6 + 11, fy * 0.6 + 4) * 0.65 + vnoise(fx * 1.7, fy * 1.7 + 9) * 0.35 - 0.5) * 1.3 * k;
      }
      const ld = sampleField(landDist, W, H, fx, fy);
      h += 0.14 * smooth01((ld - 0.35) / 1.3) - 0.14;
      if (ld < 0.6) h -= 0.12 * smooth01(sampleField(waterDist, W, H, fx, fy) / 3);
      height[py * PW + px] = h;
      if (h > maxH) maxH = h;
    }
  }
  const len = Math.hypot(SUN_X, SUN_Y, SUN_UP);
  const lx = SUN_X / len;
  const ly = SUN_Y / len;
  const lz = SUN_UP / len;
  const step = 1 / BAKE_PX; // tiles per pixel
  const horiz = Math.hypot(lx, ly);
  const rise = (lz / horiz) * step; // ray height gained per pixel marched
  const dx = lx / horiz;
  const dy = ly / horiz;
  const out = new Float32Array(PW * PH);
  const hAt = (x: number, y: number): number => {
    const cx = x < 0 ? 0 : x >= PW ? PW - 1 : x;
    const cy = y < 0 ? 0 : y >= PH ? PH - 1 : y;
    return height[cy * PW + cx] as number;
  };
  for (let py = 0; py < PH; py++)
    for (let px = 0; px < PW; px++) {
      const h0 = height[py * PW + px] as number;
      const gx = (hAt(px + 1, py) - hAt(px - 1, py)) / (2 * step);
      const gy = (hAt(px, py + 1) - hAt(px, py - 1)) / (2 * step);
      if (gx === 0 && gy === 0 && h0 >= maxH - 1e-6) {
        out[py * PW + px] = 1;
        continue;
      }
      // normal = (−gx, −gy, 1) normalised
      const nl = Math.hypot(gx, gy, 1);
      const ndl = (-gx * lx - gy * ly + lz) / nl;
      let light = 0.52 + 0.48 * (Math.max(0, ndl) / lz);
      // march towards the sun: soft shadow where the terrain rises above the ray
      let shadow = 0;
      let rh = h0 + 0.01;
      let sx = px + 0.5;
      let sy = py + 0.5;
      for (let i = 0; i < 64 && rh < maxH; i++) {
        sx += dx;
        sy += dy;
        rh += rise;
        const over = hAt(Math.floor(sx), Math.floor(sy)) - rh;
        if (over > 0) {
          shadow = Math.max(shadow, Math.min(1, over / 0.06));
          if (shadow >= 1) break;
        }
      }
      light *= 1 - shadow * 0.3;
      out[py * PW + px] = Math.min(1.28, light);
    }
  return out;
}

export class TerrainLayer {
  private canvas: HTMLCanvasElement;
  private grain: CanvasPattern | null = null;
  private mottle: CanvasPattern | null = null;

  constructor(private readonly map: TileMap) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = map.width * BAKE_PX;
    this.canvas.height = map.height * BAKE_PX;
    this.bake();
    this.grain = makeGrain();
    this.mottle = makeMottle();
  }

  private bake(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const { width: W, height: H, terrain } = this.map;
    const at = (x: number, y: number): number => {
      const cx = x < 0 ? 0 : x >= W ? W - 1 : x;
      const cy = y < 0 ? 0 : y >= H ? H - 1 : y;
      return terrain[cy * W + cx] as number;
    };

    // Tile-level fields: water distance (for depth) and relief height.
    const waterDist = new Float32Array(W * H);
    const queue: number[] = [];
    for (let i = 0; i < W * H; i++) {
      if (terrain[i] === T_WATER) waterDist[i] = 99;
      else {
        waterDist[i] = 0;
        queue.push(i);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q] as number;
      const x = i % W;
      const y = (i / W) | 0;
      const d = (waterDist[i] as number) + 1;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if ((waterDist[j] as number) > d) {
          waterDist[j] = d;
          queue.push(j);
        }
      }
    }
    const relief = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const t = at(x + dx, y + dy);
            s += t === T_MOUNTAIN ? 1.7 : t === T_HILLS ? 1 : 0;
          }
        const t = at(x, y);
        const own = t === T_MOUNTAIN ? 1.7 : t === T_HILLS ? 1 : 0;
        relief[y * W + x] = (s / 9) * 0.6 + own * (0.5 + hash01(x, y, 5) * 0.7) * 0.6;
      }

    // A tile is "uniform" when its 5×5 neighbourhood is one terrain kind with
    // no relief: its pixels skip the warp, the blend and the lighting.
    const uniform = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const t = at(x, y);
        let same = true;
        for (let dy = -2; dy <= 2 && same; dy++) for (let dx = -2; dx <= 2 && same; dx++) if (at(x + dx, y + dy) !== t) same = false;
        uniform[y * W + x] = same && (t === T_GRASS || t === T_FOREST || t === T_WATER) ? 1 : 0;
      }

    const grassLow = (fx: number, fy: number): number => vnoise(fx * 0.09, fy * 0.09) * 0.65 + vnoise(fx * 0.23 + 7, fy * 0.23) * 0.35;

    const PW = W * BAKE_PX;
    const PH = H * BAKE_PX;
    const shade = reliefShade(W, H, terrain, relief, waterDist);
    const img = ctx.createImageData(PW, PH);
    const data = img.data;
    const ts = [0, 0, 0, 0];
    const ws = [0, 0, 0, 0];
    for (let py = 0; py < PH; py++) {
      const fy = (py + 0.5) / BAKE_PX;
      const ty = Math.floor(fy);
      for (let px = 0; px < PW; px++) {
        const fx = (px + 0.5) / BAKE_PX;
        const tx = Math.floor(fx);
        const nMid = vnoise(fx * 0.8 + 3, fy * 0.8 + 5);
        const nHi = (((Math.imul(px, 73856093) ^ Math.imul(py, 19349663)) >>> 0) % 1021) / 1021;
        let r: number;
        let g: number;
        let b: number;
        if (uniform[ty * W + tx]) {
          const t = terrain[ty * W + tx] as number;
          if (t === T_WATER) waterColor(sampleField(waterDist, W, H, fx, fy), fx, fy, 1);
          else landColor(t, t === T_GRASS ? grassLow(fx, fy) : 0, nMid, nHi);
          const lit = 1 + (nHi - 0.5) * 0.08;
          r = OUT[0] * lit;
          g = OUT[1] * lit;
          b = OUT[2] * lit;
        } else {
          const nLow = grassLow(fx, fy);
          // domain warp for organic edges
          const wx = fx + (vnoise(fx * 0.55, fy * 0.55) - 0.5) * 0.9 + (vnoise(fx * 2.1 + 40, fy * 2.1) - 0.5) * 0.35;
          const wy = fy + (vnoise(fx * 0.55 + 90, fy * 0.55 + 13) - 0.5) * 0.9 + (vnoise(fx * 2.1, fy * 2.1 + 70) - 0.5) * 0.35;
          // bilinear terrain blend around the warped point, sharpened
          const gx = wx - 0.5;
          const gy = wy - 0.5;
          const x0 = Math.floor(gx);
          const y0 = Math.floor(gy);
          const qx = gx - x0;
          const qy = gy - y0;
          const sx = smooth01((qx - 0.5) * 1.9 + 0.5);
          const sy = smooth01((qy - 0.5) * 1.9 + 0.5);
          ts[0] = at(x0, y0);
          ts[1] = at(x0 + 1, y0);
          ts[2] = at(x0, y0 + 1);
          ts[3] = at(x0 + 1, y0 + 1);
          ws[0] = (1 - sx) * (1 - sy);
          ws[1] = sx * (1 - sy);
          ws[2] = (1 - sx) * sy;
          ws[3] = sx * sy;
          // water share uses a softer blend so the shoreline is smooth
          const water =
            (ts[0] === T_WATER ? (1 - qx) * (1 - qy) : 0) +
            (ts[1] === T_WATER ? qx * (1 - qy) : 0) +
            (ts[2] === T_WATER ? (1 - qx) * qy : 0) +
            (ts[3] === T_WATER ? qx * qy : 0);
          r = 0;
          g = 0;
          b = 0;
          let lw = 0;
          for (let k = 0; k < 4; k++) {
            const t = ts[k] as number;
            const w = ws[k] as number;
            if (t === T_WATER || w <= 0) continue;
            landColor(t, nLow, nMid, nHi);
            r += OUT[0] * w;
            g += OUT[1] * w;
            b += OUT[2] * w;
            lw += w;
          }
          if (lw > 0) {
            r /= lw;
            g /= lw;
            b /= lw;
          } else {
            landColor(T_GRASS, nLow, nMid, nHi);
            r = OUT[0];
            g = OUT[1];
            b = OUT[2];
          }
          // relief: the height field lit by the same sun as the models, with hill shadows
          const sh = shade[py * PW + px] as number;
          const lit = sh + (nHi - 0.5) * 0.08;
          r *= lit;
          g *= lit;
          b *= lit;
          if (water > 0.5) {
            waterColor(sampleField(waterDist, W, H, wx, wy), fx, fy, water);
            // water is flat: only cast shadows from the banks darken it
            const ws = Math.min(1, 0.25 + sh * 0.75);
            r = OUT[0] * ws;
            g = OUT[1] * ws;
            b = OUT[2] * ws;
          } else if (water > 0.26) {
            const t = Math.min(1, smooth01((water - 0.26) / 0.24) * 1.6);
            const wet = 1 - t * 0.16;
            r += (C.sand[0] * wet - r) * t;
            g += (C.sand[1] * wet - g) * t;
            b += (C.sand[2] * wet - b) * t;
          }
        }
        const o = (py * PW + px) * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /** Draw in ground space (caller has applied the camera's ground transform). */
  draw(ctx: CanvasRenderingContext2D, tilePx: number): void {
    const w = this.map.width * tilePx;
    const h = this.map.height * tilePx;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, 0, 0, w, h);
    if (this.mottle) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = this.mottle;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (this.grain) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = this.grain;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    // a dark rim where the map ends
    ctx.strokeStyle = 'rgba(10,8,4,0.6)';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, w, h);
  }
}

/** Large soft light and dark patches (a few tiles across) that break up flat colour. */
function makeMottle(): CanvasPattern | null {
  const S = 640;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 140; i++) {
    const x = hash01(i, 31) * S;
    const y = hash01(i, 32) * S;
    const r = 14 + hash01(i, 33) * 70;
    const v = hash01(i, 34) > 0.5 ? 200 : 55;
    const a = 0.12 + hash01(i, 35) * 0.22;
    for (const [ox, oy] of [
      [0, 0],
      [S, 0],
      [-S, 0],
      [0, S],
      [0, -S],
      [S, S],
      [-S, -S],
      [S, -S],
      [-S, S],
    ] as const) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, `rgba(${v},${v},${v},${a})`);
      g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  return ctx.createPattern(c, 'repeat');
}

/** A tileable grey texture of grass strokes and specks for soft-light blending. */
function makeGrain(): CanvasPattern | null {
  const S = 192;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 4200; i++) {
    const x = hash01(i, 1) * S;
    const y = hash01(i, 2) * S;
    const l = 1.5 + hash01(i, 3) * 3.5;
    const a = -0.9 + hash01(i, 4) * 0.5;
    const v = hash01(i, 5) > 0.5 ? 168 : 82;
    ctx.strokeStyle = `rgba(${v},${v},${v},${0.35 + hash01(i, 6) * 0.4})`;
    ctx.lineWidth = 0.7;
    for (const [ox, oy] of [
      [0, 0],
      [S, 0],
      [0, S],
      [-S, 0],
      [0, -S],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy);
      ctx.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 900; i++) {
    const v = hash01(i, 8) > 0.5 ? 190 : 60;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(hash01(i, 9) * S, hash01(i, 10) * S, 1.2, 1.2);
  }
  return ctx.createPattern(c, 'repeat');
}
