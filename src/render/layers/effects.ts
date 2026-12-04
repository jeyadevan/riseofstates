/**
 * Short-lived combat effects built from sim events: arrow streaks for ranged
 * hits, sparks for melee, a fading mark where a unit died. Visual only.
 */
import type { SimEvent, World } from '../../sim/world';
import { palette } from '../colors';

interface Fx {
  kind: 'shot' | 'hit' | 'death';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  owner: number;
  born: number;
}

const LIFE = { shot: 220, hit: 180, death: 900 } as const;

export class EffectsLayer {
  private fx: Fx[] = [];

  add(world: World, events: readonly SimEvent[], now: number): void {
    for (const ev of events) {
      if (ev.kind === 'attack') {
        const a = world.entities.get(ev.from);
        const t = world.entities.get(ev.to);
        if (!a || !t) continue;
        const ax = a.type === 'unit' ? a.x : a.tx + a.size / 2;
        const ay = a.type === 'unit' ? a.y : a.ty + a.size / 2;
        const tx = t.type === 'unit' ? t.x : t.tx + t.size / 2;
        const ty = t.type === 'unit' ? t.y : t.ty + t.size / 2;
        this.fx.push({ kind: ev.ranged ? 'shot' : 'hit', x0: ax, y0: ay, x1: tx, y1: ty, owner: a.owner, born: now });
      } else if (ev.kind === 'death') {
        this.fx.push({ kind: 'death', x0: ev.x, y0: ev.y, x1: ev.x, y1: ev.y, owner: ev.owner, born: now });
      }
    }
    if (this.fx.length > 600) this.fx.splice(0, this.fx.length - 600);
  }

  draw(ctx: CanvasRenderingContext2D, tile: number, now: number, zoom: number): void {
    this.fx = this.fx.filter((f) => now - f.born < LIFE[f.kind]);
    for (const f of this.fx) {
      const t = (now - f.born) / LIFE[f.kind];
      if (f.kind === 'shot') {
        // a streak travelling from shooter to target
        const p = Math.min(1, t * 1.4);
        const hx = f.x0 + (f.x1 - f.x0) * p;
        const hy = f.y0 + (f.y1 - f.y0) * p;
        const bx = f.x0 + (f.x1 - f.x0) * Math.max(0, p - 0.25);
        const by = f.y0 + (f.y1 - f.y0) * Math.max(0, p - 0.25);
        ctx.strokeStyle = `rgba(255,240,200,${0.9 * (1 - t)})`;
        ctx.lineWidth = Math.max(1, 1.5 / zoom);
        ctx.beginPath();
        ctx.moveTo(bx * tile, by * tile);
        ctx.lineTo(hx * tile, hy * tile);
        ctx.stroke();
      } else if (f.kind === 'hit') {
        const mx = (f.x0 * 0.35 + f.x1 * 0.65) * tile;
        const my = (f.y0 * 0.35 + f.y1 * 0.65) * tile;
        ctx.fillStyle = `rgba(255,230,160,${0.8 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(mx, my, tile * (0.08 + 0.12 * t), 0, Math.PI * 2);
        ctx.fill();
      } else {
        const r = tile * 0.3;
        ctx.strokeStyle = palette(f.owner).dark;
        ctx.globalAlpha = 1 - t;
        ctx.lineWidth = Math.max(1.5, 2 / zoom);
        ctx.beginPath();
        ctx.moveTo(f.x0 * tile - r, f.y0 * tile - r);
        ctx.lineTo(f.x0 * tile + r, f.y0 * tile + r);
        ctx.moveTo(f.x0 * tile + r, f.y0 * tile - r);
        ctx.lineTo(f.x0 * tile - r, f.y0 * tile + r);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }
}
