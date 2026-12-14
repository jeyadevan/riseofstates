/**
 * The Canvas 2D renderer, isometric. Reads sim state and UI view state; never
 * mutates either. Three passes:
 *   ground  (ground transform): terrain, roads, borders, rings, footprints;
 *   upright (iso transform):    fallen units, scenery, buildings and units in
 *                               depth order, projectiles;
 *   screen  (identity):         health bars, city labels, the drag box.
 */
import { drawSiteLabel, drawSites } from './layers/sites';
import { BUILDING_DEFS, TILE_PX } from '../sim/config';
import type { PlacementResult } from '../sim/buildings/placement';
import type { BuildingKind } from '../sim/types';
import type { SimEvent, World } from '../sim/world';
import { buildingSprite } from './art/buildings';
import { blit } from './art/paint';
import type { Camera } from './camera';
import { HP_GOOD, HP_LOW, HP_MID, palette, SELECT_COLOR } from './colors';
import { tileToIso } from './iso';
import { BordersLayer } from './layers/borders';
import { EffectsLayer } from './layers/effects';
import { drawAttritionMarks, drawCaptureRings, drawCharges, drawSupplyRadius, type ViewBounds } from './layers/overlays';
import { drawDestinations, drawGroundPings, drawSeepMarks, drawShoalMarks, drawTargetMarks, type OrderPing } from './layers/orders';
import { RoadsLayer } from './layers/roads';
import { TerrainLayer } from './layers/terrain';
import { WaterLayer } from './layers/water';
import { Birds } from './layers/ambient';
import { WorldLayer } from './layers/world';
import { Fog } from './fog';

export interface ViewState {
  localPlayer: number;
  selection: ReadonlySet<number>;
  /** Screen-space drag rectangle while box-selecting. */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  ghost: { kind: BuildingKind; tx: number; ty: number; result: PlacementResult } | null;
  /** Orders just given, for their markers. */
  pings: readonly OrderPing[];
  /** The fishing ground under the pointer while fishing boats are selected (-1 = none). */
  hoverShoal: number;
  /** The rare site under the pointer (-1 = none). */
  hoverSite: number;
}

export class Renderer {
  private terrain: TerrainLayer;
  private water: WaterLayer;
  private birds: Birds;
  private roads: RoadsLayer;
  private borders: BordersLayer;
  private things: WorldLayer;
  private effects = new EffectsLayer();
  /** What the local player can see. */
  readonly fog: Fog;
  /** The static ground (terrain, roads, borders) for an area a little larger than the view. */
  private ground: {
    canvas: HTMLCanvasElement;
    zoom: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    borders: number;
    roads: string;
  } | null = null;

  constructor(
    private readonly world: World,
    private readonly camera: Camera,
  ) {
    this.terrain = new TerrainLayer(world.map);
    this.water = new WaterLayer(world.map);
    this.birds = new Birds(world.map.width, world.map.height);
    this.roads = new RoadsLayer(world);
    this.borders = new BordersLayer(world);
    this.fog = new Fog(world, 0);
    this.things = new WorldLayer(world, this.fog);
  }

  addEvents(events: readonly SimEvent[], now: number): void {
    this.effects.add(this.world, events, now);
  }

  /** Tile-space bounding box of what the camera sees. */
  private tileBounds(): ViewBounds {
    const cam = this.camera;
    const pts = [cam.screenToWorld(0, 0), cam.screenToWorld(cam.viewW, 0), cam.screenToWorld(0, cam.viewH), cam.screenToWorld(cam.viewW, cam.viewH)];
    return {
      x0: Math.min(...pts.map((p) => p.x)) / TILE_PX - 2,
      y0: Math.min(...pts.map((p) => p.y)) / TILE_PX - 2,
      x1: Math.max(...pts.map((p) => p.x)) / TILE_PX + 2,
      y1: Math.max(...pts.map((p) => p.y)) / TILE_PX + 2,
    };
  }

