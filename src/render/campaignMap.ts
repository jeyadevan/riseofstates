/**
 * Draws the World Campaign's map: provinces in their owner's colour, the
 * borders between provinces and between powers, sea lanes, and at each
 * province its garrison, forts, capital star, wonder and rare good. The land is
 * built once per change of hands into an image of one pixel per grid cell;
 * borders and labels are drawn over it at screen scale.
 */
import { armySize } from '../campaign/army';
import { regionOf } from '../campaign/regions';
import type { Campaign } from '../campaign/types';
import { wonderAt } from '../campaign/wonders';
import type { Badge, Mark } from '../campaign/view';
import type { MapView } from '../ui/campaignMapView';
import { powerColor, SELECT_COLOR } from './colors';
import { GOOD_COLOR } from './goods';

const SEA = '#162536';
const PARCHMENT = '#ece2cb';
const INK = '#10151d';
const MADDER = '#e0664a';
const BRASS = '#c9a456';
/** How much of the owner's colour shows in the land (the rest is a dry parchment brown). */
const LAND_TONE = 0.72;
const EARTH = [150, 132, 104] as const;

/** A unit edge between two grid cells; `a` and `b` are their provinces (-1 for sea). */
interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  a: number;
  b: number;
}

interface Layers {
  key: string;
  land: HTMLCanvasElement;
  edges: Edge[];
}

const LEVELS = ['I', 'II', 'III', 'IV'];

let cache: { c: Campaign; layers: Layers } | null = null;

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function layersOf(c: Campaign): Layers {
  const key = c.provinces.map((p) => p.owner).join(',');
  if (cache && cache.c === c && cache.layers.key === key) return cache.layers;
  const { w, h, cells } = c.grid;
  const land = document.createElement('canvas');
  land.width = w;
  land.height = h;
  const g = land.getContext('2d')!;
  const img = g.createImageData(w, h);
  const sea = rgb(SEA);
  const tones = c.powers.map((p) => {
    const f = rgb(powerColor(p.free ? -1 : p.id).fill);
    return f.map((v, i) => Math.round(v * LAND_TONE + (EARTH[i] as number) * (1 - LAND_TONE)));
  });
  for (let i = 0; i < w * h; i++) {
    const p = cells[i] as number;
    const col = p < 0 ? sea : (tones[c.provinces[p]!.owner] ?? sea);
    img.data[i * 4] = col[0] as number;
    img.data[i * 4 + 1] = col[1] as number;
    img.data[i * 4 + 2] = col[2] as number;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const edges: Edge[] = [];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : (cells[y * w + x] as number));
  for (let y = 0; y <= h; y++)
    for (let x = 0; x <= w; x++) {
      const here = at(x, y);
      const left = at(x - 1, y);
      const up = at(x, y - 1);
      if (here !== left && (here >= 0 || left >= 0)) edges.push({ x1: x, y1: y, x2: x, y2: y + 1, a: left, b: here });
      if (here !== up && (here >= 0 || up >= 0)) edges.push({ x1: x, y1: y, x2: x + 1, y2: y, a: up, b: here });
    }
  const layers = { key, land, edges };
  cache = { c, layers };
  return layers;
}

