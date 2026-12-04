/**
 * Territory layer: a filled tint per owner plus an outline along every edge
 * where ownership changes. Rebuilt only when `world.bordersVersion` changes.
 */
import type { World } from '../../sim/world';
import { palette } from '../colors';

export class BordersLayer {
  private tint: HTMLCanvasElement;
  private outlines = new Map<number, Path2D>();
  private version = -1;

  constructor(private readonly world: World) {
    this.tint = document.createElement('canvas');
    this.tint.width = world.map.width;
    this.tint.height = world.map.height;
  }

  private rebuild(tile: number): void {
    const { width, height } = this.world.map;
    const owner = this.world.owner;
    const ctx = this.tint.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(width, height);
    const rgba = this.world.players.map((p) => hexToRgb(palette(p.id).fill));
    for (let i = 0; i < width * height; i++) {
      const o = owner[i] as number;
      if (o < 0) continue;
      const c = rgba[o];
      if (!c) continue;
      img.data[i * 4] = c[0];
      img.data[i * 4 + 1] = c[1];
      img.data[i * 4 + 2] = c[2];
      img.data[i * 4 + 3] = 46;
    }
    ctx.putImageData(img, 0, 0);

    this.outlines.clear();
    const path = (o: number) => {
      let p = this.outlines.get(o);
      if (!p) {
        p = new Path2D();
        this.outlines.set(o, p);
      }
      return p;
    };
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const o = owner[y * width + x] as number;
        if (o < 0) continue;
        const p = path(o);
        const left = x > 0 ? (owner[y * width + x - 1] as number) : -2;
        const right = x < width - 1 ? (owner[y * width + x + 1] as number) : -2;
        const up = y > 0 ? (owner[(y - 1) * width + x] as number) : -2;
        const down = y < height - 1 ? (owner[(y + 1) * width + x] as number) : -2;
        // inset the line slightly so two neighbouring nations' borders sit side by side
        const inset = 1.5;
        const X0 = x * tile;
        const Y0 = y * tile;
        const X1 = X0 + tile;
        const Y1 = Y0 + tile;
        if (left !== o) {
          p.moveTo(X0 + inset, Y0);
          p.lineTo(X0 + inset, Y1);
        }
        if (right !== o) {
          p.moveTo(X1 - inset, Y0);
          p.lineTo(X1 - inset, Y1);
        }
        if (up !== o) {
          p.moveTo(X0, Y0 + inset);
          p.lineTo(X1, Y0 + inset);
        }
        if (down !== o) {
          p.moveTo(X0, Y1 - inset);
          p.lineTo(X1, Y1 - inset);
        }
      }
    this.version = this.world.bordersVersion;
  }

  draw(ctx: CanvasRenderingContext2D, tile: number, zoom: number): void {
    if (this.version !== this.world.bordersVersion) this.rebuild(tile);
    const { width, height } = this.world.map;
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.tint, 0, 0, width * tile, height * tile);
    ctx.imageSmoothingEnabled = smooth;
    ctx.lineWidth = Math.max(2, 2.5 / zoom);
    ctx.lineCap = 'square';
    for (const [o, p] of this.outlines) {
      ctx.strokeStyle = palette(o).line;
      ctx.stroke(p);
    }
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
