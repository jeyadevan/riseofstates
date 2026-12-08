/**
 * The minimap: the whole map as an isometric diamond, matching the main
 * view's orientation, with territory, every building and unit, and the
 * camera's view as a rectangle. Terrain and territory are baked into a
 * one-pixel-per-tile image, re-baked only when borders change; it is drawn
 * through the same 2:1 shear as the main view.
 *
 * `drawMapPreview` uses the same projection for the start screen's preview.
 */
import { siteSeen } from './layers/sites';
import { GOOD_COLOR } from './goods';
import type { TileMap } from '../sim/map/tiles';
import type { TilePos } from '../sim/types';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import type { Fog } from './fog';
import { palette } from './colors';
import { ISO_HH, ISO_HW, isoToTile } from './iso';
import { TERRAIN_COLORS } from './layers/terrain';

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const TERRAIN_RGB = new Map<number, [number, number, number]>(Object.entries(TERRAIN_COLORS).map(([k, v]) => [Number(k), rgb(v)]));

/** Paint terrain (and optionally territory) into one pixel per tile. */
function bakeTiles(map: TileMap, owner: Int8Array | null): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = map.width;
  c.height = map.height;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const img = ctx.createImageData(map.width, map.height);
  const tint = [0, 1, 2, 3].map((p) => rgb(palette(p).fill));
  for (let i = 0; i < map.width * map.height; i++) {
    let [r, g, b] = TERRAIN_RGB.get(map.terrain[i] as number) ?? [0, 0, 0];
    const o = owner ? (owner[i] as number) : -1;
    const t = o >= 0 ? tint[o] : undefined;
    if (t) {
      r = r * 0.5 + t[0] * 0.5;
      g = g * 0.5 + t[1] * 0.5;
      b = b * 0.5 + t[2] * 0.5;
    }
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Fit a map's diamond into a w×h box: scale and offset from iso pixels. */
export function diamondFit(mapW: number, mapH: number, w: number, h: number): { s: number; ox: number; oy: number } {
  const isoW = (mapW + mapH) * ISO_HW;
  const isoH = (mapW + mapH) * ISO_HH;
  const s = Math.min(w / isoW, h / isoH);
  return { s, ox: (w - isoW * s) / 2 + mapH * ISO_HW * s, oy: (h - isoH * s) / 2 };
}

/** Set a transform that draws tile coordinates into the fitted diamond. */
function tileTransform(ctx: CanvasRenderingContext2D, dpr: number, fit: { s: number; ox: number; oy: number }): void {
  const a = ISO_HW * fit.s * dpr;
  const b = ISO_HH * fit.s * dpr;
  ctx.setTransform(a, b, -a, b, fit.ox * dpr, fit.oy * dpr);
}

export class MinimapRenderer {
  private base: HTMLCanvasElement | null = null;
  private bakedVersion = -1;

  constructor(private readonly world: World) {}

  /** Tile under a point on a minimap of w×h CSS pixels. */
  toTile(px: number, py: number, w: number, h: number): { x: number; y: number } {
    const { width, height } = this.world.map;
    const fit = diamondFit(width, height, w, h);
    const t = isoToTile((px - fit.ox) / fit.s, (py - fit.oy) / fit.s);
    return { x: Math.min(width, Math.max(0, t.x)), y: Math.min(height, Math.max(0, t.y)) };
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, camera: Camera, localPlayer: number, fog: Fog | null = null): void {
    const world = this.world;
    const { width, height } = world.map;
    if (!this.base || this.bakedVersion !== world.bordersVersion) {
      this.base = bakeTiles(world.map, world.owner);
      this.bakedVersion = world.bordersVersion;
    }
    const dpr = ctx.canvas.width / w;
    const fit = diamondFit(width, height, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    tileTransform(ctx, dpr, fit);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.base, 0, 0);
    const veil = fog?.tiles();
    if (veil) ctx.drawImage(veil, 0, 0);

    // Rare sites the player knows of: a small diamond in the good's colour (a square in tile space)
    world.sites.forEach((s, i) => {
      if (fog && !siteSeen(world, fog, i)) return;
      ctx.fillStyle = 'rgba(10,8,4,0.75)';
      ctx.fillRect(s.tx - 1.6, s.ty - 1.6, 5.2, 5.2);
      ctx.fillStyle = GOOD_COLOR[s.good];
      ctx.fillRect(s.tx - 0.8, s.ty - 0.8, 3.6, 3.6);
    });

    // Buildings, then units on top; the local player's last so they read first.
    for (const pass of [0, 1] as const) {
      for (const id of world.ids) {
        const e = world.entities.get(id);
        if (!e || (e.owner === localPlayer) !== (pass === 1) || (fog && !fog.shows(e))) continue;
        const pal = palette(e.owner);
        if (e.type === 'building') {
          const big = e.kind === 'city' ? 1 : 0;
          ctx.fillStyle = e.kind === 'city' ? '#f4ecd8' : e.progress < 1 ? pal.dark : pal.fill;
          ctx.fillRect(e.tx - big, e.ty - big, e.size + 2 * big, e.size + 2 * big);
          if (e.kind === 'city') {
            ctx.fillStyle = pal.fill;
            ctx.fillRect(e.tx - big + 0.8, e.ty - big + 0.8, e.size + 2 * big - 1.6, e.size + 2 * big - 1.6);
          }
        } else if (!e.garrisonedIn) {
          ctx.fillStyle = pal.light;
          ctx.fillRect(e.x - 1, e.y - 1, 2, 2);
        }
      }
    }

    // The camera's view: a rectangle on the diamond.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = camera.isoView();
    const x0 = fit.ox + v.x0 * fit.s;
    const y0 = fit.oy + v.y0 * fit.s;
    const x1 = fit.ox + v.x1 * fit.s;
    const y1 = fit.oy + v.y1 * fit.s;
    ctx.strokeStyle = 'rgba(10,8,4,0.6)';
    ctx.lineWidth = 3;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = '#f0e2b6';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }
}

/** Start-screen preview: the terrain of a map with each player's start marked. */
export function drawMapPreview(ctx: CanvasRenderingContext2D, w: number, h: number, map: TileMap, starts: readonly TilePos[], you: number): void {
  const dpr = ctx.canvas.width / w;
  const fit = diamondFit(map.width, map.height, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  tileTransform(ctx, dpr, fit);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bakeTiles(map, null), 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  starts.forEach((p, i) => {
    const pal = palette(i);
    const cx = fit.ox + (p.tx + 0.5 - (p.ty + 0.5)) * ISO_HW * fit.s;
    const cy = fit.oy + (p.tx + 0.5 + p.ty + 0.5) * ISO_HH * fit.s;
    ctx.beginPath();
    ctx.arc(cx, cy, i === you ? 9 : 7, 0, Math.PI * 2);
    ctx.fillStyle = pal.fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = i === you ? '#ece2cb' : pal.dark;
    ctx.stroke();
  });
}
