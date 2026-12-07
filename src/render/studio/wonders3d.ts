/**
 * The market and the wonders.
 *
 * The market: stalls under the owner's awnings round a market hall, then a
 * columned exchange, then a glass trade centre. Each wonder belongs to the
 * age it was founded in and keeps that look for good: a ring of standing
 * stones, an amphitheatre, a cathedral, a star fort, a domed exchange, a
 * palace of iron and glass, a rocket on its pad, and an elevator to orbit.
 * The open sides (+x, +z) face the viewer.
 */
import * as THREE from 'three';
import * as M from './materials';
import { block, columns, columnsZ, cone, crenels, cylinder, dome, door, gable, hip, mesh, plate, windowsX, windowsZ } from './kit';
import { banner, COPPER, DARK, GOLD, yard, type B, type Builder, type Parts } from './town';

const WHITE = M.flat('#efede7', 0.6);
const GLASS = M.curtain('#7fa7b8');
const IRON = M.flat('#3d4246', 0.5, 0.6);
const SAND = M.dirt('#cdb586');
const CRATE = M.wood('#9a7446');
const SACK = M.flat('#cbb48a', 0.95);

/** A turned solid: `pts` are (radius, height) pairs swept round the y axis at (x, z). */
function lathe(s: M.Surface, x: number, z: number, pts: readonly [number, number][], seg = 40): THREE.Mesh {
  const g = new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
  );
  g.translate(x, 0, z);
  return mesh(g, s, 'keep');
}

/** Goods on the ground: crates, sacks and a barrel or two. */
function goods(x: number, z: number, i: number): Parts {
  const out: Parts = [block(CRATE, x - 0.06, z - 0.06, x + 0.06, z + 0.06, 0, 0.1)];
  if (i % 2) out.push(block(CRATE, x - 0.04, z - 0.04, x + 0.05, z + 0.05, 0.1, 0.17));
  out.push(cylinder(SACK, x + 0.1, z + 0.02, 0.04, 0, 0.07, 8, 0.03));
  if (i % 3 === 0) out.push(cylinder(M.wood('#7a5636'), x - 0.02, z + 0.12, 0.045, 0, 0.11, 10));
  return out;
}

