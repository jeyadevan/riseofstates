/**
 * The upright world: trees, rocks, peaks, buildings and units, painted back
 * to front in isometric depth order. Scenery is placed once from the map and
 * kept sorted; buildings and units are sorted each frame and merged in.
 * Drawn in iso space (the caller applies the camera's iso transform).
 *
 * Also collects what the screen-space pass needs: health bars and city
 * labels at their iso positions.
 */
import { UNIT_DEFS } from '../../sim/config';
import { T_FOREST, T_GRASS, T_HILLS, T_MOUNTAIN } from '../../sim/map/tiles';
import type { Building, Shoal, Unit, World } from '../../sim/world';
import { FLAT_BUILDINGS, buildingSprite } from '../art/buildings';
import { SPRITE_SCALE, blit, hash01, type Sprite } from '../art/paint';
import { scenerySprite, VARIANTS, type SceneryKind } from '../art/scenery';
import { AIR_ALT, POSE_ACT, POSE_STAND, UNIT_HEIGHT, unitSprite, type Pose } from '../art/units';
import { airborne, headingsOf, resetUnitBudget, ROTOR_PX, unitSprite3d } from '../studio';
import { palette } from '../colors';
import { ISO_HH, ISO_HW, groundEllipse, tileToIso } from '../iso';
import { placeName } from '../names';
import { drawBanner, drawChimneySmoke, drawTrail } from './ambient';
import { drawLivestock, farmVariant, livestockCount } from './livestock';
import { AIR_UNITS, NAVAL_UNITS } from '../../sim/types';
import type { Fog } from '../fog';

interface SceneryItem {
  /** Tall enough to hide a unit standing behind it. */
  tall: boolean;
  depth: number;
  ix: number;
  iy: number;
  tile: number;
  sprite: Sprite;
}

interface Anim {
  lx: number;
  ly: number;
  /** Smoothed screen velocity (iso px per frame), so jostling does not spin a unit. */
  vx: number;
  vy: number;
  /** Screen heading (radians, 0 = screen-right, clockwise) and the drawn heading index. */
  heading: number;
  dir: number;
  walked: number;
  moving: number;
  seen: number;
  /** Time of the last frame drawn (ms). */
  t: number;
  /** Distance walked when the last dust puff was kicked up. */
  dusted: number;
  /** Recent iso positions of a missile in flight, for its smoke trail. */
  trail?: { x: number; y: number; t: number }[];
  /** Dust kicked up behind hooves, wheels and tracks. */
  dust?: { x: number; y: number; t: number; s: number }[];
}

const TAU = Math.PI * 2;

/** The angle a − b, wrapped into (−π, π]. */
function angleDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d <= -Math.PI) d += TAU;
  return d;
}

/** How fast a unit turns to a new heading (radians per second). */
function turnRate(u: Unit): number {
  switch (u.kind) {
    case 'battleship':
      return 0.7;
    case 'warship':
    case 'submarine':
      return 1;
    case 'fishingBoat':
      return 1.6;
    case 'transport':
    case 'merchant':
      return 1.1;
    case 'caravan':
    case 'fighter':
      return 3;
    case 'bomber':
      return 1.8;
    case 'missile':
      return 6;
    case 'cavalry':
    case 'general':
    case 'scout':
      return 7;
    case 'siege':
    case 'supply':
      return 4.5;
    case 'helicopter':
      return 5;
    default:
      return 12;
  }
}

/** Distance (tiles) covered per beat of the walk cycle: a soldier's step, a horse's stride, a wagon's turn of wheel. */
function beatOf(u: Unit): number {
  switch (u.kind) {
    case 'cavalry':
    case 'general':
    case 'scout':
      return 0.26;
    case 'siege':
    case 'supply':
      return 0.3;
    default:
      return 0.17;
  }
}

/** The walk cycle: stride, passing, the other stride, passing. */
const WALK: readonly Pose[] = [1, 0, 2, 0];

/** Units that raise dust on the move: horses, wagons, engines and vehicles. */
function dusty(u: Unit): boolean {
  return u.kind === 'cavalry' || u.kind === 'general' || u.kind === 'scout' || u.kind === 'siege' || u.kind === 'supply';
}

/** A screen offset (iso px) for `r` tiles along ground angle `theta`. */
function isoVec(theta: number, r: number): { x: number; y: number } {
  const tx = Math.cos(theta) * r;
  const ty = Math.sin(theta) * r;
  return { x: (tx - ty) * ISO_HW, y: (tx + ty) * ISO_HH };
}

/** The ground angle (tile space) of a screen heading. */
function groundAngle(heading: number): number {
  const sx = Math.cos(heading);
  const sy = Math.sin(heading);
  return Math.atan2((sy / ISO_HH - sx / ISO_HW) / 2, (sx / ISO_HW + sy / ISO_HH) / 2);
}

export interface Bar {
  ix: number;
  iy: number;
  w: number;
  frac: number;
}

export interface Label {
  ix: number;
  iy: number;
  text: string;
  owner: number;
  large: boolean;
}

type Dyn = { depth: number; b: Building; u?: undefined; x: 0; y: 0 } | { depth: number; u: Unit; b?: undefined; x: number; y: number };

export class WorldLayer {
  private scenery: SceneryItem[] = [];
  private anim = new Map<number, Anim>();
  private frame = 0;
  private occupied = new Set<number>();
  /** Transports with troops aboard this frame. */
  private loaded = new Set<number>();
  readonly bars: Bar[] = [];
  readonly labels: Label[] = [];

