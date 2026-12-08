import { describe, expect, it } from 'vitest';
import { PLAYER_COLORS, powerColor } from '../src/render/colors';
import { newCampaign } from '../src/campaign/generate';
import { MAX_ZOOM, fitLand, fitView, landBounds, panBy, screenToCell, zoomAt } from '../src/ui/campaignMapView';

const GW = 160;
const GH = 100;
/** Where grid point (x, y) lands on screen. */
const toScreen = (v: { x: number; y: number; zoom: number }, x: number, y: number) => ({ x: (x - v.x) * v.zoom, y: (y - v.y) * v.zoom });

describe('campaign map view', () => {
  it('the whole world fits the window, centred', () => {
    for (const [w, h] of [
      [1024, 640],
      [2560, 1440],
      [500, 900],
    ] as const) {
      const v = fitView(GW, GH, w, h);
      const tl = toScreen(v, 0, 0);
      const br = toScreen(v, GW, GH);
      expect(tl.x).toBeGreaterThanOrEqual(0);
      expect(tl.y).toBeGreaterThanOrEqual(0);
      expect(br.x).toBeLessThanOrEqual(w);
      expect(br.y).toBeLessThanOrEqual(h);
      expect(Math.abs(tl.x - (w - br.x))).toBeLessThan(1);
      expect(Math.abs(tl.y - (h - br.y))).toBeLessThan(1);
      // the tighter side keeps a 4% margin
      expect(Math.min(tl.x / w, tl.y / h)).toBeCloseTo(0.04, 6);
    }
  });

  it('a screen point and its cell match', () => {
    const v = { x: 12.5, y: -3, zoom: 7 };
    for (const [cx, cy] of [
      [0, 0],
      [40.25, 17.5],
      [159, 99],
    ] as const) {
      const s = toScreen(v, cx, cy);
      const back = screenToCell(v, s.x, s.y);
      expect(back.x).toBeCloseTo(cx, 9);
      expect(back.y).toBeCloseTo(cy, 9);
    }
  });

  it('zooming keeps the cell under the pointer', () => {
    const fit = fitView(GW, GH, 1400, 900);
    const before = screenToCell(fit, 300, 200);
    const v = zoomAt(fit, 300, 200, 1.5, fit);
    const after = screenToCell(v, 300, 200);
    expect(v.zoom).toBeCloseTo(fit.zoom * 1.5, 9);
    expect(Math.abs(after.x - before.x)).toBeLessThan(1e-9);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1e-9);
  });

  it('zoom stops at its limits', () => {
    const fit = fitView(GW, GH, 1400, 900);
    let v = fit;
    for (let i = 0; i < 50; i++) v = zoomAt(v, 700, 450, 1.25, fit);
    expect(v.zoom).toBe(MAX_ZOOM);
    for (let i = 0; i < 50; i++) v = zoomAt(v, 700, 450, 0.8, fit);
    expect(v.zoom).toBeCloseTo(fit.zoom * 0.8, 9);
  });

  it('dragging moves the map with the pointer', () => {
    const v = { x: 10, y: 10, zoom: 8 };
    const under = screenToCell(v, 100, 100);
    const moved = panBy(v, 40, -16);
    const now = screenToCell(moved, 140, 84);
    expect(now.x).toBeCloseTo(under.x, 9);
    expect(now.y).toBeCloseTo(under.y, 9);
  });

  it('the map opens on the land, not the empty sea round it', () => {
    const c = newCampaign({ seed: 5, nation: 'traders', rivals: 5, difficulty: 'normal', startAge: 0 });
    const b = landBounds(c.grid);
    const { w, cells } = c.grid;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    cells.forEach((p, i) => {
      if (p < 0) return;
      x0 = Math.min(x0, i % w);
      y0 = Math.min(y0, Math.floor(i / w));
      x1 = Math.max(x1, (i % w) + 1);
      y1 = Math.max(y1, Math.floor(i / w) + 1);
    });
    expect(b).toEqual({ x0, y0, x1, y1 });
    const v = fitLand(c.grid, 1400, 900);
    const tl = toScreen(v, x0, y0);
    const br = toScreen(v, x1, y1);
    expect(Math.abs(tl.x - (1400 - br.x))).toBeLessThan(1);
    expect(Math.abs(tl.y - (900 - br.y))).toBeLessThan(1);
    expect(Math.min(tl.x / 1400, tl.y / 900)).toBeCloseTo(0.04, 6);
    expect(v.zoom).toBeGreaterThan(fitView(c.grid.w, c.grid.h, 1400, 900).zoom);
  });

  it('every power has its own colour', () => {
    const fills = [0, 1, 2, 3, 4, 5, 6].map((i) => powerColor(i).fill);
    expect(new Set(fills).size).toBe(7);
    for (let i = 0; i < 4; i++) expect(powerColor(i)).toEqual(PLAYER_COLORS[i]);
  });
});
