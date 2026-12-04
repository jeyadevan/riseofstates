/**
 * GameController: glues the fixed-step loop, the session (sim), the renderer
 * and input together. React only talks to it through `subscribe`/`getSnapshot`
 * (a 10 Hz HUD snapshot) and the intent methods.
 */
import { BUILDING_DEFS, MAX_TICKS_PER_FRAME, MAX_ZOOM, MIN_ZOOM, TICK_RATE, TICK_MS, TILE_PX } from '../sim/config';
import type { Command } from '../sim/commands';
import { checkPlacement, type PlacementResult } from '../sim/buildings/placement';
import { saveGame } from '../sim/save';
import { Session } from '../sim/session';
import type { BuildingKind, EntityId, TrackKind, UnitKind } from '../sim/types';
import { BUILD_MENU } from '../sim/buildings/kinds';
import { buildingCenter, type World, type WorldSetup } from '../sim/world';
import { Camera } from '../render/camera';
import { Renderer } from '../render/canvas';
import { MinimapRenderer } from '../render/minimap';
import { FixedStepLoop, RateCounter } from './loop';
import { applyDemo } from './scenarios';
import { pickAt, pruneSelection, unitsInRect } from './selection';
import { BUILD_HOTKEYS, hudPlayer, hudResearch, hudSelection, hudVictory, TRAIN_HOTKEYS, type HudMessage, type Snapshot } from './snapshot';

type Listener = () => void;

export interface Ghost {
  kind: BuildingKind;
  tx: number;
  ty: number;
  result: PlacementResult;
}

