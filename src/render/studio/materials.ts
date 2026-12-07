/**
 * Procedural surface materials for the studio. Each is painted into a small
 * tileable canvas (colour variation, courses, grain) that doubles as its bump
 * map, so lit faces pick up mortar lines, tile rows and straw. Cached by key.
 */
import * as THREE from 'three';
import { hash01, hexRgb, shade } from '../art/paint';

const SIZE = 128;
const textures = new Map<string, THREE.CanvasTexture>();
const materials = new Map<string, THREE.MeshStandardMaterial>();

type Painter = (ctx: CanvasRenderingContext2D, s: number, color: string, seed: number) => void;

function texture(key: string, color: string, paint: Painter): THREE.CanvasTexture {
  const k = `${key}|${color}`;
  let t = textures.get(k);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const ctx = c.getContext('2d');
  if (ctx) paint(ctx, SIZE, color, k.length * 7 + hexRgb(color)[0]);
  t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  textures.set(k, t);
  return t;
}

/** A material whose texture repeats every `rep` world units (applied through UVs by the kit). */
export interface Surface {
  mat: THREE.MeshStandardMaterial;
  rep: number;
}

function surface(key: string, color: string, paint: Painter, rep: number, opts: { rough?: number; bump?: number; metal?: number } = {}): Surface {
  const k = `${key}|${color}`;
  let m = materials.get(k);
  if (!m) {
    const t = texture(key, color, paint);
    m = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: opts.bump ?? 1.2, roughness: opts.rough ?? 0.92, metalness: opts.metal ?? 0, side: THREE.DoubleSide });
    materials.set(k, m);
  }
  return { mat: m, rep };
}

/** Plain lit colour, no texture. */
export function flat(color: string, rough = 0.85, metal = 0): Surface {
  const k = `flat|${color}|${rough}|${metal}`;
  let m = materials.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: THREE.DoubleSide });
    materials.set(k, m);
  }
  return { mat: m, rep: 1 };
}

// ── painting helpers ───────────────────────────────────────────────────────

function fill(ctx: CanvasRenderingContext2D, s: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, s, s);
}

/** Many small specks lighter and darker than `color`. */
function speckle(ctx: CanvasRenderingContext2D, s: number, color: string, n: number, spread: number, seed: number, size = 2): void {
  for (let i = 0; i < n; i++) {
    const x = hash01(seed, i, 1) * s;
    const y = hash01(seed, i, 2) * s;
    ctx.fillStyle = shade(color, (hash01(seed, i, 3) - 0.5) * spread);
    const r = size * (0.5 + hash01(seed, i, 4));
    ctx.fillRect(x, y, r, r);
  }
}

/** Soft blotches for weathering. */
function blotch(ctx: CanvasRenderingContext2D, s: number, color: string, n: number, seed: number): void {
  for (let i = 0; i < n; i++) {
    const x = hash01(seed, i, 5) * s;
    const y = hash01(seed, i, 6) * s;
    const r = 8 + hash01(seed, i, 7) * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = shade(color, (hash01(seed, i, 8) - 0.5) * 0.25);
    g.addColorStop(0, c + '66');
    g.addColorStop(1, c + '00');
    ctx.fillStyle = g;
    for (const [ox, oy] of [
      [0, 0],
      [s, 0],
      [-s, 0],
      [0, s],
      [0, -s],
    ] as const) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.restore();
    }
  }
}

// ── surfaces ───────────────────────────────────────────────────────────────

export const plaster = (color: string): Surface =>
  surface(
    'plaster',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      blotch(ctx, s, c, 14, seed);
      speckle(ctx, s, c, 900, 0.12, seed, 1.5);
    },
    0.8,
    { bump: 0.6 },
  );

export const mudbrick = (color: string): Surface =>
  surface(
    'mudbrick',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      blotch(ctx, s, c, 12, seed);
      const rows = 8;
      for (let r = 0; r < rows; r++) {
        const y = (r * s) / rows;
        ctx.fillStyle = shade(c, -0.18);
        ctx.fillRect(0, y, s, 1.4);
        const off = r % 2 ? s / 8 : 0;
        for (let x = off; x < s + s / 4; x += s / 4) ctx.fillRect(x % s, y, 1.2, s / rows);
      }
      speckle(ctx, s, c, 700, 0.16, seed, 1.5);
    },
    0.7,
  );

