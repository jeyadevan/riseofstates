import { describe, expect, it } from 'vitest';
import { Camera } from '../src/render/camera';
import { groundToIso, isoToGround, isoToTile, tileToIso } from '../src/render/iso';
import { TILE_PX } from '../src/sim/config';
import { pickOnScreen, unitsInScreenRect, type Figure, type Project } from '../src/game/selection';
import { placeBuilding, spawnUnit } from '../src/sim/world';
import { emptyWorld } from './helpers';

describe('isometric projection', () => {
  it('maps a tile to a 2:1 diamond and back', () => {
    const a = tileToIso(0, 0);
    const right = tileToIso(1, 0);
    const down = tileToIso(1, 1);
    expect(right.x - a.x).toBe(TILE_PX);
    expect(right.y - a.y).toBe(TILE_PX / 2);
    expect(down.x).toBe(0);
    expect(down.y).toBe(TILE_PX);
    const t = isoToTile(tileToIso(37.25, 81.5).x, tileToIso(37.25, 81.5).y);
    expect(t.x).toBeCloseTo(37.25);
    expect(t.y).toBeCloseTo(81.5);
  });

  it('agrees between ground pixels and tiles', () => {
    const g = groundToIso(12 * TILE_PX, 5 * TILE_PX);
    const t = tileToIso(12, 5);
    expect(g.x).toBeCloseTo(t.x);
    expect(g.y).toBeCloseTo(t.y);
    const back = isoToGround(g.x, g.y);
    expect(back.x).toBeCloseTo(12 * TILE_PX);
    expect(back.y).toBeCloseTo(5 * TILE_PX);
  });

  it('centres the camera on a ground point', () => {
    const c = new Camera(4096, 4096, 0.5, 2);
    c.setViewport(1000, 600);
    c.zoom = 1.5;
    c.centerOn(1800, 2200);
    const w = c.screenToWorld(500, 300);
    expect(w.x).toBeCloseTo(1800);
    expect(w.y).toBeCloseTo(2200);
  });
});

describe('screen-space picking', () => {
  const setup = () => {
    const world = emptyWorld();
    const cam = new Camera(128 * TILE_PX, 128 * TILE_PX, 0.5, 2);
    cam.setViewport(1200, 800);
    cam.centerOn(40 * TILE_PX, 40 * TILE_PX);
    const project: Project = (x, y) => cam.worldToScreen(x * TILE_PX, y * TILE_PX);
    const figure: Figure = () => ({ hw: 6, h: 22 });
    const lift = () => 36;
    return { world, cam, project, figure, lift };
  };

  it('picks a unit by its body, above its feet', () => {
    const { world, project, figure, lift } = setup();
    const u = spawnUnit(world, 0, 'light', 40.5, 40.5);
    const feet = project(u.x, u.y);
    expect(pickOnScreen(world, feet.x, feet.y - 15, project, figure, lift)).toBe(u.id);
    expect(pickOnScreen(world, feet.x + 30, feet.y - 15, project, figure, lift)).toBe(0);
  });

  it('prefers the unit standing in front when two overlap', () => {
    const { world, project, figure, lift } = setup();
    const back = spawnUnit(world, 0, 'light', 40.5, 40.5);
    const front = spawnUnit(world, 0, 'light', 40.8, 40.8);
    const p = project(front.x, front.y);
    expect(pickOnScreen(world, p.x, p.y - 4, project, figure, lift)).toBe(front.id);
    expect(back.id).not.toBe(front.id);
  });

  it('picks a building by its walls as well as its footprint', () => {
    const { world, project, figure, lift } = setup();
    const b = placeBuilding(world, 0, 'barracks', 44, 44, true);
    const top = project(44 + 1, 44 + 1);
    expect(pickOnScreen(world, top.x, top.y, project, figure, lift)).toBe(b.id);
    // above the back corner, where the roof is drawn
    const roof = project(44, 44);
    expect(pickOnScreen(world, roof.x, roof.y - 20, project, figure, lift)).toBe(b.id);
  });

  it('box-selects own units whose figures fall inside the rectangle', () => {
    const { world, project, figure } = setup();
    const a = spawnUnit(world, 0, 'light', 40.5, 40.5);
    const b = spawnUnit(world, 0, 'light', 41.5, 40.5);
    spawnUnit(world, 1, 'light', 40.6, 40.6);
    const far = spawnUnit(world, 0, 'light', 60.5, 60.5);
    const pa = project(a.x, a.y);
    const pb = project(b.x, b.y);
    const ids = unitsInScreenRect(world, 0, pa.x - 10, pa.y - 30, pb.x + 10, pb.y + 5, project, figure);
    expect(ids.sort()).toEqual([a.id, b.id].sort());
    expect(ids).not.toContain(far.id);
  });
});