export const market: Builder = (b, n) => {
  const { st, age } = b;
  const out: Parts = [...yard(b, n)];
  if (age >= 6) {
    // a trade centre: a glass tower over a podium, a plaza with planters
    out.push(block(M.paving('#c2beb4'), 0.08, 0.08, n - 0.08, n - 0.08, 0, 0.025));
    out.push(block(st.stone, 0.2, 0.2, 1.4, 1.2, 0, 0.22), block(GLASS, 0.22, 1.2, 1.38, 1.22, 0.03, 0.19));
    out.push(block(age >= 7 ? GLASS : M.curtain('#6d8a99'), 0.35, 0.3, 1.05, 0.95, 0.22, 1.5));
    for (let y = 0.34; y < 1.5; y += 0.12) out.push(block(WHITE, 0.345, 0.95, 1.055, 0.96, y, y + 0.012), block(WHITE, 1.05, 0.295, 1.06, 0.955, y, y + 0.012));
    out.push(block(st.stone, 0.33, 0.28, 1.07, 0.97, 1.5, 1.56));
    for (const [x, z] of [
      [1.6, 0.4],
      [1.6, 1.6],
      [0.5, 1.6],
    ] as const)
      out.push(block(st.stone, x - 0.1, z - 0.1, x + 0.1, z + 0.1, 0, 0.06), cylinder(M.leaves('#5d8a3c'), x, z, 0.08, 0.06, 0.16, 10));
    out.push(...banner(b, 1.75, 1.0, 0, 0.6));
    return out;
  }
  if (age >= 4) {
    // an exchange: a hall behind a portico of columns, under a low hipped roof
    const x0 = 0.25;
    const z0 = 0.25;
    const x1 = 1.55;
    const z1 = 1.1;
    const ht = 0.55;
    out.push(block(st.stone, x0 - 0.05, z0 - 0.05, x1 + 0.05, z1 + 0.3, 0, 0.07));
    out.push(block(st.wallAlt, x0, z0, x1, z1, 0.07, ht));
    out.push(...windowsX(z0 + 0.08, z1 - 0.08, x1, 0.2, 0.42, 4));
    out.push(...columns(st.stone, x0 + 0.12, x1 - 0.12, z1 + 0.18, 0.07, ht, 7, 0.035));
    out.push(block(st.stone, x0, z1, x1, z1 + 0.25, ht, ht + 0.06));
    out.push(...gable(st.stone, st.stone, x0, z1, x1, z1 + 0.25, ht + 0.06, 0.14, true, 0.02));
    out.push(door('z', (x0 + x1) / 2, z1, 0.14, 0.26, b.teamDark));
    out.push(hip(st.roof, x0, z0, x1, z1, ht, 0.2, 0.04));
    out.push(...goods(1.75, 1.55, 1), ...goods(0.35, 1.7, 2));
    out.push(...banner(b, x1 + 0.12, z0 + 0.1, 0, 0.8));
    return out;
  }
  // stalls round a little market hall
  const hx0 = 0.2;
  const hz0 = 0.2;
  const hx1 = 1.15;
  const hz1 = 0.85;
  const ht = 0.36;
  out.push(block(st.wall, hx0, hz0, hx1, hz1, 0, ht));
  if (age >= 2) {
    // a hall on posts with a room above
    out.push(block(DARK, hx0 + 0.06, hz1 - 0.01, hx1 - 0.06, hz1 + 0.002, 0, ht * 0.5));
  }
  out.push(door('z', (hx0 + hx1) / 2, hz1, 0.12, 0.2));
  out.push(...gable(st.roof, st.wall, hx0, hz0, hx1, hz1, ht, ((hz1 - hz0) / 2) * st.pitch, true, 0.05));
  let i = 0;
  for (const [x, z] of [
    [1.35, 0.35],
    [1.35, 0.95],
    [0.3, 1.25],
    [0.85, 1.25],
  ] as const) {
    out.push(...simpleStall(b, x, z, i++));
  }
  out.push(...goods(1.6, 1.6, 1));
  out.push(...banner(b, 1.75, 1.75, 0, 0.6));
  return out;
};

/** A stall with a flat, tilted awning (built from boxes, so no rotation fuss). */
function simpleStall(b: B, x: number, z: number, i: number): Parts {
  const w = 0.36;
  const d = 0.26;
  const h = 0.22;
  const out: Parts = [];
  for (const [px, pz, tall] of [
    [x, z, 0.05],
    [x + w, z, 0.05],
    [x, z + d, 0],
    [x + w, z + d, 0],
  ] as const)
    out.push(block(b.st.trim, px - 0.012, pz - 0.012, px + 0.012, pz + 0.012, 0, h + tall));
  const awning = block(i % 2 ? b.team : M.cloth('#e9ddc1'), x - 0.03, z - 0.04, x + w + 0.03, z + d + 0.06, -0.006, 0.006);
  awning.geometry.translate(-(x + w / 2), 0, -(z + d / 2));
  awning.geometry.rotateX(0.2);
  awning.geometry.translate(x + w / 2, h + 0.03, z + d / 2);
  out.push(awning);
  out.push(block(CRATE, x + 0.03, z + 0.03, x + w - 0.03, z + d - 0.05, 0, 0.1));
  out.push(block(M.flat(['#c97b3a', '#8bab52', '#b8463a', '#d9b84a'][i % 4] as string, 0.8), x + 0.05, z + 0.05, x + w - 0.05, z + d - 0.07, 0.1, 0.125));
  return out;
}

// ── wonders ───────────────────────────────────────────────────────────────

