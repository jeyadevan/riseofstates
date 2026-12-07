/**
 * Modelling kit for the studio: boxes, roofs, towers, openings and props built
 * straight into world coordinates (x = u, z = v, y = up; one unit = one tile),
 * with UVs laid out in world units so every texture keeps the same scale.
 */
import * as THREE from 'three';
import { hash01 } from '../art/paint';
import { flat, type Surface } from './materials';
import { fbm } from './noise';

/** Iso pixels of height per world unit (a 1-unit rise covers this many screen px at zoom 1). */
export const PX_PER_UNIT = 32 * Math.SQRT2 * Math.cos(Math.PI / 6);
/** Convert a height in iso pixels (the 2D art's unit) to world units. */
export const hpx = (px: number): number => px / PX_PER_UNIT;

/** Planar world-space UVs picked per vertex from the dominant normal axis. */
export function worldUV(g: THREE.BufferGeometry, rep: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const nor = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = x;
      v = z;
    } else if (nx >= nz) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = u / rep;
    uv[i * 2 + 1] = v / rep;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export function mesh(g: THREE.BufferGeometry, s: Surface, uvMode: 'world' | 'keep' = 'world'): THREE.Mesh {
  if (uvMode === 'world') worldUV(g, s.rep);
  return new THREE.Mesh(g, s.mat);
}

