/**
 * Fog of war, for the local player only (the sim itself sees everything).
 *
 * A tile is visible while one of the player's units or buildings can see it,
 * or it lies in the player's own territory; once seen it stays explored.
 * Enemy units are drawn, picked and shown on the minimap only on visible
 * tiles, enemy buildings only once explored. The fog itself is a one-texel-
 * per-tile image, softened and stretched over the ground plane: black where
 * nothing has been seen, a veil over what was seen but is out of sight now.
 *
 * Refreshed a few times a second, not every frame.
 */
import { BUILDING_DEFS, UNIT_DEFS } from '../sim/config';
import type { Building, Entity, World } from '../sim/world';
import { visibleTo } from '../sim/units/agents';

/** Sim ticks between refreshes (20 ticks a second). */
const REFRESH_TICKS = 5;
/** How far buildings see, past their own footprint (tiles). */
const BUILDING_SIGHT = 5;
const CITY_SIGHT = 9;
/** Texels per tile of the softened fog image. */
const SOFT = 4;

const UNSEEN = [9, 8, 6, 255] as const;
const REMEMBERED = [9, 8, 6, 120] as const;

export class Fog {
  /** 1 where the player sees now. */
  readonly visible: Uint8Array;
  /** 1 where the player has ever seen. */
  readonly explored: Uint8Array;
  enabled = true;
  /** Bumped whenever the fog changes, for the minimap to re-bake. */
  version = 0;
  private lastTick = -Infinity;
  private discs = new Map<number, Int32Array>();
  private raw: HTMLCanvasElement | null = null;
  private soft: HTMLCanvasElement | null = null;
  private dirty = true;

  constructor(
    private readonly world: World,
    public player: number,
  ) {
    const n = world.map.width * world.map.height;
    this.visible = new Uint8Array(n);
    this.explored = new Uint8Array(n);
  }

  /** Recompute what the player sees, if it is time to. */
  update(force = false): void {
    const world = this.world;
    if (!force && world.tick - this.lastTick < REFRESH_TICKS && world.tick >= this.lastTick) return;
    this.lastTick = world.tick;
    const { width, height } = world.map;
    const vis = this.visible;
    vis.fill(0);
    const owner = world.owner;
    for (let i = 0; i < vis.length; i++) if (owner[i] === this.player) vis[i] = 1;
    for (const id of world.ids) {
      const e = world.entities.get(id);
      if (!e || e.owner !== this.player) continue;
      if (e.type === 'unit') {
        if (e.garrisonedIn) continue;
        this.stamp(e.x, e.y, UNIT_DEFS[e.kind].sight, width, height);
      } else {
        const r = (e.kind === 'city' ? CITY_SIGHT : (BUILDING_DEFS[e.kind].sight ?? BUILDING_SIGHT)) + e.size / 2;
        this.stamp(e.tx + e.size / 2, e.ty + e.size / 2, r, width, height);
      }
    }
    let changed = false;
    for (let i = 0; i < vis.length; i++) {
      if (vis[i] && !this.explored[i]) {
        this.explored[i] = 1;
        changed = true;
      }
    }
    // the visible set moves with every unit: the image is redrawn on each refresh
    this.dirty = true;
    if (changed) this.version++;
  }

  /** Offsets (dy * width + dx packed as pairs) of the tiles within radius r. */
  private disc(r: number): Int32Array {
    const key = Math.round(r * 2);
    let d = this.discs.get(key);
    if (!d) {
      const rr = key / 2;
      const R = Math.ceil(rr);
      const pts: number[] = [];
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= rr * rr) pts.push(dx, dy);
      d = Int32Array.from(pts);
      this.discs.set(key, d);
    }
    return d;
  }

  private stamp(x: number, y: number, r: number, width: number, height: number): void {
    const d = this.disc(r);
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const vis = this.visible;
    for (let k = 0; k < d.length; k += 2) {
      const tx = cx + (d[k] as number);
      const ty = cy + (d[k + 1] as number);
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
      vis[ty * width + tx] = 1;
    }
  }

  private tileIndex(x: number, y: number): number {
    const { width, height } = this.world.map;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return -1;
    return ty * width + tx;
  }

  /** Can the player see the tile under (x, y)? */
  sees(x: number, y: number): boolean {
    if (!this.enabled) return true;
    const i = this.tileIndex(x, y);
    return i >= 0 && this.visible[i] === 1;
  }

  /** Has the player ever seen any of a building's footprint? */
  knows(b: Building): boolean {
    if (!this.enabled || b.owner === this.player) return true;
    const { width } = this.world.map;
    for (let y = b.ty; y < b.ty + b.size; y++)
      for (let x = b.tx; x < b.tx + b.size; x++) {
        if (this.explored[y * width + x]) return true;
      }
    return false;
  }

  /** Whether an entity is shown to the player at all. */
  shows(e: Entity): boolean {
    if (e.owner === this.player) return true;
    if (!this.enabled) return true;
    // a rival's spy is shown only once it is found out
    return e.type === 'unit' ? visibleTo(e, this.player) && this.sees(e.x, e.y) : this.knows(e);
  }

  /** The fog at one pixel per tile (for the minimap); null when there is no fog. */
  tiles(): HTMLCanvasElement | null {
    return this.image() ? this.raw : null;
  }

  /**
   * The fog as an image one tile = SOFT texels, softened, to be drawn over
   * the ground plane at the map's size. Null when there is no fog.
   */
  image(): HTMLCanvasElement | null {
    if (!this.enabled) return null;
    const { width, height } = this.world.map;
    if (!this.raw) {
      this.raw = document.createElement('canvas');
      this.raw.width = width;
      this.raw.height = height;
      this.soft = document.createElement('canvas');
      this.soft.width = width * SOFT;
      this.soft.height = height * SOFT;
    }
    if (this.dirty && this.soft) {
      this.dirty = false;
      const rc = this.raw.getContext('2d');
      const sc = this.soft.getContext('2d');
      if (!rc || !sc) return null;
      const img = rc.createImageData(width, height);
      const px = img.data;
      for (let i = 0; i < width * height; i++) {
        const c = this.visible[i] ? null : this.explored[i] ? REMEMBERED : UNSEEN;
        if (!c) continue;
        px[i * 4] = c[0];
        px[i * 4 + 1] = c[1];
        px[i * 4 + 2] = c[2];
        px[i * 4 + 3] = c[3];
      }
      rc.putImageData(img, 0, 0);
      sc.clearRect(0, 0, this.soft.width, this.soft.height);
      sc.imageSmoothingEnabled = true;
      sc.filter = `blur(${SOFT * 0.9}px)`;
      sc.drawImage(this.raw, 0, 0, this.soft.width, this.soft.height);
      sc.filter = 'none';
    }
    return this.soft;
  }
}
