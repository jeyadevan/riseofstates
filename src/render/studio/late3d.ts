/**
 * Buildings of the later ages. The Enlightenment brings Georgian brick and
 * stucco with domes and porticoes; the Industrial Age soot-dark brick, slate,
 * corrugated iron and smoking stacks; the Modern Age concrete, flat roofs and
 * ribbon windows; the Information Age glass towers, white panels, solar roofs
 * and green terraces. Same footprints and anchors as the earlier ages; the
 * owner's colour shows on banners, awnings, doors and stripes.
 */
import { hash01 } from '../art/paint';
import * as M from './materials';
import type { Surface } from './materials';
import {
  block, columns, cone, cylinder, dome, door, fence, gable, hip, logPile, profile, quonset, rockMesh, rodX, windowsX, windowsZ,
} from './kit';
import { awning, banner, COPPER, DARK, GOLD, stack, yard, type B, type Builder, type Parts } from './town';

const GLASS = M.flat('#2b3a47', 0.12, 0.55);
const WHITE = M.flat('#efede7', 0.7);
const STEEL = M.flat('#8b9399', 0.4, 0.6);
const DARKSTEEL = M.flat('#4a4f55', 0.45, 0.6);
const ROOFTOP = M.flat('#8d8a83', 0.9);
const STRIPE = M.flat('#e0b62e', 0.6);

/** A horizontal glass band on the face z = zf (facing +z). */
function bandZ(x0: number, x1: number, zf: number, y0: number, y1: number, s: Surface = GLASS): Parts {
  return [block(s, x0, zf - 0.006, x1, zf + 0.008, y0, y1)];
}

/** A horizontal glass band on the face x = xf (facing +x). */
function bandX(z0: number, z1: number, xf: number, y0: number, y1: number, s: Surface = GLASS): Parts {
  return [block(s, xf - 0.006, z0, xf + 0.008, z1, y0, y1)];
}

/** Ribbon windows on both visible faces, one band per floor. */
function ribbons(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, floor = 0.11, glassH = 0.06): Parts {
  const out: Parts = [];
  for (let y = y0 + 0.03; y + glassH <= y1 - 0.02; y += floor) {
    out.push(...bandZ(x0 + 0.03, x1 - 0.03, z1, y, y + glassH), ...bandX(z0 + 0.03, z1 - 0.03, x1, y, y + glassH));
  }
  return out;
}

/** A flat roof: an overhanging slab and a parapet lip. */
function flatRoof(s: Surface, x0: number, z0: number, x1: number, z1: number, y: number): Parts {
  return [block(s, x0 - 0.02, z0 - 0.02, x1 + 0.02, z1 + 0.02, y, y + 0.025), block(ROOFTOP, x0 + 0.01, z0 + 0.01, x1 - 0.01, z1 - 0.01, y + 0.025, y + 0.03)];
}

/** Corner quoins in pale stone (Georgian and Victorian brick). */
function quoins(s: Surface, x0: number, z0: number, x1: number, z1: number, ht: number): Parts {
  const out: Parts = [];
  for (const [x, z] of [
    [x1, z1],
    [x0, z1],
    [x1, z0],
  ] as const)
    for (let y = 0.02; y < ht - 0.03; y += 0.07) out.push(block(s, x - 0.018, z - 0.018, x + 0.018, z + 0.018, y, y + 0.035));
  return out;
}

// ── houses ────────────────────────────────────────────────────────────────