export const stone = (color: string): Surface =>
  surface(
    'stone',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.3));
      const rows = 6;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        let x = -hash01(seed, r) * 20;
        let i = 0;
        while (x < s) {
          const bw = 18 + hash01(seed, r, i) * 22;
          ctx.fillStyle = shade(c, (hash01(seed, r, i + 50) - 0.5) * 0.28);
          ctx.fillRect(x + 1.2, r * rh + 1.2, bw - 2.4, rh - 2.4);
          if (x + bw > s) {
            ctx.fillRect(x - s + 1.2, r * rh + 1.2, bw - 2.4, rh - 2.4);
          }
          x += bw;
          i++;
        }
      }
      speckle(ctx, s, c, 800, 0.2, seed, 1.4);
    },
    0.9,
    { bump: 1.6 },
  );

export const brick = (color: string): Surface =>
  surface(
    'brick',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, '#cfc4b0');
      const rows = 16;
      const rh = s / rows;
      const bw = s / 4;
      for (let r = 0; r < rows; r++) {
        const off = r % 2 ? bw / 2 : 0;
        for (let i = -1; i < 5; i++) {
          ctx.fillStyle = shade(c, (hash01(seed, r, i) - 0.5) * 0.3);
          ctx.fillRect(i * bw + off + 0.8, r * rh + 0.8, bw - 1.6, rh - 1.6);
        }
      }
      speckle(ctx, s, c, 500, 0.15, seed, 1.2);
    },
    0.55,
    { bump: 1.4 },
  );

export const wood = (color: string): Surface =>
  surface(
    'wood',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      const planks = 6;
      const pw = s / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = shade(c, (hash01(seed, i) - 0.5) * 0.25);
        ctx.fillRect(i * pw, 0, pw - 1.2, s);
        ctx.strokeStyle = shade(c, -0.25);
        ctx.lineWidth = 0.6;
        for (let g = 0; g < 4; g++) {
          const x = i * pw + hash01(seed, i, g) * pw;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.bezierCurveTo(x + 2, s * 0.3, x - 2, s * 0.6, x + 1, s);
          ctx.stroke();
        }
        ctx.fillStyle = shade(c, -0.45);
        ctx.fillRect(i * pw + pw - 1.2, 0, 1.2, s);
      }
    },
    0.6,
  );

export const thatch = (color: string): Surface =>
  surface(
    'thatch',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.2));
      const rows = 5;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < 260; i++) {
          const x = hash01(seed, r, i) * s;
          const y = r * rh + hash01(seed, r, i + 300) * rh * 0.4;
          const len = rh * (0.6 + hash01(seed, r, i + 600) * 0.6);
          ctx.strokeStyle = shade(c, (hash01(seed, r, i + 900) - 0.4) * 0.5);
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + (hash01(seed, i) - 0.5) * 3, y + len);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(40,28,10,0.35)';
        ctx.fillRect(0, (r + 1) * rh - 2, s, 2);
      }
    },
    0.5,
    { bump: 2.2, rough: 1 },
  );

export const roofTiles = (color: string): Surface =>
  surface(
    'tiles',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.35));
      const rows = 8;
      const rh = s / rows;
      const tw = s / 10;
      for (let r = 0; r < rows; r++) {
        const off = r % 2 ? tw / 2 : 0;
        for (let i = -1; i < 11; i++) {
          const x = i * tw + off;
          const g = ctx.createLinearGradient(x, 0, x + tw, 0);
          const base = shade(c, (hash01(seed, r, i) - 0.5) * 0.22);
          g.addColorStop(0, shade(base, -0.3));
          g.addColorStop(0.45, shade(base, 0.18));
          g.addColorStop(1, shade(base, -0.35));
          ctx.fillStyle = g;
          ctx.fillRect(x + 0.4, r * rh, tw - 0.8, rh - 1.2);
        }
        ctx.fillStyle = 'rgba(30,14,6,0.45)';
        ctx.fillRect(0, (r + 1) * rh - 1.6, s, 1.6);
      }
    },
    0.42,
    { bump: 1.8, rough: 0.75 },
  );