/** An axis-aligned block from (x0, y0, z0) to (x1, y1, z1). */
export function block(s: Surface, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): THREE.Mesh {
  const g = new THREE.BoxGeometry(Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return mesh(g, s);
}

/** Build a geometry from triangles given as flat xyz arrays with explicit UVs. */
function triangles(pos: number[], uv: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

type V = [number, number, number];

/** Push a quad a-b-c-d (counter-clockwise seen from outside) with UVs mapped along `across` and `up`. */
function quad(pos: number[], uv: number[], a: V, b: V, c: V, d: V, rep: number, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number]): void {
  pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  uv.push(ua[0] / rep, ua[1] / rep, ub[0] / rep, ub[1] / rep, uc[0] / rep, uc[1] / rep, ua[0] / rep, ua[1] / rep, uc[0] / rep, uc[1] / rep, ud[0] / rep, ud[1] / rep);
}

function tri(pos: number[], uv: number[], a: V, b: V, c: V, rep: number, ua: [number, number], ub: [number, number], uc: [number, number]): void {
  pos.push(...a, ...b, ...c);
  uv.push(ua[0] / rep, ua[1] / rep, ub[0] / rep, ub[1] / rep, uc[0] / rep, uc[1] / rep);
}

const FASCIA = flat('#4e3a2a', 0.8);

/**
 * A pitched roof with gable ends over the rectangle, ridge running along x
 * (alongX) or z. Returns the roof slopes, the two gable triangles (in the wall
 * material), eave boards and a ridge cap. The slopes are continued down past
 * the walls by the eave, so the wall tops stay tucked under the roof.
 */
export function gable(roof: Surface, wall: Surface, x0: number, z0: number, x1: number, z1: number, y: number, rise: number, alongX: boolean, eave = 0.08): THREE.Mesh[] {
  const pos: number[] = [];
  const uv: number[] = [];
  const gp: number[] = [];
  const guv: number[] = [];
  const e = eave;
  const out: THREE.Mesh[] = [];
  const top = y + rise + 0.012;
  if (alongX) {
    const zm = (z0 + z1) / 2;
    const halfIn = (z1 - z0) / 2;
    const yl = top - (rise * (halfIn + e)) / halfIn;
    const slope = Math.hypot(halfIn + e, top - yl);
    const L = x1 - x0 + 2 * e;
    // front slope (towards +z) and back slope
    quad(pos, uv, [x0 - e, yl, z1 + e], [x1 + e, yl, z1 + e], [x1 + e, top, zm], [x0 - e, top, zm], roof.rep, [0, 0], [L, 0], [L, slope], [0, slope]);
    quad(pos, uv, [x1 + e, yl, z0 - e], [x0 - e, yl, z0 - e], [x0 - e, top, zm], [x1 + e, top, zm], roof.rep, [0, 0], [L, 0], [L, slope], [0, slope]);
    tri(gp, guv, [x1, y, z1], [x1, y, z0], [x1, y + rise, zm], wall.rep, [z1, y], [z0, y], [zm, y + rise]);
    tri(gp, guv, [x0, y, z0], [x0, y, z1], [x0, y + rise, zm], wall.rep, [z0, y], [z1, y], [zm, y + rise]);
    out.push(block(FASCIA, x0 - e, z1 + e - 0.016, x1 + e, z1 + e + 0.004, yl - 0.032, yl + 0.004));
    out.push(block(FASCIA, x0 - e, z0 - e - 0.004, x1 + e, z0 - e + 0.016, yl - 0.032, yl + 0.004));
  } else {
    const xm = (x0 + x1) / 2;
    const halfIn = (x1 - x0) / 2;
    const yl = top - (rise * (halfIn + e)) / halfIn;
    const slope = Math.hypot(halfIn + e, top - yl);
    const L = z1 - z0 + 2 * e;
    quad(pos, uv, [x1 + e, yl, z1 + e], [x1 + e, yl, z0 - e], [xm, top, z0 - e], [xm, top, z1 + e], roof.rep, [0, 0], [L, 0], [L, slope], [0, slope]);
    quad(pos, uv, [x0 - e, yl, z0 - e], [x0 - e, yl, z1 + e], [xm, top, z1 + e], [xm, top, z0 - e], roof.rep, [0, 0], [L, 0], [L, slope], [0, slope]);
    tri(gp, guv, [x0, y, z1], [x1, y, z1], [xm, y + rise, z1], wall.rep, [x0, y], [x1, y], [xm, y + rise]);
    tri(gp, guv, [x1, y, z0], [x0, y, z0], [xm, y + rise, z0], wall.rep, [x1, y], [x0, y], [xm, y + rise]);
    out.push(block(FASCIA, x1 + e - 0.016, z0 - e, x1 + e + 0.004, z1 + e, yl - 0.032, yl + 0.004));
    out.push(block(FASCIA, x0 - e - 0.004, z0 - e, x0 - e + 0.016, z1 + e, yl - 0.032, yl + 0.004));
  }
  const slopes = new THREE.Mesh(triangles(pos, uv), roof.mat);
  const ends = new THREE.Mesh(triangles(gp, guv), wall.mat);
  return [slopes, ends, ...out, ...ridge(roof, x0, z0, x1, z1, top, alongX, e)];
}

/** A ridge cap along the top of a gable roof. */
function ridge(roof: Surface, x0: number, z0: number, x1: number, z1: number, y: number, alongX: boolean, e: number): THREE.Mesh[] {
  const r = 0.03;
  const g = new THREE.CylinderGeometry(r, r, (alongX ? x1 - x0 : z1 - z0) + 2 * e, 8);
  if (alongX) g.rotateZ(Math.PI / 2);
  else g.rotateX(Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const m = mesh(g, flat('#6b5f55', 0.8));
  m.userData.noShadow = true;
  return [m];
}

/** A hipped roof: four slopes rising to a ridge along the longer side, with eave boards. */
export function hip(roof: Surface, x0: number, z0: number, x1: number, z1: number, y: number, rise: number, eave = 0.08): THREE.Group {
  const e = eave;
  const a0 = x0 - e;
  const a1 = x1 + e;
  const b0 = z0 - e;
  const b1 = z1 + e;
  const top = y + rise + 0.012;
  const halfIn = Math.min(x1 - x0, z1 - z0) / 2;
  const yl = top - (rise * (halfIn + e)) / halfIn;
  const wx = a1 - a0;
  const wz = b1 - b0;
  const pos: number[] = [];
  const uv: number[] = [];
  const R = roof.rep;
  if (wx >= wz) {
    const inset = wz / 2;
    const zm = (b0 + b1) / 2;
    const r0: V = [a0 + inset, top, zm];
    const r1: V = [a1 - inset, top, zm];
    const s = Math.hypot(wz / 2, top - yl);
    quad(pos, uv, [a0, yl, b1], [a1, yl, b1], r1, r0, R, [0, 0], [wx, 0], [wx - inset, s], [inset, s]);
    quad(pos, uv, [a1, yl, b0], [a0, yl, b0], r0, r1, R, [0, 0], [wx, 0], [wx - inset, s], [inset, s]);
    tri(pos, uv, [a1, yl, b1], [a1, yl, b0], r1, R, [0, 0], [wz, 0], [wz / 2, s]);
    tri(pos, uv, [a0, yl, b0], [a0, yl, b1], r0, R, [0, 0], [wz, 0], [wz / 2, s]);
  } else {
    const inset = wx / 2;
    const xm = (a0 + a1) / 2;
    const r0: V = [xm, top, b0 + inset];
    const r1: V = [xm, top, b1 - inset];
    const s = Math.hypot(wx / 2, top - yl);
    quad(pos, uv, [a1, yl, b1], [a1, yl, b0], r0, r1, R, [0, 0], [wz, 0], [wz - inset, s], [inset, s]);
    quad(pos, uv, [a0, yl, b0], [a0, yl, b1], r1, r0, R, [0, 0], [wz, 0], [wz - inset, s], [inset, s]);
    tri(pos, uv, [a0, yl, b1], [a1, yl, b1], r1, R, [0, 0], [wx, 0], [wx / 2, s]);
    tri(pos, uv, [a1, yl, b0], [a0, yl, b0], r0, R, [0, 0], [wx, 0], [wx / 2, s]);
  }
  const t = 0.016;
  return group(
    new THREE.Mesh(triangles(pos, uv), roof.mat),
    block(FASCIA, a0, b1 - t, a1, b1 + 0.004, yl - 0.032, yl + 0.004),
    block(FASCIA, a0, b0 - 0.004, a1, b0 + t, yl - 0.032, yl + 0.004),
    block(FASCIA, a1 - t, b0, a1 + 0.004, b1, yl - 0.032, yl + 0.004),
    block(FASCIA, a0 - 0.004, b0, a0 + t, b1, yl - 0.032, yl + 0.004),
  );
}

/** A round tower or hut wall. */
export function cylinder(s: Surface, x: number, z: number, r: number, y0: number, y1: number, seg = 18, rTop = r): THREE.Mesh {
  const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, seg, 1, false);
  scaleUV(g, (2 * Math.PI * r) / s.rep, (y1 - y0) / s.rep);
  g.translate(x, (y0 + y1) / 2, z);
  return mesh(g, s, 'keep');
}

/** A conical roof with a little overhang. */
export function cone(s: Surface, x: number, z: number, r: number, y: number, rise: number, seg = 18): THREE.Mesh {
  const g = new THREE.ConeGeometry(r, rise, seg, 1, true);
  scaleUV(g, (2 * Math.PI * r) / s.rep, Math.hypot(r, rise) / s.rep);
  g.translate(x, y + rise / 2, z);
  return mesh(g, s, 'keep');
}

/** A hemispherical (or onion-ish, with `stretch` > 1) dome. */
export function dome(s: Surface, x: number, z: number, r: number, y: number, stretch = 1): THREE.Mesh {
  const g = new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, stretch, 1);
  scaleUV(g, (2 * Math.PI * r) / s.rep, (r * 1.6) / s.rep);
  g.translate(x, y, z);
  return mesh(g, s, 'keep');
}