/** Ancient: a ring of standing stones, linked by lintels, round an altar stone. */
function megaliths(b: B, n: number): Parts {
  const c = n / 2;
  const grey = M.rock('#8f8a80');
  const out: Parts = [block(M.dirt('#9c8a62'), 0.1, 0.1, n - 0.1, n - 0.1, 0, 0.015)];
  out.push(lathe(M.leaves('#6d8a46'), c, c, [[0, 0.02], [1.2, 0.02], [1.32, 0], [0, 0]]));
  const ring = 14;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2;
    const x = c + Math.cos(a) * 1.0;
    const z = c + Math.sin(a) * 1.0;
    const s = block(grey, -0.07, -0.045, 0.07, 0.045, 0, 0.62);
    s.geometry.rotateY(-a + Math.PI / 2);
    s.geometry.translate(x, 0.02, z);
    out.push(s);
    if (i % 2 === 0) {
      const a2 = ((i + 1) / ring) * Math.PI * 2;
      const mx = c + Math.cos((a + a2) / 2) * 1.0;
      const mz = c + Math.sin((a + a2) / 2) * 1.0;
      const l = block(grey, -0.24, -0.05, 0.24, 0.05, 0, 0.07);
      l.geometry.rotateY(-(a + a2) / 2 + Math.PI / 2);
      l.geometry.translate(mx, 0.64, mz);
      out.push(l);
    }
  }
  // the great trilithons inside, in a horseshoe
  for (const a of [-0.9, -0.3, 0.3, 0.9]) {
    const x = c + Math.cos(a + Math.PI * 0.75) * 0.5;
    const z = c + Math.sin(a + Math.PI * 0.75) * 0.5;
    for (const o of [-0.09, 0.09]) out.push(block(grey, x + o - 0.05, z - 0.05, x + o + 0.05, z + 0.05, 0, 0.82));
    out.push(block(grey, x - 0.17, z - 0.06, x + 0.17, z + 0.06, 0.82, 0.9));
  }
  out.push(block(M.rock('#7d6f60'), c - 0.16, c - 0.06, c + 0.16, c + 0.06, 0, 0.1));
  out.push(...banner(b, n - 0.2, 0.25, 0, 0.7));
  return out;
}

/** Classical: an amphitheatre, tiers of seats round a sand arena inside an arcaded wall. */
function amphitheatre(b: B, n: number): Parts {
  const c = n / 2;
  const stone = M.stone('#d9cfb9');
  const out: Parts = [block(M.paving('#c9b997'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.012)];
  const R = 1.36;
  const H = 0.72;
  // the bowl: the outer wall, then the seats stepping down to the arena
  const pts: [number, number][] = [[0, 0.03], [0.55, 0.03], [0.58, 0.12]];
  const steps = 7;
  for (let i = 0; i <= steps; i++) {
    const r = 0.62 + (i / steps) * (R - 0.72);
    const y = 0.12 + (i / steps) * (H - 0.18);
    pts.push([r, y], [r + (R - 0.72) / steps, y]);
  }
  pts.push([R - 0.04, H], [R, H], [R, 0], [0, 0]);
  out.push(lathe(stone, c, c, pts.slice().reverse()));
  out.push(lathe(SAND, c, c, [[0, 0.035], [0.55, 0.035], [0.55, 0.03], [0, 0.03]]));
  // arches round the outer wall: dark openings in two storeys
  const arches = 28;
  for (let i = 0; i < arches; i++) {
    const a = (i / arches) * Math.PI * 2;
    for (const [y0, y1] of [
      [0.05, 0.25],
      [0.32, 0.5],
    ] as const) {
      const m = block(DARK, -0.04, -0.01, 0.04, 0.01, y0, y1);
      m.geometry.rotateY(-a + Math.PI / 2);
      m.geometry.translate(c + Math.cos(a) * (R + 0.002), 0, c + Math.sin(a) * (R + 0.002));
      out.push(m);
    }
  }
  out.push(lathe(stone, c, c, [[R - 0.02, H - 0.05], [R + 0.02, H - 0.05], [R + 0.02, H - 0.08]]));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    out.push(...banner(b, c + Math.cos(a) * (R - 0.04), c + Math.sin(a) * (R - 0.04), H, 0.22, 0.12));
  }
  return out;
}

