/**
 * GameController: glues the fixed-step loop, the session (sim), the renderer
 * and input together. React only talks to it through `subscribe`/`getSnapshot`
 * (a 10 Hz HUD snapshot) and the intent methods.
 */
import { MAX_TICKS_PER_FRAME, MAX_ZOOM, MIN_ZOOM, TICK_MS, TILE_PX } from '../sim/config';
import type { Command } from '../sim/commands';
import { Session } from '../sim/session';
import type { EntityId } from '../sim/types';
import type { WorldSetup } from '../sim/world';
import { Camera } from '../render/camera';
import { Renderer } from '../render/canvas';
import { FixedStepLoop, RateCounter } from './loop';
import { pickAt, pruneSelection, unitsInRect } from './selection';

export interface Snapshot {
  fps: number;
  tps: number;
  tick: number;
  selection: EntityId[];
}

type Listener = () => void;

export class GameController {
  readonly session: Session;
  readonly camera: Camera;
  readonly localPlayer = 0;
  readonly selection = new Set<EntityId>();
  private renderer: Renderer;
  private loop: FixedStepLoop;
  private fps = new RateCounter();
  private tps = new RateCounter();
  private keys = new Set<string>();
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private listeners = new Set<Listener>();
  private snapshot: Snapshot;
  private lastSnapshot = 0;
  private box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private panning = false;
  private disposers: (() => void)[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    setup: WorldSetup,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.ctx = ctx;
    this.session = new Session(setup);
    const { map } = this.session.world;
    this.camera = new Camera(map.width * TILE_PX, map.height * TILE_PX, MIN_ZOOM, MAX_ZOOM);
    this.renderer = new Renderer(this.session.world, this.camera);
    this.loop = new FixedStepLoop({ tickMs: TICK_MS, maxTicksPerFrame: MAX_TICKS_PER_FRAME }, () => this.session.step());
    this.snapshot = this.buildSnapshot(0);
    this.resize();
    const start = this.session.world.starts[this.localPlayer];
    if (start) this.camera.centerOn((start.tx + 0.5) * TILE_PX, (start.ty + 2) * TILE_PX);
    this.bindInput();
  }

  start(): void {
    const frame = (now: number) => {
      this.frame(now);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    for (const d of this.disposers) d();
    this.disposers = [];
  }

  // ── React bridge ──────────────────────────────────────────────────────────
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getSnapshot = (): Snapshot => this.snapshot;

  issue(cmd: Command): boolean {
    const v = this.session.issue(this.localPlayer, cmd);
    return v.ok;
  }

  // ── Frame ─────────────────────────────────────────────────────────────────
  private frame(now: number): void {
    const ran = this.loop.frame(now);
    this.tps.mark(now, ran);
    this.fps.mark(now);
    const pan = 14;
    if (this.keys.has('ArrowLeft')) this.camera.pan(-pan, 0);
    if (this.keys.has('ArrowRight')) this.camera.pan(pan, 0);
    if (this.keys.has('ArrowUp')) this.camera.pan(0, -pan);
    if (this.keys.has('ArrowDown')) this.camera.pan(0, pan);
    pruneSelection(this.session.world, this.selection, this.localPlayer);
    this.renderer.draw(this.ctx, this.loop.alpha, {
      localPlayer: this.localPlayer,
      selection: this.selection,
      box: this.box,
    });
    if (now - this.lastSnapshot >= 100) {
      this.lastSnapshot = now;
      this.snapshot = this.buildSnapshot(now);
      for (const l of this.listeners) l();
    }
  }

  private buildSnapshot(now: number): Snapshot {
    return {
      fps: this.fps.rate(now),
      tps: this.tps.rate(now),
      tick: this.session.world.tick,
      selection: [...this.selection],
    };
  }

  // ── Input ─────────────────────────────────────────────────────────────────
  private resize = (): void => {
    const dpr = 1;
    this.canvas.width = Math.floor(this.canvas.clientWidth * dpr);
    this.canvas.height = Math.floor(this.canvas.clientHeight * dpr);
    this.camera.setViewport(this.canvas.width, this.canvas.height);
  };

  private toTile(sx: number, sy: number): { x: number; y: number } {
    const w = this.camera.screenToWorld(sx, sy);
    return { x: w.x / TILE_PX, y: w.y / TILE_PX };
  }

  private bindInput(): void {
    const c = this.canvas;
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(window, 'resize', this.resize);
    on(c, 'contextmenu', (e) => e.preventDefault());
    on(c, 'wheel', (e) => {
      e.preventDefault();
      this.camera.zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });
    on(c, 'mousedown', (e) => {
      if (e.button === 1) {
        this.panning = true;
        e.preventDefault();
      } else if (e.button === 0) {
        this.box = { x0: e.offsetX, y0: e.offsetY, x1: e.offsetX, y1: e.offsetY };
      } else if (e.button === 2) {
        this.onRightClick(e.offsetX, e.offsetY);
      }
    });
    on(window, 'mousemove', (e) => {
      if (this.panning) this.camera.pan(-e.movementX, -e.movementY);
      if (this.box) {
        const r = c.getBoundingClientRect();
        this.box.x1 = e.clientX - r.left;
        this.box.y1 = e.clientY - r.top;
      }
    });
    on(window, 'mouseup', (e) => {
      if (e.button === 1) this.panning = false;
      if (e.button === 0 && this.box) {
        this.finishBox(e.shiftKey);
        this.box = null;
      }
    });
    on(window, 'keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.key);
      if (e.key.startsWith('Arrow')) e.preventDefault();
    });
    on(window, 'keyup', (e) => this.keys.delete(e.key));
    on(window, 'blur', () => this.keys.clear());
  }

  private finishBox(additive: boolean): void {
    const b = this.box;
    if (!b) return;
    const world = this.session.world;
    if (!additive) this.selection.clear();
    if (Math.abs(b.x1 - b.x0) < 5 && Math.abs(b.y1 - b.y0) < 5) {
      const p = this.toTile(b.x1, b.y1);
      const id = pickAt(world, p.x, p.y);
      if (id) {
        if (additive && this.selection.has(id)) this.selection.delete(id);
        else this.selection.add(id);
      }
    } else {
      const a = this.toTile(b.x0, b.y0);
      const z = this.toTile(b.x1, b.y1);
      for (const id of unitsInRect(world, this.localPlayer, a.x, a.y, z.x, z.y)) this.selection.add(id);
    }
  }

  private ownSelectedUnits(): EntityId[] {
    const out: EntityId[] = [];
    for (const id of this.selection) {
      const e = this.session.world.entities.get(id);
      if (e && e.type === 'unit' && e.owner === this.localPlayer) out.push(id);
    }
    return out;
  }

  private onRightClick(sx: number, sy: number): void {
    const units = this.ownSelectedUnits();
    if (units.length === 0) return;
    const p = this.toTile(sx, sy);
    this.issue({ kind: 'move', units, to: p });
  }
}