function scaleUV(g: THREE.BufferGeometry, su: number, sv: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

const GLASS = flat('#2c3540', 0.18, 0.35);
const FRAME = flat('#e4dccb', 0.85);
const SILL = flat('#d4cab4', 0.9);

/** One framed casement with a cross mullion, in the plane facing +z at zf, centred at x = c. */
function casementZ(c: number, w: number, zf: number, y0: number, y1: number, sill: boolean): THREE.Mesh[] {
  const f = 0.011;
  const out = [
    block(FRAME, c - w / 2 - f, zf - 0.008, c + w / 2 + f, zf + 0.006, y0 - f, y1 + f),
    block(GLASS, c - w / 2, zf - 0.008, c + w / 2, zf + 0.01, y0, y1),
    block(FRAME, c - 0.004, zf - 0.008, c + 0.004, zf + 0.014, y0, y1),
    block(FRAME, c - w / 2, zf - 0.008, c + w / 2, zf + 0.014, (y0 + y1) / 2 + 0.008, (y0 + y1) / 2 + 0.016),
  ];
  if (sill) out.push(block(SILL, c - w / 2 - 0.02, zf - 0.01, c + w / 2 + 0.02, zf + 0.032, y0 - f - 0.018, y0 - f));
  return out;
}

function casementX(c: number, w: number, xf: number, y0: number, y1: number, sill: boolean): THREE.Mesh[] {
  const f = 0.011;
  const out = [
    block(FRAME, xf - 0.008, c - w / 2 - f, xf + 0.006, c + w / 2 + f, y0 - f, y1 + f),
    block(GLASS, xf - 0.008, c - w / 2, xf + 0.01, c + w / 2, y0, y1),
    block(FRAME, xf - 0.008, c - 0.004, xf + 0.014, c + 0.004, y0, y1),
    block(FRAME, xf - 0.008, c - w / 2, xf + 0.014, c + w / 2, (y0 + y1) / 2 + 0.008, (y0 + y1) / 2 + 0.016),
  ];
  if (sill) out.push(block(SILL, xf - 0.01, c - w / 2 - 0.02, xf + 0.032, c + w / 2 + 0.02, y0 - f - 0.018, y0 - f));
  return out;
}

/**
 * A row of n windows on the face at z = zf (facing +z) between x0 and x1, or on
 * the face at x = xf (facing +x) between z0 and z1. Without a sill they are
 * plain dark slits (towers, keeps).
 */
export function windowsZ(x0: number, x1: number, zf: number, y0: number, y1: number, n: number, sill = true): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const step = (x1 - x0) / n;
  const w = Math.min(step * 0.45, 0.14);
  for (let i = 0; i < n; i++) {
    const c = x0 + step * (i + 0.5);
    if (sill) out.push(...casementZ(c, w, zf, y0, y1, true));
    else out.push(block(GLASS, c - w / 2, zf - 0.01, c + w / 2, zf + 0.012, y0, y1));
  }
  return out;
}

