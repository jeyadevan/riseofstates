/**
 * Terrain layer: the whole 128×128 map is pre-rendered once into an offscreen
 * canvas, then blitted each frame with a single drawImage — terrain costs O(1)
 * per frame regardless of zoom.
 */
import { T_FOREST, T_GRASS, T_HILLS, T_MOUNTAIN, T_WATER, type TileMap } from '../../sim/map/tiles';

const BAKE_PX = 16; // pixels per tile in the baked image

export const TERRAIN_COLORS: Record<number, string> = {
  [T_GRASS]: '#5f7d3c',
  [T_FOREST]: '#3e6430',
  [T_HILLS]: '#8c7c55',
  [T_MOUNTAIN]: '#6f6b66',
  [T_WATER]: '#2f5f88',
};

function hash2(x: number, y: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  h ^= h >>> 13;
  return ((h >>> 0) % 1000) / 1000;
}

export class TerrainLayer {
  private canvas: HTMLCanvasElement;

  constructor(private readonly map: TileMap) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = map.width * BAKE_PX;
    this.canvas.height = map.height * BAKE_PX;
    this.bake();
  }

  private bake(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const { width, height, terrain } = this.map;
    const p = BAKE_PX;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const t = terrain[y * width + x] as number;
        const n = hash2(x, y);
        ctx.fillStyle = TERRAIN_COLORS[t] ?? '#000';
        ctx.fillRect(x * p, y * p, p, p);
        // subtle per-tile value noise so large areas don't look flat
        ctx.fillStyle = n > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.022)';
        ctx.fillRect(x * p, y * p, p, p);
        const cx = x * p + p / 2;
        const cy = y * p + p / 2;
        if (t === T_FOREST) {
          ctx.fillStyle = '#2b4c22';
          for (let k = 0; k < 3; k++) {
            const ox = (hash2(x * 3 + k, y) - 0.5) * p * 0.6;
            const oy = (hash2(x, y * 3 + k) - 0.5) * p * 0.6;
            ctx.beginPath();
            ctx.arc(cx + ox, cy + oy, p * 0.2, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (t === T_HILLS) {
          ctx.strokeStyle = 'rgba(60,45,25,0.55)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x * p + 3, cy + 3);
          ctx.quadraticCurveTo(cx, cy - 4 + n * 2, x * p + p - 3, cy + 3);
          ctx.stroke();
        } else if (t === T_MOUNTAIN) {
          ctx.fillStyle = '#56524d';
          ctx.beginPath();
          ctx.moveTo(x * p + 2, y * p + p - 2);
          ctx.lineTo(cx, y * p + 2);
          ctx.lineTo(x * p + p - 2, y * p + p - 2);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#d9d6d0';
          ctx.beginPath();
          ctx.moveTo(cx - 2.5, y * p + 6);
          ctx.lineTo(cx, y * p + 2);
          ctx.lineTo(cx + 2.5, y * p + 6);
          ctx.closePath();
          ctx.fill();
        } else if (t === T_WATER && n > 0.7) {
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.beginPath();
          ctx.moveTo(x * p + 3, cy);
          ctx.lineTo(x * p + p - 5, cy);
          ctx.stroke();
        }
      }
    }
  }

  /** Draw in world space (caller has applied the camera transform). */
  draw(ctx: CanvasRenderingContext2D, tilePx: number): void {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, 0, 0, this.map.width * tilePx, this.map.height * tilePx);
  }
}
