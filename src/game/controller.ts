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
import { inSpyMission } from '../sim/battle';
import { buildingCenter, siteAt, type Entity, type World, type WorldSetup } from '../sim/world';
import { deploySite, siteSeen } from '../render/layers/sites';
import { Camera, START_ZOOM } from '../render/camera';
import { Renderer } from '../render/canvas';
import { PING_MS, type OrderPing, type PingKind } from '../render/layers/orders';
import { MinimapRenderer } from '../render/minimap';
import { FixedStepLoop, RateCounter } from './loop';
import { TouchGestures, inFootprint, isTouchPointer, tapAction, type Gesture } from './touch';
import { applyDemo } from './scenarios';
import { shoalAt } from '../sim/economy/fishing';
import { cargoCount } from '../sim/units/transport';
import { layerOf } from '../sim/units/kinds';
import { Sound, type Place } from '../audio/sound';
import { pickOnScreen, pruneSelection, unitsInScreenRect, type Figure, type Project } from './selection';
import { UNIT_HALF_W, UNIT_HEIGHT } from '../render/art/units';
import {
  BUILD_HOTKEYS,
  hudEconomy,
  hudPlayer,
  hudResearch,
  hudScores,
  hudSelection,
  hudBattle,
  hudVictory,
  TRAIN_HOTKEYS,
  type HudMessage,
  type Snapshot,
} from './snapshot';

