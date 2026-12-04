import { describe, expect, it } from 'vitest';
import { Camera } from '../src/render/camera';

describe('camera', () => {
  const make = () => {
    const c = new Camera(4096, 4096, 0.5, 2);
    c.setViewport(800, 600);
    return c;
  };

  it('pans', () => {
    const c = make();
    c.centerOn(2048, 2048);
    const x0 = c.x;
    c.pan(100, 0);
    expect(c.x).toBeCloseTo(x0 + 100);
  });

  it('clamps zoom to 0.5–2.0', () => {
    const c = make();
    for (let i = 0; i < 50; i++) c.zoomAt(400, 300, 1.5);
    expect(c.zoom).toBe(2);
    for (let i = 0; i < 50; i++) c.zoomAt(400, 300, 0.5);
    expect(c.zoom).toBe(0.5);
  });

  it('keeps the point under the cursor fixed while zooming', () => {
    const c = make();
    c.centerOn(2048, 2048);
    const before = c.screenToWorld(250, 120);
    c.zoomAt(250, 120, 1.25);
    const after = c.screenToWorld(250, 120);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('round-trips screen/world coordinates', () => {
    const c = make();
    c.centerOn(1000, 1500);
    c.zoomAt(0, 0, 1.7);
    const w = c.screenToWorld(321, 123);
    const s = c.worldToScreen(w.x, w.y);
    expect(s.x).toBeCloseTo(321);
    expect(s.y).toBeCloseTo(123);
  });
});