export function windowsX(z0: number, z1: number, xf: number, y0: number, y1: number, n: number, sill = true): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const step = (z1 - z0) / n;
  const w = Math.min(step * 0.45, 0.14);
  for (let i = 0; i < n; i++) {
    const c = z0 + step * (i + 0.5);
    if (sill) out.push(...casementX(c, w, xf, y0, y1, true));
    else out.push(block(GLASS, xf - 0.01, c - w / 2, xf + 0.012, c + w / 2, y0, y1));
  }
  return out;
}

const DOOR = flat('#3a2616', 0.8);

/** A door in the +z face (centred at x) or the +x face (centred at z). */
export function door(face: 'x' | 'z', at: number, f: number, w: number, h: number, s: Surface = DOOR): THREE.Mesh {
  return face === 'z' ? block(s, at - w / 2, f - 0.01, at + w / 2, f + 0.015, 0, h) : block(s, f - 0.01, at - w / 2, f + 0.015, at + w / 2, 0, h);
}

/** Merlons along the top of a wall running from (x0, z0) to (x1, z1). */
export function crenels(s: Surface, x0: number, z0: number, x1: number, z1: number, y: number, t: number, step = 0.14): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.round(len / step));
  for (let i = 0; i < n; i += 2) {
    const a = i / n;
    const b = (i + 1) / n;
    const ax = x0 + (x1 - x0) * a;
    const az = z0 + (z1 - z0) * a;
    const bx = x0 + (x1 - x0) * b;
    const bz = z0 + (z1 - z0) * b;
    out.push(block(s, Math.min(ax, bx) - (x0 === x1 ? t / 2 : 0), Math.min(az, bz) - (z0 === z1 ? t / 2 : 0), Math.max(ax, bx) + (x0 === x1 ? t / 2 : 0), Math.max(az, bz) + (z0 === z1 ? t / 2 : 0), y, y + 0.07));
  }
  return out;
}