  constructor(
    private readonly world: World,
    private readonly fog: Fog | null = null,
  ) {
    this.placeScenery();
  }

  private placeScenery(): void {
    const { width, height, terrain } = this.world.map;
    const items: SceneryItem[] = [];
    const put = (kind: SceneryKind, x: number, y: number, seed: number, tile: number, variant = Math.floor(hash01(seed, 77) * VARIANTS[kind])) => {
      const p = tileToIso(x, y);
      items.push({ tall: kind === 'pine' || kind === 'oak', depth: x + y, ix: p.x, iy: p.y, tile, sprite: scenerySprite(kind, variant) });
    };
    for (let ty = 0; ty < height; ty++)
      for (let tx = 0; tx < width; tx++) {
        const i = ty * width + tx;
        const t = terrain[i];
        const h = hash01(tx, ty, 1);
        if (t === T_FOREST) {
          const pineBias = hash01(Math.floor(tx / 7), Math.floor(ty / 7), 3);
          const n = 2 + (h > 0.45 ? 1 : 0);
          for (let k = 0; k < n; k++) {
            const x = tx + 0.18 + hash01(tx, ty, 10 + k) * 0.64;
            const y = ty + 0.18 + hash01(tx, ty, 20 + k) * 0.64;
            const kind: SceneryKind = hash01(tx, ty, 30 + k) < 0.3 + pineBias * 0.55 ? 'pine' : 'oak';
            put(kind, x, y, i * 4 + k, i);
          }
        } else if (t === T_MOUNTAIN) {
          // a range, not a field of cones: big summits inside, smaller ones on
          // the flanks, and some interior tiles left as bare rock between them
          const inner = [i - 1, i + 1, i - width, i + width].every((j) => terrain[j] === T_MOUNTAIN);
          if (inner && hash01(tx, ty, 8) < 0.4) continue;
          const size = inner ? (hash01(tx, ty, 9) < 0.6 ? 2 : 1) : hash01(tx, ty, 9) < 0.6 ? 0 : 1;
          const shape = Math.floor(hash01(tx, ty, 10) * 3);
          put('peak', tx + 0.5 + (hash01(tx, ty, 4) - 0.5) * 0.3, ty + 0.5 + (hash01(tx, ty, 5) - 0.5) * 0.3, i, i, shape * 3 + size);
        } else if (t === T_HILLS) {
          if (h < 0.4) put('boulder', tx + 0.3 + hash01(tx, ty, 6) * 0.4, ty + 0.3 + hash01(tx, ty, 7) * 0.4, i, i);
        } else if (t === T_GRASS) {
          if (h < 0.03) put('bush', tx + 0.5, ty + 0.5, i, i);
          else if (h < 0.038) put('oak', tx + 0.5, ty + 0.5, i, i);
          else if (h < 0.042) put('pine', tx + 0.5, ty + 0.5, i, i);
        }
      }
    items.sort((a, b) => a.depth - b.depth);
    this.scenery = items;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    view: { x0: number; y0: number; x1: number; y1: number },
    alpha: number,
    now: number,
    selection: ReadonlySet<number>,
  ): void {
    const world = this.world;
    this.frame++;
    this.loaded.clear();
    resetUnitBudget();
    this.bars.length = 0;
    this.labels.length = 0;
    const L = view.x0 - 80;
    const R = view.x1 + 80;
    const T = view.y0 - 40;
    const B = view.y1 + 130;
    // fish in the water over the shoals, beneath every boat and wake
    for (let i = 0; i < world.shoals.length; i++) {
      const s = world.shoals[i] as Shoal;
      const c = tileToIso(s.x, s.y);
      if (c.x < L || c.x > R || c.y < T || c.y > B) continue;
      drawShoal(ctx, s, i, now);
    }

    // dynamic objects
    const dyn: Dyn[] = [];
    const air: Dyn[] = [];
    for (const id of world.ids) {
      const e = world.entities.get(id);
      if (!e) continue;
      if (this.fog && !this.fog.shows(e)) continue;
      if (e.type === 'building') {
        const p = tileToIso(e.tx, e.ty);
        if (p.x + e.size * ISO_HW + 60 < L || p.x - e.size * ISO_HW - 20 > R || p.y + e.size * 2 * ISO_HH < T || p.y - 100 > B) continue;
        dyn.push({ depth: FLAT_BUILDINGS.has(e.kind) ? e.tx + e.ty + 0.4 : e.tx + e.ty + e.size, b: e, x: 0, y: 0 });
      } else if (e.garrisonedIn) {
        // troops aboard a ship: the ship is drawn loaded
        if (world.entities.get(e.garrisonedIn)?.type === 'unit') this.loaded.add(e.garrisonedIn);
      } else {
        const x = e.px + (e.x - e.px) * alpha;
        const y = e.py + (e.y - e.py) * alpha;
        const p = tileToIso(x, y);
        if (p.x < L || p.x > R || p.y < T - 100 || p.y > B) continue;
        // aircraft fly above everything: they get their own pass at the end
        if (AIR_UNITS.has(e.kind) && (e.kind !== 'missile' || e.order.type === 'move' || e.order.type === 'attackMove')) air.push({ depth: x + y, u: e, x, y });
        else dyn.push({ depth: x + y, u: e, x, y });
      }
    }
    dyn.sort((a, b) => a.depth - b.depth);
    air.sort((a, b) => a.depth - b.depth);
    // tiles with a unit on them: trees just in front of these are drawn see-through
    const W = world.map.width;
    const occupied = this.occupied;
    occupied.clear();
    for (const d of dyn) if (d.u) occupied.add(Math.floor(d.y) * W + Math.floor(d.x));

    // selection rings sit on the ground beneath everything upright
    for (const d of [...dyn, ...air]) {
      if (!d.u || !selection.has(d.u.id)) continue;
      const p = tileToIso(d.x, d.y);
      const r = groundEllipse(UNIT_DEFS[d.u.kind].radius * 1.35);
      const pal = palette(d.u.owner);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(10,8,4,0.55)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r.rx, r.ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = pal.light;
      ctx.stroke();
    }

    // merge static scenery (already sorted) with the sorted dynamic list
    const sc = this.scenery;
    const blocked = world.buildingAt;
    let j = 0;
    for (let i = 0; i <= dyn.length; i++) {
      const limit = i < dyn.length ? (dyn[i] as Dyn).depth : Infinity;
      for (; j < sc.length && (sc[j] as SceneryItem).depth <= limit; j++) {
        const s = sc[j] as SceneryItem;
        if (s.ix < L || s.ix > R || s.iy < T || s.iy > B || blocked[s.tile]) continue;
        if (s.tall && occupied.size && hidesUnit(occupied, s.tile, W)) {
          ctx.globalAlpha = 0.38;
          blit(ctx, s.sprite, s.ix, s.iy);
          ctx.globalAlpha = 1;
        } else blit(ctx, s.sprite, s.ix, s.iy);
      }
      const d = dyn[i];
      if (!d) break;
      if (d.b) this.drawBuilding(ctx, d.b, now, selection.has(d.b.id));
      else this.drawUnit(ctx, d.u, d.x, d.y, now, selection.has(d.u.id));
    }

    // aircraft: shadows on the ground first, then the planes high above, back to front
    for (const d of air) if (d.u) this.drawAirShadow(ctx, d.u, d.x, d.y, now);
    for (const d of air) if (d.u) this.drawUnit(ctx, d.u, d.x, d.y, now, selection.has(d.u.id));

    if (this.frame % 120 === 0) {
      for (const [id, a] of this.anim) if (this.frame - a.seen > 60) this.anim.delete(id);
    }
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, b: Building, now: number, selected: boolean): void {
    // a wonder keeps the look of the age it was founded in
    const age = b.kind === 'wonder' ? b.era : this.world.players[b.owner]?.age ?? 0;
    const variant = b.kind === 'farm' ? farmVariant(this.world, b) : undefined;
    const s = buildingSprite({ kind: b.kind, owner: b.owner, age, size: b.size, tier: b.tier, reduced: b.reduced, variant: variant ?? b.good });
    const p = tileToIso(b.tx, b.ty);
    const n = b.size;
    if (b.progress >= 1) {
      blit(ctx, s, p.x, p.y);
      const t = now / 1000;
      if (variant) drawLivestock(ctx, variant, p.x, p.y, livestockCount(variant, b.workers, b.progress), b.id, t);
      if (s.smoke) for (let k = 0; k < s.smoke.length; k++) {
        const [sx, sy] = s.smoke[k] as [number, number];
        drawChimneySmoke(ctx, p.x + sx, p.y + sy, b.id * 7 + k, t);
      }
      if (s.flags) {
        const fill = palette(b.owner).fill;
        for (let k = 0; k < s.flags.length; k++) {
          const [fx, fy, fw] = s.flags[k] as [number, number, number];
          drawBanner(ctx, p.x + fx, p.y + fy, fw, fill, b.id * 3 + k, t);
        }
      }
    } else {
      // rising out of its foundations, behind scaffolding
      const f = 0.12 + 0.88 * b.progress;
      const cut = n * ISO_HH - f * (n * ISO_HH + 30 + n * 8);
      const sy = Math.max(0, (cut + s.ay) * SPRITE_SCALE);
      ctx.globalAlpha = 0.92;
      ctx.drawImage(s.canvas, 0, sy, s.canvas.width, s.canvas.height - sy, p.x - s.ax, p.y - s.ay + sy / SPRITE_SCALE, s.w, s.h - sy / SPRITE_SCALE);
      ctx.globalAlpha = 1;
      scaffold(ctx, b, 8 + 24 * b.progress);
    }
    const frac = b.hp / b.maxHp;
    const top = p.y + n * ISO_HH - (b.kind === 'farm' ? 22 : 44 + n * 4);
    if (b.progress >= 1 && (frac < 0.6 || b.reduced)) smoke(ctx, b.id, p.x, p.y + n * ISO_HH - 18, n, now, frac < 0.3 || b.reduced);
    if (selected || frac < 0.999) this.bars.push({ ix: p.x, iy: top, w: 34 + n * 8, frac });
    if (b.kind === 'city') this.labels.push({ ix: p.x, iy: p.y + n * 2 * ISO_HH + 10, text: placeName(this.world, b.id), owner: b.owner, large: b.tier === 1 });
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: Unit, x: number, y: number, now: number, selected: boolean): void {
    let a = this.anim.get(u.id);
    if (!a) {
      // a fresh unit faces down-left or down-right, toward the viewer
      const h = hash01(u.id) > 0.5 ? Math.PI / 4 : (3 * Math.PI) / 4;
      a = { lx: x, ly: y, vx: 0, vy: 0, heading: h, dir: -1, walked: 0, moving: 0, seen: this.frame, t: now, dusted: 0 };
      this.anim.set(u.id, a);
    }
    const dt = Math.min(0.1, Math.max(0, (now - a.t) / 1000));
    a.t = now;
    const dx = x - a.lx;
    const dy = y - a.ly;
    const step = Math.hypot(dx, dy);
    // screen velocity, smoothed over a few frames
    a.vx = a.vx * 0.7 + (dx - dy) * ISO_HW * 0.3;
    a.vy = a.vy * 0.7 + (dx + dy) * ISO_HH * 0.3;
    if (step > 1e-4) {
      a.walked += step;
      a.moving = 6;
    } else if (a.moving > 0) a.moving--;
    a.lx = x;
    a.ly = y;
    a.seen = this.frame;

    const def = UNIT_DEFS[u.kind];
    let pose: Pose = POSE_STAND;
    let want = Math.hypot(a.vx, a.vy) > 0.02 ? Math.atan2(a.vy, a.vx) : a.heading;
    const target = u.target ? this.world.entities.get(u.target) : undefined;
    if (target && u.cooldown > def.period - 0.3) {
      pose = POSE_ACT;
    }
    if (target && a.moving === 0) {
      // squared up to the enemy
      const tx = target.type === 'unit' ? target.x : target.tx + target.size / 2;
      const ty = target.type === 'unit' ? target.y : target.ty + target.size / 2;
      const sx = (tx - x - (ty - y)) * ISO_HW;
      const sy = (tx - x + (ty - y)) * ISO_HH;
      if (Math.abs(sx) + Math.abs(sy) > 0.5) want = Math.atan2(sy, sx);
    }
    const beat = Math.floor(a.walked / beatOf(u));
    if (pose !== POSE_ACT) {
      if (a.moving > 0) pose = WALK[beat % 4] as Pose;
      else if (u.working && u.kind === 'citizen') pose = Math.floor(now / 380 + u.id * 0.37) % 2 ? POSE_ACT : POSE_STAND;
    }
    // a transport's "acting" look is its deck crowded with troops
    if (u.kind === 'transport') pose = this.loaded.has(u.id) ? POSE_ACT : POSE_STAND;
    const age = this.world.players[u.owner]?.age ?? 0;
    const p = tileToIso(x, y);
    const flying = u.kind === 'missile' ? pose !== POSE_STAND || u.order.type !== 'idle' : AIR_UNITS.has(u.kind);
    if (flying) {
      if (u.kind === 'missile') pose = 1;
      const moving = a.moving > 0;
      const off = airOffset(u, now, moving);
      if (!moving && u.kind !== 'missile' && u.kind !== 'helicopter') {
        // circling on station (a gunship hovers instead): nose along the circle
        const t = now / 1000 + u.id * 1.7;
        want = Math.atan2(Math.cos(t * 0.9) * 0.5, -Math.sin(t * 0.9));
      }
      p.x += off.x;
      p.y += off.y - AIR_ALT[u.kind as keyof typeof AIR_ALT];
      if (u.kind === 'missile') this.drawMissileTrail(ctx, a, p.x, p.y, now);
    }

    // turn toward the wanted heading at the unit's own rate, and pick the drawn heading
    const turn = angleDiff(want, a.heading);
    const maxTurn = turnRate(u) * dt;
    a.heading += Math.max(-maxTurn, Math.min(maxTurn, turn));
    const n = headingsOf(u.kind);
    const seg = TAU / n;
    const near = ((Math.round(a.heading / seg) % n) + n) % n;
    // a little hysteresis, so a unit on the line between two headings does not flicker
    if (a.dir < 0 || Math.abs(angleDiff(a.heading, a.dir * seg)) > seg * 0.62) a.dir = near;

    const ground = !flying && !NAVAL_UNITS.has(u.kind);
    if (ground && dusty(u)) this.drawDust(ctx, u, a, p.x, p.y, now, age);
    if (NAVAL_UNITS.has(u.kind)) {
      if (u.kind === 'fishingBoat' && u.working) drawNet(ctx, u, a.heading, p.x, p.y, now, age);
      this.drawWake(ctx, u, a, p.x, p.y, now);
      // ships ride the swell
      p.y += Math.sin(now / 650 + u.id * 1.3) * 0.8;
    } else if (ground && a.moving > 0) {
      // the rise and fall of the gait: highest as the legs pass
      const phase = a.walked / beatOf(u);
      const lift = u.kind === 'cavalry' || u.kind === 'general' || u.kind === 'scout' ? (age >= 5 ? 0 : 1.1) : u.kind === 'siege' || u.kind === 'supply' ? 0 : 0.8;
      p.y -= lift * 0.5 * (1 - Math.cos(Math.PI * (phase - 0.5)));
      // engines rumble
      if (lift === 0) p.y += Math.sin(now / 38 + u.id) * 0.25;
    }
    const model = pose === POSE_STAND && u.kind === 'missile' && !flying ? unitSprite3d(u.kind, u.owner, pose, age, 0) : unitSprite3d(u.kind, u.owner, pose, age, a.dir);
    // a spy no rival has found out is drawn faint, for its own side
    const unseen = u.kind === 'spy' && ((u.seenBy ?? 0) & ~(1 << u.owner)) === 0;
    if (unseen) ctx.globalAlpha = 0.55;
    if (model && (!flying || airborne(u.kind, pose))) blit(ctx, model, p.x, p.y);
    else blit(ctx, unitSprite(u.kind, u.owner, pose, age), p.x, p.y, Math.cos(a.heading) < 0);
    if (u.kind === 'helicopter') drawRotor(ctx, p.x, p.y - ROTOR_PX.y, now, u.id);
    if (unseen) ctx.globalAlpha = 1;
    const top = flying ? p.y - 22 : p.y - UNIT_HEIGHT[u.kind] - 7;
    if (selected || u.hp < u.maxHp - 1e-6) this.bars.push({ ix: p.x, iy: top, w: u.kind === 'citizen' ? 16 : 20, frac: u.hp / u.maxHp });
  }