/** `size` (0 small, 1 medium, 2 large) is given for a city's blocks; without it the look follows `i`. */
export function house(b: B, x0: number, z0: number, wx: number, wz: number, ht: number, alongX: boolean, i: number, size?: number): Parts {
  const { st } = b;
  const x1 = x0 + wx;
  const z1 = z0 + wz;
  const out: Parts = [];
  const wall = st.walls[(i * 3 + b.seed) % st.walls.length] ?? st.wall;
  const roof = st.roofs[(i * 5 + b.seed * 3) % st.roofs.length] ?? st.roof;
  if (b.age <= 5) {
    // Georgian and Victorian: taller, two rows of sashes, chimneys at the gable ends
    const h = ht * (b.age === 4 ? 1.2 : 1.3);
    out.push(block(st.stone, x0 - 0.02, z0 - 0.02, x1 + 0.02, z1 + 0.02, 0, 0.04), block(wall, x0, z0, x1, z1, 0.04, h));
    out.push(...quoins(st.stone, x0, z0, x1, z1, h));
    const nz = Math.max(1, Math.round(wx / 0.17));
    const nx = Math.max(1, Math.round(wz / 0.17));
    // a row of sashes for every floor
    for (let y0 = 0.1; y0 + 0.1 <= h - 0.05; y0 += 0.16) {
      out.push(...windowsZ(x0 + 0.04, x1 - 0.04, z1, y0, y0 + 0.1, nz), ...windowsX(z0 + 0.04, z1 - 0.04, x1, y0, y0 + 0.1, nx));
    }
    out.push(door('z', x0 + wx * 0.5, z1, 0.08, Math.min(0.16, h * 0.4), b.age === 5 ? b.teamDark : DARK));
    const rise = ((alongX ? wz : wx) / 2) * st.pitch;
    if (b.age === 4 && i % 2 === 1) out.push(hip(roof, x0, z0, x1, z1, h, rise * 0.9, 0.04));
    else out.push(...gable(roof, wall, x0, z0, x1, z1, h, rise, alongX, 0.04));
    const ends: [number, number][] = alongX ? [[x0 + 0.06, (z0 + z1) / 2], [x1 - 0.06, (z0 + z1) / 2]] : [[(x0 + x1) / 2, z0 + 0.06], [(x0 + x1) / 2, z1 - 0.06]];
    ends.forEach(([cx, cz], k) => {
      const top = h + rise + 0.07;
      if ((i + k) % (b.age === 5 ? 1 : 2) === 0) out.push(...stack(b, b.age === 5 ? st.tower : st.wall, cx, cz, h - 0.05, top, 0.035));
      else out.push(block(st.wall, cx - 0.035, cz - 0.035, cx + 0.035, cz + 0.035, h - 0.05, top));
    });
    return out;
  }
  if (b.age === 6) {
    // a flat-roofed block of two or three floors with ribbon windows
    const h = size === undefined ? ht * (1.45 + (i % 3) * 0.25) : ([0.34, 0.64, 1.02][size] ?? 0.64) + (i % 2) * 0.06;
    out.push(block(wall, x0, z0, x1, z1, 0, h));
    out.push(...ribbons(x0, z0, x1, z1, 0.05, h, 0.11, 0.055));
    out.push(...flatRoof(st.roof, x0, z0, x1, z1, h));
    out.push(block(GLASS, x0 + wx * 0.35 - 0.05, z1 - 0.005, x0 + wx * 0.35 + 0.05, z1 + 0.008, 0, 0.13));
    if (i % 2 === 0) out.push(...awning(b, x0 + wx * 0.35, z1, 0.18, 0.14));
    if (i % 3 === 1) out.push(cylinder(M.steel('#9aa2a8'), x0 + wx * 0.3, z0 + wz * 0.35, 0.06, h + 0.03, h + 0.14, 12), cone(DARKSTEEL, x0 + wx * 0.3, z0 + wz * 0.35, 0.065, h + 0.14, 0.03, 12));
    else out.push(block(STEEL, x0 + wx * 0.25, z0 + wz * 0.2, x0 + wx * 0.25 + 0.1, z0 + wz * 0.2 + 0.08, h + 0.03, h + 0.08));
    return out;
  }
  // Information: some glass towers, some white pavilions with green or solar roofs
  if (size === undefined ? i % 3 === 0 : size === 2) {
    const h = size === undefined ? ht * 2.6 : 1.18 + (i % 2) * 0.1;
    const glass = st.walls.find((w) => w !== st.wall && w !== st.walls[0]) ?? st.wallAlt;
    out.push(block(glass, x0, z0, x1, z1, 0, h));
    for (let y = 0.2; y < h; y += 0.22) out.push(block(WHITE, x0 - 0.008, z0 - 0.008, x1 + 0.008, z1 + 0.008, y, y + 0.018));
    out.push(...flatRoof(WHITE, x0, z0, x1, z1, h), block(M.solar('#1f3554'), x0 + 0.04, z0 + 0.04, x1 - 0.04, z1 - 0.04, h + 0.03, h + 0.045));
    return out;
  }
  const h = size === undefined ? ht * 1.4 : size === 1 ? 0.52 : 0.3;
  out.push(block(WHITE, x0, z0, x1, z1, 0, h));
  out.push(...bandZ(x0 + 0.03, x1 - 0.03, z1, 0.05, h - 0.06, st.wallAlt), ...bandX(z0 + 0.03, z1 - 0.03, x1, 0.05, h - 0.06, st.wallAlt));
  out.push(block(WHITE, x0 - 0.05, z0 - 0.05, x1 + 0.06, z1 + 0.06, h, h + 0.025));
  out.push(block(roof, x0, z0, x1, z1, h + 0.025, h + 0.045));
  if (i % 2 === 1) out.push(...awning(b, x0 + wx * 0.5, z1, 0.16, 0.12));
  return out;
}

/** Guard post at a corner of the city's perimeter (Industrial on). */
export function post(b: B, x: number, z: number, r: number, ht: number): Parts {
  const s = b.age === 5 ? b.st.tower : b.st.stone;
  const h = ht * 0.75;
  const out: Parts = [block(s, x - r * 0.8, z - r * 0.8, x + r * 0.8, z + r * 0.8, 0, h), block(b.age === 5 ? M.slate('#3f464f') : WHITE, x - r, z - r, x + r, z + r, h, h + 0.03)];
  out.push(block(DARK, x - r * 0.6, z + r * 0.8 - 0.005, x + r * 0.6, z + r * 0.8 + 0.006, h - 0.08, h - 0.04));
  if (b.age >= 7) out.push(cylinder(M.glow('#9fe8ff', 2), x, z, 0.02, h + 0.03, h + 0.06, 8));
  return out;
}

/** A low perimeter wall: brick with coping (Industrial), then concrete. */
export function lowWall(b: B, x0: number, z0: number, x1: number, z1: number, ht: number, t = 0.08): Parts {
  const h = ht * 0.55;
  const tt = t * 0.7;
  const a = x0 === x1 ? [x0 - tt / 2, z0, x0 + tt / 2, z1] : [x0, z0 - tt / 2, x1, z0 + tt / 2];
  const [ax0, az0, ax1, az1] = a as [number, number, number, number];
  const s = b.age === 5 ? b.st.tower : b.st.stone;
  return [block(s, ax0, az0, ax1, az1, 0, h), block(b.age === 5 ? b.st.stone : WHITE, ax0 - 0.01, az0 - 0.01, ax1 + 0.01, az1 + 0.01, h, h + 0.02)];
}

// ── the city centre ───────────────────────────────────────────────────────

