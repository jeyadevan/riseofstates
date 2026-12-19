import { describe, expect, it } from 'vitest';
import { type Gesture, TouchGestures, isTouchPointer, pinchStep } from '../src/game/touch';

const kinds = (gs: Gesture[]) => gs.map((g) => g.kind);
const panTotal = (gs: Gesture[]) => gs.reduce((s, g) => (g.kind === 'pan' ? { dx: s.dx + g.dx, dy: s.dy + g.dy } : s), { dx: 0, dy: 0 });

describe('touch gestures', () => {
  it('a mouse is not a touch pointer', () => {
    expect(isTouchPointer('mouse')).toBe(false);
    expect(isTouchPointer('touch')).toBe(true);
    expect(isTouchPointer('pen')).toBe(true);
  });

  it('a short press is a tap', () => {
    const g = new TouchGestures();
    expect(g.down(1, 100, 100, 0)).toEqual([]);
    expect(g.up(1, 104, 103, 120)).toEqual([{ kind: 'tap', x: 104, y: 103, double: false }]);
  });

  it('a second tap nearby soon after is a double tap', () => {
    const g = new TouchGestures();
    g.down(1, 100, 100, 0);
    g.up(1, 100, 100, 50);
    g.down(1, 108, 106, 200);
    expect(g.up(1, 108, 106, 250)).toEqual([{ kind: 'tap', x: 108, y: 106, double: true }]);
    g.down(1, 108, 106, 900);
    expect(g.up(1, 108, 106, 950)).toEqual([{ kind: 'tap', x: 108, y: 106, double: false }]);
  });

  it('a far second tap is not a double tap', () => {
    const g = new TouchGestures();
    g.down(1, 100, 100, 0);
    g.up(1, 100, 100, 50);
    g.down(1, 160, 100, 150);
    expect(g.up(1, 160, 100, 200)).toEqual([{ kind: 'tap', x: 160, y: 100, double: false }]);
  });

  it('a drag pans and does not tap', () => {
    const g = new TouchGestures();
    g.down(1, 0, 0, 0);
    const moved = [...g.move(1, 4, 0, 20), ...g.move(1, 30, 0, 50)];
    expect(panTotal(moved)).toEqual({ dx: 30, dy: 0 });
    const lifted = g.up(1, 30, 0, 300);
    expect(kinds(lifted)).not.toContain('tap');
    expect(kinds(lifted)).not.toContain('glide');
  });

  it('a quick release mid-drag glides', () => {
    const g = new TouchGestures();
    g.down(1, 0, 0, 0);
    g.move(1, 30, 0, 50);
    g.move(1, 60, 0, 70);
    const lifted = g.up(1, 60, 0, 90);
    const glide = lifted.find((x) => x.kind === 'glide');
    expect(glide && glide.kind === 'glide' && glide.vx > 0).toBe(true);
  });

  it('hold then drag draws a box', () => {
    const g = new TouchGestures();
    g.down(1, 50, 50, 0);
    const moved = g.move(1, 70, 50, 500);
    expect(moved).toEqual([
      { kind: 'boxStart', x: 50, y: 50 },
      { kind: 'boxMove', x: 70, y: 50 },
    ]);
    expect(g.move(1, 90, 80, 550)).toEqual([{ kind: 'boxMove', x: 90, y: 80 }]);
    expect(g.up(1, 90, 80, 600)).toEqual([{ kind: 'boxEnd', x: 90, y: 80 }]);
  });

  it('a slow tap still taps', () => {
    const g = new TouchGestures();
    g.down(1, 10, 10, 0);
    expect(kinds(g.up(1, 12, 10, 700))).toEqual(['tap']);
  });

  it('a second finger turns a box into a pinch', () => {
    const g = new TouchGestures();
    g.down(1, 50, 50, 0);
    g.move(1, 70, 50, 500);
    expect(g.down(2, 150, 50, 520)).toEqual([{ kind: 'boxCancel' }]);
    const spread = g.move(2, 200, 50, 540);
    const pinch = spread.find((x) => x.kind === 'pinch');
    expect(pinch && pinch.kind === 'pinch' && pinch.factor > 1).toBe(true);
    const lifted = [...g.up(2, 200, 50, 560), ...g.up(1, 70, 50, 580)];
    expect(kinds(lifted)).not.toContain('tap');
    expect(kinds(lifted)).not.toContain('boxEnd');
  });

  it('two quick fingers lifted together do not tap', () => {
    const g = new TouchGestures();
    g.down(1, 50, 50, 0);
    g.down(2, 120, 50, 10);
    const lifted = [...g.up(1, 50, 50, 60), ...g.up(2, 120, 50, 70)];
    expect(kinds(lifted)).not.toContain('tap');
  });

  it('one finger left after a pinch pans on', () => {
    const g = new TouchGestures();
    g.down(1, 0, 0, 0);
    g.down(2, 100, 0, 10);
    g.move(2, 150, 0, 30);
    g.up(2, 150, 0, 40);
    expect(panTotal(g.move(1, 0, 25, 60))).toEqual({ dx: 0, dy: 25 });
    expect(kinds(g.up(1, 0, 25, 400))).not.toContain('tap');
  });

  it('a cancelled pointer leaves nothing behind', () => {
    const g = new TouchGestures();
    g.down(1, 50, 50, 0);
    g.move(1, 70, 50, 500);
    expect(g.cancel(1)).toEqual([{ kind: 'boxCancel' }]);
    g.down(1, 10, 10, 1000);
    expect(kinds(g.up(1, 10, 10, 1050))).toEqual(['tap']);
  });

  it('pinchStep measures zoom and movement', () => {
    expect(pinchStep({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 20, y: 0 })).toEqual({ cx: 10, cy: 0, factor: 2, dx: 5, dy: 0 });
  });
});
