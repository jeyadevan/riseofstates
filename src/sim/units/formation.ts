/**
 * Formations. A group ordered to move together is given places in a block
 * facing its destination: files across the line of march, ranks behind one
 * another, the fighting line in front and engines and wagons at the back.
 * On the march the block keeps the pace of its slowest unit: every unit
 * follows the shared flow field from the block's centre (the "anchor") and
 * closes on its own place. A unit out of the line (blocked, or caught up in
 * a fight) goes round to its place; one far from it makes its own way to the
 * destination and falls in when the block comes near.
 *
 * Deterministic: no trigonometry; units are taken in ascending id order.
 */
import { FORMATION_GAIN, FORMATION_GAP, FORMATION_LOOSE } from '../config';
import type { UnitKind } from '../types';
import { nearestPassableTile, type FormationAnchor, type FormationSlot, type Unit, type World } from '../world';
import { layerOf } from './kinds';
import { getFlowField, navigate, tileOf, unitRadius, unitSpeed } from './movement';
import { flowNext, lineClear } from './pathfinding';

/** Within this distance of its place (tiles), a unit out of the line makes for its place, not the destination. */
const REJOIN = 12;

/** Which rank a unit takes: lower is nearer the front. */
function rankOf(kind: UnitKind): number {
  switch (kind) {
    case 'heavy':
    case 'warship':
    case 'fighter':
      return 0;
    case 'light':
    case 'cavalry':
    case 'battleship':
    case 'bomber':
      return 1;
    case 'ranged':
    case 'citizen':
    case 'submarine':
      return 2;
    case 'general':
      return 3;
    default:
      return 4;
  }
}

function gridFor(world: World, layer: number): Uint8Array | null {
  return layer === 2 ? world.navigable : layer === 1 ? null : world.passable;
}

/**
 * Give each unit of a group move its place in the formation. Units of
 * different layers (troops, aircraft, ships) form up separately.
 */
export function assignFormation(world: World, units: readonly Unit[], tx: number, ty: number, group: number): void {
  const { width, height } = world.map;
  for (const layer of [0, 1, 2]) {
    const us = units.filter((u) => u.kind !== 'missile' && layerOf(u.kind) === layer);
    if (us.length < 2) continue;
    const n = us.length;
    let cx = 0;
    let cy = 0;
    let rmax = 0;
    let pace = Infinity;
    for (const u of us) {
      cx += u.x;
      cy += u.y;
      rmax = Math.max(rmax, unitRadius(u));
      pace = Math.min(pace, unitSpeed(u));
    }
    cx /= n;
    cy /= n;
    // facing the destination; across the line runs (px, py)
    let fx = tx - cx;
    let fy = ty - cy;
    const fl = Math.sqrt(fx * fx + fy * fy);
    if (fl < 1e-3) {
      fx = 1;
      fy = 0;
    } else {
      fx /= fl;
      fy /= fl;
    }
    const px = -fy;
    const py = fx;
    const gap = 2 * rmax + FORMATION_GAP;
    const cols = Math.min(n, Math.max(2, Math.ceil(Math.sqrt(n * 2.5))));
    const rows = Math.ceil(n / cols);
    const sorted = us.slice().sort((a, b) => rankOf(a.kind) - rankOf(b.kind) || a.id - b.id);
    const across = (u: Unit) => (u.x - cx) * px + (u.y - cy) * py;
    const grid = gridFor(world, layer);
    const key = group * 4 + layer;
    for (let r = 0; r < rows; r++) {
      // within a rank, files keep the order they stand in, so nobody crosses another's path
      const row = sorted.slice(r * cols, (r + 1) * cols).sort((a, b) => across(a) - across(b) || a.id - b.id);
      for (let c = 0; c < row.length; c++) {
        const u = row[c] as Unit;
        const side = (c - (row.length - 1) / 2) * gap;
        const back = (r - (rows - 1) / 2) * gap;
        const ox = px * side - fx * back;
        const oy = py * side - fy * back;
        let sx = Math.min(width - 0.5, Math.max(0.5, tx + ox));
        let sy = Math.min(height - 0.5, Math.max(0.5, ty + oy));
        if (grid && !grid[tileOf(world, sx, sy)]) {
          const alt = nearestPassableTile(world, Math.floor(sx), Math.floor(sy), 4, grid);
          if (alt >= 0) {
            sx = (alt % width) + 0.5;
            sy = Math.floor(alt / width) + 0.5;
          }
        }
        const slot: FormationSlot = { ox, oy, sx, sy, pace, key };
        if (u.order.type === 'move' || u.order.type === 'attackMove') u.order.form = slot;
      }
    }
  }
}

/** The unit's formation place if it is marching (not fighting), else null. */
function marching(u: Unit): FormationSlot | null {
  const o = u.order;
  if (u.garrisonedIn || (o.type !== 'move' && o.type !== 'attackMove') || !o.form) return null;
  if (o.type === 'attackMove' && u.target) return null;
  return o.form;
}