/** Medieval: a cathedral: nave and transept under steep roofs, twin west towers with spires, an apse. */
function cathedral(b: B, n: number): Parts {
  const { st } = b;
  const out: Parts = [block(st.ground, 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.012)];
  const stone = M.stone('#b5ab98');
  const roof = M.slate('#4c5562');
  const z0 = 1.15;
  const z1 = 1.85;
  const ht = 0.9;
  // nave along x, west front at +x (towards the viewer)
  out.push(block(stone, 0.45, z0, 2.45, z1, 0, ht));
  out.push(...gable(roof, stone, 0.45, z0, 2.45, z1, ht, 0.42, true, 0.03));
  // aisles
  out.push(block(stone, 0.5, z0 - 0.18, 2.3, z0, 0, 0.5), block(stone, 0.5, z1, 2.3, z1 + 0.18, 0, 0.5));
  out.push(...windowsZ(0.6, 2.2, z1 + 0.18, 0.2, 0.4, 8, false), ...windowsZ(0.6, 2.2, z1, 0.6, 0.82, 8, false));
  // flying buttresses
  for (let x = 0.65; x < 2.3; x += 0.28) out.push(block(stone, x - 0.025, z1 + 0.18, x + 0.025, z1 + 0.3, 0, 0.62));
  // transept across, with its own gable
  out.push(block(stone, 1.1, 0.55, 1.6, 2.35, 0, ht));
  out.push(...gable(roof, stone, 1.1, 0.55, 1.6, 2.35, ht, 0.36, false, 0.03));
  out.push(...windowsZ(1.18, 1.52, 2.35, 0.3, 0.75, 2, false));
  // apse at the east end
  const apse = cylinder(stone, 0.45, (z0 + z1) / 2, 0.35, 0, ht * 0.85, 18);
  out.push(apse, cone(roof, 0.45, (z0 + z1) / 2, 0.37, ht * 0.85, 0.3, 18));
  // the west front: twin towers with spires, a rose window and a deep portal
  for (const z of [z0 + 0.02, z1 - 0.02]) {
    out.push(block(stone, 2.3, z - 0.16, 2.62, z + 0.16, 0, 1.55));
    out.push(...crenels(stone, 2.3, z - 0.16, 2.62, z - 0.16, 1.55, 0.04, 0.08));
    out.push(cone(roof, 2.46, z, 0.2, 1.55, 0.75, 8), cone(GOLD, 2.46, z, 0.02, 2.3, 0.08, 6));
    out.push(...windowsX(z - 0.08, z + 0.08, 2.62, 1.05, 1.35, 1, false));
  }
  const rose = cylinder(M.flat('#3a4a7a', 0.2, 0.4), 0, 0, 0.15, -0.006, 0.006, 20);
  rose.geometry.rotateZ(Math.PI / 2);
  rose.geometry.translate(2.465, 0.98, (z0 + z1) / 2);
  out.push(rose, block(stone, 2.45, z0 + 0.18, 2.47, z1 - 0.18, ht + 0.05, ht + 0.2));
  out.push(door('x', (z0 + z1) / 2, 2.46, 0.2, 0.42, b.teamDark));
  // a crossing spire
  out.push(block(stone, 1.25, 1.35, 1.45, 1.65, ht, ht + 0.4), cone(roof, 1.35, 1.5, 0.16, ht + 0.4, 0.9, 8));
  out.push(...banner(b, 2.75, 0.35, 0, 0.6));
  return out;
}

/** Gunpowder: a star fortress: low angled bastions round a citadel, guns on the walls. */
function starFort(b: B, n: number): Parts {
  const c = n / 2;
  const earth = M.leaves('#5f7d3a');
  const wall = M.stone('#a39a88');
  const out: Parts = [block(M.dirt('#8f7d5a'), 0.04, 0.04, n - 0.04, n - 0.04, 0, 0.01)];
  // the star: points out, hollows between, five-pointed
  const star = (r0: number, r1: number): [number, number][] => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? r1 : r0;
      pts.push([c + Math.cos(a) * r, -(c + Math.sin(a) * r)]);
    }
    return pts;
  };
  out.push(plate(earth, star(1.45, 1.0).map(([x, z]) => [x, -z] as [number, number]), 0, 0.05));
  out.push(plate(wall, star(1.32, 0.88).map(([x, z]) => [x, -z] as [number, number]), 0.05, 0.28));
  out.push(plate(M.leaves('#6e8c45'), star(1.18, 0.76).map(([x, z]) => [x, -z] as [number, number]), 0.3, 0.02));
  // guns at the points
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    const x = c + Math.cos(a) * 1.1;
    const z = c + Math.sin(a) * 1.1;
    const g = cylinder(IRON, 0, 0, 0.025, 0, 0.22, 8, 0.02);
    g.geometry.rotateZ(-Math.PI / 2);
    g.geometry.rotateY(-a);
    g.geometry.translate(x, 0.36, z);
    out.push(g, block(M.wood('#5e4128'), x - 0.05, z - 0.05, x + 0.05, z + 0.05, 0.32, 0.36));
  }
  // the citadel: a square keep with a gatehouse and a flag
  out.push(block(wall, c - 0.38, c - 0.38, c + 0.38, c + 0.38, 0.3, 0.75));
  out.push(...crenels(wall, c - 0.38, c + 0.38, c + 0.38, c + 0.38, 0.75, 0.05), ...crenels(wall, c + 0.38, c - 0.38, c + 0.38, c + 0.38, 0.75, 0.05));
  out.push(...windowsZ(c - 0.3, c + 0.3, c + 0.38, 0.5, 0.62, 4, false), ...windowsX(c - 0.3, c + 0.3, c + 0.38, 0.5, 0.62, 4, false));
  out.push(hip(M.slate('#4f5864'), c - 0.3, c - 0.3, c + 0.3, c + 0.3, 0.75, 0.25, 0.02));
  out.push(...banner(b, c, c, 1.0, 0.45));
  return out;
}