/** Keyboard scrolling at full speed (screen px/s). */
const PAN_SPEED = 900;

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
  economyOpen = false;
  /** Next left click issues an attack-move. */
  attackMoveArmed = false;
  /** A spy's errand waiting for its target: click an enemy building (sabotage) or soldier (bribe). */
  spyArmed: 'sabotage' | 'bribe' | null = null;
  /** The game menu is open; the match is paused while it is. */
  menuOpen = false;
  private minimap: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; w: number; h: number; renderer: MinimapRenderer; last: number } | null = null;
  private renderer: Renderer;
  private loop: FixedStepLoop;
  private lastFrame = 0;
  /** Effects, ambience and music. */
  readonly sound = new Sound();
  private lastAge = -1;
  private lastAmbience = 0;
  /** Keyboard scrolling speed (screen px/s), easing toward the keys held. */
  private panV = { x: 0, y: 0 };
  private fps = new RateCounter();
  private tps = new RateCounter();
  private keys = new Set<string>();
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private listeners = new Set<Listener>();
  private snapshot: Snapshot;
  private lastSnapshot = 0;
  private box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** Dragging the map: which button holds it (-1 = not dragging). */
  private panning = -1;
  /**
   * A left or right press not yet decided: a click (left selects, right gives
   * an order) or, once the mouse moves, the start of a drag that moves the map.
   */
  private press: { button: 0 | 2; x: number; y: number; shift: boolean } | null = null;
  /** The drag's recent speed (screen px/s), to send the map gliding on when let go. */
  private dragV = { x: 0, y: 0, at: 0 };
  /** The map is gliding after a drag: it slows more gently than keyboard scrolling. */
  private gliding = false;
  private mouse = { x: 0, y: 0, inside: false };
  /** Fingers and styluses on the map (the mouse keeps its own handlers). */
  private readonly touch = new TouchGestures();
  /** A touch has been seen: the HUD shows its touch buttons. */
  private touchSeen = false;
  /** Where a tap put the building ghost (a finger cannot hover); null follows the mouse. */
  private touchGhost: { x: number; y: number } | null = null;
  private disposers: (() => void)[] = [];
  private messages: HudMessage[] = [];
  private nextMessageId = 1;
  private now = 0;
  /** Orders just given, for the markers that answer them. */
  private pings: OrderPing[] = [];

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
    this.camera.zoom = START_ZOOM;
    // a demo may reshape the land, so it is staged before the renderer draws the terrain
    const at = demo ? applyDemo(this.session.world, demo) : null;
    this.renderer = new Renderer(this.session.world, this.camera);
    this.loop = new FixedStepLoop({ tickMs: TICK_MS, maxTicksPerFrame: MAX_TICKS_PER_FRAME }, () => this.stepSim());
    this.snapshot = this.buildSnapshot(0);
    this.resize();
    this.focusHome();
    if (demo) {
      // a demo shows both sides (unless ?fog is given)
      this.renderer.fog.enabled = new URLSearchParams(window.location.search).has('fog');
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
    this.sound.dispose();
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
    if (!v.ok) {
      this.message(v.reason, 'warn');
      this.sound.cue('error');
    } else this.sound.cue('click');
    return v.ok;
  }

  /** How a sound at tile (x, y) is heard: by where it is on screen, and not at all from out of sight. */
  private hear = (x: number, y: number): Place | null => {
    if (!this.renderer.fog.sees(x, y)) return null;
    const s = this.camera.worldToScreen(x * TILE_PX, y * TILE_PX);
    const w = this.camera.viewW;
    const h = this.camera.viewH;
    const ox = Math.max(0, -s.x, s.x - w);
    const oy = Math.max(0, -s.y, s.y - h);
    const off = Math.hypot(ox, oy) / (w * 0.6);
    if (off >= 1) return null;
    const near = Math.min(1, 0.4 + this.camera.zoom * 0.5);
    return { vol: (1 - off) * near, pan: Math.max(-1, Math.min(1, (s.x / w) * 2 - 1)) * 0.7 };
  };

  /** The share of the view that is water, sampled on a coarse grid. */
  private waterInView(): number {
    const { width, height } = this.world.map;
    let wet = 0;
    let n = 0;
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 6; j++) {
        const p = this.toTile(((i + 0.5) / 8) * this.camera.viewW, ((j + 0.5) / 6) * this.camera.viewH);
        const tx = Math.floor(p.x);
        const ty = Math.floor(p.y);
        if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
        n++;
        if (this.world.navigable[ty * width + tx]) wet++;
      }
    return n ? wet / n : 0;
  }

  /** Mark an order given: at a spot on the ground (target 0), or against an entity. */
  private ping(kind: PingKind, x: number, y: number, target: EntityId = 0): void {
    this.pings.push({ kind, x, y, target, at: this.now });
    if (this.pings.length > 8) this.pings.shift();
  }

  /** Issue an order and, if it was taken, mark it. */
  private order(cmd: Command, kind: PingKind, at: { x: number; y: number }, target: Entity | null = null): boolean {
    if (!this.issue(cmd)) return false;
    const p = target ? (target.type === 'building' ? buildingCenter(target) : { x: target.x, y: target.y }) : at;
    this.ping(kind, p.x, p.y, target?.id ?? 0);
    return true;
  }

  /** The rare site under the pointer that the local player knows of (-1 if none). */
  private hoverSite(): number {
    if (!this.mouse.inside || this.placing || this.panning >= 0) return -1;
    const p = this.toTile(this.mouse.x, this.mouse.y);
    const i = siteAt(this.world, Math.floor(p.x), Math.floor(p.y));
    return i >= 0 && siteSeen(this.world, this.renderer.fog, i) ? i : -1;
  }

  private selectedFactors(): EntityId[] {
    return this.ownSelectedUnits().filter((id) => this.world.entities.get(id)?.kind === 'factor');
  }

  /** The fishing ground under the pointer, while fishing boats are selected (-1 if none). */
  private hoverShoal(): number {
    if (!this.mouse.inside || this.placing || this.panning >= 0) return -1;
    if (!this.ownSelectedUnits().some((id) => this.world.entities.get(id)?.kind === 'fishingBoat')) return -1;
    const p = this.toTile(this.mouse.x, this.mouse.y);
    return shoalAt(this.world, p.x, p.y);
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
      this.spyArmed = null;
      this.box = null;
    }
    this.publish();
  }

  /** The whole match as save-file text. */
  saveText(): string {
    return saveGame(this.session);
  }

  // ── Minimap ───────────────────────────────────────────────────────────────
  /** Draw the minimap into `canvas` (CSS size w×h) and let it steer the camera and units. */
  attachMinimap(canvas: HTMLCanvasElement, w: number, h: number): () => void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => undefined;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const renderer = new MinimapRenderer(this.world);
    this.minimap = { canvas, ctx, w, h, renderer, last: -Infinity };
    let dragging = false;
    const at = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return renderer.toTile(e.clientX - r.left, e.clientY - r.top, w, h);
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
        if (units.length) {
          const to = at(e);
          this.order({ kind: e.shiftKey ? 'attackMove' : 'move', units, to }, e.shiftKey ? 'attack' : 'move', to);
        }
      }
    };
    const move = (e: MouseEvent) => {
      if (dragging) look(e);
    };
    const up = () => (dragging = false);
    const menu = (e: MouseEvent) => e.preventDefault();
    // a finger on the minimap looks there, like the left button
    let finger = -1;
    const tdown = (e: PointerEvent) => {
      if (!isTouchPointer(e.pointerType)) return;
      e.preventDefault();
      if (this.menuOpen) return;
      canvas.setPointerCapture?.(e.pointerId);
      finger = e.pointerId;
      look(e);
    };
    const tmove = (e: PointerEvent) => {
      if (e.pointerId === finger) look(e);
    };
    const tup = (e: PointerEvent) => {
      if (e.pointerId === finger) finger = -1;
    };
    canvas.addEventListener('pointerdown', tdown);
    canvas.addEventListener('pointermove', tmove);
    canvas.addEventListener('pointerup', tup);
    canvas.addEventListener('pointercancel', tup);
    canvas.addEventListener('mousedown', down);
    canvas.addEventListener('contextmenu', menu);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      canvas.removeEventListener('pointerdown', tdown);
      canvas.removeEventListener('pointermove', tmove);
      canvas.removeEventListener('pointerup', tup);
      canvas.removeEventListener('pointercancel', tup);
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
    this.touchGhost = null;
  }

  /** What Esc does: stop placing (dropping an armed order too), else clear the selection. */
  clearOrCancel(): void {
    this.attackMoveArmed = false;
    this.spyArmed = null;
    if (this.placing) this.placing = null;
    else this.selection.clear();
  }

  toggleResearch(): void {
    this.researchOpen = !this.researchOpen;
    this.lastSnapshot = 0;
  }

  toggleEconomy(): void {
    this.economyOpen = !this.economyOpen;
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

  /** The selected units of one kind. */
  private selectedOf(kind: UnitKind): EntityId[] {
    return this.ownSelectedUnits().filter((id) => this.world.entities.get(id)?.kind === kind);
  }

  /** Send the selected scouts exploring on their own. */
  exploreSelected(): void {
    const scouts = this.selectedOf('scout');
    if (scouts.length && this.issue({ kind: 'explore', units: scouts })) this.message(scouts.length === 1 ? 'Scout exploring' : 'Scouts exploring');
  }

  /** The selected generals hurry the soldiers about them on. */
  forcedMarchSelected(): void {
    const generals = this.selectedOf('general');
    if (generals.length) this.issue({ kind: 'forcedMarch', units: generals });
  }

  /** Wait for the target of a spy's errand. */
  armSpy(mode: 'sabotage' | 'bribe'): void {
    if (this.selectedOf('spy').length === 0) return;
    this.attackMoveArmed = false;
    this.spyArmed = mode;
  }

  /** Send the selected spies against the entity under the pointer: a building is sabotaged, a soldier bribed. */
  private spyAt(sx: number, sy: number, mode: 'sabotage' | 'bribe' | null): boolean {
    const spies = this.selectedOf('spy');
    if (!spies.length) return false;
    const id = this.pickScreen(sx, sy);
    const t = id ? this.world.entities.get(id) : undefined;
    if (!t || t.owner === this.localPlayer) return false;
    const kind = mode ?? (t.type === 'building' ? 'sabotage' : 'bribe');
    if ((kind === 'sabotage') !== (t.type === 'building')) {
      const mission = inSpyMission(this.world, this.localPlayer);
      const what = kind === 'sabotage' ? (mission ? 'Plant a bomb' : 'Sabotage') : mission ? 'Turn unit' : 'Bribe';
      this.message(`${what}: choose an enemy ${kind === 'sabotage' ? 'building' : mission ? 'unit' : 'soldier'}`, 'warn');
      return false;
    }
    return this.order({ kind, units: spies, target: t.id }, 'attack', t.type === 'building' ? buildingCenter(t) : t, t);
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

  /** The selected transports that have troops aboard. */
  private loadedTransports(): EntityId[] {
    return this.ownSelectedUnits().filter((id) => {
      const e = this.world.entities.get(id);
      return e?.type === 'unit' && e.kind === 'transport' && cargoCount(this.world, e) > 0;
    });
  }

  /** Put the troops aboard the selected transports ashore on the nearest coast. */
  unloadSelected(): void {
    const ships = this.loadedTransports();
    if (!ships.length) {
      this.message('No troops aboard', 'warn');
      return;
    }
    for (const id of ships) {
      const e = this.world.entities.get(id);
      if (e && e.type === 'unit') this.issue({ kind: 'unload', ship: id, to: { x: e.x, y: e.y } });
    }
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
    this.sound.events(this.world, this.world.events, this.hear);
    // fallen while the others fight on: the fog lifts, to watch the rest
    if (this.renderer.fog.enabled && this.world.players[this.localPlayer]?.eliminated) this.fogEnabled = false;
    for (const ev of this.world.events) {
      if (ev.kind === 'reject' && ev.player === this.localPlayer) this.message(ev.reason, 'warn');
      else if (ev.kind === 'notice' && ev.player === this.localPlayer) {
        this.message(ev.text);
        this.sound.cue(ev.text.endsWith(' complete') ? 'complete' : 'notice');
      }
    }
  }

  private frame(now: number): void {
    this.now = now;
    const ran = this.menuOpen ? 0 : this.loop.frame(now);
    this.tps.mark(now, ran);
    this.fps.mark(now);
    // keyboard scrolling gathers speed and eases to a stop; zoom and glides ease too
    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    const k = (a: string, b: string) => (this.keys.has(b) ? 1 : 0) - (this.keys.has(a) ? 1 : 0);
    const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some((a) => this.keys.has(a));
    if (arrows || this.panning >= 0) this.gliding = false;
    const ease = 1 - Math.exp(-(arrows ? 9 : this.gliding ? 4 : 12) * dt);
    this.panV.x += (k('ArrowLeft', 'ArrowRight') * PAN_SPEED - this.panV.x) * ease;
    this.panV.y += (k('ArrowUp', 'ArrowDown') * PAN_SPEED - this.panV.y) * ease;
    if (Math.abs(this.panV.x) + Math.abs(this.panV.y) > 2) this.camera.pan(this.panV.x * dt, this.panV.y * dt);
    else this.panV.x = this.panV.y = 0;
    this.camera.update(dt);
    const age = this.world.players[this.localPlayer]?.age ?? 0;
    if (age !== this.lastAge) {
      if (this.lastAge >= 0 && age > this.lastAge) this.sound.cue('age');
      this.lastAge = age;
      this.sound.setAge(age);
    }
    if (now - this.lastAmbience > 500) {
      this.lastAmbience = now;
      this.sound.ambience(this.waterInView(), this.camera.zoom);
    }
    pruneSelection(this.world, this.selection, this.localPlayer, this.shown);
    if (this.placing && this.selectedCitizens().length === 0) this.placing = null;
    if (!this.placing) this.touchGhost = null;
    this.messages = this.messages.filter((m) => now - m.at < 5000);
    this.pings = this.pings.filter((p) => now - p.at < PING_MS);
    const hoverShoal = this.hoverShoal();
    const hoverSite = this.hoverSite();
    // a fishing ground, or a rare site with Merchants selected, can be clicked
    const clickable = hoverShoal >= 0 || (hoverSite >= 0 && this.selectedFactors().length > 0);
    if (this.panning < 0) this.canvas.style.cursor = clickable ? 'pointer' : this.canvas.style.cursor === 'pointer' ? '' : this.canvas.style.cursor;
    const view = { localPlayer: this.localPlayer, selection: this.selection, box: this.box, ghost: this.currentGhost(), pings: this.pings, hoverShoal, hoverSite };
    this.renderer.draw(this.ctx, this.loop.alpha, view, now);
    const mm = this.minimap;
    if (mm && now - mm.last >= 66) {
      mm.last = now;
      mm.renderer.draw(mm.ctx, mm.w, mm.h, this.camera, this.localPlayer, this.renderer.fog);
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
    if (!this.placing) return null;
    const at = this.touchGhost ?? (this.mouse.inside ? this.mouse : null);
    if (!at) return null;
    const p = this.toTile(at.x, at.y);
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
      spyArmed: this.spyArmed,
      research: hudResearch(this.world, this.localPlayer),
      researchOpen: this.researchOpen,
      economy: this.economyOpen ? hudEconomy(this.world, this.localPlayer) : null,
      victory: hudVictory(this.world, this.localPlayer),
      battle: hudBattle(this.world, this.localPlayer),
      clock: this.world.tick / TICK_RATE,
      menuOpen: this.menuOpen,
      scores: hudScores(this.world, this.localPlayer),
      touch: this.touchSeen,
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
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(window, 'resize', this.resize);
    // the canvas also changes size when the console below it is tucked away or brought back
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.resize());
      ro.observe(c);
      this.disposers.push(() => ro.disconnect());
    }
    // browsers allow sound only after the player has clicked or pressed a key
    const unlock = () => this.sound.unlock();
    on(window, 'pointerdown', unlock);
    on(window, 'keydown', unlock);
    on(c, 'contextmenu', (e) => e.preventDefault());
    // fingers and styluses: tap to select, tap to order, drag to scroll, pinch to zoom
    const touchAt = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    on(c, 'pointerdown', (e) => {
      if (!isTouchPointer(e.pointerType)) return;
      // no emulated mouse events after this: the mouse handlers never see a finger
      e.preventDefault();
      if (!this.touchSeen) {
        this.touchSeen = true;
        this.lastSnapshot = 0;
      }
      if (this.menuOpen) return;
      c.setPointerCapture?.(e.pointerId);
      const p = touchAt(e);
      this.applyGestures(this.touch.down(e.pointerId, p.x, p.y, e.timeStamp));
    });
    on(c, 'pointermove', (e) => {
      if (!isTouchPointer(e.pointerType)) return;
      const p = touchAt(e);
      this.applyGestures(this.touch.move(e.pointerId, p.x, p.y, e.timeStamp));
    });
    on(c, 'pointerup', (e) => {
      if (!isTouchPointer(e.pointerType)) return;
      const p = touchAt(e);
      this.applyGestures(this.touch.up(e.pointerId, p.x, p.y, e.timeStamp));
    });
    on(c, 'pointercancel', (e) => {
      if (isTouchPointer(e.pointerType)) this.applyGestures(this.touch.cancel(e.pointerId));
    });
    // a real mouse moving again takes the building ghost back from the last tap
    on(c, 'mousemove', () => (this.touchGhost = null));
    on(
      c,
      'wheel',
      (e) => {
        e.preventDefault();
        this.camera.zoomTo(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.15 : 1 / 1.15);
      },
      { passive: false },
    );
    on(c, 'mouseenter', () => (this.mouse.inside = true));
    on(c, 'mouseleave', () => (this.mouse.inside = false));
    const startPan = (button: number) => {
      this.panning = button;
      this.panV.x = this.panV.y = 0;
      this.dragV = { x: 0, y: 0, at: performance.now() };
      c.style.cursor = 'grabbing';
    };
    on(c, 'mousedown', (e) => {
      if (e.button === 1 || (e.button === 0 && this.keys.has(' '))) {
        // middle button, or Space with the left: drag the map
        startPan(e.button);
        e.preventDefault();
      } else if (e.button === 0) {
        if (this.placing) this.placeAt(e.shiftKey);
        else if (this.spyArmed) {
          if (this.spyAt(e.offsetX, e.offsetY, this.spyArmed)) this.spyArmed = null;
        } else if (this.attackMoveArmed) {
          const units = this.ownSelectedUnits();
          if (units.length) {
            const to = this.toTile(e.offsetX, e.offsetY);
            this.order({ kind: 'attackMove', units, to }, 'attack', to);
          }
          this.attackMoveArmed = e.shiftKey && units.length > 0;
        } else if (e.shiftKey) {
          // Shift with the left: draw a selection box
          this.box = { x0: e.offsetX, y0: e.offsetY, x1: e.offsetX, y1: e.offsetY };
        } else this.press = { button: 0, x: e.offsetX, y: e.offsetY, shift: false };
      } else if (e.button === 2) {
        // a click gives an order when the button comes up; a drag moves the map
        this.press = { button: 2, x: e.offsetX, y: e.offsetY, shift: e.shiftKey };
      }
    });
    on(window, 'mousemove', (e) => {
      const r = c.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
      const rd = this.press;
      if (rd && this.panning < 0 && Math.abs(this.mouse.x - rd.x) + Math.abs(this.mouse.y - rd.y) > 6) {
        startPan(rd.button);
        // catch up the distance moved before the drag was recognised
        this.camera.pan(rd.x - this.mouse.x, rd.y - this.mouse.y);
      } else if (this.panning >= 0) {
        this.camera.pan(-e.movementX, -e.movementY);
        const t = performance.now();
        const dt = Math.max(1, t - this.dragV.at) / 1000;
        this.dragV.x = this.dragV.x * 0.5 + (-e.movementX / dt) * 0.5;
        this.dragV.y = this.dragV.y * 0.5 + (-e.movementY / dt) * 0.5;
        this.dragV.at = t;
      }
      if (this.box) {
        this.box.x1 = this.mouse.x;
        this.box.y1 = this.mouse.y;
      }
    });
    on(window, 'mouseup', (e) => {
      if (this.panning >= 0 && e.button === this.panning) {
        this.panning = -1;
        this.press = null;
        c.style.cursor = '';
        // let go while moving: the map glides on and slows to a stop
        if (performance.now() - this.dragV.at < 80) {
          const cap = (v: number) => Math.max(-3000, Math.min(3000, v));
          this.panV.x = cap(this.dragV.x);
          this.panV.y = cap(this.dragV.y);
          this.gliding = true;
        }
        return;
      }
      const rd = this.press;
      if (rd && e.button === rd.button) {
        this.press = null;
        if (rd.button === 2) {
          if (this.placing) this.placing = null;
          else if (this.attackMoveArmed) this.attackMoveArmed = false;
          else if (this.spyArmed) this.spyArmed = null;
          else this.onRightClick(rd.x, rd.y, rd.shift);
        } else {
          // a left click: select what is under the pointer (double-click: all of its kind on screen)
          this.box = { x0: rd.x, y0: rd.y, x1: rd.x, y1: rd.y };
          this.finishBox(false, e.detail >= 2);
          this.box = null;
        }
        return;
      }
      if (e.button === 0 && this.box) {
        // Shift-drag: a box; a Shift-click adds to (or takes from) the selection,
        // and a box with Ctrl held as well adds to it
        const b = this.box;
        const click = Math.abs(b.x1 - b.x0) < 5 && Math.abs(b.y1 - b.y0) < 5;
        this.finishBox(click || e.ctrlKey, e.detail >= 2);
        this.box = null;
      }
    });
    on(window, 'keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      this.keys.add(e.key);
      // Space holds the map for dragging (but still presses a focused button)
      if (e.key.startsWith('Arrow') || (e.key === ' ' && !(e.target instanceof HTMLButtonElement))) e.preventDefault();
      if (e.key === ' ' && this.panning < 0) c.style.cursor = 'grab';
      this.onKey(e);
    });
    on(window, 'keyup', (e) => {
      this.keys.delete(e.key);
      if (e.key === ' ' && this.panning < 0) c.style.cursor = '';
    });
    on(window, 'blur', () => {
      this.keys.clear();
      this.panning = -1;
      this.press = null;
      c.style.cursor = '';
    });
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
      this.clearOrCancel();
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
    if (k === 'U' && this.loadedTransports().length > 0) {
      this.unloadSelected();
      return;
    }
    if (k === 'G' && this.selectedCitizens().length === 0 && this.ownSelectedUnits().length > 0) {
      this.garrisonSelected();
      return;
    }
    if (this.selectedCitizens().length === 0) {
      if (k === 'E' && this.selectedOf('scout').length) return this.exploreSelected();
      if (k === 'F' && this.selectedOf('general').length) return this.forcedMarchSelected();
      if (k === 'S' && this.selectedOf('spy').length) return this.armSpy('sabotage');
      if (k === 'B' && this.selectedOf('spy').length) return this.armSpy('bribe');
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

  selectIdleCitizen(): void {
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
    if (u && u.type === 'unit') this.camera.glideTo(u.x * TILE_PX, u.y * TILE_PX);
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

  /** Tile coordinates → screen pixels. */
  private project: Project = (x, y) => this.camera.worldToScreen(x * TILE_PX, y * TILE_PX);
  private figure: Figure = (kind) => ({ hw: UNIT_HALF_W[kind] * this.camera.zoom, h: UNIT_HEIGHT[kind] * this.camera.zoom });
  private buildingLift = (kind: string): number => (kind === 'farm' ? 10 : kind === 'city' ? 50 : kind === 'wonder' ? 110 : 36) * this.camera.zoom;

  /** Whether the local player can see an entity (fog of war). */
  private shown = (e: Entity): boolean => this.renderer.fog.shows(e);

  /** Fog of war on or off (demos and spectating show the whole map). */
  get fogEnabled(): boolean {
    return this.renderer.fog.enabled;
  }

  set fogEnabled(on: boolean) {
    this.renderer.fog.enabled = on;
    this.renderer.fog.version++;
  }

  private pickScreen(sx: number, sy: number): EntityId {
    return pickOnScreen(this.world, sx, sy, this.project, this.figure, this.buildingLift, this.shown);
  }

  private finishBox(additive: boolean, double: boolean): void {
    const b = this.box;
    if (!b) return;
    const world = this.world;
    if (!additive) this.selection.clear();
    if (Math.abs(b.x1 - b.x0) < 5 && Math.abs(b.y1 - b.y0) < 5) {
      const id = this.pickScreen(b.x1, b.y1);
      if (!id) return;
      const e = world.entities.get(id);
      if (double && e && e.type === 'unit' && e.owner === this.localPlayer) {
        // double-click: every own unit of that kind on screen
        const all = unitsInScreenRect(world, this.localPlayer, 0, 0, this.camera.viewW, this.camera.viewH, this.project, this.figure);
        for (const uid of all) {
          const o = world.entities.get(uid);
          if (o && o.type === 'unit' && o.kind === e.kind) this.selection.add(uid);
        }
        return;
      }
      if (additive && this.selection.has(id)) this.selection.delete(id);
      else this.selection.add(id);
    } else {
      for (const id of unitsInScreenRect(world, this.localPlayer, b.x0, b.y0, b.x1, b.y1, this.project, this.figure)) this.selection.add(id);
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

  private applyGestures(gs: Gesture[]): void {
    if (this.menuOpen) return;
    for (const g of gs) {
      switch (g.kind) {
        case 'pan':
          this.gliding = false;
          this.panV.x = this.panV.y = 0;
          this.camera.pan(-g.dx, -g.dy);
          break;
        case 'glide': {
          // let go while moving: the map glides on, as after a mouse drag
          const cap = (v: number) => Math.max(-3000, Math.min(3000, v));
          this.panV.x = cap(-g.vx);
          this.panV.y = cap(-g.vy);
          this.gliding = true;
          break;
        }
        case 'pinch':
          // the ground under the fingers follows them, then zooms about their midpoint
          this.camera.pan(-g.dx, -g.dy);
          this.camera.zoomAt(g.cx, g.cy, g.factor);
          break;
        case 'boxStart':
          this.box = { x0: g.x, y0: g.y, x1: g.x, y1: g.y };
          break;
        case 'boxMove':
          if (this.box) {
            this.box.x1 = g.x;
            this.box.y1 = g.y;
          }
          break;
        case 'boxEnd':
          if (this.box) {
            this.box.x1 = g.x;
            this.box.y1 = g.y;
            this.finishBox(false, false);
            this.box = null;
          }
          break;
        case 'boxCancel':
          this.box = null;
          break;
        case 'tap':
          this.onTap(g.x, g.y, g.double);
          break;
      }
    }
  }

  /** Tap to select, tap to order (see `tapAction`). */
  private onTap(x: number, y: number, double: boolean): void {
    const units = this.ownSelectedUnits();
    const targetId = this.pickScreen(x, y);
    const target = targetId ? this.world.entities.get(targetId) : undefined;
    const ghost = this.currentGhost();
    const p = this.toTile(x, y);
    const troops = units.filter((id) => {
      const e = this.world.entities.get(id);
      return e?.type === 'unit' && layerOf(e.kind) === 0 && e.kind !== 'missile';
    }).length;
    const action = tapAction({
      placing: this.placing !== null,
      ghostHit: ghost !== null && inFootprint({ tx: ghost.tx, ty: ghost.ty, size: BUILDING_DEFS[ghost.kind].size }, p.x, p.y),
      attackMoveArmed: this.attackMoveArmed,
      spyArmed: this.spyArmed !== null,
      ownUnits: units.length,
      troops,
      ownBuildingOnly: units.length === 0 && this.selectedOwnBuilding() !== null,
      target: target
        ? { own: target.owner === this.localPlayer, unit: target.type === 'unit', transport: target.type === 'unit' && target.kind === 'transport' }
        : null,
      double,
    });
    switch (action) {
      case 'place':
        this.placeAt(false);
        break;
      case 'moveGhost':
        this.touchGhost = { x, y };
        break;
      case 'spy':
        if (this.spyArmed && this.spyAt(x, y, this.spyArmed)) this.spyArmed = null;
        break;
      case 'attackMove':
        if (units.length) this.order({ kind: 'attackMove', units, to: p }, 'attack', p);
        this.attackMoveArmed = false;
        break;
      case 'select':
      case 'selectKind':
        this.box = { x0: x, y0: y, x1: x, y1: y };
        this.finishBox(false, action === 'selectKind');
        this.box = null;
        break;
      case 'order':
      case 'rally':
        this.onRightClick(x, y, false);
        break;
    }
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
    const targetId = this.pickScreen(sx, sy);
    const target = targetId ? this.world.entities.get(targetId) : undefined;
    const citizens = this.selectedCitizens();
    // fishing boats sent to a shoal fish it; anything else with them sails or walks there
    const boats = units.filter((id) => this.world.entities.get(id)?.kind === 'fishingBoat');
    const shoal = boats.length && !(target && target.owner !== this.localPlayer) ? shoalAt(this.world, p.x, p.y) : -1;
    if (shoal >= 0) {
      const s = this.world.shoals[shoal] as { x: number; y: number };
      this.order({ kind: 'fish', units: boats, shoal }, 'fish', s);
      const rest = units.filter((id) => !boats.includes(id));
      if (rest.length) this.issue({ kind: 'move', units: rest, to: p });
      return;
    }
    // Merchants sent to a rare site set up camp there (the nearest goes); the rest move there
    const factors = this.selectedFactors();
    const site = factors.length ? deploySite(this.world, this.renderer.fog, this.localPlayer, p.x, p.y, target) : -1;
    const rare = this.world.sites[site];
    if (rare) {
      this.order({ kind: 'deploy', units: factors, site }, 'work', { x: rare.tx + 1, y: rare.ty + 1 });
      const rest = units.filter((id) => !factors.includes(id));
      if (rest.length) this.issue({ kind: 'move', units: rest, to: p });
      return;
    }
    // caravans sent to an own city, or merchant ships to an own dock, trade with it
    if (target && target.type === 'building' && target.owner === this.localPlayer && (target.kind === 'city' || target.kind === 'dock')) {
      const want = target.kind === 'city' ? 'caravan' : 'merchant';
      const traders = units.filter((id) => this.world.entities.get(id)?.kind === want);
      if (traders.length) {
        this.order({ kind: 'trade', units: traders, to: target.id }, 'work', p, target);
        const rest = units.filter((id) => !traders.includes(id));
        if (rest.length) this.issue({ kind: 'move', units: rest, to: p });
        return;
      }
    }
    // troops sent to their own transport board it
    if (target && target.type === 'unit' && target.kind === 'transport' && target.owner === this.localPlayer) {
      const troops = units.filter((id) => {
        const e = this.world.entities.get(id);
        return e?.type === 'unit' && layerOf(e.kind) === 0 && e.kind !== 'missile';
      });
      if (troops.length) {
        this.order({ kind: 'embark', units: troops, ship: target.id }, 'move', p, target);
        return;
      }
    }
    // a loaded transport sent onto land puts its troops ashore there
    const { width, height } = this.world.map;
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    const onLand = tx >= 0 && ty >= 0 && tx < width && ty < height && !this.world.navigable[ty * width + tx];
    const loaded = onLand && !(target && target.owner !== this.localPlayer) ? this.loadedTransports() : [];
    if (loaded.length) {
      let ok = false;
      for (const id of loaded) ok = this.issue({ kind: 'unload', ship: id, to: p }) || ok;
      if (ok) this.ping('move', p.x, p.y);
      const rest = units.filter((id) => !loaded.includes(id));
      if (rest.length) this.issue({ kind: 'move', units: rest, to: p });
      return;
    }
    // spies sent at an enemy building sabotage it, at an enemy soldier bribe it
    const spies = this.selectedOf('spy');
    if (spies.length && target && target.owner !== this.localPlayer) {
      this.spyAt(sx, sy, null);
      const rest = units.filter((id) => !spies.includes(id));
      if (rest.length && citizens.length < rest.length) this.issue({ kind: 'attack', units: rest, target: target.id });
      return;
    }
    if (target && target.owner !== this.localPlayer && citizens.length < units.length) {
      this.order({ kind: 'attack', units, target: target.id }, 'attack', p, target);
      return;
    }
    if (target && target.type === 'building' && target.owner === this.localPlayer && citizens.length === units.length) {
      // a foundation is built, a damaged building repaired
      if (target.progress < 1 || target.hp < target.maxHp) {
        this.order({ kind: 'construct', units: citizens, site: target.id }, 'work', p, target);
        return;
      }
      if (BUILDING_DEFS[target.kind].resource) {
        this.order({ kind: 'gather', units: citizens, site: target.id }, 'work', p, target);
        return;
      }
    }
    this.order({ kind: 'move', units, to: p }, 'move', p);
  }
}
