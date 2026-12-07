/**
 * Isometric camera. `x`, `y` are the iso-pixel coordinates (at zoom 1) shown
 * at the top-left of the viewport. The public API speaks ground pixels
 * (tiles × TILE_PX): `centerOn`, `screenToWorld` and `worldToScreen` convert
 * through the 2:1 projection, so callers never deal with the rotation.
 */
import { groundToIso, isoToGround } from './iso';

/** Zoom a match opens at: close enough to read figures, wide enough to see the town. */
export const START_ZOOM = 1.35;

export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  viewW = 800;
  viewH = 600;
  /** Where an eased zoom is heading, and the screen point it keeps still (NaN = not zooming). */
  private zTarget = NaN;
  private zsx = 0;
  private zsy = 0;
  /** The iso point an eased glide is bringing to the centre of the view (null = not gliding). */
  private glide: { x: number; y: number } | null = null;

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
    this.glide = null;
    this.x += dxScreen / this.zoom;
    this.y += dyScreen / this.zoom;
    this.clamp();
  }

  /** Zoom by `factor`, keeping the ground point under (sx, sy) fixed on screen. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const ix = this.x + sx / this.zoom;
    const iy = this.y + sy / this.zoom;
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    this.x = ix - sx / this.zoom;
    this.y = iy - sy / this.zoom;
    this.clamp();
  }

  /** Zoom by `factor` smoothly over the next few frames (see `update`), keeping (sx, sy) fixed. */
  zoomTo(sx: number, sy: number, factor: number): void {
    const from = Number.isNaN(this.zTarget) ? this.zoom : this.zTarget;
    this.zTarget = Math.min(this.maxZoom, Math.max(this.minZoom, from * factor));
    this.zsx = sx;
    this.zsy = sy;
  }

  /** Glide the view over to centre on a ground-pixel position. */
  glideTo(wx: number, wy: number): void {
    const p = groundToIso(wx, wy);
    this.glide = { x: p.x, y: p.y };
  }

  /** Advance eased zoom and glides by `dt` seconds. */
  update(dt: number): void {
    if (!Number.isNaN(this.zTarget)) {
      // ease in log space, so zooming in and out feel alike
      const k = 1 - Math.exp(-16 * dt);
      const ratio = this.zTarget / this.zoom;
      if (Math.abs(ratio - 1) < 0.002) {
        this.zoomAt(this.zsx, this.zsy, ratio);
        this.zTarget = NaN;
      } else this.zoomAt(this.zsx, this.zsy, Math.pow(ratio, k));
    }
    if (this.glide) {
      const k = 1 - Math.exp(-7 * dt);
      const cx = this.x + this.viewW / 2 / this.zoom;
      const cy = this.y + this.viewH / 2 / this.zoom;
      const dx = this.glide.x - cx;
      const dy = this.glide.y - cy;
      if (Math.abs(dx) + Math.abs(dy) < 1) {
        this.centerOnIso(this.glide.x, this.glide.y);
        this.glide = null;
      } else {
        this.x += dx * k;
        this.y += dy * k;
        const bx = this.x;
        const by = this.y;
        this.clamp();
        // the edge of the map stops the glide
        if (bx !== this.x || by !== this.y) this.glide = null;
      }
    }
  }

  /** Centre the view on a ground-pixel position. */
  centerOn(wx: number, wy: number): void {
    const p = groundToIso(wx, wy);
    this.centerOnIso(p.x, p.y);
  }

  centerOnIso(ix: number, iy: number): void {
    this.glide = null;
    this.x = ix - this.viewW / 2 / this.zoom;
    this.y = iy - this.viewH / 2 / this.zoom;
    this.clamp();
  }

  /** Screen pixel → ground pixel on the map plane. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return isoToGround(this.x + sx / this.zoom, this.y + sy / this.zoom);
  }

  /** Ground pixel → screen pixel. */
  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const p = groundToIso(wx, wy);
    return this.isoToScreen(p.x, p.y);
  }

  isoToScreen(ix: number, iy: number): { x: number; y: number } {
    return { x: (ix - this.x) * this.zoom, y: (iy - this.y) * this.zoom };
  }

  /** The visible rectangle in iso pixels. */
  isoView(): { x0: number; y0: number; x1: number; y1: number } {
    return { x0: this.x, y0: this.y, x1: this.x + this.viewW / this.zoom, y1: this.y + this.viewH / this.zoom };
  }

  /** Canvas transform that draws ground pixels in place (a shear plus the camera). */
  groundTransform(ctx: CanvasRenderingContext2D): void {
    const z = this.zoom;
    ctx.setTransform(z, z / 2, -z, z / 2, -this.x * z, -this.y * z);
  }

  /** Canvas transform that draws iso pixels in place. */
  isoTransform(ctx: CanvasRenderingContext2D): void {
    const z = this.zoom;
    ctx.setTransform(z, 0, 0, z, -this.x * z, -this.y * z);
  }

  private clamp(): void {
    const margin = 240;
    const visW = this.viewW / this.zoom;
    const visH = this.viewH / this.zoom;
    // The map's diamond spans x ∈ [-worldH, worldW], y ∈ [0, (worldW + worldH) / 2] in iso pixels.
    this.x = clampRange(this.x, -this.worldH - margin, this.worldW - visW + margin);
    this.y = clampRange(this.y, -margin - 120, (this.worldW + this.worldH) / 2 - visH + margin);
  }
}

function clampRange(v: number, lo: number, hi: number): number {
  if (hi < lo) return (lo + hi) / 2;
  return Math.min(hi, Math.max(lo, v));
}