/** Enlightenment: a domed exchange on a podium, with a great portico. */
function exchange(b: B, n: number): Parts {
  const c = n / 2;
  const stone = M.stone('#e4dccb');
  const out: Parts = [block(M.paving('#c7bea9'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.012)];
  out.push(block(stone, 0.35, 0.35, 2.65, 2.65, 0, 0.14));
  for (let k = 0; k < 3; k++) out.push(block(stone, 2.65 + k * 0.05, 0.9, 2.7 + k * 0.05, 2.1, 0, 0.14 - k * 0.045));
  out.push(block(M.plaster('#efe7d6'), 0.5, 0.5, 2.5, 2.5, 0.14, 0.85));
  out.push(...windowsZ(0.6, 2.4, 2.5, 0.3, 0.55, 8), ...windowsX(0.6, 2.4, 2.5, 0.3, 0.55, 8));
  out.push(block(stone, 0.48, 0.48, 2.52, 2.52, 0.85, 0.93));
  // the portico on the +x front
  out.push(...columnsZ(stone, 0.95, 2.05, 2.62, 0.14, 0.85, 8, 0.045));
  out.push(block(stone, 2.5, 0.9, 2.7, 2.1, 0.85, 0.93));
  out.push(...gable(stone, stone, 2.5, 0.9, 2.7, 2.1, 0.93, 0.22, false, 0.02));
  out.push(door('x', c, 2.5, 0.18, 0.4, b.teamDark));
  out.push(hip(M.slate('#5a6470'), 0.5, 0.5, 2.5, 2.5, 0.93, 0.12, 0.02));
  // the drum and dome
  out.push(cylinder(stone, c, c, 0.55, 0.93, 1.3, 32));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    out.push(cylinder(stone, c + Math.cos(a) * 0.58, c + Math.sin(a) * 0.58, 0.03, 0.95, 1.3, 8));
  }
  out.push(block(stone, c - 0.62, c - 0.62, c + 0.62, c + 0.62, 1.3, 1.33));
  out.push(dome(COPPER, c, c, 0.58, 1.33, 1.05));
  out.push(cylinder(stone, c, c, 0.07, 1.92, 2.1, 10), dome(GOLD, c, c, 0.08, 2.1, 1.4));
  out.push(...banner(b, 2.6, 0.55, 0.93, 0.45));
  return out;
}