export function hall(b: B, n: number, large: boolean): Parts {
  const { st } = b;
  const c = n / 2;
  const lift = large ? 0.12 : 0;
  const out: Parts = [];
  switch (b.age) {
    case 4: {
      // a capitol: white stucco under a portico and a dome on a drum
      out.push(block(st.stone, c - 0.56, c - 0.48, c + 0.56, c + 0.5, 0, 0.06));
      const top = 0.42 + lift;
      out.push(block(st.wallAlt, c - 0.5, c - 0.4, c + 0.5, c + 0.4, 0.06, top));
      out.push(...windowsZ(c - 0.46, c - 0.22, c + 0.4, 0.14, 0.24, 2), ...windowsZ(c + 0.22, c + 0.46, c + 0.4, 0.14, 0.24, 2));
      out.push(...windowsZ(c - 0.46, c - 0.22, c + 0.4, 0.28, 0.36, 2), ...windowsZ(c + 0.22, c + 0.46, c + 0.4, 0.28, 0.36, 2));
      out.push(...windowsX(c - 0.36, c + 0.36, c + 0.5, 0.14, 0.24, 4), ...windowsX(c - 0.36, c + 0.36, c + 0.5, 0.28, 0.36, 4));
      out.push(...columns(st.stone, c - 0.2, c + 0.2, c + 0.52, 0.06, top - 0.02, 6, 0.026));
      out.push(block(st.stone, c - 0.24, c + 0.38, c + 0.24, c + 0.56, top - 0.03, top + 0.02));
      out.push(...gable(st.stone, st.stone, c - 0.24, c + 0.38, c + 0.24, c + 0.56, top + 0.02, 0.09, true, 0.015));
      out.push(door('z', c, c + 0.4, 0.1, 0.18, b.teamDark));
      out.push(hip(st.roof, c - 0.5, c - 0.4, c + 0.5, c + 0.4, top, 0.1, 0.03));
      const y = top + 0.08;
      out.push(cylinder(st.wallAlt, c, c, 0.2, top, y + 0.12, 20));
      out.push(...columnsDrum(st.stone, c, c, 0.205, y - 0.02, y + 0.12));
      out.push(dome(M.flat('#e9e5dc', 0.6), c, c, 0.22, y + 0.12, 1.1));
      out.push(cylinder(st.wallAlt, c, c, 0.035, y + 0.36, y + 0.43, 8), cone(GOLD, c, c, 0.04, y + 0.43, 0.07, 8));
      out.push(...banner(b, c + 0.46, c - 0.36, top, 0.42));
      break;
    }
    case 5: {
      // a Victorian town hall with a clock tower
      const top = 0.48 + lift;
      out.push(block(st.stone, c - 0.54, c - 0.46, c + 0.52, c + 0.46, 0, 0.05));
      out.push(block(st.wall, c - 0.5, c - 0.42, c + 0.48, c + 0.42, 0.05, top));
      out.push(block(st.stone, c - 0.505, c - 0.425, c + 0.485, c + 0.425, 0.24, 0.26));
      out.push(...windowsZ(c - 0.46, c + 0.44, c + 0.42, 0.1, 0.21, 6), ...windowsZ(c - 0.46, c + 0.44, c + 0.42, 0.3, 0.42, 6));
      out.push(...windowsX(c - 0.38, c + 0.38, c + 0.48, 0.1, 0.21, 5), ...windowsX(c - 0.38, c + 0.38, c + 0.48, 0.3, 0.42, 5));
      out.push(hip(st.roof, c - 0.5, c - 0.42, c + 0.48, c + 0.42, top, 0.2, 0.04));
      const tx = c;
      const tz = c + 0.12;
      const th = 1.15 + lift;
      out.push(block(st.tower, tx - 0.13, tz - 0.13, tx + 0.13, tz + 0.13, 0, th));
      out.push(block(st.stone, tx - 0.145, tz - 0.145, tx + 0.145, tz + 0.145, th - 0.04, th));
      for (const [fx, fz, ax] of [
        [tx, tz + 0.135, 'z'],
        [tx + 0.135, tz, 'x'],
      ] as const) {
        const face = cylinder(M.flat('#f1ece0', 0.5), 0, 0, 0.075, -0.006, 0.006, 20);
        face.geometry.rotateX(Math.PI / 2);
        if (ax === 'x') face.geometry.rotateY(Math.PI / 2);
        face.geometry.translate(fx, th - 0.16, fz);
        out.push(face);
      }
      out.push(...windowsZ(tx - 0.09, tx + 0.09, tz + 0.13, 0.55, 0.75, 2, false));
      out.push(hip(st.roof, tx - 0.145, tz - 0.145, tx + 0.145, tz + 0.145, th, 0.16, 0.02), cone(M.flat('#3f464f', 0.5, 0.3), tx, tz, 0.03, th + 0.15, 0.22, 8));
      out.push(door('z', c - 0.3, c + 0.42, 0.1, 0.18, b.teamDark));
      out.push(...banner(b, c - 0.42, c - 0.36, top, 0.45));
      out.push(...stack(b, st.tower, c + 0.36, c - 0.3, top - 0.05, top + 0.28, 0.035));
      break;
    }
    case 6: {
      // an office tower over a glass lobby
      out.push(block(GLASS, c - 0.55, c - 0.5, c + 0.55, c + 0.5, 0, 0.15), ...flatRoof(st.stone, c - 0.55, c - 0.5, c + 0.55, c + 0.5, 0.15));
      for (const x of [c - 0.45, c - 0.15, c + 0.15, c + 0.45]) out.push(block(st.stone, x - 0.02, c + 0.48, x + 0.02, c + 0.52, 0, 0.15));
      const x0 = c - 0.36;
      const z0 = c - 0.36;
      const x1 = c + 0.2;
      const z1 = c + 0.2;
      const th = 1.3 + lift;
      out.push(block(st.wall, x0, z0, x1, z1, 0.175, th));
      out.push(...ribbons(x0, z0, x1, z1, 0.2, th, 0.1, 0.055));
      out.push(...flatRoof(st.roof, x0, z0, x1, z1, th));
      out.push(block(STEEL, x0 + 0.08, z0 + 0.08, x0 + 0.26, z0 + 0.22, th + 0.03, th + 0.11));
      out.push(cylinder(DARKSTEEL, x1 - 0.08, z1 - 0.08, 0.008, th + 0.03, th + 0.4, 5));
      out.push(...awning(b, c + 0.38, c + 0.5, 0.26, 0.11));
      out.push(...banner(b, x0 + 0.06, z1 - 0.06, th + 0.03, 0.32));
      break;
    }
    default: {
      // a glass tower ringed with white bands, a green-roofed pavilion at its foot
      const tx = c - 0.08;
      const tz = c - 0.08;
      const th = 1.75 + lift;
      out.push(block(WHITE, c - 0.58, c - 0.12, c + 0.58, c + 0.52, 0, 0.18), block(M.leaves('#5f8a3c'), c - 0.55, c - 0.09, c + 0.55, c + 0.49, 0.18, 0.205));
      out.push(...bandZ(c - 0.55, c + 0.55, c + 0.52, 0.03, 0.15, st.wallAlt), ...bandX(c - 0.1, c + 0.5, c + 0.58, 0.03, 0.15, st.wallAlt));
      out.push(cylinder(st.tower, tx, tz, 0.3, 0, th, 8, 0.24));
      for (let y = 0.3; y < th - 0.1; y += 0.28) out.push(cylinder(WHITE, tx, tz, 0.3 - (y / th) * 0.06 + 0.008, y, y + 0.02, 8));
      out.push(cylinder(WHITE, tx, tz, 0.25, th, th + 0.04, 8), cylinder(M.glow('#7fe3ff', 1.6), tx, tz, 0.252, th - 0.05, th - 0.02, 8));
      out.push(cylinder(DARKSTEEL, tx, tz, 0.01, th + 0.04, th + 0.45, 5));
      out.push(...banner(b, c + 0.5, c - 0.02, 0.205, 0.38));
      break;
    }
  }
  return out;
}