/** A flagpole with a rippled banner in the given cloth. */
export function flag(cloth: Surface, x: number, z: number, y: number, pole: number, size = 0.22): THREE.Mesh[] {
  const p = cylinder(flat('#5a4a3a', 0.7), x, z, 0.012, y, y + pole, 6);
  const g = new THREE.PlaneGeometry(size, size * 0.62, 8, 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + size / 2;
    pos.setZ(i, Math.sin(u * 22) * 0.02 * (u / size));
    pos.setY(i, pos.getY(i) - (u / size) * 0.025);
  }
  g.computeVertexNormals();
  // banner flies toward +x / -z so it reads against the sky in the iso view
  g.rotateY(Math.PI / 4);
  g.translate(x + (size / 2) * Math.cos(Math.PI / 4), y + pole - size * 0.34, z - (size / 2) * Math.sin(Math.PI / 4));
  const banner = new THREE.Mesh(g, cloth.mat.clone());
  (banner.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  return [p, banner];
}

/** A stack of logs lying along x. */
export function logPile(s: Surface, x: number, z: number, n: number, len = 0.5): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const r = 0.045;
  let row = 0;
  let left = n;
  while (left > 0) {
    const inRow = Math.min(left, Math.max(1, 4 - row));
    for (let i = 0; i < inRow; i++) {
      const g = new THREE.CylinderGeometry(r, r, len, 8);
      g.rotateZ(Math.PI / 2);
      g.translate(x, r + row * r * 1.75, z + (i - (inRow - 1) / 2) * r * 2.05);
      out.push(mesh(g, s));
    }
    left -= inRow;
    row++;
  }
  return out;
}

/** A lumpy rock: an icosphere pushed about by a seeded hash. */
export function rockMesh(s: Surface, x: number, z: number, r: number, seed: number, squash = 0.7, detail = 2): THREE.Mesh {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const pos = g.getAttribute('position');
  const keyed = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const k = `${px.toFixed(3)},${py.toFixed(3)},${pz.toFixed(3)}`;
    let f = keyed.get(k);
    if (f === undefined) {
      const k0 = 2.4 / r;
      f = 0.72 + fbm(px * k0 + 3, py * k0, pz * k0 + 3, seed, 3) * 0.5 + (hash01(seed, Math.round(px * 97), Math.round(pz * 89 + py * 53)) - 0.5) * 0.06;
      keyed.set(k, f);
    }
    pos.setXYZ(i, px * f, Math.max(-r * 0.15, py * f * squash), pz * f);
  }
  g.computeVertexNormals();
  g.translate(x, r * squash * 0.55, z);
  return mesh(g, s);
}

/** Free-standing columns in a row along x at depth z. */
export function columns(s: Surface, x0: number, x1: number, z: number, y0: number, y1: number, n: number, r = 0.04): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1);
    out.push(cylinder(s, x, z, r, y0, y1, 10));
    out.push(block(s, x - r * 1.4, z - r * 1.4, x + r * 1.4, z + r * 1.4, y1 - 0.025, y1));
  }
  return out;
}

export function columnsZ(s: Surface, z0: number, z1: number, x: number, y0: number, y1: number, n: number, r = 0.04): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (let i = 0; i < n; i++) {
    const z = n === 1 ? (z0 + z1) / 2 : z0 + ((z1 - z0) * i) / (n - 1);
    out.push(cylinder(s, x, z, r, y0, y1, 10));
    out.push(block(s, x - r * 1.4, z - r * 1.4, x + r * 1.4, z + r * 1.4, y1 - 0.025, y1));
  }
  return out;
}

