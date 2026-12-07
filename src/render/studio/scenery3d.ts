/**
 * Modelled scenery: conifers and broadleaf trees with lumpy, leaf-textured
 * crowns, bushes, boulders and craggy snow-capped peaks. Same sprite boxes
 * and anchors as the painted versions.
 */
import * as THREE from 'three';
import { hash01, type Sprite } from '../art/paint';
import type { SceneryKind } from '../art/scenery';
import * as M from './materials';
import { cylinder, group, mesh, rockMesh } from './kit';
import { fbm } from './noise';
import { studio } from './studio';

/** Push every vertex of g outward along its radial direction by fn(x, y, z). */
function displace(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => number): void {
  const pos = g.getAttribute('position');
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let p = seen.get(k);
    if (!p) {
      const f = fn(x, y, z);
      p = [x * f, y, z * f];
      seen.set(k, p);
    }
    pos.setXYZ(i, p[0], p[1], p[2]);
  }
  g.computeVertexNormals();
}

const BARK = () => M.bark('#5d4630');

export function scenerySprite3d(kind: SceneryKind, v: number): Sprite | null {
  const st = studio();
  if (!st) return null;
  switch (kind) {
    case 'pine':
      return st.render(pine(v), 76, 82, 24, 62);
    case 'oak':
      return st.render(oak(v), 92, 78, 28, 54);
    case 'bush':
      return st.render(bush(v), 34, 22, 13, 15);
    case 'boulder':
      return st.render(group(rockMesh(M.rock(v % 2 ? '#8d877c' : '#9a9184'), 0, 0, 0.17 + (v % 3) * 0.02, v + 40, 0.62, 2)), 42, 28, 17, 19);
    case 'peak':
      return st.render(peak(v), 270, 216, 132, 150);
  }
}

function pine(v: number): THREE.Group {
  const g = new THREE.Group();
  const H = 1.15 + hash01(v, 1) * 0.3;
  g.add(cylinder(BARK(), 0, 0, 0.035, 0, H * 0.35, 7, 0.028));
  const tones = ['#2f5530', '#365f33', '#2b4d2e', '#3a6436', '#30582f'];
  const needles = M.needles(tones[v % tones.length] ?? '#2f5530');
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = 0.27 * (1 - t * 0.72) + 0.02;
    const y0 = H * (0.16 + t * 0.62);
    const h = H * (0.36 - t * 0.04);
    const geo = new THREE.ConeGeometry(r, h, 14, 3, true);
    const seed = v * 13 + i;
    displace(geo, (x, y, z) => {
      const ang = Math.atan2(z, x);
      const droop = y < -h * 0.4 ? 1.08 : 1;
      return droop * (0.82 + 0.36 * fbm(Math.cos(ang) * 2 + 3, y * 6, Math.sin(ang) * 2 + 3, seed) + 0.08 * Math.sin(ang * 7 + seed));
    });
    geo.translate(0, y0 + h / 2, 0);
    // close the underside with a darker skirt
    g.add(mesh(geo, needles));
  }
  return g;
}

function crown(r: number, seed: number, leaves: M.Surface): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(r, 3);
  displace(geo, (x, y, z) => 0.78 + 0.45 * fbm(x * 5 + 7, y * 5, z * 5, seed));
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) * 0.86);
  geo.computeVertexNormals();
  return mesh(geo, leaves);
}

function oak(v: number): THREE.Group {
  const g = new THREE.Group();
  const H = 0.42 + hash01(v, 2) * 0.1;
  g.add(cylinder(BARK(), 0, 0, 0.05, 0, H, 8, 0.035));
  // a couple of boughs
  for (let i = 0; i < 2; i++) {
    const b = cylinder(BARK(), 0, 0, 0.022, 0, 0.22, 6, 0.014);
    b.geometry.rotateZ((i ? -1 : 1) * 0.8);
    b.geometry.rotateY(i * 1.9 + v);
    b.geometry.translate(0, H * 0.75, 0);
    g.add(b);
  }
  const tones = ['#4e7a30', '#5a8236', '#47702e', '#628a3a'];
  const leaves = M.leaves(tones[v % tones.length] ?? '#4e7a30');
  const blobs = 8 + (v % 3);
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + v;
    const rr = i === 0 ? 0 : 0.2 + hash01(v, i, 3) * 0.08;
    const r = i === 0 ? 0.3 : 0.17 + hash01(v, i, 4) * 0.08;
    const c = crown(r, v * 31 + i, leaves);
    c.position.set(Math.cos(a) * rr, H + 0.14 + (i === 0 ? 0.16 : hash01(v, i, 5) * 0.26), Math.sin(a) * rr);
    g.add(c);
  }
  return g;
}