/** Pilasters around a dome's drum. */
function columnsDrum(s: Surface, x: number, z: number, r: number, y0: number, y1: number): Parts {
  const out: Parts = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    out.push(cylinder(s, x + Math.cos(a) * r, z + Math.sin(a) * r, 0.014, y0, y1, 6));
  }
  return out;
}

// ── economy ───────────────────────────────────────────────────────────────

export const woodcutter: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  // the mill hall with its boiler stack
  const wall = b.age >= 6 ? M.corrugated('#8b9096') : st.wall;
  out.push(block(wall, 0.16, 0.16, 1.1, 0.78, 0, 0.42), ...gable(st.roofAlt, wall, 0.16, 0.16, 1.1, 0.78, 0.42, 0.18, true, 0.04));
  out.push(...windowsZ(0.2, 1.06, 0.78, 0.22, 0.34, 4), door('z', 0.9, 0.78, 0.16, 0.22, b.teamDark));
  out.push(...stack(b, b.age >= 6 ? STEEL : st.tower, 0.3, 0.3, 0.3, 1.05, 0.05, true));
  // sawn timber stacked in the yard, logs waiting
  const plank = M.wood('#c79b62');
  for (let r = 0; r < 4; r++) out.push(block(plank, 1.25, 0.25 + r * 0.004, 1.82, 0.62, r * 0.05, r * 0.05 + 0.04));
  out.push(...logPile(M.bark('#80613f'), 0.6, 1.4, 7, 0.62), ...logPile(M.bark('#80613f'), 1.45, 1.4, 5, 0.5));
  out.push(...banner(b, 1.85, 0.95, 0, 0.6, 0.2));
  return out;
};

export const mine: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  const rk = M.rock('#8d8273');
  out.push(rockMesh(rk, 0.5, 0.5, 0.45, b.seed + 1, 0.85, 3), rockMesh(rk, 1.25, 0.4, 0.34, b.seed + 2, 0.8, 3));
  // a steel headframe over the shaft, its winding wheel on top
  const hx = 1.35;
  const hz = 1.25;
  const s = b.age >= 7 ? WHITE : STEEL;
  for (const [dx, dz] of [
    [-0.16, -0.16],
    [0.16, -0.16],
    [-0.16, 0.16],
    [0.16, 0.16],
  ] as const) {
    const leg = cylinder(s, 0, 0, 0.016, 0, 0.95, 5);
    leg.geometry.rotateX(-dz * 0.4);
    leg.geometry.rotateZ(dx * 0.4);
    leg.geometry.translate(hx + dx, 0, hz + dz);
    out.push(leg);
  }
  for (const y of [0.3, 0.6]) out.push(block(s, hx - 0.13 + y * 0.05, hz - 0.13 + y * 0.05, hx + 0.13 - y * 0.05, hz + 0.13 - y * 0.05, y, y + 0.02));
  out.push(block(s, hx - 0.1, hz - 0.1, hx + 0.1, hz + 0.1, 0.92, 0.96));
  const wheel = cylinder(DARKSTEEL, 0, 0, 0.12, -0.01, 0.01, 18);
  wheel.geometry.rotateX(Math.PI / 2);
  wheel.geometry.translate(hx, 1.05, hz);
  out.push(wheel);
  // engine house
  out.push(block(st.wall, 0.2, 1.2, 0.85, 1.8, 0, 0.36), ...gable(st.roofAlt, st.wall, 0.2, 1.2, 0.85, 1.8, 0.36, 0.16, false, 0.03));
  out.push(...windowsZ(0.25, 0.8, 1.8, 0.16, 0.27, 3));
  out.push(...stack(b, b.age >= 6 ? STEEL : st.tower, 0.32, 1.32, 0.3, 0.95, 0.045, true));
  for (let i = 0; i < 5; i++) out.push(rockMesh(M.rock('#9a958c'), 1.6 + hash01(i, 1) * 0.2, 0.6 + hash01(i, 2) * 0.3, 0.05 + hash01(i, 3) * 0.03, i + 9));
  out.push(...banner(b, 1.85, 1.85, 0, 0.55, 0.2));
  return out;
};