/** Industrial: a palace of iron and glass: a long vaulted nave and transept under a glass dome. */
function glassPalace(b: B, n: number): Parts {
  const c = n / 2;
  const out: Parts = [block(M.paving('#b7ae9b'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.012)];
  const glass = M.curtain('#9fc2cf');
  const vault = (alongX: boolean, a0: number, a1: number, w: number, h: number): void => {
    // walls of glass in iron frames, then a barrel vault
    if (alongX) {
      out.push(block(glass, a0, c - w, a1, c + w, 0, h));
      for (let x = a0; x <= a1 + 1e-6; x += 0.16) out.push(block(IRON, x - 0.008, c - w - 0.005, x + 0.008, c + w + 0.005, 0, h));
      const v = cylinder(glass, 0, 0, w, -(a1 - a0) / 2, (a1 - a0) / 2, 20);
      v.geometry.rotateZ(Math.PI / 2);
      v.geometry.translate((a0 + a1) / 2, h, c);
      out.push(v);
      for (let x = a0; x <= a1 + 1e-6; x += 0.16) {
        const r = cylinder(IRON, 0, 0, w + 0.006, -0.008, 0.008, 20);
        r.geometry.rotateZ(Math.PI / 2);
        r.geometry.translate(x, h, c);
        out.push(r);
      }
    } else {
      out.push(block(glass, c - w, a0, c + w, a1, 0, h));
      for (let z = a0; z <= a1 + 1e-6; z += 0.16) out.push(block(IRON, c - w - 0.005, z - 0.008, c + w + 0.005, z + 0.008, 0, h));
      const v = cylinder(glass, 0, 0, w, -(a1 - a0) / 2, (a1 - a0) / 2, 20);
      v.geometry.rotateX(Math.PI / 2);
      v.geometry.translate(c, h, (a0 + a1) / 2);
      out.push(v);
    }
  };
  // aisles, low, then the high nave and transept
  out.push(block(glass, 0.15, c - 0.75, n - 0.15, c + 0.75, 0, 0.32));
  for (let x = 0.15; x <= n - 0.15 + 1e-6; x += 0.16) out.push(block(IRON, x - 0.007, c + 0.745, x + 0.007, c + 0.755, 0, 0.32));
  out.push(block(IRON, 0.15, c - 0.76, n - 0.15, c + 0.76, 0.32, 0.34));
  vault(true, 0.15, n - 0.15, 0.4, 0.55);
  vault(false, 0.3, n - 0.3, 0.38, 0.6);
  out.push(cylinder(IRON, c, c, 0.42, 0.6, 0.98, 24), dome(glass, c, c, 0.42, 0.98, 1.0));
  out.push(cylinder(IRON, c, c, 0.04, 1.38, 1.5, 8));
  for (const [x, z] of [
    [0.2, c],
    [n - 0.2, c],
  ] as const)
    out.push(...banner(b, x, z, 0.95, 0.4, 0.18));
  // fountains and lawns in front
  out.push(block(M.leaves('#5e8a3e'), 0.2, 2.45, 2.8, 2.85, 0, 0.03));
  out.push(cylinder(M.stone('#cfc6b4'), 1.0, 2.62, 0.12, 0, 0.06, 16), cylinder(M.flat('#7fb2c8', 0.1, 0.3), 1.0, 2.62, 0.1, 0.05, 0.065, 16));
  out.push(cylinder(M.stone('#cfc6b4'), 2.0, 2.62, 0.12, 0, 0.06, 16), cylinder(M.flat('#7fb2c8', 0.1, 0.3), 2.0, 2.62, 0.1, 0.05, 0.065, 16));
  return out;
}

/** Modern: a space centre: a rocket on its pad beside the service tower, the assembly hall and a dish. */
function spaceCentre(b: B, n: number): Parts {
  const out: Parts = [block(M.concrete('#b9b5ab'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.02)];
  const conc = M.concrete('#d9d5cb');
  // the assembly hall: a tall box with a flag stripe
  out.push(block(conc, 0.2, 0.2, 1.1, 1.0, 0, 1.2), block(M.flat('#3b4f74', 0.6), 0.2, 1.0, 1.1, 1.005, 0.95, 1.12));
  out.push(block(DARK, 0.45, 0.995, 0.85, 1.01, 0, 0.8));
  out.push(block(b.team, 1.1, 0.25, 1.105, 0.95, 0.9, 1.12));
  // the pad and flame trench
  const px = 2.0;
  const pz = 1.65;
  out.push(block(conc, px - 0.5, pz - 0.5, px + 0.5, pz + 0.5, 0, 0.12), block(DARK, px - 0.12, pz + 0.12, px + 0.12, pz + 0.52, 0.1, 0.125));
  // the service tower: a red lattice
  const red = M.flat('#b8442f', 0.6, 0.3);
  const tx = px - 0.34;
  for (const [x, z] of [
    [tx - 0.08, pz - 0.08],
    [tx + 0.08, pz - 0.08],
    [tx - 0.08, pz + 0.08],
    [tx + 0.08, pz + 0.08],
  ] as const)
    out.push(block(red, x - 0.012, z - 0.012, x + 0.012, z + 0.012, 0.12, 2.0));
  for (let y = 0.25; y < 2.0; y += 0.16) out.push(block(red, tx - 0.09, pz - 0.09, tx + 0.09, pz + 0.09, y, y + 0.015));
  for (const y of [0.9, 1.5]) out.push(block(red, tx, pz - 0.02, px - 0.05, pz + 0.02, y, y + 0.03));
  // the rocket: white stages, the owner's band, a nose cone and boosters
  out.push(cylinder(WHITE, px, pz, 0.11, 0.12, 1.55, 18), cylinder(b.team, px, pz, 0.112, 0.95, 1.05, 18));
  out.push(cylinder(WHITE, px, pz, 0.09, 1.55, 1.95, 18, 0.08), cone(WHITE, px, pz, 0.08, 1.95, 0.25, 18));
  for (const [dx, dz] of [
    [0.15, 0],
    [-0.15, 0],
    [0, 0.15],
  ] as const)
    out.push(cylinder(M.flat('#e7e2d6', 0.6), px + dx, pz + dz, 0.05, 0.12, 0.85, 12), cone(M.flat('#e7e2d6', 0.6), px + dx, pz + dz, 0.05, 0.85, 0.1, 12));
  out.push(block(DARK, px - 0.02, pz + 0.105, px + 0.02, pz + 0.115, 1.2, 1.5));
  // a dish antenna
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 8, 0, Math.PI * 2, 0, Math.PI / 3.2), WHITE.mat);
  dish.rotation.x = -0.9;
  dish.rotation.z = 0.4;
  dish.position.set(0.55, 0.62, 2.25);
  out.push(dish, cylinder(conc, 0.55, 2.25, 0.05, 0, 0.45, 10), block(conc, 0.4, 2.1, 0.7, 2.4, 0, 0.08));
  out.push(...banner(b, 1.2, 2.6, 0, 0.6));
  return out;
}