  /** Dust thrown up behind a horse, wagon or vehicle on the move: puffs that billow, drift and settle. */
  private drawDust(ctx: CanvasRenderingContext2D, u: Unit, a: Anim, x: number, y: number, now: number, age: number): void {
    const dust = (a.dust ??= []);
    const big = u.kind === 'siege' || u.kind === 'supply' ? 1.15 : age >= 5 ? 1.2 : 1;
    if (a.moving > 0 && a.walked - a.dusted > 0.2) {
      a.dusted = a.walked;
      const back = isoVec(groundAngle(a.heading), -0.32);
      const j = hash01(u.id, Math.floor(a.walked * 10), 5) - 0.5;
      dust.push({ x: x + back.x + j * 6, y: y + back.y + j * 2, t: now, s: big * (0.8 + Math.abs(j) * 0.6) });
    }
    while (dust.length && now - (dust[0]?.t ?? now) > 1300) dust.shift();
    for (const d of dust) {
      const k = (now - d.t) / 1300;
      const r = (4 + k * 11) * d.s;
      const al = 0.5 * (1 - k) * (1 - k);
      ctx.fillStyle = age >= 5 ? `rgba(178,164,138,${al})` : `rgba(204,182,140,${al})`;
      ctx.beginPath();
      ctx.ellipse(d.x + k * 3, d.y - k * 7, r, r * 0.62, 0, 0, TAU);
      ctx.fill();
    }
  }