export const library: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  const x0 = 0.25;
  const z0 = 0.3;
  const x1 = 1.65;
  const z1 = 1.35;
  if (b.age <= 5) {
    // a classical library: portico, hip roof, a small dome
    const ht = 0.5;
    const wall = b.age === 4 ? st.wallAlt : st.stone;
    out.push(block(st.stone, x0 - 0.04, z0 - 0.04, x1 + 0.04, z1 + 0.04, 0, 0.06), block(wall, x0, z0, x1, z1, 0.06, ht));
    out.push(...windowsZ(x0 + 0.08, x0 + 0.4, z1, 0.18, 0.38, 2), ...windowsZ(x1 - 0.4, x1 - 0.08, z1, 0.18, 0.38, 2), ...windowsX(z0 + 0.08, z1 - 0.08, x1, 0.18, 0.38, 4));
    out.push(...columns(st.stone, x0 + 0.48, x1 - 0.48, z1 + 0.17, 0.06, ht, 4, 0.03));
    out.push(block(st.stone, x0 + 0.42, z1, x1 - 0.42, z1 + 0.22, ht, ht + 0.05), block(st.stone, x0 + 0.42, z1, x1 - 0.42, z1 + 0.22, 0, 0.06));
    out.push(...gable(st.stone, st.stone, x0 + 0.42, z1 - 0.02, x1 - 0.42, z1 + 0.22, ht + 0.05, 0.09, true, 0.015));
    out.push(door('z', (x0 + x1) / 2, z1, 0.12, 0.22, b.teamDark));
    const rise = (z1 - z0) * 0.5 * 0.45;
    out.push(hip(st.roof, x0, z0, x1, z1, ht, rise, 0.05));
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    out.push(cylinder(st.wallAlt, cx, cz, 0.13, ht + rise - 0.08, ht + rise + 0.08, 14), dome(b.age === 5 ? COPPER : M.flat('#e9e5dc', 0.6), cx, cz, 0.14, ht + rise + 0.08, 1.05));
    out.push(...banner(b, x1 + 0.12, z0 + 0.05, 0, 0.75));
  } else if (b.age === 6) {
    // a modernist box: concrete frame, full-height glass
    const ht = 0.46;
    out.push(block(GLASS, x0 + 0.04, z0 + 0.04, x1 - 0.04, z1 - 0.04, 0, ht));
    for (let x = x0 + 0.04; x <= x1 - 0.03; x += 0.2) out.push(block(st.stone, x - 0.015, z1 - 0.05, x + 0.015, z1 - 0.02, 0, ht));
    for (let z = z0 + 0.04; z <= z1 - 0.03; z += 0.2) out.push(block(st.stone, x1 - 0.05, z - 0.015, x1 - 0.02, z + 0.015, 0, ht));
    out.push(...flatRoof(st.stone, x0, z0, x1, z1, ht), block(st.wall, x0 + 0.1, z0 + 0.1, x0 + 0.6, z0 + 0.5, ht + 0.03, ht + 0.2));
    out.push(...awning(b, (x0 + x1) / 2, z1 - 0.02, 0.3, 0.13));
    out.push(...banner(b, x1 + 0.1, z0 + 0.05, 0, 0.7));
  } else {
    // a glass reading hall under a floating white roof and a garden on top
    const ht = 0.42;
    out.push(block(st.wallAlt, x0 + 0.05, z0 + 0.05, x1 - 0.05, z1 - 0.05, 0, ht));
    for (const [x, z] of [
      [x0 + 0.08, z0 + 0.08],
      [x1 - 0.08, z0 + 0.08],
      [x0 + 0.08, z1 - 0.08],
      [x1 - 0.08, z1 - 0.08],
    ] as const)
      out.push(cylinder(WHITE, x, z, 0.03, 0, ht, 10));
    out.push(block(WHITE, x0 - 0.08, z0 - 0.08, x1 + 0.12, z1 + 0.12, ht, ht + 0.05), block(M.leaves('#5f8a3c'), x0, z0, x1, z1, ht + 0.05, ht + 0.075));
    out.push(...banner(b, x1 + 0.1, z0 + 0.05, 0, 0.7));
  }
  out.push(block(M.leaves('#4f7a35'), 0.25, 1.62, 1.2, 1.75, 0, 0.08), block(M.leaves('#4f7a35'), 1.4, 1.5, 1.75, 1.75, 0, 0.08));
  return out;
};

export const university: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  out.push(block(M.paving('#b9ac92'), 0.9, 0.9, 1.8, 1.8, 0, 0.02));
  const modern = b.age >= 6;
  const wing = (x0: number, z0: number, x1: number, z1: number, alongX: boolean): void => {
    const h = 0.56;
    if (modern) {
      out.push(block(st.wall, x0, z0, x1, z1, 0, h), ...ribbons(x0, z0, x1, z1, 0.04, h, 0.13, 0.07), ...flatRoof(st.roof, x0, z0, x1, z1, h));
      return;
    }
    out.push(block(st.stone, x0 - 0.03, z0 - 0.03, x1 + 0.03, z1 + 0.03, 0, 0.05), block(st.wall, x0, z0, x1, z1, 0.05, h));
    out.push(...windowsZ(x0 + 0.06, x1 - 0.06, z1, 0.16, 0.28, Math.round((x1 - x0) / 0.2)), ...windowsZ(x0 + 0.06, x1 - 0.06, z1, 0.36, 0.48, Math.round((x1 - x0) / 0.2)));
    out.push(...windowsX(z0 + 0.06, z1 - 0.06, x1, 0.16, 0.28, Math.round((z1 - z0) / 0.2)), ...windowsX(z0 + 0.06, z1 - 0.06, x1, 0.36, 0.48, Math.round((z1 - z0) / 0.2)));
    out.push(...gable(st.roof, st.wall, x0, z0, x1, z1, h, ((alongX ? z1 - z0 : x1 - x0) / 2) * st.pitch, alongX, 0.05));
  };
  wing(0.2, 0.2, 1.8, 0.8, true);
  wing(0.2, 0.8, 0.8, 1.8, false);
  out.push(door('z', 1.3, 0.8, 0.12, 0.22, b.teamDark), door('x', 0.8, 1.3, 0.12, 0.22, b.teamDark));
  // the observatory: a white dome on a round drum
  const tx = 1.35;
  const tz = 1.35;
  const drum = b.age >= 7 ? st.wallAlt : modern ? st.wall : st.tower;
  out.push(cylinder(drum, tx, tz, 0.24, 0, 0.62, 20), cylinder(WHITE, tx, tz, 0.255, 0.6, 0.64, 20));
  out.push(dome(M.flat('#eeece6', 0.45, 0.2), tx, tz, 0.24, 0.64, 1));
  out.push(block(DARK, tx - 0.04, tz - 0.1, tx + 0.04, tz + 0.235, 0.7, 0.86));
  out.push(...banner(b, 0.24, 0.24, modern ? 0.59 : 0.56, 0.35, 0.18));
  return out;
};

// ── military ──────────────────────────────────────────────────────────────

export const barracks: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  out.push(block(M.asphalt('#7a776f'), 0.2, 1.05, 1.8, 1.8, 0, 0.016));
  if (b.age === 5) {
    // a long two-storey brick block over a parade ground
    out.push(block(st.wall, 0.18, 0.18, 1.8, 0.75, 0, 0.5), ...quoins(st.stone, 0.18, 0.18, 1.8, 0.75, 0.5));
    out.push(...windowsZ(0.22, 1.76, 0.75, 0.12, 0.22, 8), ...windowsZ(0.22, 1.76, 0.75, 0.3, 0.4, 8), ...windowsX(0.22, 0.71, 1.8, 0.12, 0.22, 3), ...windowsX(0.22, 0.71, 1.8, 0.3, 0.4, 3));
    out.push(...gable(st.roof, st.wall, 0.18, 0.18, 1.8, 0.75, 0.5, 0.18, true, 0.04), door('z', 1.0, 0.75, 0.12, 0.2, b.teamDark));
  } else {
    // Quonset huts behind sandbags
    const skin = b.age >= 7 ? M.corrugated('#c9cdd0') : M.corrugated('#6f7651');
    for (const z of [0.38, 0.78]) {
      out.push(quonset(skin, 0.2, 1.75, z, 0.2), block(b.team, 1.749, z - 0.08, 1.76, z + 0.08, 0, 0.14));
    }
    for (let i = 0; i < 6; i++) out.push(cylinder(M.cloth('#a89a72'), 0.3 + i * 0.12, 1.92, 0.06, 0, 0.06, 8));
  }
  for (let i = 0; i < 3; i++) out.push(block(M.flat('#e7e3d8', 0.8), 0.5 + i * 0.4, 1.4, 0.56 + i * 0.4, 1.46, 0.016, 0.02));
  out.push(...banner(b, 1.82, 1.82, 0, 0.85));
  return out;
};