/**
 * Where each marching formation's centre is this tick: the mean of its
 * units' positions less their offsets, taken again over only the units
 * near their places so that stragglers do not drag the block back.
 */
export function updateAnchors(world: World): void {
  const anchors = world.cache.anchors;
  anchors.clear();
  for (let pass = 0; pass < 2; pass++) {
    const sums = new Map<number, FormationAnchor>();
    for (const id of world.ids) {
      const u = world.entities.get(id);
      if (!u || u.type !== 'unit') continue;
      const f = marching(u);
      if (!f) continue;
      const ax = u.x - f.ox;
      const ay = u.y - f.oy;
      if (pass === 1) {
        const prev = anchors.get(f.key);
        if (prev && (prev.x - ax) ** 2 + (prev.y - ay) ** 2 > FORMATION_LOOSE * FORMATION_LOOSE) continue;
      }
      let s = sums.get(f.key);
      if (!s) {
        const o = u.order as { x: number; y: number };
        s = { x: 0, y: 0, n: 0, goal: -1, tx: o.x, ty: o.y };
        sums.set(f.key, s);
      }
      s.x += ax;
      s.y += ay;
      s.n++;
    }
    for (const [key, s] of sums) {
      s.x /= s.n;
      s.y /= s.n;
      anchors.set(key, s);
    }
  }
  const { width } = world.map;
  for (const [key, a] of anchors) {
    const grid = gridFor(world, key % 4);
    if (!grid) continue;
    let goal = tileOf(world, a.tx, a.ty);
    if (!grid[goal]) goal = nearestPassableTile(world, goal % width, Math.floor(goal / width), key % 4 === 2 ? 10 : 6, grid);
    a.goal = goal;
  }
}

/**
 * March in formation: down the flow field from the formation's centre at
 * its pace, closing on the unit's own place. Sets the desired velocity and
 * returns true, or returns false if the unit should make its own way.
 */
export function marchInFormation(world: World, u: Unit, f: FormationSlot): boolean {
  const a = world.cache.anchors.get(f.key);
  if (!a || a.n < 2) return false;
  const { width, height } = world.map;
  const spotX = a.x + f.ox;
  const spotY = a.y + f.oy;
  const ex = spotX - u.x;
  const ey = spotY - u.y;
  const e2 = ex * ex + ey * ey;
  if (e2 > REJOIN * REJOIN) return false;
  const layer = f.key % 4;
  const grid = gridFor(world, layer);
  if (spotX < 0.05 || spotY < 0.05 || spotX > width - 0.05 || spotY > height - 0.05) return false;
  if (grid && !grid[tileOf(world, spotX, spotY)]) return false;
  const loose = e2 > FORMATION_LOOSE * FORMATION_LOOSE || (grid !== null && !lineClear(grid, width, height, u.x, u.y, spotX, spotY, unitRadius(u) * 0.9));
  if (loose) {
    // out of the line, but not far: go round to its place (ahead of the block or behind it)
    navigate(world, u, spotX, spotY, false);
    return true;
  }
  let mx: number;
  let my: number;
  if (!grid) {
    mx = a.tx - a.x;
    my = a.ty - a.y;
  } else {
    if (a.goal < 0) return false;
    const field = getFlowField(world, a.goal, layer === 2);
    let t = tileOf(world, a.x, a.y);
    if (!grid[t] || !((field.dist[t] as number) < Infinity)) return false;
    // aim a few tiles down the field, which smooths the line of march
    let aimX = NaN;
    let aimY = NaN;
    for (let k = 0; k < 4; k++) {
      const nxt = flowNext(field, grid, width, height, t);
      if (nxt < 0) break;
      t = nxt;
      aimX = (t % width) + 0.5;
      aimY = Math.floor(t / width) + 0.5;
    }
    if (Number.isNaN(aimX)) return false;
    mx = aimX - a.x;
    my = aimY - a.y;
  }
  const ml = Math.sqrt(mx * mx + my * my);
  if (ml < 1e-3) return false;
  mx /= ml;
  my /= ml;
  const pace = f.pace;
  let cx = FORMATION_GAIN * ex;
  let cy = FORMATION_GAIN * ey;
  // a unit ahead of its place eases off, but never stops the block
  const along = cx * mx + cy * my;
  if (along < -0.5 * pace) {
    const fix = -0.5 * pace - along;
    cx += mx * fix;
    cy += my * fix;
  }
  let vx = mx * pace + cx;
  let vy = my * pace + cy;
  const v = Math.sqrt(vx * vx + vy * vy);
  const top = unitSpeed(u);
  if (v > top) {
    vx = (vx / v) * top;
    vy = (vy / v) * top;
  }
  u.vx = vx;
  u.vy = vy;
  return true;
}
