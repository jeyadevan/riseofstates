/**
 * 2D camera. `x`, `y` are the world-pixel coordinates (at zoom 1) shown at the
 * top-left of the viewport. World pixels = tiles × TILE_PX.
 */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  viewW = 800;
  viewH = 600;

  constructor(
    readonly worldW: number,
    readonly worldH: number,
    readonly minZoom: number,
    readonly maxZoom: number,
  ) {}

  setViewport(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    this.clamp();
  }

  pan(dxScreen: number, dyScreen: number): void {
    this.x += dxScreen / this.zoom;
    this.y += dyScreen / this.zoom;
    this.clamp();
  }

  /** Zoom by `factor`, keeping the world point under (sx, sy) fixed on screen. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.screenToWorld(sx, sy);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    this.x = before.x - sx / this.zoom;
    this.y = before.y - sy / this.zoom;
    this.clamp();
  }

  centerOn(wx: number, wy: number): void {
    this.x = wx - this.viewW / 2 / this.zoom;
    this.y = wy - this.viewH / 2 / this.zoom;
    this.clamp();
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.x + sx / this.zoom, y: this.y + sy / this.zoom };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return { x: (wx - this.x) * this.zoom, y: (wy - this.y) * this.zoom };
  }

  private clamp(): void {
    const margin = 200;
    const visW = this.viewW / this.zoom;
    const visH = this.viewH / this.zoom;
    this.x = clampRange(this.x, -margin, this.worldW - visW + margin);
    this.y = clampRange(this.y, -margin, this.worldH - visH + margin);
  }
}

function clampRange(v: number, lo: number, hi: number): number {
  if (hi < lo) return (lo + hi) / 2;
  return Math.min(hi, Math.max(lo, v));
}