/** The roof of a factory: north-light teeth with glass on their steep faces. */
function sawtooth(s: Surface, x0: number, z0: number, x1: number, z1: number, y: number, teeth: number, h: number): Parts {
  const out: Parts = [];
  const w = (x1 - x0) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = x0 + i * w;
    out.push(profile(s, [[a, y], [a + w, y], [a + w, y + h]], z0, z1));
    out.push(block(GLASS, a + w - 0.004, z0 + 0.02, a + w + 0.006, z1 - 0.02, y + 0.01, y + h - 0.01));
  }
  return out;
}

/** Tank factory (from the Industrial Age the stable builds armour). */
export const stable: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  out.push(block(M.asphalt('#6f6c66'), 0.15, 1.3, 1.85, 1.85, 0, 0.016));
  const wall = b.age === 5 ? st.wall : b.age === 6 ? M.corrugated('#8b9096') : WHITE;
  out.push(block(wall, 0.15, 0.18, 1.85, 1.28, 0, 0.42));
  out.push(...sawtooth(b.age === 5 ? M.slate('#3f464f') : M.corrugated('#7d848a'), 0.15, 0.18, 1.85, 1.28, 0.42, 4, 0.18));
  out.push(block(M.corrugated('#5a5f64'), 0.5, 1.275, 1.1, 1.29, 0, 0.32), block(b.team, 0.45, 1.28, 1.15, 1.3, 0.33, 0.38));
  out.push(...windowsX(0.25, 1.2, 1.85, 0.18, 0.32, 4));
  out.push(...stack(b, b.age === 5 ? st.tower : STEEL, 1.65, 0.35, 0.4, 1.15, 0.055, true));
  out.push(...banner(b, 0.12, 1.85, 0, 0.75));
  return out;
};

/** Foundry (Enlightenment), then artillery factory: furnaces, stacks, a gantry over the yard. */
export const siegeWorks: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  out.push(block(st.wall, 0.18, 0.18, 1.2, 0.9, 0, 0.44));
  out.push(...windowsZ(0.22, 1.16, 0.9, 0.18, 0.32, 4), ...windowsX(0.22, 0.86, 1.2, 0.18, 0.32, 3));
  out.push(...gable(st.roofAlt, st.wall, 0.18, 0.18, 1.2, 0.9, 0.44, 0.2, true, 0.04), door('z', 0.5, 0.9, 0.16, 0.24, b.teamDark));
  if (b.age === 4) {
    // a conical brick furnace beside the casting hall
    out.push(cone(M.brick('#8f4e38'), 1.5, 0.45, 0.28, 0, 0.75, 16));
    b.smoke.push([1.5, 0.45, 0.78]);
  } else {
    out.push(...stack(b, b.age === 5 ? st.tower : STEEL, 1.45, 0.35, 0, 1.2, 0.06, true), ...stack(b, b.age === 5 ? st.tower : STEEL, 1.7, 0.6, 0, 1.0, 0.05, true));
  }
  // a gantry crane over the yard
  for (const x of [0.3, 1.7]) out.push(block(STEEL, x - 0.025, 1.45, x + 0.025, 1.5, 0, 0.55));
  out.push(block(b.age >= 6 ? M.flat('#d3a72c', 0.5, 0.3) : STEEL, 0.28, 1.43, 1.72, 1.52, 0.55, 0.6));
  // barrels waiting for their carriages
  for (let i = 0; i < 3; i++) out.push(rodX(DARKSTEEL, 0.55 + i * 0.05, 1.25 + i * 0.05, 0.05, 1.2 + i * 0.12, 0.04, 0.03));
  out.push(...fence(M.wood('#7a5a3a'), 0.14, 1.88, 1.86, 1.88, 0.12));
  out.push(...banner(b, 1.85, 1.0, 0, 0.75));
  return out;
};

export const fort: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  const e = 0.16;
  const ht = 0.4;
  out.push(...lowWall(b, e, e, n - e, e, ht, 0.12), ...lowWall(b, e, e, e, n - e, ht, 0.12), ...lowWall(b, n - e, e, n - e, n - e, ht, 0.12));
  out.push(...lowWall(b, e, n - e, n * 0.42, n - e, ht, 0.12), ...lowWall(b, n * 0.58, n - e, n - e, n - e, ht, 0.12));
  // pillboxes at the corners
  for (const [x, z] of [
    [e, e],
    [n - e, e],
    [e, n - e],
    [n - e, n - e],
  ] as const) {
    out.push(cylinder(st.stone, x, z, 0.17, 0, 0.2, 16), cylinder(DARK, x, z, 0.172, 0.12, 0.155, 16), dome(st.stone, x, z, 0.17, 0.2, 0.35));
  }
  // the blockhouse, an anti-aircraft gun on its roof
  const c = n / 2;
  out.push(block(st.stone, c - 0.3, c - 0.3, c + 0.25, c + 0.25, 0, 0.42), ...flatRoof(st.stone, c - 0.3, c - 0.3, c + 0.25, c + 0.25, 0.42));
  out.push(block(DARK, c - 0.25, c + 0.249, c + 0.2, c + 0.256, 0.28, 0.32), block(DARK, c + 0.249, c - 0.25, c + 0.256, c + 0.2, 0.28, 0.32));
  out.push(cylinder(DARKSTEEL, c - 0.03, c - 0.03, 0.08, 0.45, 0.52, 12));
  for (const z of [-0.035, 0.005]) {
    const barrel = cylinder(DARKSTEEL, 0, 0, 0.012, 0, 0.32, 6);
    barrel.geometry.rotateZ(-0.55);
    barrel.geometry.translate(c - 0.03, 0.5, c + z);
    out.push(barrel);
  }
  for (let i = 0; i < 8; i++) out.push(cylinder(M.cloth('#a89a72'), n * 0.4 + i * 0.05, n - e + 0.14, 0.045, 0, 0.05, 8));
  out.push(...banner(b, c - 0.25, c - 0.25, 0.45, 0.45));
  return out;
};

