/**
 * Touch controls: a recogniser that turns touch (and stylus) pointer events
 * into gestures (tap, drag to pan, pinch, press-and-hold then drag for a
 * box), and the decision of what a tap means. Pure code: the controller and
 * the campaign map feed it pointer events and act on what comes out. The
 * mouse never comes through here; it keeps its own handlers.
 */

/** Movement (px) past which a press is a drag, not a tap. */
export const TAP_SLOP = 10;
/** A press held this long (ms) before dragging draws a box instead of panning. */
export const HOLD_MS = 450;
/** A second tap within this time (ms) and distance (px) of the first is a double tap. */
export const DOUBLE_MS = 300;
export const DOUBLE_SLOP = 24;
/** A drag lifted within this time (ms) of its last movement glides on. */
const GLIDE_MS = 80;

export type Gesture =
  | { kind: 'tap'; x: number; y: number; double: boolean }
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'glide'; vx: number; vy: number }
  | { kind: 'pinch'; cx: number; cy: number; factor: number; dx: number; dy: number }
  | { kind: 'boxStart' | 'boxMove' | 'boxEnd'; x: number; y: number }
  | { kind: 'boxCancel' };

interface Point {
  x: number;
  y: number;
}

/** Whether a pointer is a finger or a stylus (the mouse keeps its own handlers). */
export function isTouchPointer(pointerType: string): boolean {
  return pointerType !== 'mouse';
}

/** One step of a two-finger gesture: the new midpoint, the zoom factor and how far the midpoint moved. */
export function pinchStep(a0: Point, b0: Point, a1: Point, b1: Point): { cx: number; cy: number; factor: number; dx: number; dy: number } {
  const c0x = (a0.x + b0.x) / 2;
  const c0y = (a0.y + b0.y) / 2;
  const cx = (a1.x + b1.x) / 2;
  const cy = (a1.y + b1.y) / 2;
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  return { cx, cy, factor: d0 > 0 ? d1 / d0 : 1, dx: cx - c0x, dy: cy - c0y };
}

type Mode = 'idle' | 'press' | 'pan' | 'box' | 'pinch';

export class TouchGestures {
  private readonly pointers = new Map<number, Point>();
  private mode: Mode = 'idle';
  private start = { x: 0, y: 0, t: 0 };
  /** The gesture has had two fingers down: it ends without a tap. */
  private pinched = false;
  private lastTap: { x: number; y: number; t: number } | null = null;
  private vx = 0;
  private vy = 0;
  private lastMove = 0;

  down(id: number, x: number, y: number, t: number): Gesture[] {
    this.pointers.set(id, { x, y });
    if (this.pointers.size === 1) {
      this.mode = 'press';
      this.start = { x, y, t };
      this.pinched = false;
      this.vx = this.vy = 0;
      this.lastMove = t;
      return [];
    }
    const out: Gesture[] = this.mode === 'box' ? [{ kind: 'boxCancel' }] : [];
    this.mode = 'pinch';
    this.pinched = true;
    return out;
  }

  move(id: number, x: number, y: number, t: number): Gesture[] {
    const p = this.pointers.get(id);
    if (!p) return [];
    const prev = { x: p.x, y: p.y };
    if (this.mode === 'pinch') {
      const [ia, ib] = [...this.pointers.keys()];
      if (ia === undefined || ib === undefined || (id !== ia && id !== ib)) {
        p.x = x;
        p.y = y;
        return [];
      }
      const a = this.pointers.get(ia) as Point;
      const b = this.pointers.get(ib) as Point;
      const a0 = { x: a.x, y: a.y };
      const b0 = { x: b.x, y: b.y };
      p.x = x;
      p.y = y;
      return [{ kind: 'pinch', ...pinchStep(a0, b0, a, b) }];
    }
    p.x = x;
    p.y = y;
    if (this.mode === 'press') {
      if (Math.hypot(x - this.start.x, y - this.start.y) <= TAP_SLOP) return [];
      if (t - this.start.t >= HOLD_MS) {
        this.mode = 'box';
        return [
          { kind: 'boxStart', x: this.start.x, y: this.start.y },
          { kind: 'boxMove', x, y },
        ];
      }
      this.mode = 'pan';
      return [this.panBy(x - this.start.x, y - this.start.y, t)];
    }
    if (this.mode === 'pan') return [this.panBy(x - prev.x, y - prev.y, t)];
    if (this.mode === 'box') return [{ kind: 'boxMove', x, y }];
    return [];
  }