export const slate = (color: string): Surface =>
  surface(
    'slate',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.4));
      const rows = 10;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        let x = -hash01(seed, r) * 14;
        let i = 0;
        while (x < s) {
          const w = 10 + hash01(seed, r, i) * 8;
          ctx.fillStyle = shade(c, (hash01(seed, r, i + 40) - 0.5) * 0.25);
          ctx.fillRect(x + 0.6, r * rh, w - 1.2, rh - 1.4);
          x += w;
          i++;
        }
      }
      speckle(ctx, s, c, 300, 0.15, seed, 1);
    },
    0.42,
    { bump: 1.5, rough: 0.7 },
  );

export const cloth = (color: string): Surface =>
  surface(
    'cloth',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      ctx.globalAlpha = 0.25;
      for (let i = 0; i < s; i += 3) {
        ctx.fillStyle = shade(c, -0.25);
        ctx.fillRect(i, 0, 1, s);
        ctx.fillRect(0, i, s, 1);
      }
      ctx.globalAlpha = 1;
      blotch(ctx, s, c, 6, seed);
    },
    0.3,
    { bump: 0.4, rough: 0.95 },
  );

export const leaves = (color: string): Surface =>
  surface(
    'leaves',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.35));
      for (let i = 0; i < 1400; i++) {
        const x = hash01(seed, i, 1) * s;
        const y = hash01(seed, i, 2) * s;
        ctx.fillStyle = shade(c, (hash01(seed, i, 3) - 0.45) * 0.6);
        ctx.beginPath();
        ctx.ellipse(x, y, 2.6, 1.6, hash01(seed, i, 4) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    0.35,
    { bump: 2.5, rough: 0.95 },
  );

export const needles = (color: string): Surface =>
  surface(
    'needles',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.3));
      for (let i = 0; i < 1600; i++) {
        const x = hash01(seed, i, 1) * s;
        const y = hash01(seed, i, 2) * s;
        ctx.strokeStyle = shade(c, (hash01(seed, i, 3) - 0.45) * 0.55);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 3, y + 4);
        ctx.stroke();
      }
    },
    0.3,
    { bump: 2, rough: 0.95 },
  );

export const bark = (color: string): Surface =>
  surface(
    'bark',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      for (let i = 0; i < 70; i++) {
        const x = hash01(seed, i) * s;
        ctx.strokeStyle = shade(c, -0.35 - hash01(seed, i, 2) * 0.2);
        ctx.lineWidth = 1 + hash01(seed, i, 3) * 1.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + (hash01(seed, i, 4) - 0.5) * 6, s);
        ctx.stroke();
      }
    },
    0.4,
    { bump: 2 },
  );

export const rock = (color: string): Surface =>
  surface(
    'rock',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      blotch(ctx, s, c, 24, seed);
      speckle(ctx, s, c, 1400, 0.3, seed, 1.6);
      ctx.strokeStyle = shade(c, -0.4);
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 14; i++) {
        let x = hash01(seed, i, 9) * s;
        let y = hash01(seed, i, 10) * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += (hash01(seed, i, k + 11) - 0.5) * 18;
          y += hash01(seed, i, k + 21) * 12;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },
    0.9,
    { bump: 2.4 },
  );

export const crops = (color: string): Surface =>
  surface(
    'crops',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, '#6b5434');
      const rows = 8;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < 160; i++) {
          const x = hash01(seed, r, i) * s;
          const y = r * rh + 2 + hash01(seed, r, i + 200) * (rh - 5);
          ctx.strokeStyle = shade(c, (hash01(seed, r, i + 400) - 0.5) * 0.4);
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(x, y + 3);
          ctx.lineTo(x + 1, y - 2);
          ctx.stroke();
        }
      }
    },
    0.5,
    { bump: 2.6, rough: 1 },
  );

export const dirt = (color: string): Surface =>
  surface(
    'dirt',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      blotch(ctx, s, c, 18, seed);
      speckle(ctx, s, c, 1200, 0.25, seed, 1.6);
    },
    0.7,
    { bump: 1.2, rough: 1 },
  );

export const paving = (color: string): Surface =>
  surface(
    'paving',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.25));
      const n = 6;
      const cs = s / n;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          ctx.fillStyle = shade(c, (hash01(seed, x, y) - 0.5) * 0.18);
          ctx.fillRect(x * cs + 0.8 + (y % 2) * cs * 0.5, y * cs + 0.8, cs - 1.6, cs - 1.6);
          ctx.fillRect(x * cs + 0.8 + (y % 2) * cs * 0.5 - s, y * cs + 0.8, cs - 1.6, cs - 1.6);
        }
      speckle(ctx, s, c, 400, 0.15, seed, 1.2);
    },
    0.9,
    { bump: 1.2 },
  );