// ── new trades ────────────────────────────────────────────────────────────

/** Oil well: a pumpjack nodding over the seep, a storage tank and its pipes. */
export const oilWell: Builder = (b, n) => {
  const out: Parts = [block(M.dirt('#4a4238'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.012)];
  const paint = b.age >= 7 ? M.flat('#e9e7e1', 0.5, 0.2) : M.flat('#5c636a', 0.55, 0.4);
  // base and samson post
  out.push(block(M.concrete('#a9a49a'), 0.25, 0.75, 1.25, 1.05, 0, 0.06));
  for (const sz of [1, -1]) {
    const leg = block(paint, -0.015, -0.015, 0.015, 0.015, 0, 0.5);
    leg.geometry.rotateX(sz * 0.18);
    leg.geometry.translate(0.75, 0.06, 0.9 + sz * 0.05);
    out.push(leg);
  }
  // walking beam with the horse head at the front, crank and counterweight behind
  const beam = block(paint, -0.45, -0.025, 0.4, 0.025, -0.025, 0.025);
  beam.geometry.rotateZ(0.12);
  beam.geometry.translate(0.75, 0.57, 0.9);
  out.push(beam);
  out.push(profile(b.team, [[1.12, 0.48], [1.22, 0.5], [1.24, 0.66], [1.14, 0.7]], 0.87, 0.93));
  out.push(cylinder(DARKSTEEL, 1.2, 0.9, 0.006, 0.06, 0.5, 4));
  const weight = cylinder(DARKSTEEL, 0, 0, 0.1, -0.03, 0.03, 16);
  weight.geometry.rotateX(Math.PI / 2);
  weight.geometry.translate(0.38, 0.22, 0.9);
  out.push(weight, block(paint, 0.25, 0.78, 0.45, 1.02, 0.06, 0.18));
  // storage tank with a team band and a ladder
  out.push(cylinder(M.steel(b.age >= 6 ? '#dcdcd6' : '#9aa0a5'), 1.42, 1.38, 0.3, 0, 0.42, 22), cylinder(b.team, 1.42, 1.38, 0.303, 0.3, 0.35, 22));
  out.push(dome(M.steel('#a9aeb3'), 1.42, 1.38, 0.3, 0.42, 0.2), block(DARKSTEEL, 1.71, 1.36, 1.725, 1.4, 0, 0.44));
  out.push(rodX(DARKSTEEL, 0.4, 1.12, 0.04, 1.32, 0.018), rodX(DARKSTEEL, 0.4, 0.42, 0.04, 1.06, 0.018));
  out.push(block(DARKSTEEL, 0.39, 1.06, 0.43, 1.34, 0.022, 0.058));
  if (b.age >= 7) out.push(block(M.solar('#1f3554'), 0.2, 1.3, 0.9, 1.75, 0.08, 0.1));
  out.push(...banner(b, 1.85, 0.2, 0, 0.6, 0.2));
  return out;
};

/** Airfield: a runway with its centreline, a hangar, a control tower and a windsock. */
export const airfield: Builder = (b, n) => {
  const { st } = b;
  const out: Parts = [block(M.dirt('#8c8c5c'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.01)];
  const late = b.age >= 6;
  out.push(block(M.asphalt('#5e5c58'), 0.1, 1.95, n - 0.1, 2.6, 0, 0.02));
  for (let x = 0.3; x < n - 0.3; x += 0.32) out.push(block(WHITE, x, 2.265, x + 0.16, 2.285, 0.02, 0.024));
  for (const x of [0.16, n - 0.26]) for (let k = 0; k < 4; k++) out.push(block(WHITE, x, 2.02 + k * 0.15, x + 0.1, 2.06 + k * 0.15, 0.02, 0.024));
  out.push(block(M.asphalt('#66645f'), 0.25, 1.4, 1.75, 1.96, 0, 0.016));
  // hangar
  const skin = b.age >= 7 ? M.corrugated('#d5d8da') : late ? M.corrugated('#8d949a') : M.corrugated('#7c7f74');
  out.push(quonset(skin, 0.2, 1.55, 0.78, 0.48));
  out.push(block(b.team, 1.548, 0.42, 1.56, 1.14, 0, 0.34), block(DARK, 1.551, 0.46, 1.556, 1.1, 0, 0.3));
  // control tower
  const tx = 2.35;
  const tz = 0.7;
  out.push(cylinder(late ? st.stone : M.brick('#8c4a37'), tx, tz, 0.13, 0, 0.72, 14));
  out.push(cylinder(GLASS, tx, tz, 0.19, 0.72, 0.86, 10), cylinder(WHITE, tx, tz, 0.215, 0.86, 0.9, 10));
  out.push(cylinder(DARKSTEEL, tx, tz, 0.008, 0.9, 1.15, 5));
  if (b.age >= 7) out.push(dome(WHITE, tx + 0.08, tz - 0.08, 0.06, 0.9, 1));
  // windsock in team colour
  out.push(cylinder(DARKSTEEL, 2.6, 1.6, 0.008, 0, 0.42, 5));
  const sock = cone(b.team, 0, 0, 0.04, 0, 0.18, 10);
  sock.geometry.rotateZ(Math.PI / 2 + 0.25);
  sock.geometry.translate(2.69, 0.4, 1.6);
  out.push(sock);
  out.push(...banner(b, 0.16, 1.55, 0, 0.7));
  return out;
};

/** Missile silo: a hardened pad, the silo door rolled back, a radar mast and a blockhouse. */
export const missileSilo: Builder = (b, n) => {
  const out: Parts = [block(M.concrete('#a9a59c'), 0.08, 0.08, n - 0.08, n - 0.08, 0, 0.03)];
  const cx = 1.1;
  const cz = 1.1;
  out.push(cylinder(STRIPE, cx, cz, 0.38, 0.03, 0.035, 24), cylinder(M.concrete('#c4bfb4'), cx, cz, 0.33, 0.03, 0.09, 24));
  out.push(cylinder(M.flat('#141414', 0.9), cx, cz, 0.24, 0.088, 0.093, 20));
  // the rolled-back lid, hinged on its rails
  out.push(block(M.concrete('#b8b3a8'), cx - 0.62, cz - 0.28, cx - 0.12, cz + 0.28, 0.09, 0.15));
  for (const z of [-0.3, 0.3]) out.push(block(DARKSTEEL, cx - 0.7, cz + z - 0.015, cx + 0.35, cz + z + 0.015, 0.03, 0.06));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    out.push(block(i % 2 ? STRIPE : DARK, cx + Math.cos(a) * 0.35 - 0.03, cz + Math.sin(a) * 0.35 - 0.03, cx + Math.cos(a) * 0.35 + 0.03, cz + Math.sin(a) * 0.35 + 0.03, 0.035, 0.05));
  }
  // blockhouse with a blast door
  out.push(block(M.concrete('#bdb8ad'), 0.15, 1.55, 0.75, 1.9, 0, 0.3), block(DARKSTEEL, 0.35, 1.9, 0.55, 1.91, 0.03, 0.22), block(b.team, 0.15, 1.55, 0.75, 1.9, 0.3, 0.33));
  // radar mast and dish
  out.push(cylinder(STEEL, 1.75, 0.3, 0.02, 0, 0.7, 6));
  const dish = dome(M.flat('#e6e4de', 0.4, 0.2), 0, 0, 0.16, 0, 0.35);
  dish.geometry.rotateZ(1.1);
  dish.geometry.translate(1.75, 0.74, 0.3);
  out.push(dish);
  out.push(...fence(DARKSTEEL, 0.08, n - 0.06, n - 0.08, n - 0.06, 0.14), ...fence(DARKSTEEL, n - 0.06, 0.08, n - 0.06, n - 0.08, 0.14));
  out.push(...banner(b, 1.88, 1.88, 0, 0.6, 0.2));
  return out;
};

/**
 * SAM site: a concrete pad ringed with sandbags (open at one side), a
 * turntable launcher with two missiles on their rails, raised, ammunition
 * crates and a small radar dish on a post.
 */
export const samSite: Builder = (b, n) => {
  const out: Parts = [block(M.dirt('#8f8a63'), 0.05, 0.05, n - 0.05, n - 0.05, 0, 0.01)];
  out.push(block(M.concrete('#aaa79e'), 0.35, 0.35, n - 0.35, n - 0.35, 0, 0.05));
  // sandbags along the edges, two rows high, with a gap on the near side
  const bag = M.cloth('#a3926a');
  for (let i = 0; i < 11; i++) {
    const t = 0.18 + i * 0.152;
    for (const row of [0, 1]) {
      const y0 = row * 0.055;
      const off = row ? 0.07 : 0;
      out.push(cylinder(bag, t + off, 0.16, 0.065, y0, y0 + 0.06, 8), cylinder(bag, 0.16, t + off, 0.065, y0, y0 + 0.06, 8));
      if (i < 4 || i > 6) out.push(cylinder(bag, t + off, n - 0.16, 0.065, y0, y0 + 0.06, 8));
      out.push(cylinder(bag, n - 0.16, t + off, 0.065, y0, y0 + 0.06, 8));
    }
  }
  // the turntable and its pedestal, team-coloured
  const cx = 1;
  const cz = 1;
  out.push(cylinder(DARKSTEEL, cx, cz, 0.3, 0.05, 0.1, 20), cylinder(M.flat('#5d6347', 0.7), cx, cz, 0.12, 0.1, 0.32, 12), block(b.team, cx - 0.16, cz - 0.16, cx + 0.16, cz + 0.16, 0.18, 0.24));
  // two rails raised at about 35°, a missile on each
  const elev = 0.62;
  for (const z of [cz - 0.13, cz + 0.13]) {
    const rail = block(DARKSTEEL, -0.45, -0.02, 0.45, 0.02, -0.02, 0.02);
    rail.geometry.rotateZ(elev);
    rail.geometry.translate(cx, 0.4, z);
    out.push(rail);
    const body = cylinder(WHITE, 0, 0, 0.045, -0.42, 0.34, 12);
    body.geometry.rotateZ(-Math.PI / 2 + elev);
    body.geometry.translate(cx, 0.45, z);
    out.push(body);
    const nose = cone(WHITE, 0, 0, 0.045, 0, 0.12, 12);
    nose.geometry.rotateZ(-Math.PI / 2 + elev);
    nose.geometry.translate(cx + Math.cos(elev) * 0.34, 0.45 + Math.sin(elev) * 0.34, z);
    out.push(nose);
    const band = cylinder(b.team, 0, 0, 0.047, 0.1, 0.16, 12);
    band.geometry.rotateZ(-Math.PI / 2 + elev);
    band.geometry.translate(cx, 0.45, z);
    out.push(band);
    for (const fz of [-0.07, 0.07]) {
      const fin = block(DARKSTEEL, -0.42, fz - 0.005, -0.32, fz + 0.005, -0.02, 0.07);
      fin.geometry.rotateZ(elev);
      fin.geometry.translate(cx, 0.45, z);
      out.push(fin);
    }
  }
  // ammunition crates, olive with stencilled lids
  const crate = M.flat('#4f5636', 0.8);
  out.push(block(crate, 0.4, 1.45, 0.66, 1.62, 0, 0.12), block(crate, 0.42, 1.47, 0.64, 1.6, 0.12, 0.22), block(crate, 0.7, 1.45, 0.9, 1.6, 0, 0.12));
  out.push(block(STRIPE, 0.4, 1.45, 0.66, 1.62, 0.119, 0.123));
  // the radar: a dish on a post
  out.push(cylinder(STEEL, 1.55, 0.45, 0.018, 0.05, 0.55, 6));
  const dish = dome(M.flat('#e6e4de', 0.4, 0.2), 0, 0, 0.13, 0, 0.35);
  dish.geometry.rotateZ(1.1);
  dish.geometry.translate(1.55, 0.6, 0.45);
  out.push(dish);
  out.push(...banner(b, 1.8, 1.8, 0, 0.55, 0.18));
  return out;
};

