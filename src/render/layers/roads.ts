/**
 * Roads: each building is linked to its owner's nearest city by a dirt track
 * running along the tile grid, cities are linked to their nearest neighbour,
 * and each city sits in a worn square. Purely decorative and render-only;
 * rebuilt when the set of buildings changes. Drawn in ground space.
 */
import { T_MOUNTAIN, T_WATER } from '../../sim/map/tiles';
import { buildingCenter, type Building, type World } from '../../sim/world';

const MAX_ROAD = 16;

export class RoadsLayer {
  private signature = '';
  private roads = new Path2D();
  private squares: { x: number; y: number; r: number }[] = [];

  constructor(private readonly world: World) {}

  private sign(): string {
    let n = 0;
    let s = 0;
    for (const id of this.world.ids) {
      const e = this.world.entities.get(id);
      if (!e || e.type !== 'building') continue;
      n++;
      s = (s * 31 + id * 7 + e.owner * 3 + (e.kind === 'city' ? e.tier : 0)) | 0;
    }
    return `${n}:${s}`;
  }

  private blocked(x0: number, y0: number, x1: number, y1: number, xFirst: boolean): boolean {
    const { map } = this.world;
    const test = (x: number, y: number) => {
      const t = map.terrain[Math.floor(y) * map.width + Math.floor(x)];
      return t === T_WATER || t === T_MOUNTAIN;
    };
    const mx = xFirst ? x1 : x0;
    const my = xFirst ? y0 : y1;
    const steps = (ax: number, ay: number, bx: number, by: number) => {
      const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2);
      for (let i = 0; i <= n; i++) if (test(ax + ((bx - ax) * i) / Math.max(1, n), ay + ((by - ay) * i) / Math.max(1, n))) return true;
      return false;
    };
    return steps(x0, y0, mx, my) || steps(mx, my, x1, y1);
  }

  private link(path: Path2D, ax: number, ay: number, bx: number, by: number, tile: number): void {
    if (Math.abs(bx - ax) + Math.abs(by - ay) > MAX_ROAD * 1.6) return;
    const xFirst = !this.blocked(ax, ay, bx, by, true);
    if (!xFirst && this.blocked(ax, ay, bx, by, false)) return;
    path.moveTo(ax * tile, ay * tile);
    if (xFirst) path.lineTo(bx * tile, ay * tile);
    else path.lineTo(ax * tile, by * tile);
    path.lineTo(bx * tile, by * tile);
  }

  private rebuild(tile: number): void {
    const cities: Building[] = [];
    const others: Building[] = [];
    for (const id of this.world.ids) {
      const e = this.world.entities.get(id);
      if (!e || e.type !== 'building') continue;
      if (e.kind === 'city') cities.push(e);
      else others.push(e);
    }
    const path = new Path2D();
    this.squares = cities.map((c) => {
      const p = buildingCenter(c);
      return { x: p.x * tile, y: p.y * tile, r: (c.tier === 1 ? 3 : 2.4) * tile };
    });
    const nearestCity = (b: Building, exclude?: Building) => {
      const p = buildingCenter(b);
      let best: Building | null = null;
      let bd = Infinity;
      for (const c of cities) {
        if (c === exclude || c.owner !== b.owner) continue;
        const q = buildingCenter(c);
        const d = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      return best && bd <= MAX_ROAD * 1.6 ? best : null;
    };
    for (const b of others) {
      const c = nearestCity(b);
      if (!c) continue;
      const p = buildingCenter(b);
      const q = buildingCenter(c);
      // leave from the building's front edge
      this.link(path, p.x, b.ty + b.size + 0.35, q.x, q.y, tile);
    }
    for (const c of cities) {
      const n = nearestCity(c, c);
      if (!n || n.id < c.id) continue;
      const p = buildingCenter(c);
      const q = buildingCenter(n);
      this.link(path, p.x, p.y, q.x, q.y, tile);
    }
    this.roads = path;
  }

  /** Current layout key; rebuilds the road network when the buildings changed. */
  version(tile: number): string {
    const sig = this.sign();
    if (sig !== this.signature) {
      this.signature = sig;
      this.rebuild(tile);
    }
    return sig;
  }

  draw(ctx: CanvasRenderingContext2D, tile: number): void {
    this.version(tile);
    for (const s of this.squares) {
      const g = ctx.createRadialGradient(s.x, s.y, s.r * 0.3, s.x, s.y, s.r);
      g.addColorStop(0, 'rgba(184,160,112,0.75)');
      g.addColorStop(0.7, 'rgba(176,152,104,0.5)');
      g.addColorStop(1, 'rgba(176,152,104,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(112,92,58,0.55)';
    ctx.lineWidth = tile * 0.46;
    ctx.stroke(this.roads);
    ctx.strokeStyle = '#b8a171';
    ctx.lineWidth = tile * 0.32;
    ctx.stroke(this.roads);
    ctx.strokeStyle = 'rgba(140,118,78,0.45)';
    ctx.lineWidth = tile * 0.05;
    ctx.setLineDash([tile * 0.5, tile * 0.3]);
    ctx.stroke(this.roads);
    ctx.setLineDash([]);
  }
}
