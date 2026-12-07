/**
 * Territory layer. Each nation's land is traced into closed outlines, which
 * are rounded with Chaikin corner-cutting so the borders read as smooth
 * frontiers rather than tile staircases. The land gets a faint wash of the
 * owner's colour and a band along the inside of the frontier. Rebuilt only
 * when `world.bordersVersion` changes. Drawn in ground space.
 */
import type { World } from '../../sim/world';
import { palette } from '../colors';

type Pt = [number, number];

export class BordersLayer {
  private regions = new Map<number, Path2D>();
  private version = -1;
  private builtTile = 0;

  constructor(private readonly world: World) {}

  private rebuild(tile: number): void {
    const { width, height } = this.world.map;
    const owner = this.world.owner;
    this.regions.clear();
    const owners = new Set<number>();
    for (let i = 0; i < width * height; i++) if ((owner[i] as number) >= 0) owners.add(owner[i] as number);
    for (const o of owners) {
      // directed boundary edges, clockwise around each owned tile (y down)
      const next = new Map<number, number[]>();
      const key = (x: number, y: number) => y * (width + 1) + x;
      const add = (x0: number, y0: number, x1: number, y1: number) => {
        const k = key(x0, y0);
        const list = next.get(k);
        if (list) list.push(key(x1, y1));
        else next.set(k, [key(x1, y1)]);
      };
      const own = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && owner[y * width + x] === o;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          if (!own(x, y)) continue;
          if (!own(x, y - 1)) add(x, y, x + 1, y);
          if (!own(x + 1, y)) add(x + 1, y, x + 1, y + 1);
          if (!own(x, y + 1)) add(x + 1, y + 1, x, y + 1);
          if (!own(x - 1, y)) add(x, y + 1, x, y);
        }
      const path = new Path2D();
      for (const [start] of next) {
        while ((next.get(start)?.length ?? 0) > 0) {
          const loop: Pt[] = [];
          let k = start;
          for (let guard = 0; guard < 200000; guard++) {
            const outs = next.get(k);
            const to = outs?.pop();
            if (to === undefined) break;
            loop.push([(k % (width + 1)) * tile, Math.floor(k / (width + 1)) * tile]);
            k = to;
            if (k === start) break;
          }
          if (loop.length < 3) continue;
          const smooth = chaikin(chaikin(chaikin(simplify(loop))));
          smooth.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
          path.closePath();
        }
      }
      this.regions.set(o, path);
    }
    this.version = this.world.bordersVersion;
    this.builtTile = tile;
  }

  draw(ctx: CanvasRenderingContext2D, tile: number, zoom: number): void {
    if (this.version !== this.world.bordersVersion || this.builtTile !== tile) this.rebuild(tile);
    for (const [o, path] of this.regions) {
      const pal = palette(o);
      ctx.fillStyle = pal.tint.replace(/[\d.]+\)$/, '0.10)');
      ctx.fill(path, 'evenodd');
      ctx.save();
      ctx.clip(path, 'evenodd');
      // a soft band inside the frontier, then the frontier line itself
      ctx.strokeStyle = pal.tint.replace(/[\d.]+\)$/, '0.32)');
      ctx.lineWidth = tile * 0.9;
      ctx.stroke(path);
      ctx.strokeStyle = 'rgba(16,12,6,0.55)';
      ctx.lineWidth = Math.max(5, 7 / zoom);
      ctx.stroke(path);
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = Math.max(3, 4 / zoom);
      ctx.stroke(path);
      ctx.restore();
    }
  }
}

/** Drop points that lie on a straight run so corner-cutting only rounds real corners. */
function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n] as Pt;
    const b = pts[i] as Pt;
    const c = pts[(i + 1) % n] as Pt;
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cross !== 0) out.push(b);
  }
  return out.length >= 3 ? out : pts;
}

function chaikin(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i] as Pt;
    const b = pts[(i + 1) % n] as Pt;
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
    out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  return out;
}