// ── later ages ─────────────────────────────────────────────────────────────

/** Cast concrete: soft staining and faint formwork lines. */
export const concrete = (color: string): Surface =>
  surface(
    'concrete',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      blotch(ctx, s, c, 16, seed);
      ctx.fillStyle = shade(c, -0.1);
      for (let y = 0; y < s; y += s / 4) ctx.fillRect(0, y, s, 1);
      speckle(ctx, s, c, 900, 0.1, seed, 1.2);
    },
    0.8,
    { bump: 0.5, rough: 0.9 },
  );

/** Painted steel plate with panel seams and rivets (vehicles, tanks, hangars). */
export const steel = (color: string): Surface =>
  surface(
    'steel',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      blotch(ctx, s, c, 10, seed);
      ctx.fillStyle = shade(c, -0.28);
      for (let x = 0; x < s; x += s / 3) ctx.fillRect(x, 0, 1.2, s);
      for (let y = 0; y < s; y += s / 2) ctx.fillRect(0, y, s, 1.2);
      ctx.fillStyle = shade(c, 0.18);
      for (let x = 4; x < s; x += s / 6) for (let y = 4; y < s; y += s / 2) ctx.fillRect(x, y, 1.4, 1.4);
      speckle(ctx, s, c, 300, 0.08, seed, 1);
    },
    0.5,
    { bump: 0.5, rough: 0.6, metal: 0.35 },
  );

/** A glass curtain wall: tinted panes in a thin mullion grid, with sky reflections. */
export const curtain = (color: string): Surface =>
  surface(
    'curtain',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, shade(c, -0.5));
      const n = 4;
      const cs = s / n;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const g = ctx.createLinearGradient(x * cs, y * cs, x * cs + cs, y * cs + cs);
          const lift = (hash01(seed, x, y) - 0.5) * 0.25;
          g.addColorStop(0, shade(c, 0.25 + lift));
          g.addColorStop(1, shade(c, -0.1 + lift));
          ctx.fillStyle = g;
          ctx.fillRect(x * cs + 1.5, y * cs + 1.5, cs - 3, cs - 3);
        }
    },
    0.32,
    { bump: 0.25, rough: 0.12, metal: 0.55 },
  );

/** Corrugated sheet metal (sheds, hangars, factories). */
export const corrugated = (color: string): Surface =>
  surface(
    'corrugated',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      for (let x = 0; x < s; x += 6) {
        ctx.fillStyle = shade(c, 0.16);
        ctx.fillRect(x, 0, 2, s);
        ctx.fillStyle = shade(c, -0.2);
        ctx.fillRect(x + 3.5, 0, 1.5, s);
      }
      blotch(ctx, s, shade(c, -0.15), 8, seed);
    },
    0.5,
    { bump: 1.4, rough: 0.55, metal: 0.4 },
  );

/** Asphalt and runway tarmac. */
export const asphalt = (color: string): Surface =>
  surface(
    'asphalt',
    color,
    (ctx, s, c, seed) => {
      fill(ctx, s, c);
      blotch(ctx, s, c, 10, seed);
      speckle(ctx, s, c, 1600, 0.22, seed, 1.1);
    },
    0.6,
    { bump: 0.7, rough: 0.95 },
  );

/** Photovoltaic panels: dark blue cells in a silver frame. */
export const solar = (color: string): Surface =>
  surface(
    'solar',
    color,
    (ctx, s, c) => {
      fill(ctx, s, '#c9ced4');
      const n = 6;
      const cs = s / n;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          ctx.fillStyle = shade(c, ((x + y) % 2) * 0.06);
          ctx.fillRect(x * cs + 1, y * cs + 1, cs - 2, cs - 2);
        }
    },
    0.3,
    { bump: 0.3, rough: 0.2, metal: 0.4 },
  );

/** Self-lit colour: lamps, engine glow, hover drives, visor displays. */
export function glow(color: string, power = 1.6): Surface {
  const k = `glow|${color}|${power}`;
  let m = materials.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: power, roughness: 0.4, side: THREE.DoubleSide });
    materials.set(k, m);
  }
  return { mat: m, rep: 1 };
}
