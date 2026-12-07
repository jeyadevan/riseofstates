/**
 * Life on the water: sun glints that flash and fade, and slow wave crests
 * that swell and drift. Drawn each frame in iso space over the cached ground,
 * only for the water tiles in view, batched into a few strokes.
 */
import { T_WATER, type TileMap } from '../../sim/map/tiles';
import { hash01 } from '../art/paint';
import { tileToIso } from '../iso';
import type { ViewBounds } from './overlays';

interface Spark {
  x: number;
  y: number;
  phase: number;
  speed: number;
  len: number;
  wave: boolean;
}

const LEVELS = 4;

export class WaterLayer {
  /** Sparks per tile index, only for water tiles. */
  private sparks = new Map<number, Spark[]>();
  private paths: Path2D[] = [];

  constructor(private readonly map: TileMap) {
    const { width: W, height: H, terrain } = map;
    for (let ty = 0; ty < H; ty++)
      for (let tx = 0; tx < W; tx++) {
        const i = ty * W + tx;
        if (terrain[i] !== T_WATER) continue;
        let open = 0;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const x = tx + dx;
          const y = ty + dy;
          if (x < 0 || y < 0 || x >= W || y >= H || terrain[y * W + x] === T_WATER) open++;
        }
        if (open < 2) continue;
        // keep away from the shore on tiles that touch land
        const spread = open === 4 ? 0.8 : 0.25;
        const n = open === 4 ? 2 : 1;
        const list: Spark[] = [];
        for (let k = 0; k < n; k++) {
          const p = tileToIso(tx + 0.5 + (hash01(tx, ty, k) - 0.5) * spread, ty + 0.5 + (hash01(ty, tx, k + 9) - 0.5) * spread);
          list.push({
            x: p.x,
            y: p.y,
            phase: hash01(tx, ty, k + 20) * Math.PI * 2,
            speed: 0.6 + hash01(tx, ty, k + 30) * 0.9,
            len: 1.2 + hash01(tx, ty, k + 40) * 2.4,
            wave: open === 4 && k === 0 && hash01(tx, ty, 50) < 0.5,
          });
        }
        this.sparks.set(i, list);
      }
  }

  /** Draw under the iso transform (the caller has applied it). */
  draw(ctx: CanvasRenderingContext2D, b: ViewBounds, now: number, zoom: number): void {
    if (this.sparks.size === 0) return;
    const W = this.map.width;
    const t = now / 1000;
    for (let l = 0; l < LEVELS; l++) this.paths[l] = new Path2D();
    const waves: Path2D[] = [new Path2D(), new Path2D()];
    const x0 = Math.max(0, Math.floor(b.x0));
    const y0 = Math.max(0, Math.floor(b.y0));
    const x1 = Math.min(W - 1, Math.ceil(b.x1));
    const y1 = Math.min(this.map.height - 1, Math.ceil(b.y1));
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        const list = this.sparks.get(ty * W + tx);
        if (!list) continue;
        for (const s of list) {
          if (s.wave) {
            // a long, slow swell drifting with the current
            const v = Math.sin(t * 0.55 * s.speed + s.phase);
            if (v < 0.15) continue;
            const dx = Math.sin(t * 0.3 + s.phase) * 3;
            const p = waves[v > 0.6 ? 1 : 0] as Path2D;
            p.moveTo(s.x - 7 + dx, s.y + 1);
            p.quadraticCurveTo(s.x + dx, s.y - 1.6, s.x + 7 + dx, s.y + 1);
            continue;
          }
          // a glint: mostly dark, flashing briefly
          const v = Math.sin(t * 1.6 * s.speed + s.phase);
          if (v < 0.8) continue;
          const lvl = Math.min(LEVELS - 1, Math.floor(((v - 0.8) / 0.2) * LEVELS));
          const p = this.paths[lvl] as Path2D;
          const len = s.len * (0.6 + v * 0.4);
          p.moveTo(s.x - len, s.y);
          p.lineTo(s.x + len, s.y);
        }
      }
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.8, 1.1 / zoom);
    ctx.strokeStyle = 'rgba(214,236,246,0.22)';
    ctx.stroke(waves[0] as Path2D);
    ctx.strokeStyle = 'rgba(224,242,250,0.38)';
    ctx.stroke(waves[1] as Path2D);
    ctx.lineWidth = Math.max(0.7, 1 / zoom);
    for (let l = 0; l < LEVELS; l++) {
      ctx.strokeStyle = `rgba(255,252,236,${(0.12 + 0.45 * ((l + 1) / LEVELS)).toFixed(2)})`;
      ctx.stroke(this.paths[l] as Path2D);
    }
    ctx.restore();
  }
}
