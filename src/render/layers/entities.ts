/**
 * Units and buildings as coloured geometric primitives. Reads sim state only.
 * Unit positions are interpolated between the previous and current tick.
 */
import { UNIT_DEFS } from '../../sim/config';
import type { Building, Unit, World } from '../../sim/world';
import { HP_GOOD, HP_LOW, HP_MID, palette, SELECT_COLOR } from '../colors';

export interface ViewBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function lerpPos(u: Unit, alpha: number): { x: number; y: number } {
  return { x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha };
}

function hpColor(f: number): string {
  return f > 0.6 ? HP_GOOD : f > 0.3 ? HP_MID : HP_LOW;
}

export function drawHpBar(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number, frac: number, zoom: number): void {
  const h = Math.max(3, 4 / zoom);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(cx - w / 2 - 1, top - 1, w + 2, h + 2);
  ctx.fillStyle = hpColor(frac);
  ctx.fillRect(cx - w / 2, top, w * Math.max(0, Math.min(1, frac)), h);
}

const BUILDING_GLYPH: Record<string, string> = {
  farm: 'F', woodcutter: 'W', mine: 'M', library: 'L', university: 'U', barracks: 'B', stable: 'S', siegeWorks: 'G', fort: 'T',
};

export function drawBuilding(ctx: CanvasRenderingContext2D, b: Building, tile: number, selected: boolean, zoom: number): void {
  const pal = palette(b.owner);
  const x = b.tx * tile;
  const y = b.ty * tile;
  const s = b.size * tile;
  const pad = tile * 0.12;
  const built = b.progress >= 1;
  ctx.save();
  if (!built) ctx.globalAlpha = 0.55;
  if (b.kind === 'city') {
    // walled city: outer wall, inner keep
    ctx.fillStyle = pal.dark;
    ctx.fillRect(x + pad, y + pad, s - pad * 2, s - pad * 2);
    ctx.fillStyle = pal.fill;
    ctx.fillRect(x + pad * 2, y + pad * 2, s - pad * 4, s - pad * 4);
    ctx.fillStyle = pal.light;
    const k = s * 0.32;
    ctx.fillRect(x + s / 2 - k / 2, y + s / 2 - k / 2, k, k);
    // corner towers
    ctx.fillStyle = pal.dark;
    const tw = tile * 0.55;
    for (const [ox, oy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      ctx.fillRect(x + pad + ox * (s - pad * 2 - tw), y + pad + oy * (s - pad * 2 - tw), tw, tw);
    }
    if (b.tier === 1) {
      ctx.strokeStyle = pal.light;
      ctx.lineWidth = tile * 0.12;
      ctx.strokeRect(x + pad * 0.5, y + pad * 0.5, s - pad, s - pad);
    }
    if (b.reduced) {
      ctx.strokeStyle = 'rgba(20,20,20,0.85)';
      ctx.lineWidth = tile * 0.15;
      ctx.beginPath();
      ctx.moveTo(x + pad, y + pad);
      ctx.lineTo(x + s - pad, y + s - pad);
      ctx.moveTo(x + s - pad, y + pad);
      ctx.lineTo(x + pad, y + s - pad);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = pal.dark;
    ctx.fillRect(x + pad, y + pad, s - pad * 2, s - pad * 2);
    ctx.fillStyle = b.kind === 'farm' ? '#b79d4a' : pal.fill;
    ctx.fillRect(x + pad * 2, y + pad * 2, s - pad * 4, s - pad * 4);
    if (b.kind === 'farm') {
      ctx.strokeStyle = 'rgba(90,70,20,0.7)';
      ctx.lineWidth = tile * 0.06;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(x + pad * 2, y + pad * 2 + ((s - pad * 4) * i) / 4);
        ctx.lineTo(x + s - pad * 2, y + pad * 2 + ((s - pad * 4) * i) / 4);
        ctx.stroke();
      }
      ctx.fillStyle = pal.fill;
      ctx.fillRect(x + pad, y + pad, tile * 0.4, tile * 0.4);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `bold ${Math.round(tile * 0.7)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(BUILDING_GLYPH[b.kind] ?? '?', x + s / 2, y + s / 2 + 1);
  }
  ctx.restore();
  if (!built) {
    // construction progress bar
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x + pad, y + s - pad - tile * 0.2, s - pad * 2, tile * 0.2);
    ctx.fillStyle = '#e8d27a';
    ctx.fillRect(x + pad, y + s - pad - tile * 0.2, (s - pad * 2) * b.progress, tile * 0.2);
  }
  if (selected) {
    ctx.strokeStyle = SELECT_COLOR;
    ctx.lineWidth = Math.max(1.5, 2 / zoom);
    ctx.strokeRect(x + 1, y + 1, s - 2, s - 2);
  }
  if (selected || b.hp < b.maxHp) drawHpBar(ctx, x + s / 2, y - tile * 0.35, s * 0.8, b.hp / b.maxHp, zoom);
}

export function drawUnit(
  ctx: CanvasRenderingContext2D,
  u: Unit,
  x: number,
  y: number,
  tile: number,
  selected: boolean,
  zoom: number,
): void {
  const pal = palette(u.owner);
  const r = UNIT_DEFS[u.kind].radius * tile;
  const cx = x * tile;
  const cy = y * tile;
  if (selected) {
    ctx.strokeStyle = SELECT_COLOR;
    ctx.lineWidth = Math.max(1.2, 1.6 / zoom);
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.55, r * 1.25, r * 0.7, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = pal.fill;
  ctx.strokeStyle = pal.dark;
  ctx.lineWidth = Math.max(1, 1.5 / zoom);
  ctx.beginPath();
  switch (u.kind) {
    case 'citizen':
      ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
      break;
    case 'light':
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    case 'heavy':
      ctx.rect(cx - r, cy - r, r * 2, r * 2);
      break;
    case 'ranged':
      ctx.moveTo(cx, cy - r * 1.15);
      ctx.lineTo(cx + r * 1.05, cy);
      ctx.lineTo(cx, cy + r * 1.15);
      ctx.lineTo(cx - r * 1.05, cy);
      ctx.closePath();
      break;
    case 'cavalry':
      ctx.moveTo(cx, cy - r * 1.1);
      ctx.lineTo(cx + r * 1.1, cy + r * 0.9);
      ctx.lineTo(cx - r * 1.1, cy + r * 0.9);
      ctx.closePath();
      break;
    case 'siege':
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 5;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    case 'supply':
      ctx.rect(cx - r * 1.1, cy - r * 0.7, r * 2.2, r * 1.4);
      break;
    case 'general':
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const rr = k % 2 ? r * 0.5 : r * 1.15;
        const px = cx + Math.cos(a) * rr;
        const py = cy + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
  }
  ctx.fill();
  ctx.stroke();
  if (u.kind === 'citizen') {
    ctx.fillStyle = pal.light;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  if (selected || u.hp < u.maxHp) drawHpBar(ctx, cx, cy - r - tile * 0.28, tile * 0.7, u.hp / u.maxHp, zoom);
}

export function drawEntities(
  ctx: CanvasRenderingContext2D,
  world: World,
  alpha: number,
  tile: number,
  view: ViewBounds,
  selection: ReadonlySet<number>,
  zoom: number,
): void {
  // buildings first, then units on top
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'building') continue;
    if (e.tx + e.size < view.x0 || e.ty + e.size < view.y0 || e.tx > view.x1 || e.ty > view.y1) continue;
    drawBuilding(ctx, e, tile, selection.has(id), zoom);
  }
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'unit' || e.garrisonedIn) continue;
    const p = lerpPos(e, alpha);
    if (p.x < view.x0 - 1 || p.y < view.y0 - 1 || p.x > view.x1 + 1 || p.y > view.y1 + 1) continue;
    drawUnit(ctx, e, p.x, p.y, tile, selection.has(id), zoom);
  }
}