export class GameController {
  readonly session: Session;
  readonly camera: Camera;
  readonly localPlayer = 0;
  readonly selection = new Set<EntityId>();
  placing: BuildingKind | null = null;
  researchOpen = false;
  /** Next left click issues an attack-move. */
  attackMoveArmed = false;
  /** The game menu is open; the match is paused while it is. */
  menuOpen = false;
  private minimap: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; size: number; renderer: MinimapRenderer; last: number } | null = null;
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
  private mouse = { x: 0, y: 0, inside: false };
  private disposers: (() => void)[] = [];
  private messages: HudMessage[] = [];
  private nextMessageId = 1;
  private now = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    start: WorldSetup | Session,
    demo: string | null = null,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.ctx = ctx;
    this.session = start instanceof Session ? start : new Session(start);
    const { map } = this.session.world;
    this.camera = new Camera(map.width * TILE_PX, map.height * TILE_PX, MIN_ZOOM, MAX_ZOOM);
    this.renderer = new Renderer(this.session.world, this.camera);
    this.loop = new FixedStepLoop({ tickMs: TICK_MS, maxTicksPerFrame: MAX_TICKS_PER_FRAME }, () => this.stepSim());
    this.snapshot = this.buildSnapshot(0);
    this.resize();
    this.focusHome();
    if (demo) {
      const at = applyDemo(this.session.world, demo);
      if (at) this.camera.centerOn(at.x * TILE_PX, at.y * TILE_PX);
    }
    this.bindInput();
  }

  get world(): World {
    return this.session.world;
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
    if (!v.ok) this.message(v.reason, 'warn');
    return v.ok;
  }

  message(text: string, tone: 'info' | 'warn' = 'info'): void {
    const last = this.messages[this.messages.length - 1];
    if (last && last.text === text && this.now - last.at < 1500) return;
    this.messages.push({ id: this.nextMessageId++, text, tone, at: this.now });
    if (this.messages.length > 5) this.messages.shift();
  }

  // ── Menu, pause, save ────────────────────────────────────────────────────
  setMenuOpen(open: boolean): void {
    if (this.menuOpen && !open) this.loop.resetClock(); // no catch-up burst for the paused time
    this.menuOpen = open;
    if (open) {
      this.placing = null;
      this.attackMoveArmed = false;
      this.box = null;
    }
    this.publish();
  }

  /** The whole match as save-file text. */
  saveText(): string {
    return saveGame(this.session);
  }

  // ── Minimap ───────────────────────────────────────────────────────────────
  /** Draw the minimap into `canvas` (CSS size `size`) and let it steer the camera and units. */
  attachMinimap(canvas: HTMLCanvasElement, size: number): () => void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => undefined;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const renderer = new MinimapRenderer(this.world);
    this.minimap = { canvas, ctx, size, renderer, last: -Infinity };
    let dragging = false;
    const at = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return renderer.toTile(e.clientX - r.left, e.clientY - r.top, size);
    };
    const look = (e: MouseEvent) => {
      const t = at(e);
      this.camera.centerOn(t.x * TILE_PX, t.y * TILE_PX);
    };
    const down = (e: MouseEvent) => {
      e.preventDefault();
      if (this.menuOpen) return;
      if (e.button === 0) {
        dragging = true;
        look(e);
      } else if (e.button === 2) {
        const units = this.ownSelectedUnits();
        if (units.length) this.issue({ kind: e.shiftKey ? 'attackMove' : 'move', units, to: at(e) });
      }
    };
    const move = (e: MouseEvent) => {
      if (dragging) look(e);
    };
    const up = () => (dragging = false);
    const menu = (e: MouseEvent) => e.preventDefault();
    canvas.addEventListener('mousedown', down);
    canvas.addEventListener('contextmenu', menu);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      canvas.removeEventListener('mousedown', down);
      canvas.removeEventListener('contextmenu', menu);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (this.minimap?.canvas === canvas) this.minimap = null;
    };
  }

  // ── Intents (HUD buttons call these) ─────────────────────────────────────
  beginPlacement(kind: BuildingKind): void {
    if (this.selectedCitizens().length === 0) return;
    this.placing = kind;
  }

  toggleResearch(): void {
    this.researchOpen = !this.researchOpen;
    this.lastSnapshot = 0;
  }

  research(track: TrackKind): void {
    this.issue({ kind: 'research', track });
  }

  advanceAge(): void {
    this.issue({ kind: 'advanceAge' });
  }

  armAttackMove(): void {
    if (this.ownSelectedUnits().length) this.attackMoveArmed = true;
  }

  stopSelected(): void {
    const units = this.ownSelectedUnits();
    if (units.length) this.issue({ kind: 'stop', units });
  }

  /** Send the selected units into the nearest own city. */
  garrisonSelected(): void {
    const units = this.ownSelectedUnits();
    if (!units.length) return;
    const first = this.world.entities.get(units[0] ?? 0);
    if (!first || first.type !== 'unit') return;
    let best = 0;
    let bestD = Infinity;
    for (const id of this.world.ids) {
      const e = this.world.entities.get(id);
      if (!e || e.type !== 'building' || e.kind !== 'city' || e.owner !== this.localPlayer || e.reduced || e.progress < 1) continue;
      const c = buildingCenter(e);
      const d = (c.x - first.x) ** 2 + (c.y - first.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    if (!best) {
      this.message('No city to garrison in', 'warn');
      return;
    }
    this.issue({ kind: 'garrison', units, city: best });
  }

  ungarrison(city: EntityId): void {
    this.issue({ kind: 'ungarrison', city });
  }

  cancelPlacement(): void {
    this.placing = null;
  }

  train(building: EntityId, unit: UnitKind): void {
    this.issue({ kind: 'train', building, unit });
  }

  cancelTrain(building: EntityId): void {
    this.issue({ kind: 'cancelTrain', building });
  }

  selectOnly(ids: EntityId[]): void {
    this.selection.clear();
    for (const id of ids) this.selection.add(id);
  }

  focusHome(): void {
    for (const id of this.world.ids) {
      const e = this.world.entities.get(id);
      if (e && e.type === 'building' && e.kind === 'city' && e.owner === this.localPlayer) {
        const c = buildingCenter(e);
        this.camera.centerOn(c.x * TILE_PX, c.y * TILE_PX);
        return;
      }
    }
    const s = this.world.starts[this.localPlayer];
    if (s) this.camera.centerOn((s.tx + 0.5) * TILE_PX, (s.ty + 0.5) * TILE_PX);
  }

  // ── Frame ─────────────────────────────────────────────────────────────────
  private stepSim(): void {
    this.session.step();
    this.renderer.addEvents(this.world.events, this.now);
    for (const ev of this.world.events) {
      if (ev.kind === 'reject' && ev.player === this.localPlayer) this.message(ev.reason, 'warn');
      else if (ev.kind === 'notice' && ev.player === this.localPlayer) this.message(ev.text);
    }
  }

  private frame(now: number): void {
    this.now = now;
    const ran = this.menuOpen ? 0 : this.loop.frame(now);
    this.tps.mark(now, ran);
    this.fps.mark(now);
    const pan = 14;
    if (this.keys.has('ArrowLeft')) this.camera.pan(-pan, 0);
    if (this.keys.has('ArrowRight')) this.camera.pan(pan, 0);
    if (this.keys.has('ArrowUp')) this.camera.pan(0, -pan);
    if (this.keys.has('ArrowDown')) this.camera.pan(0, pan);
    pruneSelection(this.world, this.selection, this.localPlayer);
    if (this.placing && this.selectedCitizens().length === 0) this.placing = null;
    this.messages = this.messages.filter((m) => now - m.at < 5000);
    this.renderer.draw(this.ctx, this.loop.alpha, {
      localPlayer: this.localPlayer,
      selection: this.selection,
      box: this.box,
      ghost: this.currentGhost(),
    }, now);
    const mm = this.minimap;
    if (mm && now - mm.last >= 66) {
      mm.last = now;
      mm.renderer.draw(mm.ctx, mm.size, this.camera, this.localPlayer);
    }
    if (now - this.lastSnapshot >= 100) {
      this.lastSnapshot = now;
      this.publish();
    }
  }

  private publish(): void {
    this.snapshot = this.buildSnapshot(this.now);
    for (const l of this.listeners) l();
  }

  private currentGhost(): Ghost | null {
    if (!this.placing || !this.mouse.inside) return null;
    const p = this.toTile(this.mouse.x, this.mouse.y);
    const size = BUILDING_DEFS[this.placing].size;
    const tx = Math.floor(p.x - size / 2 + 0.5);
    const ty = Math.floor(p.y - size / 2 + 0.5);
    return { kind: this.placing, tx, ty, result: checkPlacement(this.world, this.localPlayer, this.placing, tx, ty) };
  }

  private buildSnapshot(now: number): Snapshot {
    return {
      fps: this.fps.rate(now),
      tps: this.tps.rate(now),
      tick: this.world.tick,
      player: hudPlayer(this.world, this.localPlayer),
      selection: hudSelection(this.world, this.localPlayer, [...this.selection]),
      messages: [...this.messages],
      placing: this.placing,
      attackMoveArmed: this.attackMoveArmed,
      research: hudResearch(this.world, this.localPlayer),
      researchOpen: this.researchOpen,
      victory: hudVictory(this.world, this.localPlayer),
      clock: this.world.tick / TICK_RATE,
      menuOpen: this.menuOpen,
    };
  }

  // ── Input ─────────────────────────────────────────────────────────────────
  private resize = (): void => {
    this.canvas.width = Math.floor(this.canvas.clientWidth);
    this.canvas.height = Math.floor(this.canvas.clientHeight);
    this.camera.setViewport(this.canvas.width, this.canvas.height);
  };

  private toTile(sx: number, sy: number): { x: number; y: number } {
    const w = this.camera.screenToWorld(sx, sy);
    return { x: w.x / TILE_PX, y: w.y / TILE_PX };
  }

  private bindInput(): void {
    const c = this.canvas;
    const on = <K extends keyof WindowEventMap>(
      t: Window | HTMLElement,
      type: K,
      fn: (e: WindowEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(window, 'resize', this.resize);
    on(c, 'contextmenu', (e) => e.preventDefault());
    on(
      c,
      'wheel',
      (e) => {
        e.preventDefault();
        this.camera.zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      },
      { passive: false },
    );
    on(c, 'mouseenter', () => (this.mouse.inside = true));
    on(c, 'mouseleave', () => (this.mouse.inside = false));
    on(c, 'mousedown', (e) => {
      if (e.button === 1) {
        this.panning = true;
        e.preventDefault();
      } else if (e.button === 0) {
        if (this.placing) this.placeAt(e.shiftKey);
        else if (this.attackMoveArmed) {
          const units = this.ownSelectedUnits();
          if (units.length) this.issue({ kind: 'attackMove', units, to: this.toTile(e.offsetX, e.offsetY) });
          this.attackMoveArmed = e.shiftKey && units.length > 0;
        } else this.box = { x0: e.offsetX, y0: e.offsetY, x1: e.offsetX, y1: e.offsetY };
      } else if (e.button === 2) {
        if (this.placing) this.placing = null;
        else if (this.attackMoveArmed) this.attackMoveArmed = false;
        else this.onRightClick(e.offsetX, e.offsetY, e.shiftKey);
      }
    });
    on(window, 'mousemove', (e) => {
      const r = c.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
      if (this.panning) this.camera.pan(-e.movementX, -e.movementY);
      if (this.box) {
        this.box.x1 = this.mouse.x;
        this.box.y1 = this.mouse.y;
      }
    });
    on(window, 'mouseup', (e) => {
      if (e.button === 1) this.panning = false;
      if (e.button === 0 && this.box) {
        this.finishBox(e.shiftKey, e.detail >= 2);
        this.box = null;
      }
    });
    on(window, 'keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      this.keys.add(e.key);
      if (e.key.startsWith('Arrow')) e.preventDefault();
      this.onKey(e);
    });
    on(window, 'keyup', (e) => this.keys.delete(e.key));
    on(window, 'blur', () => this.keys.clear());
  }

  private onKey(e: KeyboardEvent): void {
    const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (k === 'F10') {
      e.preventDefault();
      this.setMenuOpen(!this.menuOpen);
      return;
    }
    if (this.menuOpen) {
      if (k === 'Escape') this.setMenuOpen(false);
      return;
    }
    if (k === 'Escape') {
      this.attackMoveArmed = false;
      if (this.placing) this.placing = null;
      else this.selection.clear();
      return;
    }
    if (k === 'Tab') {
      e.preventDefault();
      this.toggleResearch();
      return;
    }
    if (k === 'H') {
      this.focusHome();
      return;
    }
    if (k === '.') {
      this.selectIdleCitizen();
      return;
    }
    if (k === 'X') {
      this.stopSelected();
      return;
    }
    if (k === 'G' && this.selectedCitizens().length === 0 && this.ownSelectedUnits().length > 0) {
      this.garrisonSelected();
      return;
    }
    if (k === 'A' && this.ownSelectedUnits().length > this.selectedCitizens().length) {
      this.attackMoveArmed = true;
      return;
    }
    // Contextual: citizens → build menu; a single own building → train.
    if (this.selectedCitizens().length > 0) {
      const kind = BUILD_MENU.find((b) => BUILD_HOTKEYS[b] === k);
      if (kind) this.beginPlacement(kind);
      return;
    }
    const b = this.selectedOwnBuilding();
    if (b) {
      const idx = TRAIN_HOTKEYS.indexOf(k);
      const unit = BUILDING_DEFS[b.kind].trains[idx];
      if (idx >= 0 && unit) this.issue({ kind: 'train', building: b.id, unit });
    }
  }

  private selectIdleCitizen(): void {
    const ids = this.world.ids;
    const cur = [...this.selection][0] ?? 0;
    const idle = ids.filter((id) => {
      const e = this.world.entities.get(id);
      return e && e.type === 'unit' && e.owner === this.localPlayer && e.kind === 'citizen' && e.order.type === 'idle' && !e.garrisonedIn;
    });
    if (idle.length === 0) {
      this.message('No idle citizens');
      return;
    }
    const next = idle.find((id) => id > cur) ?? idle[0];
    if (next === undefined) return;
    this.selectOnly([next]);
    const u = this.world.entities.get(next);
    if (u && u.type === 'unit') this.camera.centerOn(u.x * TILE_PX, u.y * TILE_PX);
  }

  private placeAt(keepPlacing: boolean): void {
    const g = this.currentGhost();
    if (!g) return;
    if (!g.result.ok) {
      this.message(g.result.reason, 'warn');
      return;
    }
    const workers = this.selectedCitizens();
    if (this.issue({ kind: 'build', workers, building: g.kind, at: { tx: g.tx, ty: g.ty } }) && !keepPlacing) this.placing = null;
  }

  private finishBox(additive: boolean, double: boolean): void {
    const b = this.box;
    if (!b) return;
    const world = this.world;
    if (!additive) this.selection.clear();
    if (Math.abs(b.x1 - b.x0) < 5 && Math.abs(b.y1 - b.y0) < 5) {
      const p = this.toTile(b.x1, b.y1);
      const id = pickAt(world, p.x, p.y);
      if (!id) return;
      const e = world.entities.get(id);
      if (double && e && e.type === 'unit' && e.owner === this.localPlayer) {
        // double-click: every own unit of that kind on screen
        const a = this.toTile(0, 0);
        const z = this.toTile(this.camera.viewW, this.camera.viewH);
        for (const uid of unitsInRect(world, this.localPlayer, a.x, a.y, z.x, z.y)) {
          const o = world.entities.get(uid);
          if (o && o.type === 'unit' && o.kind === e.kind) this.selection.add(uid);
        }
        return;
      }
      if (additive && this.selection.has(id)) this.selection.delete(id);
      else this.selection.add(id);
    } else {
      const a = this.toTile(b.x0, b.y0);
      const z = this.toTile(b.x1, b.y1);
      for (const id of unitsInRect(world, this.localPlayer, a.x, a.y, z.x, z.y)) this.selection.add(id);
    }
  }

  ownSelectedUnits(): EntityId[] {
    const out: EntityId[] = [];
    for (const id of this.selection) {
      const e = this.world.entities.get(id);
      if (e && e.type === 'unit' && e.owner === this.localPlayer) out.push(id);
    }
    return out;
  }

  selectedCitizens(): EntityId[] {
    return this.ownSelectedUnits().filter((id) => {
      const e = this.world.entities.get(id);
      return e?.type === 'unit' && e.kind === 'citizen';
    });
  }

  private selectedOwnBuilding() {
    if (this.selection.size !== 1) return null;
    const [id] = this.selection;
    const e = id === undefined ? undefined : this.world.entities.get(id);
    return e && e.type === 'building' && e.owner === this.localPlayer ? e : null;
  }

  private onRightClick(sx: number, sy: number, _queue: boolean): void {
    const p = this.toTile(sx, sy);
    const building = this.selectedOwnBuilding();
    if (building && this.ownSelectedUnits().length === 0) {
      this.issue({ kind: 'rally', building: building.id, to: p });
      this.message('Rally point set');
      return;
    }
    const units = this.ownSelectedUnits();
    if (units.length === 0) return;
    const targetId = pickAt(this.world, p.x, p.y);
    const target = targetId ? this.world.entities.get(targetId) : undefined;
    const citizens = this.selectedCitizens();
    if (target && target.owner !== this.localPlayer && citizens.length < units.length) {
      this.issue({ kind: 'attack', units, target: target.id });
      return;
    }
    if (target && target.type === 'building' && target.owner === this.localPlayer && citizens.length === units.length) {
      if (target.progress < 1) {
        this.issue({ kind: 'construct', units: citizens, site: target.id });
        return;
      }
      if (BUILDING_DEFS[target.kind].resource) {
        this.issue({ kind: 'gather', units: citizens, site: target.id });
        return;
      }
    }
    this.issue({ kind: 'move', units, to: p });
  }
}