  up(id: number, x: number, y: number, t: number): Gesture[] {
    if (!this.pointers.has(id)) return [];
    this.pointers.delete(id);
    if (this.mode === 'pinch') {
      this.afterPinch(t);
      return [];
    }
    if (this.pointers.size > 0) return [];
    const mode = this.mode;
    this.mode = 'idle';
    if (mode === 'box') return [{ kind: 'boxEnd', x, y }];
    if (mode === 'pan') {
      const moving = t - this.lastMove <= GLIDE_MS && (this.vx !== 0 || this.vy !== 0);
      return moving ? [{ kind: 'glide', vx: this.vx, vy: this.vy }] : [];
    }
    if (mode !== 'press' || this.pinched) return [];
    const last = this.lastTap;
    const double = last !== null && t - last.t <= DOUBLE_MS && Math.hypot(x - last.x, y - last.y) <= DOUBLE_SLOP;
    this.lastTap = double ? null : { x, y, t };
    return [{ kind: 'tap', x, y, double }];
  }

  /** The browser took the pointer away (a system gesture, a lost capture). */
  cancel(id: number): Gesture[] {
    if (!this.pointers.has(id)) return [];
    this.pointers.delete(id);
    const out: Gesture[] = this.mode === 'box' ? [{ kind: 'boxCancel' }] : [];
    if (this.mode === 'pinch') this.afterPinch(this.lastMove);
    else if (this.pointers.size === 0) this.mode = 'idle';
    this.lastTap = null;
    return out;
  }

  /** A finger lifted from a pinch: one left pans on, none left ends the gesture. */
  private afterPinch(t: number): void {
    if (this.pointers.size === 1) {
      this.mode = 'pan';
      this.vx = this.vy = 0;
      this.lastMove = t;
    } else if (this.pointers.size === 0) this.mode = 'idle';
  }

  private panBy(dx: number, dy: number, t: number): Gesture {
    const dt = Math.max(1, t - this.lastMove) / 1000;
    this.vx = this.vx * 0.5 + (dx / dt) * 0.5;
    this.vy = this.vy * 0.5 + (dy / dt) * 0.5;
    this.lastMove = t;
    return { kind: 'pan', dx, dy };
  }
}

/** What the controller knows when a tap lands: the selection, armed actions and what is under the finger. */
export interface TapContext {
  placing: boolean;
  /** The tap lands within the building ghost's footprint. */
  ghostHit: boolean;
  attackMoveArmed: boolean;
  spyArmed: boolean;
  /** Own units selected. */
  ownUnits: number;
  /** Of those, land troops that could board a transport. */
  troops: number;
  /** A single own building is selected, and no units. */
  ownBuildingOnly: boolean;
  target: { own: boolean; unit: boolean; transport: boolean } | null;
  double: boolean;
}

export type TapAction = 'place' | 'moveGhost' | 'spy' | 'attackMove' | 'select' | 'selectKind' | 'order' | 'rally';

/**
 * Tap to select, tap to order: a tap on your own unit selects it; with your
 * units selected a tap anywhere else is their order (what a right click
 * gives); otherwise a tap selects. Armed actions take the tap first, in the
 * order a left click checks them.
 */
export function tapAction(c: TapContext): TapAction {
  if (c.placing) return c.ghostHit ? 'place' : 'moveGhost';
  if (c.spyArmed) return 'spy';
  if (c.attackMoveArmed) return 'attackMove';
  const t = c.target;
  if (t && t.own && t.unit) {
    if (t.transport && c.troops > 0) return 'order';
    return c.double ? 'selectKind' : 'select';
  }
  if (c.ownUnits > 0) return 'order';
  if (c.ownBuildingOnly && !t) return 'rally';
  return 'select';
}

/** Whether a tile position (x, y) lies inside a footprint of `size` tiles from (tx, ty). */
export function inFootprint(g: { tx: number; ty: number; size: number }, x: number, y: number): boolean {
  return x >= g.tx && x < g.tx + g.size && y >= g.ty && y < g.ty + g.size;
}