/** Information: an orbital elevator: a ring station on the ground, its tether rising out of sight. */
function orbitalElevator(b: B, n: number): Parts {
  const c = n / 2;
  const out: Parts = [block(M.concrete('#cdcac2'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.02)];
  const conc = M.concrete('#e4e2dc');
  const glow = M.glow('#8fd8ff', 2.2);
  // the hexagonal base station
  const hex = (r: number): [number, number][] => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r]);
    }
    return pts;
  };
  out.push(plate(conc, hex(1.3), 0.02, 0.16), plate(M.curtain('#6d9fb6'), hex(1.05), 0.18, 0.22), plate(conc, hex(0.85), 0.4, 0.06));
  // glass domes round the station
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    out.push(dome(M.curtain('#8bb5c6'), c + Math.cos(a) * 1.0, c + Math.sin(a) * 1.0, 0.18, 0.18, 0.9));
  }
  // the anchor and the tether: glowing rings climbing it
  out.push(cylinder(conc, c, c, 0.3, 0.46, 0.75, 24, 0.12));
  out.push(cylinder(M.flat('#5c6670', 0.4, 0.6), c, c, 0.035, 0.75, 4.6, 10));
  for (let y = 1.0; y < 4.6; y += 0.55) out.push(cylinder(glow, c, c, 0.07, y, y + 0.025, 12));
  // a climber pod on its way up
  out.push(cylinder(WHITE, c, c, 0.12, 2.3, 2.5, 12), cylinder(b.team, c, c, 0.125, 2.38, 2.42, 12));
  out.push(...banner(b, c + 1.1, c - 0.6, 0.18, 0.5));
  return out;
}

export const wonder: Builder = (b, n) => {
  switch (b.age) {
    case 0:
      return megaliths(b, n);
    case 1:
      return amphitheatre(b, n);
    case 2:
      return cathedral(b, n);
    case 3:
      return starFort(b, n);
    case 4:
      return exchange(b, n);
    case 5:
      return glassPalace(b, n);
    case 6:
      return spaceCentre(b, n);
    default:
      return orbitalElevator(b, n);
  }
};

