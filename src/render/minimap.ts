/**
 * The minimap: the whole map at a glance, with territory, every building and
 * unit, and the camera's view. Terrain and territory are baked into a
 * one-pixel-per-tile image, re-baked only when borders change. Entities and
 * the view frame are drawn over it each refresh.
 *
 * `drawMapPreview` uses the same terrain colours for the start screen's
 * preview of a seed's map.
 */
import { TILE_PX } from '../sim/config';
import type { TileMap } from '../sim/map/tiles';
import type { TilePos } from '../sim/types';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { palette } from './colors';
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
      r = r * 0.55 + t[0] * 0.45;
      g = g * 0.55 + t[1] * 0.45;
      b = b * 0.55 + t[2] * 0.45;
    }
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export class MinimapRenderer {
  private base: HTMLCanvasElement | null = null;
  private bakedVersion = -1;

  constructor(private readonly world: World) {}

  /** Tile under a point on a minimap of `size` CSS pixels. */
  toTile(px: number, py: number, size: number): { x: number; y: number } {
    const { width, height } = this.world.map;
    const s = size / Math.max(width, height);
    return { x: Math.min(width, Math.max(0, px / s)), y: Math.min(height, Math.max(0, py / s)) };
  }

  draw(ctx: CanvasRenderingContext2D, size: number, camera: Camera, localPlayer: number): void {
    const world = this.world;
    const { width, height } = world.map;
    if (!this.base || this.bakedVersion !== world.bordersVersion) {
      this.base = bakeTiles(world.map, world.owner);
      this.bakedVersion = world.bordersVersion;
    }
    const s = size / Math.max(width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.base, 0, 0, width * s, height * s);

    // Buildings, then units on top; the local player's last so they read first.
    for (const pass of [0, 1] as const) {
      for (const id of world.ids) {
        const e = world.entities.get(id);
        if (!e || (e.owner === localPlayer) !== (pass === 1)) continue;
        const pal = palette(e.owner);
        if (e.type === 'building') {
          ctx.fillStyle = e.progress < 1 ? pal.dark : pal.fill;
          const big = e.kind === 'city' ? 1 : 0;
          ctx.fillRect((e.tx - big) * s, (e.ty - big) * s, (e.size + 2 * big) * s, (e.size + 2 * big) * s);
          if (e.kind === 'city') {
            ctx.strokeStyle = pal.light;
            ctx.lineWidth = 1;
            ctx.strokeRect((e.tx - big) * s + 0.5, (e.ty - big) * s + 0.5, (e.size + 2 * big) * s - 1, (e.size + 2 * big) * s - 1);
          }
        } else if (!e.garrisonedIn) {
          ctx.fillStyle = pal.light;
          const d = Math.max(2, s * 1.2);
          ctx.fillRect(e.x * s - d / 2, e.y * s - d / 2, d, d);
        }
      }
    }

    // The camera's view.
    const tl = camera.screenToWorld(0, 0);
    const br = camera.screenToWorld(camera.viewW, camera.viewH);
    const x0 = Math.max(0, (tl.x / TILE_PX) * s);
    const y0 = Math.max(0, (tl.y / TILE_PX) * s);
    const x1 = Math.min(width * s, (br.x / TILE_PX) * s);
    const y1 = Math.min(height * s, (br.y / TILE_PX) * s);
    ctx.strokeStyle = '#c9a456';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 + 0.75, y0 + 0.75, Math.max(0, x1 - x0 - 1.5), Math.max(0, y1 - y0 - 1.5));
  }
}

/** Start-screen preview: the terrain of a map with each player's start marked. */
export function drawMapPreview(ctx: CanvasRenderingContext2D, size: number, map: TileMap, starts: readonly TilePos[], you: number): void {
  const s = size / Math.max(map.width, map.height);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(bakeTiles(map, null), 0, 0, map.width * s, map.height * s);
  starts.forEach((p, i) => {
    const pal = palette(i);
    const cx = (p.tx + 0.5) * s;
    const cy = (p.ty + 0.5) * s;
    ctx.beginPath();
    ctx.arc(cx, cy, i === you ? 9 : 7, 0, Math.PI * 2);
    ctx.fillStyle = pal.fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = i === you ? '#ece2cb' : pal.dark;
    ctx.stroke();
  });
}
