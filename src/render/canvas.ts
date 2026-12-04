/**
 * The Canvas 2D renderer. Reads sim state and UI view state; never mutates
 * either. Draw order: terrain → borders → entities → overlays.
 */
import { TILE_PX } from '../sim/config';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { drawEntities, type ViewBounds } from './layers/entities';
import { TerrainLayer } from './layers/terrain';

export interface ViewState {
  localPlayer: number;
  selection: ReadonlySet<number>;
  /** Screen-space drag rectangle while box-selecting. */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
}

export class Renderer {
  private terrain: TerrainLayer;

  constructor(
    private readonly world: World,
    private readonly camera: Camera,
  ) {
    this.terrain = new TerrainLayer(world.map);
  }

  draw(ctx: CanvasRenderingContext2D, alpha: number, view: ViewState): void {
    const cam = this.camera;
    const tile = TILE_PX;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0d0f0e';
    ctx.fillRect(0, 0, cam.viewW, cam.viewH);

    ctx.setTransform(cam.zoom, 0, 0, cam.zoom, -cam.x * cam.zoom, -cam.y * cam.zoom);
    this.terrain.draw(ctx, tile);

    const tl = cam.screenToWorld(0, 0);
    const br = cam.screenToWorld(cam.viewW, cam.viewH);
    const bounds: ViewBounds = { x0: tl.x / tile, y0: tl.y / tile, x1: br.x / tile, y1: br.y / tile };
    drawEntities(ctx, this.world, alpha, tile, bounds, view.selection, cam.zoom);

    // screen-space overlays
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (view.box) {
      const { x0, y0, x1, y1 } = view.box;
      ctx.fillStyle = 'rgba(242,240,160,0.10)';
      ctx.strokeStyle = 'rgba(242,240,160,0.9)';
      ctx.lineWidth = 1;
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
  }
}