  draw(ctx: CanvasRenderingContext2D, alpha: number, view: ViewState, now = 0): void {
    const cam = this.camera;
    const tile = TILE_PX;
    const world = this.world;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#14110c';
    ctx.fillRect(0, 0, cam.viewW, cam.viewH);
    if (this.fog.player !== view.localPlayer) {
      this.fog.player = view.localPlayer;
      this.fog.explored.fill(0);
      this.fog.update(true);
    } else this.fog.update();

    // ── ground ──
    this.drawStaticGround(ctx);
    const bounds = this.tileBounds();
    cam.isoTransform(ctx);
    this.water.draw(ctx, bounds, now, cam.zoom);
    cam.groundTransform(ctx);
    drawSupplyRadius(ctx, world, alpha, tile, bounds, view.localPlayer, view.selection, cam.zoom);
    drawCaptureRings(ctx, world, tile, cam.zoom);
    for (const id of view.selection) {
      const b = world.entities.get(id);
      if (!b || b.type !== 'building') continue;
      ctx.lineWidth = Math.max(2, 3 / cam.zoom);
      ctx.strokeStyle = 'rgba(10,8,4,0.6)';
      ctx.strokeRect(b.tx * tile - 3, b.ty * tile - 3, b.size * tile + 6, b.size * tile + 6);
      ctx.lineWidth = Math.max(1.2, 1.8 / cam.zoom);
      ctx.strokeStyle = b.owner === view.localPlayer ? SELECT_COLOR : palette(b.owner).light;
      ctx.strokeRect(b.tx * tile - 3, b.ty * tile - 3, b.size * tile + 6, b.size * tile + 6);
      if (b.owner === view.localPlayer && b.rallyX >= 0) this.rallyLine(ctx, b.tx + b.size / 2, b.ty + b.size / 2, b.rallyX, b.rallyY);
    }
    if (view.ghost) {
      const g = view.ghost;
      const size = BUILDING_DEFS[g.kind].size;
      ctx.fillStyle = g.result.ok ? 'rgba(120,230,120,0.28)' : 'rgba(240,80,70,0.32)';
      ctx.strokeStyle = g.result.ok ? 'rgba(150,255,150,0.95)' : 'rgba(255,110,100,0.95)';
      ctx.lineWidth = 2;
      ctx.fillRect(g.tx * tile, g.ty * tile, size * tile, size * tile);
      ctx.strokeRect(g.tx * tile, g.ty * tile, size * tile, size * tile);
    }

    // ── upright ──
    cam.isoTransform(ctx);
    this.effects.drawGround(ctx, now);
    drawSites(ctx, world, this.fog, view.localPlayer, view.hoverSite, cam.zoom);
    drawShoalMarks(ctx, world, view.selection, view.localPlayer, view.hoverShoal, bounds, cam.zoom, now);
    drawSeepMarks(ctx, world, this.fog, view.ghost, bounds, cam.zoom, now);
    drawDestinations(ctx, world, view.selection, view.localPlayer, cam.zoom);
    this.things.draw(ctx, cam.isoView(), alpha, now, view.selection);
    this.effects.draw(ctx, now);
    const fog = this.fog.image();
    if (fog) {
      cam.groundTransform(ctx);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(fog, 0, 0, world.map.width * tile, world.map.height * tile);
      cam.isoTransform(ctx);
    }
    drawTargetMarks(ctx, world, view.pings, view.selection, view.localPlayer, alpha, cam.zoom, now, (e) => this.fog.shows(e));
    drawGroundPings(ctx, view.pings, cam.zoom, now);
    drawCharges(ctx, world, cam.zoom, now);
    if (view.hoverSite >= 0) drawSiteLabel(ctx, world, this.fog, view.localPlayer, view.hoverSite, cam.zoom);
    for (const id of view.selection) {
      const b = world.entities.get(id);
      if (b && b.type === 'building' && b.owner === view.localPlayer && b.rallyX >= 0) this.rallyFlag(ctx, b.rallyX, b.rallyY, b.owner);
    }
    if (view.ghost) {
      const g = view.ghost;
      const age = world.players[view.localPlayer]?.age ?? 0;
      const s = buildingSprite({ kind: g.kind, owner: view.localPlayer, age, size: BUILDING_DEFS[g.kind].size, tier: 0, reduced: false });
      const p = tileToIso(g.tx, g.ty);
      ctx.globalAlpha = g.result.ok ? 0.7 : 0.4;
      blit(ctx, s, p.x, p.y);
      ctx.globalAlpha = 1;
    }
    drawAttritionMarks(ctx, world, alpha, bounds, view.localPlayer, now);
    this.birds.draw(ctx, cam.isoView(), now / 1000);

    // ── screen ──
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const scale = Math.max(0.7, Math.min(1.35, cam.zoom));
    for (const b of this.things.bars) {
      const s = cam.isoToScreen(b.ix, b.iy);
      const w = b.w * scale;
      const h = Math.max(3, 4 * scale);
      ctx.fillStyle = 'rgba(12,10,6,0.75)';
      ctx.fillRect(s.x - w / 2 - 1, s.y - 1, w + 2, h + 2);
      const f = Math.max(0, Math.min(1, b.frac));
      ctx.fillStyle = f > 0.6 ? HP_GOOD : f > 0.3 ? HP_MID : HP_LOW;
      ctx.fillRect(s.x - w / 2, s.y, w * f, h);
    }
    this.drawLabels(ctx, scale);
    if (view.ghost && !view.ghost.result.ok) {
      const g = view.ghost;
      const reason = view.ghost.result.reason;
      const size = BUILDING_DEFS[g.kind].size;
      const p = tileToIso(g.tx + size / 2, g.ty);
      const s = cam.isoToScreen(p.x, p.y - 50);
      ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const w = ctx.measureText(reason).width + 14;
      ctx.fillStyle = 'rgba(24,14,10,0.88)';
      ctx.fillRect(s.x - w / 2, s.y - 20, w, 22);
      ctx.fillStyle = '#ffb4a8';
      ctx.fillText(reason, s.x, s.y - 2);
    }
    if (view.box) {
      const { x0, y0, x1, y1 } = view.box;
      ctx.fillStyle = 'rgba(242,240,160,0.10)';
      ctx.strokeStyle = 'rgba(242,240,160,0.9)';
      ctx.lineWidth = 1;
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
  }

  /**
   * Terrain, roads and borders only change with the camera or the map, so they
   * are painted into a cached canvas covering the view plus a margin, and
   * blitted. Repainted when the view leaves the cached area, the zoom changes,
   * or borders or roads change.
   */
  private drawStaticGround(ctx: CanvasRenderingContext2D): void {
    const cam = this.camera;
    const z = cam.zoom;
    const v = cam.isoView();
    const roads = this.roads.version(TILE_PX);
    let g = this.ground;
    const fresh =
      g &&
      g.zoom === z &&
      g.borders === this.world.bordersVersion &&
      g.roads === roads &&
      v.x0 >= g.x0 &&
      v.y0 >= g.y0 &&
      v.x1 <= g.x1 &&
      v.y1 <= g.y1;
    if (!fresh) {
      const mx = (v.x1 - v.x0) * 0.3;
      const my = (v.y1 - v.y0) * 0.3;
      const x0 = v.x0 - mx;
      const y0 = v.y0 - my;
      const w = Math.ceil((v.x1 - v.x0 + 2 * mx) * z);
      const h = Math.ceil((v.y1 - v.y0 + 2 * my) * z);
      const canvas = g && g.canvas.width === w && g.canvas.height === h ? g.canvas : document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const gc = canvas.getContext('2d');
      if (!gc) return;
      gc.setTransform(1, 0, 0, 1, 0, 0);
      gc.fillStyle = '#14110c';
      gc.fillRect(0, 0, w, h);
      gc.setTransform(z, z / 2, -z, z / 2, -x0 * z, -y0 * z);
      this.terrain.draw(gc, TILE_PX);
      this.roads.draw(gc, TILE_PX);
      this.borders.draw(gc, TILE_PX, z);
      g = { canvas, zoom: z, x0, y0, x1: x0 + w / z, y1: y0 + h / z, borders: this.world.bordersVersion, roads };
      this.ground = g;
    }
    if (!g) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(g.canvas, Math.round((g.x0 - cam.x) * z), Math.round((g.y0 - cam.y) * z));
  }

  private drawLabels(ctx: CanvasRenderingContext2D, scale: number): void {
    const fs = Math.round(12 * Math.max(0.85, Math.min(1.15, scale)));
    ctx.font = `600 ${fs}px "Palatino Linotype", Palatino, Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const l of this.things.labels) {
      const s = this.camera.isoToScreen(l.ix, l.iy);
      const text = l.text;
      const w = ctx.measureText(text).width + 22;
      const h = fs + 8;
      ctx.fillStyle = 'rgba(20,15,10,0.84)';
      ctx.fillRect(s.x - w / 2, s.y - h / 2, w, h);
      ctx.strokeStyle = l.large ? '#c9a456' : 'rgba(201,164,86,0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(s.x - w / 2 + 0.5, s.y - h / 2 + 0.5, w - 1, h - 1);
      ctx.fillStyle = palette(l.owner).fill;
      ctx.fillRect(s.x - w / 2 + 5, s.y - 3, 6, 6);
      ctx.fillStyle = '#ece2cb';
      ctx.fillText(text, s.x + 5, s.y + 0.5);
    }
  }

  private rallyLine(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
    ctx.strokeStyle = 'rgba(236,226,203,0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(x0 * TILE_PX, y0 * TILE_PX);
    ctx.lineTo(x1 * TILE_PX, y1 * TILE_PX);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private rallyFlag(ctx: CanvasRenderingContext2D, x: number, y: number, owner: number): void {
    const p = tileToIso(x, y);
    ctx.strokeStyle = '#3a2c1e';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - 22);
    ctx.stroke();
    ctx.fillStyle = palette(owner).fill;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 22);
    ctx.lineTo(p.x + 12, p.y - 18);
    ctx.lineTo(p.x, p.y - 13);
    ctx.closePath();
    ctx.fill();
  }
}
