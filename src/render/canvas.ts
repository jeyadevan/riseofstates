/**
 * The Canvas 2D renderer. Reads sim state and UI view state; never mutates
 * either. Draw order: terrain → borders → entities → overlays.
 */
import { BUILDING_DEFS, TILE_PX } from '../sim/config';
import type { PlacementResult } from '../sim/buildings/placement';
import type { BuildingKind } from '../sim/types';
import type { SimEvent, World } from '../sim/world';
import type { Camera } from './camera';
import { BordersLayer } from './layers/borders';
import { EffectsLayer } from './layers/effects';
import { drawEntities, type ViewBounds } from './layers/entities';
import { drawAttritionMarks, drawCaptureRings, drawSupplyRadius } from './layers/overlays';
import { TerrainLayer } from './layers/terrain';

export interface ViewState {
  localPlayer: number;
  selection: ReadonlySet<number>;
  /** Screen-space drag rectangle while box-selecting. */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  ghost: { kind: BuildingKind; tx: number; ty: number; result: PlacementResult } | null;
}

export class Renderer {
  private terrain: TerrainLayer;
  private borders: BordersLayer;
  private effects = new EffectsLayer();

  constructor(
    private readonly world: World,
    private readonly camera: Camera,
  ) {
    this.terrain = new TerrainLayer(world.map);
    this.borders = new BordersLayer(world);
  }

  addEvents(events: readonly SimEvent[], now: number): void {
    this.effects.add(this.world, events, now);
  }

  draw(ctx: CanvasRenderingContext2D, alpha: number, view: ViewState, now = 0): void {
    const cam = this.camera;
    const tile = TILE_PX;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0d0f0e';
    ctx.fillRect(0, 0, cam.viewW, cam.viewH);

    ctx.setTransform(cam.zoom, 0, 0, cam.zoom, -cam.x * cam.zoom, -cam.y * cam.zoom);
    this.terrain.draw(ctx, tile);
    this.borders.draw(ctx, tile, cam.zoom);

    const tl = cam.screenToWorld(0, 0);
    const br = cam.screenToWorld(cam.viewW, cam.viewH);
    const bounds: ViewBounds = { x0: tl.x / tile, y0: tl.y / tile, x1: br.x / tile, y1: br.y / tile };
    drawSupplyRadius(ctx, this.world, alpha, tile, bounds, view.localPlayer, view.selection, cam.zoom);
    drawCaptureRings(ctx, this.world, tile, cam.zoom);
    drawEntities(ctx, this.world, alpha, tile, bounds, view.selection, cam.zoom);
    drawAttritionMarks(ctx, this.world, alpha, tile, bounds, view.localPlayer, now);
    this.effects.draw(ctx, tile, now, cam.zoom);
    if (view.ghost) this.drawGhost(ctx, view.ghost);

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

  private drawGhost(ctx: CanvasRenderingContext2D, g: NonNullable<ViewState['ghost']>): void {
    const tile = TILE_PX;
    const size = BUILDING_DEFS[g.kind].size;
    const ok = g.result.ok;
    ctx.fillStyle = ok ? 'rgba(120,230,120,0.35)' : 'rgba(240,80,70,0.35)';
    ctx.strokeStyle = ok ? 'rgba(150,255,150,0.95)' : 'rgba(255,110,100,0.95)';
    ctx.lineWidth = 2 / this.camera.zoom;
    ctx.fillRect(g.tx * tile, g.ty * tile, size * tile, size * tile);
    ctx.strokeRect(g.tx * tile, g.ty * tile, size * tile, size * tile);
    if (!g.result.ok) {
      const fs = 13 / this.camera.zoom;
      ctx.font = `600 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const tx = (g.tx + size / 2) * tile;
      const ty = g.ty * tile - 6 / this.camera.zoom;
      const w = ctx.measureText(g.result.reason).width + 12 / this.camera.zoom;
      ctx.fillStyle = 'rgba(20,12,10,0.85)';
      ctx.fillRect(tx - w / 2, ty - fs * 1.4, w, fs * 1.5);
      ctx.fillStyle = '#ffb4a8';
      ctx.fillText(g.result.reason, tx, ty);
    }
  }
}