function stroke(ctx: CanvasRenderingContext2D, v: MapView, edges: Edge[], keep: (e: Edge) => boolean): void {
  ctx.beginPath();
  for (const e of edges) {
    if (!keep(e)) continue;
    ctx.moveTo((e.x1 - v.x) * v.zoom, (e.y1 - v.y) * v.zoom);
    ctx.lineTo((e.x2 - v.x) * v.zoom, (e.y2 - v.y) * v.zoom);
  }
  ctx.stroke();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

/** A small supply wagon centred on (x, y): a brass load on two wheels. */
function wagon(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = BRASS;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x - 8, y - 6, 16, 8, 2);
  ctx.fill();
  ctx.stroke();
  for (const wx of [x - 4.5, x + 4.5]) {
    ctx.beginPath();
    ctx.arc(wx, y + 4, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.strokeStyle = PARCHMENT;
    ctx.stroke();
  }
}

/** A wonder: a small stepped pyramid standing on (x, y), brass once finished and an outline while it is being built. */
function monument(ctx: CanvasRenderingContext2D, x: number, y: number, finished: boolean): void {
  ctx.beginPath();
  ctx.moveTo(x - 9, y);
  for (const [dx, dy] of [[-9, -4], [-6, -4], [-6, -8], [-3, -8], [-3, -13], [3, -13], [3, -8], [6, -8], [6, -4], [9, -4], [9, 0]] as const) ctx.lineTo(x + dx, y + dy);
  ctx.closePath();
  ctx.fillStyle = finished ? BRASS : 'rgba(16,21,29,0.86)';
  ctx.fill();
  ctx.strokeStyle = finished ? INK : BRASS;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** A province warned of attack: a small madder pennant with a bang. */
function warning(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - 7);
  ctx.lineTo(x + 7, y + 5);
  ctx.lineTo(x - 7, y + 5);
  ctx.closePath();
  ctx.fillStyle = MADDER;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.fillRect(x - 1, y - 3, 2, 4.5);
  ctx.fillRect(x - 1, y + 2.5, 2, 1.5);
}

/** A province the player has a report of: a small open eye. */
function eye(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.beginPath();
  ctx.moveTo(x - 6, y);
  ctx.quadraticCurveTo(x, y - 6, x + 6, y);
  ctx.quadraticCurveTo(x, y + 6, x - 6, y);
  ctx.closePath();
  ctx.fillStyle = PARCHMENT;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 2, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
}

export function drawCampaignMap(
  ctx: CanvasRenderingContext2D,
  c: Campaign,
  v: MapView,
  w: number,
  h: number,
  marks: {
    selected: number;
    targets: Map<number, Mark>;
    badges?: Badge[];
    /** What each province's label shows (the player's sight); without it, every garrison and fort as it is. */
    labels?: Map<number, { troops: string; forts: number | null }>;
  },
): void {
  const { land, edges } = layersOf(c);
  const z = v.zoom;
  const sx = (x: number) => (x - v.x) * z;
  const sy = (y: number) => (y - v.y) * z;
  const owner = (p: number) => (p < 0 ? -1 : c.provinces[p]!.owner);

  ctx.save();
  ctx.fillStyle = SEA;
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(land, sx(0), sy(0), c.grid.w * z, c.grid.h * z);
  ctx.lineCap = 'round';

  // coasts, province edges, then the frontiers between powers
  ctx.strokeStyle = 'rgba(236,226,203,0.35)';
  ctx.lineWidth = 1;
  stroke(ctx, v, edges, (e) => e.a < 0 || e.b < 0);
  ctx.strokeStyle = 'rgba(16,21,29,0.35)';
  stroke(ctx, v, edges, (e) => e.a >= 0 && e.b >= 0 && owner(e.a) === owner(e.b));
  ctx.strokeStyle = 'rgba(16,21,29,0.85)';
  ctx.lineWidth = Math.max(1.5, z * 0.3);
  stroke(ctx, v, edges, (e) => e.a >= 0 && e.b >= 0 && owner(e.a) !== owner(e.b));

  // sea lanes
  ctx.strokeStyle = 'rgba(236,226,203,0.55)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([2, 5]);
  ctx.beginPath();
  for (const p of c.provinces)
    for (const j of p.sea) {
      if (j < p.id) continue;
      const q = c.provinces[j]!;
      ctx.moveTo(sx(p.cx + 0.5), sy(p.cy + 0.5));
      ctx.lineTo(sx(q.cx + 0.5), sy(q.cy + 0.5));
    }
  ctx.stroke();
  ctx.setLineDash([]);

  // your allies' land: a dashed parchment line just inside their frontier with the rest of the world
  const allied = new Set((marks.badges ?? []).filter((b) => b.kind === 'ally').map((b) => b.province));
  if (allied.size > 0) {
    ctx.strokeStyle = 'rgba(236,226,203,0.9)';
    ctx.lineWidth = Math.max(1.5, z * 0.22);
    ctx.setLineDash([5, 4]);
    stroke(ctx, v, edges, (e) => allied.has(e.a) !== allied.has(e.b));
    ctx.setLineDash([]);
  }

  // the selected province's region
  const region = marks.selected >= 0 ? regionOf(c, marks.selected) : null;
  if (region) {
    const inside = new Set(region.provinces);
    for (const [style, width] of [[INK, 6], [BRASS, 3]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      stroke(ctx, v, edges, (e) => inside.has(e.a) !== inside.has(e.b));
    }
  }

  // where the selected army can go, then the selection itself
  for (const [id, mark] of marks.targets) {
    ctx.strokeStyle = mark === 'attack' ? MADDER : PARCHMENT;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(mark === 'attack' ? [6, 4] : []);
    stroke(ctx, v, edges, (e) => (e.a === id) !== (e.b === id));
  }
  ctx.setLineDash([]);
  if (marks.selected >= 0) {
    ctx.strokeStyle = SELECT_COLOR;
    ctx.lineWidth = 3;
    stroke(ctx, v, edges, (e) => (e.a === marks.selected) !== (e.b === marks.selected));
  }

  // labels: name, garrison, forts, capital star, rare good, a convoy on its way
  const named = z >= 5;
  const convoy = (marks.badges ?? []).find((b) => b.kind === 'convoy')?.province ?? -1;
  const seen = new Set((marks.badges ?? []).filter((b) => b.kind === 'seen').map((b) => b.province));
  const threatened = new Set((marks.badges ?? []).filter((b) => b.kind === 'threat').map((b) => b.province));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of c.provinces) {
    const x = sx(p.cx + 0.5);
    const y = sy(p.cy + 0.5);
    if (x < -60 || y < -40 || x > w + 60 || y > h + 40) continue;
    const capital = c.powers[p.owner]?.capital === p.id;
    const label = marks.labels?.get(p.id);
    const text = label ? label.troops : String(armySize(p.garrison));
    const forts = label ? (label.forts ?? 0) : p.forts;
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    const bw = Math.max(22, ctx.measureText(text).width + 12);
    const bh = 17;
    ctx.fillStyle = 'rgba(16,21,29,0.86)';
    ctx.strokeStyle = capital ? BRASS : 'rgba(236,226,203,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PARCHMENT;
    ctx.fillText(text, x, y + 0.5);
    if (capital) {
      star(ctx, x, y - bh / 2 - 8, 7);
      ctx.fillStyle = BRASS;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    const wonder = wonderAt(c, p.id);
    if (wonder) monument(ctx, x, y - bh / 2 - 3, wonder.left === 0);
    if (p.good) {
      ctx.beginPath();
      ctx.arc(x - bw / 2 - 7, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = GOOD_COLOR[p.good];
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    if (p.id === convoy) wagon(ctx, x + bw / 2 + 13, y);
    if (seen.has(p.id)) eye(ctx, x + bw / 2 + 10, y);
    if (threatened.has(p.id)) warning(ctx, x + bw / 2 + 9, y - bh / 2 - 5);
    for (let f = 0; f < forts; f++) {
      ctx.fillStyle = BRASS;
      ctx.strokeStyle = INK;
      const fx = x - ((forts - 1) * 8) / 2 + f * 8 - 3;
      ctx.fillRect(fx, y + bh / 2 + 3, 6, 6);
      ctx.strokeRect(fx, y + bh / 2 + 3, 6, 6);
    }
    if (named) {
      ctx.font = '13px "Palatino Linotype", Palatino, Georgia, serif';
      const ny = y + bh / 2 + (forts > 0 ? 20 : 12);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(16,21,29,0.8)';
      // a province built up shows its level after its name
      const name = p.built > 0 ? `${p.name} ${LEVELS[p.built]}` : p.name;
      ctx.strokeText(name, x, ny);
      ctx.fillStyle = PARCHMENT;
      ctx.fillText(name, x, ny);
    }
  }
  ctx.restore();
}