  /**
   * Foam round a ship's hull, and under way a wake: puffs of foam left along
   * the track that spread and fade, and a bow wave.
   */
  private drawWake(ctx: CanvasRenderingContext2D, u: Unit, a: Anim, x: number, y: number, now: number): void {
    const size = u.kind === 'battleship' ? 1.4 : u.kind === 'submarine' ? 0.9 : u.kind === 'fishingBoat' ? 0.7 : u.kind === 'transport' || u.kind === 'merchant' ? 1.1 : 1;
    const trail = (a.trail ??= []);
    if (a.moving > 0) {
      const last = trail[trail.length - 1];
      if (!last || Math.hypot(last.x - x, last.y - y) > 6) trail.push({ x, y, t: now });
    }
    while (trail.length && now - (trail[0]?.t ?? now) > 2400) trail.shift();
    // the wake: one band of foam along the track, spreading and fading with age,
    // edged by the two arms of the wave it leaves (drawn as a strip, not beads)
    const pts = trail.map((q) => ({ x: q.x, y: q.y, k: (now - q.t) / 2400 }));
    pts.push({ x, y, k: 0 });
    if (pts.length >= 3) {
      const left: { x: number; y: number }[] = [];
      const right: { x: number; y: number }[] = [];
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i] as { x: number; y: number; k: number };
        const q0 = pts[Math.max(0, i - 1)] as { x: number; y: number };
        const q1 = pts[Math.min(pts.length - 1, i + 1)] as { x: number; y: number };
        // the track's direction on the ground, and across it
        const gx = (q1.x - q0.x) / ISO_HW + (q1.y - q0.y) / ISO_HH;
        const gy = (q1.y - q0.y) / ISO_HH - (q1.x - q0.x) / ISO_HW;
        const gl = Math.hypot(gx, gy) || 1;
        const half = (0.1 + q.k * 0.55) * size;
        // (−gy, gx) is across the track; projected to the screen
        const cx = -gy / gl;
        const cy = gx / gl;
        const o = { x: (cx - cy) * ISO_HW * half, y: (cx + cy) * ISO_HH * half };
        left.push({ x: q.x + o.x, y: q.y + o.y });
        right.push({ x: q.x - o.x, y: q.y - o.y });
      }
      const head = pts[pts.length - 1] as { x: number; y: number };
      const tail = pts[0] as { x: number; y: number; k: number };
      const fade = (a: number) => {
        const g = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
        g.addColorStop(0, `rgba(236,244,246,0)`);
        g.addColorStop(Math.min(0.9, 0.35 + (1 - tail.k) * 0.4), `rgba(236,244,246,${a * 0.6})`);
        g.addColorStop(1, `rgba(236,244,246,${a})`);
        return g;
      };
      ctx.fillStyle = fade(0.3);
      ctx.beginPath();
      ctx.moveTo((left[0] as { x: number }).x, (left[0] as { y: number }).y);
      for (const q of left) ctx.lineTo(q.x, q.y);
      for (let i = right.length - 1; i >= 0; i--) ctx.lineTo((right[i] as { x: number }).x, (right[i] as { y: number }).y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = fade(0.55);
      ctx.lineWidth = 1.3;
      ctx.lineJoin = 'round';
      for (const edge of [left, right]) {
        ctx.beginPath();
        edge.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.stroke();
      }
      ctx.lineJoin = 'miter';
    }
    // foam along the hull, lying on the water along the ship's heading
    const theta = groundAngle(a.heading);
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(ISO_HW, ISO_HH, -ISO_HW, ISO_HH, 0, 0);
    ctx.rotate(theta);
    ctx.fillStyle = `rgba(236,244,246,${a.moving > 0 ? 0.42 : 0.18})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.62 * size, 0.17 * size, 0, 0, TAU);
    ctx.fill();
    if (a.moving > 0) {
      // the bow wave
      ctx.fillStyle = 'rgba(246,250,250,0.6)';
      ctx.beginPath();
      ctx.ellipse(0.6 * size, 0, 0.16 * size, 0.12 * size, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /** A soft shadow on the ground beneath an aircraft. */
  private drawAirShadow(ctx: CanvasRenderingContext2D, u: Unit, x: number, y: number, now: number): void {
    const p = tileToIso(x, y);
    const a = this.anim.get(u.id);
    const off = airOffset(u, now, (a?.moving ?? 0) > 0);
    const big = u.kind === 'bomber' ? 1.5 : u.kind === 'missile' ? 0.6 : u.kind === 'helicopter' ? 0.9 : 1;
    ctx.fillStyle = 'rgba(16,20,10,0.22)';
    ctx.beginPath();
    ctx.ellipse(p.x + off.x + 8, p.y + off.y * 0.2, 15 * big, 5 * big, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawMissileTrail(ctx: CanvasRenderingContext2D, a: Anim, x: number, y: number, now: number): void {
    const trail = (a.trail ??= []);
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(last.x - x, last.y - y) > 3) trail.push({ x, y, t: now });
    while (trail.length && now - (trail[0]?.t ?? now) > 2200) trail.shift();
    drawTrail(ctx, trail, now);
  }
}

/** A fish (or a whale) seen through the water: a dark shape along `heading` (screen radians), its tail beating. */
function fishShape(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, len: number, beat: number, alpha: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(1, 0.72); // lying in the water, foreshortened a little
  ctx.fillStyle = `rgba(22,30,48,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, len * 0.5, len * 0.17, 0, 0, TAU);
  ctx.fill();
  // light along the back, so each fish reads as a body, not a blot
  ctx.fillStyle = `rgba(120,138,160,${alpha * 0.45})`;
  ctx.beginPath();
  ctx.ellipse(len * 0.06, -len * 0.04, len * 0.3, len * 0.06, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = `rgba(22,30,48,${alpha})`;
  // the tail, swinging
  const tx = -len * 0.48;
  const sw = Math.sin(beat) * len * 0.09;
  ctx.beginPath();
  ctx.moveTo(tx + len * 0.06, sw * 0.3);
  ctx.lineTo(tx - len * 0.2, -len * 0.16 + sw);
  ctx.lineTo(tx - len * 0.14, sw);
  ctx.lineTo(tx - len * 0.2, len * 0.16 + sw);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** A ring on the water, spreading and fading as `k` goes 0 → 1. */
function ripple(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, r: number, alpha: number): void {
  ctx.strokeStyle = `rgba(232,242,244,${alpha * (1 - k)})`;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(x, y, r * (0.3 + k), r * 0.5 * (0.3 + k), 0, 0, TAU);
  ctx.stroke();
}

/**
 * A shoal: a school of fish wheeling under the surface, the water stirring
 * above them, now and then one leaping clear; over the deeper grounds a
 * whale cruises and blows.
 */
function drawShoal(ctx: CanvasRenderingContext2D, s: Shoal, i: number, now: number): void {
  const t = now / 1000;
  const turn = hash01(i, 1) > 0.5 ? 1 : -1;
  for (let j = 0; j < 12; j++) {
    const r = 0.3 + hash01(i, j, 2) * 1.15;
    const w = (0.35 + hash01(i, j, 3) * 0.3) * turn;
    const th = hash01(i, j, 4) * TAU + t * w;
    // a slow in-and-out so the school breathes instead of spinning like a wheel
    const rr = r * (1 + 0.18 * Math.sin(t * 0.7 + j));
    const fx = s.x + Math.cos(th) * rr;
    const fy = s.y + Math.sin(th) * rr;
    const p = tileToIso(fx, fy);
    // swimming along the circle: its tangent, on the screen
    const gx = -Math.sin(th) * turn;
    const gy = Math.cos(th) * turn;
    fishShape(ctx, p.x, p.y, Math.atan2((gx + gy) * ISO_HH, (gx - gy) * ISO_HW), 10 + hash01(i, j, 5) * 6, t * 9 + j, 0.6);
  }
  // the water boiling over the school
  const c = tileToIso(s.x, s.y);
  for (let k = 0; k < 2; k++) {
    const ph = (t / 2.6 + k * 0.5 + hash01(i, 6)) % 1;
    ripple(ctx, c.x + (hash01(i, k, Math.floor(t / 2.6 + k * 0.5)) - 0.5) * 30, c.y + (hash01(i, k + 9, Math.floor(t / 2.6 + k * 0.5)) - 0.5) * 12, ph, 12, 0.35);
  }
  // now and then a fish leaps
  const cycle = 3.5 + hash01(i, 7) * 3;
  const jt = (t + hash01(i, 8) * cycle) % cycle;
  if (jt < 0.9) {
    const n = Math.floor((t + hash01(i, 8) * cycle) / cycle);
    const jx = c.x + (hash01(i, n, 10) - 0.5) * 40;
    const jy = c.y + (hash01(i, n, 11) - 0.5) * 16;
    if (jt < 0.55) {
      const k = jt / 0.55;
      const dir = hash01(i, n, 12) > 0.5 ? 1 : -1;
      const hx = jx + (k - 0.5) * 12 * dir;
      const hy = jy - Math.sin(k * Math.PI) * 10;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate((k - 0.5) * 2.2 * dir);
      ctx.fillStyle = 'rgba(196,208,212,0.95)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.6, 1.3, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      if (k < 0.2) ripple(ctx, jx - 6 * dir, jy, k * 3, 8, 0.6);
    } else ripple(ctx, jx + 6, jy, (jt - 0.55) / 0.35, 10, 0.7);
  }
  // a whale over the deep grounds
  if (s.depth >= 4 && i % 3 === 0) {
    const th = hash01(i, 13) * TAU + t * 0.07 * turn;
    const wx = s.x + Math.cos(th) * 2.2;
    const wy = s.y + Math.sin(th) * 2.2;
    const p = tileToIso(wx, wy);
    const gx = -Math.sin(th) * turn;
    const gy = Math.cos(th) * turn;
    const heading = Math.atan2((gx + gy) * ISO_HH, (gx - gy) * ISO_HW);
    const blow = (t + hash01(i, 14) * 16) % 16;
    const dark = blow < 4 ? 0.66 : 0.46;
    // flippers, then the long body over them
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(heading);
    ctx.scale(1, 0.72);
    ctx.fillStyle = `rgba(22,30,48,${dark})`;
    for (const side of [1, -1]) {
      ctx.beginPath();
      ctx.ellipse(8, side * 9, 9, 2.6, side * 0.7, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    fishShape(ctx, p.x, p.y, heading, 56, t * 1.6, dark);
    if (blow < 4) {
      // surfacing: its back breaks the water, and it blows
      const k = blow / 4;
      ctx.fillStyle = `rgba(52,64,72,${0.55 * Math.sin(k * Math.PI)})`;
      ctx.beginPath();
      ctx.ellipse(p.x + Math.cos(heading) * 4, p.y + Math.sin(heading) * 3 - 1, 9, 3, heading * 0.4, 0, TAU);
      ctx.fill();
      ripple(ctx, p.x, p.y, k, 22, 0.5);
      if (k < 0.6) {
        const sp = k / 0.6;
        for (let q = 0; q < 4; q++) {
          ctx.fillStyle = `rgba(240,246,248,${0.6 * (1 - sp)})`;
          ctx.beginPath();
          ctx.arc(p.x + Math.cos(heading) * 7 + (q - 1.5) * 2 * sp, p.y + Math.sin(heading) * 5 - 6 - sp * 14 - q * 2, 2 + sp * 4, 0, TAU);
          ctx.fill();
        }
      }
    }
  }
}

/**
 * A fishing boat's net in the water: a ring of floats on the surface beside
 * the boat (astern of a trawler), bobbing, with the line back to the boat.
 */
function drawNet(ctx: CanvasRenderingContext2D, u: Unit, heading: number, x: number, y: number, now: number, age: number): void {
  const theta = groundAngle(heading);
  const trawl = age >= 5;
  // the net's centre in the boat's frame: alongside (its ring touching the
  // hull), or streamed astern of a trawler
  const along = trawl ? -0.72 : -0.08;
  const across = trawl ? 0 : 0.5;
  const ca = Math.cos(theta);
  const sa = Math.sin(theta);
  const cx = along * ca - across * sa;
  const cy = along * sa + across * ca;
  const rA = trawl ? 0.45 : 0.42;
  const rB = trawl ? 0.3 : 0.38;
  const pts: { x: number; y: number }[] = [];
  const n = 16;
  for (let k = 0; k < n; k++) {
    const ang = (k / n) * TAU;
    const lx = Math.cos(ang) * rA;
    const ly = Math.sin(ang) * rB;
    const gx = cx + lx * ca - ly * sa;
    const gy = cy + lx * sa + ly * ca;
    pts.push({ x: x + (gx - gy) * ISO_HW, y: y + (gx + gy) * ISO_HH + Math.sin(now / 420 + k * 0.9 + u.id) * 0.7 });
  }
  // the net beneath, darkening the water, and the cork line
  ctx.fillStyle = 'rgba(20,34,40,0.16)';
  ctx.beginPath();
  pts.forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(236,228,206,0.55)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // the warp from the boat to the near side of the ring
  const near = pts.reduce((b, q) => ((q.x - x) ** 2 + (q.y - y) ** 2 < (b.x - x) ** 2 + (b.y - y) ** 2 ? q : b), pts[0] as { x: number; y: number });
  ctx.beginPath();
  ctx.moveTo(x, y - 2);
  ctx.lineTo(near.x, near.y);
  ctx.stroke();
  for (const q of pts) {
    ctx.fillStyle = '#efe3c2';
    ctx.beginPath();
    ctx.ellipse(q.x, q.y, 1.8, 1.2, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,44,28,0.6)';
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  // fish caught in it, flashing
  const ncx = x + (cx - cy) * ISO_HW;
  const ncy = y + (cx + cy) * ISO_HH;
  for (let k = 0; k < 3; k++) {
    const q = pts[(k * 5 + Math.floor(now / 700)) % n] as { x: number; y: number };
    const m = { x: (q.x + ncx) / 2, y: (q.y + ncy) / 2 };
    if (Math.sin(now / 160 + k * 2 + u.id) > 0.55) {
      ctx.fillStyle = 'rgba(214,226,230,0.85)';
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, 2.2, 0.9, k, 0, TAU);
      ctx.fill();
    }
  }
}

/**
 * Idle aircraft circle lazily on station; moving ones bob a little. A screen
 * offset only — the unit's sim position stays where it is.
 */
function airOffset(u: Unit, now: number, moving: boolean): { x: number; y: number } {
  if (u.kind === 'missile') return { x: 0, y: 0 };
  const t = now / 1000 + u.id * 1.7;
  if (moving) return { x: 0, y: Math.sin(t * 2) * 1.5 };
  // a gunship holds its spot, swaying a little in its own downwash
  if (u.kind === 'helicopter') return { x: Math.sin(t * 0.7) * 2, y: Math.sin(t * 1.6) * 1.4 };
  const r = u.kind === 'bomber' ? 16 : 12;
  return { x: Math.cos(t * 0.9) * r, y: Math.sin(t * 0.9) * r * 0.5 + Math.sin(t * 2) * 1.5 };
}

/**
 * A gunship's main rotor turning: two blades across the hub, each drawn with a
 * fading trail, so the disc in the sprite reads as spinning.
 */
function drawRotor(ctx: CanvasRenderingContext2D, x: number, y: number, now: number, id: number): void {
  const spin = now * 0.028 + id * 1.3;
  ctx.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const a = spin - k * 0.14;
    ctx.strokeStyle = `rgba(28,30,32,${0.55 - k * 0.17})`;
    ctx.lineWidth = 1.6 - k * 0.3;
    ctx.beginPath();
    for (const b of [a, a + Math.PI / 2]) {
      const dx = Math.cos(b) * ROTOR_PX.rx;
      const dy = Math.sin(b) * ROTOR_PX.ry;
      ctx.moveTo(x - dx, y - dy);
      ctx.lineTo(x + dx, y + dy);
    }
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/** Is a unit standing on this tile or up to two rows behind it (where the crown covers it)? */
function hidesUnit(occupied: ReadonlySet<number>, tile: number, W: number): boolean {
  for (let dy = 0; dy >= -2; dy--)
    for (let dx = 0; dx >= -2; dx--) {
      if (dx + dy < -3) continue;
      if (occupied.has(tile + dy * W + dx)) return true;
    }
  return false;
}

function scaffold(ctx: CanvasRenderingContext2D, b: Building, h: number): void {
  const n = b.size;
  const corners: [number, number][] = [
    [0.12, 0.12],
    [n - 0.12, 0.12],
    [0.12, n - 0.12],
    [n - 0.12, n - 0.12],
  ];
  ctx.strokeStyle = '#6e5232';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (const [u, v] of corners) {
    const p = tileToIso(b.tx + u, b.ty + v);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - h);
  }
  ctx.stroke();
  ctx.strokeStyle = '#a07d4c';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const lift of [h * 0.45, h * 0.95]) {
    const a = tileToIso(b.tx + 0.12, b.ty + n - 0.12);
    const c = tileToIso(b.tx + n - 0.12, b.ty + n - 0.12);
    const d = tileToIso(b.tx + n - 0.12, b.ty + 0.12);
    ctx.moveTo(a.x, a.y - lift);
    ctx.lineTo(c.x, c.y - lift);
    ctx.lineTo(d.x, d.y - lift);
  }
  ctx.stroke();
}

/** Rising smoke (and flames when badly hurt) from a damaged building. Stateless: driven by time. */
function smoke(ctx: CanvasRenderingContext2D, id: number, cx: number, cy: number, n: number, now: number, fire: boolean): void {
  const puffs = 5 + n * 2;
  for (let i = 0; i < puffs; i++) {
    const ox = (hash01(id, i, 1) - 0.5) * n * 40;
    const oy = (hash01(id, i, 2) - 0.5) * n * 12;
    const phase = (now / 2600 + hash01(id, i, 3)) % 1;
    const x = cx + ox + phase * 10;
    const y = cy + oy - 10 - phase * 46;
    const r = 4 + phase * 11;
    ctx.fillStyle = `rgba(${fire ? 46 : 78},${fire ? 40 : 72},${fire ? 36 : 66},${(1 - phase) * 0.6})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!fire) return;
  for (let i = 0; i < 3 + n; i++) {
    const ox = (hash01(id, i, 4) - 0.5) * n * 34;
    const oy = (hash01(id, i, 5) - 0.5) * n * 10;
    const flick = 0.7 + 0.3 * Math.sin(now / 70 + i * 2.1);
    ctx.fillStyle = `rgba(255,${150 + Math.floor(60 * flick)},60,${0.75 * flick})`;
    ctx.beginPath();
    ctx.ellipse(cx + ox, cy + oy - 6, 2.6 * flick, 5 * flick, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