function bush(v: number): THREE.Group {
  const g = new THREE.Group();
  const leaves = M.leaves(['#557d34', '#4b7230', '#628838'][v % 3] ?? '#557d34');
  for (let i = 0; i < 3; i++) {
    const c = crown(0.075 + hash01(v, i) * 0.03, v * 7 + i, leaves);
    c.position.set((i - 1) * 0.07, 0.06 + (i === 1 ? 0.03 : 0), (hash01(v, i, 2) - 0.5) * 0.08);
    g.add(c);
  }
  return g;
}

/** One noisy, ridged cone of a massif, base at y = 0, centred on (cx, cz). */
function crag(cx: number, cz: number, r: number, H: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(r * 0.05, r, H, 64, 24, false);
  geo.translate(0, H / 2, 0);
  const pos = geo.getAttribute('position');
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let p = seen.get(k);
    if (!p) {
      const ang = Math.atan2(z, x);
      const t = y / H;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // sharp ridges running down the flanks, gullies between them
      const ridged = 1 - Math.abs(2 * fbm(ca * 1.6 + 4, t * 0.9, sa * 1.6 + 4, seed, 4) - 1);
      const rough = fbm(ca * 3 + 1, t * 4, sa * 3 + 1, seed + 5, 4);
      const amp = 0.45 + 0.55 * t;
      const f = 0.78 + (ridged * ridged * 0.75 - 0.25) * amp + (rough - 0.5) * 0.3 * amp;
      // concave flanks: steep near the top, spreading out at the foot
      const flare = 1 + (1 - t) * (1 - t) * 0.55;
      const yy = y * (0.85 + 0.3 * fbm(ca + 2, 0.3, sa + 2, seed + 9, 3)) + (rough - 0.5) * 0.12 * t;
      p = [cx + x * f * flare, Math.max(0, yy), cz + z * f * flare];
      seen.set(k, p);
    }
    pos.setXYZ(i, p[0], p[1], p[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Rock, darker gullies, grass at the foot and snow on high, gentle slopes. */
function paintMountain(geo: THREE.BufferGeometry, top: number, seed: number): void {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const rock = new THREE.Color('#948675');
  const dark = new THREE.Color('#5a5047');
  const snow = new THREE.Color('#f6f7f9');
  const grass = new THREE.Color('#71804a');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / top;
    const ny = nor.getY(i);
    const n = fbm(pos.getX(i) * 5, pos.getY(i) * 5, pos.getZ(i) * 5, seed + 11, 3);
    c.copy(rock).lerp(dark, Math.max(0, Math.min(1, (0.6 - ny) * 1.4 + (n - 0.5) * 0.6)) * 0.75);
    if (y < 0.16) c.lerp(grass, ((0.16 - y) / 0.16) * 0.7);
    const line = 0.52 + (n - 0.5) * 0.3;
    if (y > line && ny > 0.2) c.lerp(snow, Math.min(1, (y - line) * 5) * Math.min(1, (ny - 0.2) * 2.5));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** A craggy massif: a main summit with lower shoulders, snow on its upper slopes. */
function peak(v: number): THREE.Group {
  const g = new THREE.Group();
  const seed = v * 101 + 5;
  // variant = shape × 3 + size; size 0 small foothill … 2 a great summit
  const H = 1.7 + hash01(v, 1) * 0.5;
  const sf = [0.7, 1, 1.25][v % 3] ?? 1;
  g.scale.set(sf, sf * (0.9 + hash01(v, 6) * 0.25), sf);
  const a = hash01(v, 2) * Math.PI * 2;
  const geos = [
    crag(0, 0, 1.2, H * 0.92, seed),
    crag(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.8, H * (0.68 + hash01(v, 3) * 0.14), seed + 31),
    crag(Math.cos(a + 2.4) * 0.55, Math.sin(a + 2.4) * 0.55, 0.75, H * (0.55 + hash01(v, 4) * 0.15), seed + 57),
  ];
  const base = M.rock('#e4dfd7');
  const mat = base.mat.clone();
  mat.vertexColors = true;
  for (const geo of geos) {
    paintMountain(geo, H, seed);
    g.add(mesh(geo, { mat, rep: base.rep }));
  }
  for (let i = 0; i < 4; i++) {
    const b = hash01(v, i, 8) * Math.PI * 2;
    g.add(rockMesh(M.rock('#857a6c'), Math.cos(b) * 1.15, Math.sin(b) * 1.15, 0.08 + hash01(v, i, 9) * 0.07, v * 9 + i));
  }
  return g;
}