/** A post-and-rail fence along a line. */
export function fence(s: Surface, x0: number, z0: number, x1: number, z1: number, h = 0.12): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.round(len / 0.22) + 1);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    out.push(block(s, x - 0.012, z - 0.012, x + 0.012, z + 0.012, 0, h));
  }
  for (const yy of [h * 0.45, h * 0.85]) {
    const g = new THREE.BoxGeometry(len, 0.014, 0.014);
    g.rotateY(-Math.atan2(z1 - z0, x1 - x0));
    g.translate((x0 + x1) / 2, yy, (z0 + z1) / 2);
    out.push(mesh(g, s));
  }
  return out;
}

/** Group helper: add any number of meshes (or arrays of meshes). */
export function group(...parts: (THREE.Object3D | THREE.Object3D[])[]): THREE.Group {
  const g = new THREE.Group();
  for (const p of parts) {
    if (Array.isArray(p)) for (const q of p) g.add(q);
    else g.add(p);
  }
  return g;
}

/** Timber framing on a wall face: posts, a rail and braces, in dark wood. */
export function framingZ(s: Surface, x0: number, x1: number, zf: number, y0: number, y1: number): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const t = 0.022;
  const n = Math.max(2, Math.round((x1 - x0) / 0.28));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    out.push(block(s, x - t / 2, zf - 0.005, x + t / 2, zf + 0.018, y0, y1));
  }
  for (const y of [y0 + t / 2, (y0 + y1) / 2, y1 - t / 2]) out.push(block(s, x0, zf - 0.005, x1, zf + 0.018, y - t / 2, y + t / 2));
  return out;
}

export function framingX(s: Surface, z0: number, z1: number, xf: number, y0: number, y1: number): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const t = 0.022;
  const n = Math.max(2, Math.round((z1 - z0) / 0.28));
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    out.push(block(s, xf - 0.005, z - t / 2, xf + 0.018, z + t / 2, y0, y1));
  }
  for (const y of [y0 + t / 2, (y0 + y1) / 2, y1 - t / 2]) out.push(block(s, xf - 0.005, z0, xf + 0.018, z1, y - t / 2, y + t / 2));
  return out;
}

// ── shapes for machines and modern buildings ──────────────────────────────

/** A rod along x from x0 to x1 at height y (tapering to r1). */
export function rodX(s: Surface, x0: number, x1: number, y: number, z: number, r: number, r1 = r, seg = 10): THREE.Mesh {
  const m = cylinder(s, 0, 0, r, 0, x1 - x0, seg, r1);
  m.geometry.rotateZ(-Math.PI / 2);
  m.geometry.translate(x0, y, z);
  return m;
}

/** A profile drawn in the (x, y) side view, extruded across z0..z1. */
export function profile(s: Surface, pts: readonly [number, number][], z0: number, z1: number): THREE.Mesh {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
  g.translate(0, 0, z0);
  return mesh(g, s);
}

/** A flat plate drawn in plan (x, z), from height y up by t. */
export function plate(s: Surface, pts: readonly [number, number][], y: number, t: number): THREE.Mesh {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return mesh(g, s);
}

/** Close a half outline (z ≥ 0, nose first) into a symmetric plan. */
export function sym(half: readonly [number, number][]): [number, number][] {
  const out: [number, number][] = half.map(([x, z]) => [x, z]);
  for (let i = half.length - 1; i >= 0; i--) {
    const [x, z] = half[i] as [number, number];
    if (z !== 0) out.push([x, -z]);
  }
  return out;
}

/** A half-round (Quonset) hut along x from x0 to x1, radius r, centred on z. */
export function quonset(s: Surface, x0: number, x1: number, z: number, r: number): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r, r, x1 - x0, 18, 1, false, 0, Math.PI);
  g.rotateZ(Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, z);
  return mesh(g, s);
}
