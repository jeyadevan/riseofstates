import { describe, expect, it } from 'vitest';
import { type Gesture, type TapContext, TouchGestures, inFootprint, isTouchPointer, pinchStep, tapAction } from '../src/game/touch';
import { MAX_ZOOM, pinchView, screenToCell } from '../src/ui/campaignMapView';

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

describe('what a tap does', () => {
  const base: TapContext = {
    placing: false,
    ghostHit: false,
    attackMoveArmed: false,
    spyArmed: false,
    ownUnits: 0,
    troops: 0,
    ownBuildingOnly: false,
    target: null,
    double: false,
  };
  const ownUnit = { own: true, unit: true, transport: false };
  const enemy = { own: false, unit: true, transport: false };
  const ownBuilding = { own: true, unit: false, transport: false };

  it('placing: a tap on the ghost places it, elsewhere moves it', () => {
    expect(tapAction({ ...base, placing: true, ghostHit: true })).toBe('place');
    expect(tapAction({ ...base, placing: true })).toBe('moveGhost');
  });

  it('an armed spy or attack-move takes the tap, placing first', () => {
    expect(tapAction({ ...base, spyArmed: true, ownUnits: 1, target: enemy })).toBe('spy');
    expect(tapAction({ ...base, attackMoveArmed: true, ownUnits: 3 })).toBe('attackMove');
    expect(tapAction({ ...base, placing: true, spyArmed: true, attackMoveArmed: true })).toBe('moveGhost');
  });

  it('a tap on your own unit selects it, a double tap all of its kind', () => {
    expect(tapAction({ ...base, target: ownUnit })).toBe('select');
    expect(tapAction({ ...base, target: ownUnit, ownUnits: 4 })).toBe('select');
    expect(tapAction({ ...base, target: ownUnit, double: true })).toBe('selectKind');
  });

  it('troops tapped onto their own transport board it', () => {
    expect(tapAction({ ...base, ownUnits: 3, troops: 3, target: { own: true, unit: true, transport: true } })).toBe('order');
    expect(tapAction({ ...base, ownUnits: 0, target: { own: true, unit: true, transport: true } })).toBe('select');
  });

  it('with your units selected, a tap elsewhere is their order', () => {
    expect(tapAction({ ...base, ownUnits: 2, target: enemy })).toBe('order');
    expect(tapAction({ ...base, ownUnits: 2, target: ownBuilding })).toBe('order');
    expect(tapAction({ ...base, ownUnits: 2 })).toBe('order');
  });

  it('a building alone: ground sets its rally point, a thing is selected', () => {
    expect(tapAction({ ...base, ownBuildingOnly: true })).toBe('rally');
    expect(tapAction({ ...base, ownBuildingOnly: true, target: ownBuilding })).toBe('select');
    expect(tapAction({ ...base, ownBuildingOnly: true, target: enemy })).toBe('select');
  });

  it('with nothing of yours selected, a tap selects', () => {
    expect(tapAction({ ...base, target: enemy })).toBe('select');
    expect(tapAction(base)).toBe('select');
  });

  it('inFootprint covers the ghost\'s tiles', () => {
    expect(inFootprint({ tx: 4, ty: 4, size: 2 }, 5.5, 4.1)).toBe(true);
    expect(inFootprint({ tx: 4, ty: 4, size: 2 }, 6.0, 4)).toBe(false);
    expect(inFootprint({ tx: 4, ty: 4, size: 2 }, 3.9, 4.5)).toBe(false);
  });
});

describe('campaign map pinch', () => {
  const fit = { x: 0, y: 0, zoom: 4 };

  it('a campaign pinch zooms the view around the fingers', () => {
    const v = { x: 10, y: 10, zoom: 4 };
    const next = pinchView(v, { x: 100, y: 100 }, { x: 200, y: 100 }, { x: 50, y: 100 }, { x: 250, y: 100 }, fit);
    expect(next.zoom).toBeCloseTo(8);
    // the cell under the fingers' midpoint stays under it
    expect(screenToCell(next, 150, 100).x).toBeCloseTo(screenToCell(v, 150, 100).x);
    expect(screenToCell(next, 150, 100).y).toBeCloseTo(screenToCell(v, 150, 100).y);
  });

  it('the map follows two fingers moving together', () => {
    const v = { x: 10, y: 10, zoom: 4 };
    const next = pinchView(v, { x: 100, y: 100 }, { x: 200, y: 100 }, { x: 140, y: 100 }, { x: 240, y: 100 }, fit);
    expect(next.zoom).toBeCloseTo(4);
    expect(screenToCell(next, 190, 100).x).toBeCloseTo(screenToCell(v, 150, 100).x);
  });

  it('pinching stops at the zoom limit', () => {
    const v = { x: 10, y: 10, zoom: MAX_ZOOM };
    const next = pinchView(v, { x: 100, y: 100 }, { x: 110, y: 100 }, { x: 0, y: 100 }, { x: 210, y: 100 }, fit);
    expect(next.zoom).toBe(MAX_ZOOM);
  });
});
