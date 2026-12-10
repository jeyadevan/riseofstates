/**
 * Modelled unit figures: jointed soldiers, horses and riders, siege engines
 * and wagons, and from the Industrial Age tanks, guns, lorries and aircraft —
 * rendered per pose and per screen heading (turned in the studio, so the
 * sunlight falls from the same side whichever way they face). Rendering is
 * lazy and budgeted per frame; until a figure is ready the nearest heading
 * already drawn, or else the painted sprite, stands in.
 */
import * as THREE from 'three';
import type { UnitKind } from '../../sim/types';
import { palette } from '../colors';
import { mix, type Sprite } from '../art/paint';
import type { Pose } from '../art/units';
import * as M from './materials';
import type { Surface } from './materials';
import { block, cone, cylinder, group, plate, profile, rodX, sym } from './kit';
import { studio } from './studio';
import { shipModel } from './ships3d';
import { packMule } from './rare3d';
import { airborne, FIGURE_SCALE, headingsOf, ROTOR } from './figures';
import { NAVAL_UNITS } from '../../sim/types';

/**
 * Rendered figures, most recently used last. The cache holds at most
 * CACHE_BYTES of pixels; the least recently used figures are dropped (and
 * re-rendered if they are wanted again).
 */
const cache = new Map<string, Sprite>();
const CACHE_BYTES = 160 * 1024 * 1024;
let cacheBytes = 0;
/**
 * Figure rendering is budgeted in time: each frame earns BUDGET_MS of
 * rendering (banked up to BANK_MS), and each render is paid for by what it
 * actually took. A render and its read-back can take tens of milliseconds on
 * a slow GPU; the debt is then paid off over the following frames, so the
 * frame rate holds while figures fill in (stand-ins are drawn meanwhile).
 * At most MAX_RENDERS a frame. Reset by the renderer each frame.
 */
const MAX_RENDERS = 4;
const BUDGET_MS = 4;
const BANK_MS = 12;
let budget = MAX_RENDERS;
let credit = BANK_MS;

export function resetUnitBudget(n = MAX_RENDERS): void {
  budget = n;
  credit = Math.min(BANK_MS, credit + BUDGET_MS);
}

/** Engines without crew to animate: their walk poses are their standing one. */
function vehicle(kind: UnitKind, age: number): boolean {
  if (kind === 'antiAir') return age >= 6;
  return ((kind === 'cavalry' || kind === 'general' || kind === 'supply' || kind === 'caravan' || kind === 'factor') && age >= 5) || (kind === 'siege' && age >= 6);
}

/** Aircraft hold one pose; a missile has two looks: on its stand, and in flight. */
function normalPose(kind: UnitKind, pose: Pose, age: number): Pose {
  if (kind === 'missile') return pose === 0 ? 0 : 1;
  if (kind === 'fighter' || kind === 'bomber' || kind === 'helicopter' || NAVAL_UNITS.has(kind) || vehicle(kind, age)) return pose === 3 ? 3 : 0;
  return pose;
}

/**
 * The model's turn (about its vertical axis) to face screen heading `dir`
 * of `n`: heading 0 is screen-right, counting clockwise. Models face +x; a
 * screen direction is taken back through the isometric projection to the
 * ground.
 */
function yawFor(dir: number, n: number): number {
  const a = (dir / n) * Math.PI * 2;
  const sx = Math.cos(a);
  const sy = Math.sin(a);
  const dx = (sx / 32 + sy / 16) / 2;
  const dy = (sy / 16 - sx / 32) / 2;
  return -Math.atan2(dy, dx);
}

function keyOf(kind: UnitKind, owner: number, pose: Pose, age: number, dir: number): string {
  return `${kind}|${owner}|${pose}|${age}|${dir}`;
}

function touch(key: string): Sprite | undefined {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}

/**
 * The modelled sprite for a unit facing screen heading `dir` (of
 * `headingsOf(kind)`). If it is not rendered yet and this frame's budget is
 * spent, the nearest heading (or the standing pose) already rendered stands
 * in; null if there is none (the caller draws the painted sprite).
 */
export function unitSprite3d(kind: UnitKind, owner: number, pose: Pose, age: number, dir: number, force = false): Sprite | null {
  const p = normalPose(kind, pose, age);
  const n = headingsOf(kind);
  const d = ((dir % n) + n) % n;
  const key = keyOf(kind, owner, p, age, d);
  const hit = touch(key);
  if (hit) return hit;
  if (!force && (budget <= 0 || credit <= 0)) {
    for (let k = 1; k <= n / 2; k++)
      for (const dd of [d + k, d - k]) {
        const near = cache.get(keyOf(kind, owner, p, age, (dd + n) % n));
        if (near) return near;
      }
    return p !== 0 ? (cache.get(keyOf(kind, owner, 0, age, d)) ?? null) : null;
  }
  const st = studio();
  if (!st) return null;
  budget--;
  const t0 = performance.now();
  const fig = figure(kind, owner, p, age);
  fig.rotation.y = yawFor(d, n);
  fig.scale.setScalar(FIGURE_SCALE);
  const root = new THREE.Group();
  root.add(fig);
  const raw = airborne(kind, p)
    ? st.render(root, 128, 84, 64, 54, false, true, 3)
    : NAVAL_UNITS.has(kind)
      ? st.render(root, SHIP_W, SHIP_H, SHIP_AX, SHIP_AY, true, true, 3)
      : st.render(root, 80, 74, 40, 58, true, true, 3);
  const s = finish(raw);
  credit -= performance.now() - t0;
  cache.set(key, s);
  cacheBytes += s.canvas.width * s.canvas.height * 4;
  while (cacheBytes > CACHE_BYTES && cache.size > 1) {
    const oldest = cache.keys().next().value as string;
    const o = cache.get(oldest);
    cache.delete(oldest);
    if (o) cacheBytes -= o.canvas.width * o.canvas.height * 4;
  }
  return s;
}

/** Ship sprites are larger than soldiers: canvas size and the waterline anchor. */
export const SHIP_W = 170;
export const SHIP_H = 120;
export const SHIP_AX = 85;
export const SHIP_AY = 80;

/**
 * Finish a rendered figure in one read of its pixels: draw a thin dark rim
 * round its solid pixels (not its soft shadow), so small soldiers read
 * clearly against grass and each other, and trim it to what is visible
 * (most of the canvas is empty), keeping its anchor.
 */
function finish(s: Sprite): Sprite {
  const c = s.canvas;
  const ctx = c.getContext('2d');
  if (!ctx) return s;
  const w = c.width;
  const h = c.height;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = (d[i * 4 + 3] ?? 0) > 200 ? 1 : 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      const n = (solid[i - 1] ?? 0) + (solid[i + 1] ?? 0) + (solid[i - w] ?? 0) + (solid[i + w] ?? 0);
      if (!n) continue;
      // blend a dark rim over whatever is there (usually nothing or shadow)
      const o = i * 4;
      const a0 = (d[o + 3] ?? 0) / 255;
      const a = Math.min(0.5, 0.18 * n);
      const outA = a + a0 * (1 - a);
      for (let k = 0; k < 3; k++) d[o + k] = ((22 * a + (d[o + k] ?? 0) * a0 * (1 - a)) / Math.max(outA, 1e-3)) | 0;
      d[o + 3] = (outA * 255) | 0;
    }
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if ((d[(y * w + x) * 4 + 3] ?? 0) < 3) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  if (x1 < 0) {
    ctx.putImageData(img, 0, 0);
    return s;
  }
  x0 = Math.max(0, x0 - 1);
  y0 = Math.max(0, y0 - 1);
  const cw = Math.min(w, x1 + 2) - x0;
  const ch = Math.min(h, y1 + 2) - y0;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d')?.putImageData(img, -x0, -y0, x0, y0, cw, ch);
  const kx = w / s.w;
  const ky = h / s.h;
  return { canvas: out, w: cw / kx, h: ch / ky, ax: s.ax - x0 / kx, ay: s.ay - y0 / ky };
}

const SKIN = M.flat('#c98f66', 0.7);
const LEATHER = M.flat('#5e4330', 0.8);
const WOOD = M.flat('#7a5636', 0.75);
const IRON = M.flat('#a3a9b0', 0.35, 0.75);
const BRONZE = M.flat('#b08a4a', 0.4, 0.7);
const DARKCLOTH = M.flat('#3d342c', 0.9);
const LINEN = M.flat('#d9ccb0', 0.9);
const GUNMETAL = M.flat('#2f3236', 0.4, 0.7);
const RUBBER = M.flat('#232220', 0.9);
const FLASH = M.glow('#ffd47a', 3);
const SPYCOAT = M.flat('#34312e', 0.85);

/** Trousers by age: Enlightenment breeches, Industrial khaki, Modern olive, Information black. */
const LEGS = ['#3d342c', '#3d342c', '#3d342c', '#3d342c', '#e5dfcf', '#8b7f58', '#4f5a3b', '#2b2f34'];
/** Vehicle paint by age, from the Industrial Age. */
const HULL = ['#5d6338', '#5d6338', '#5d6338', '#5d6338', '#5d6338', '#5d6338', '#6f6c4c', '#58626d'];

interface Kit {
  team: Surface;
  teamDark: Surface;
  teamLight: Surface;
  /** Bright team paint for vehicles and markings. */
  mark: Surface;
  pose: Pose;
  age: number;
  metal: Surface;
  legs: Surface;
  hull: Surface;
}

function figure(kind: UnitKind, owner: number, pose: Pose, age: number): THREE.Group {
  const pal = palette(owner);
  // from the Industrial Age the team colour is a uniform: dulled towards field grey
  const tunic = age >= 5 ? mix(pal.fill, '#5a5a3c', 0.25) : pal.fill;
  const k: Kit = {
    team: M.flat(tunic, 0.8),
    teamDark: M.flat(pal.dark, 0.8),
    teamLight: M.flat(pal.light, 0.8),
    mark: M.flat(pal.fill, 0.55, 0.15),
    pose,
    age,
    metal: age <= 1 ? BRONZE : IRON,
    legs: M.flat(LEGS[age] ?? '#3d342c', 0.9),
    hull: M.steel(HULL[age] ?? '#5d6338'),
  };
  switch (kind) {
    case 'citizen':
      return person(k, 'citizen');
    case 'light':
      return person(k, age >= 4 ? 'rifle' : 'spear');
    case 'heavy':
      return person(k, age >= 6 ? 'tube' : age === 5 ? 'atrifle' : age === 4 ? 'grenadier' : 'heavy');
    case 'ranged':
      return person(k, age >= 5 ? 'mg' : age === 4 ? 'longrifle' : age === 3 ? 'musket' : 'bow');
    case 'cavalry':
      return age >= 5 ? tank(k) : rider(k, 'cavalry');
    case 'general':
      return age >= 5 ? jeep(k) : rider(k, 'general');
    case 'scout':
      return age >= 5 ? jeep(k, false) : rider(k, 'scout');
    case 'spy':
      return person(k, 'spy');
    case 'siege':
      return age >= 7 ? rocketTruck(k) : age === 6 ? spg(k) : age === 5 ? fieldGun(k) : engine(k);
    case 'supply':
      return age >= 5 ? truck(k) : wagon(k);
    case 'caravan':
      return caravan(k);
    case 'factor':
      return age >= 5 ? deliveryVan(k) : packMule(person(k, 'citizen'));
    case 'fighter':
      return age >= 7 ? stealthFighter(k) : age === 6 ? jetFighter(k) : biplane(k);
    case 'bomber':
      return age >= 7 ? flyingWing(k) : jetBomber(k);
    case 'helicopter':
      return gunship(k);
    case 'antiAir':
      return k.age >= 7 ? missileTruck(k) : k.age === 6 ? flakTrack(k) : flakGun(k);
    case 'missile':
      return missile(k);
    case 'warship':
    case 'battleship':
    case 'submarine':
    case 'fishingBoat':
    case 'transport':
    case 'merchant':
      return shipModel(kind, { team: pal.fill, dark: pal.dark, light: pal.light, age, act: pose === 3 });
  }
}

/** A limb: a capsule-ish cylinder from a joint, hanging down then rotated about z (forward swing). */
function limb(s: Surface, r: number, len: number, swing: number, x: number, y: number, z: number): THREE.Mesh {
  const m = cylinder(s, 0, 0, r, -len, 0, 7, r * 1.1);
  m.geometry.rotateZ(swing);
  m.geometry.translate(x, y, z);
  return m;
}

type Role = 'citizen' | 'spear' | 'heavy' | 'bow' | 'musket' | 'rifle' | 'longrifle' | 'grenadier' | 'atrifle' | 'mg' | 'tube' | 'officer' | 'spy' | 'scout';

/** Roles that carry a long gun at the shoulder. */
const LONG_GUN: Partial<Record<Role, { len: number; r: number }>> = {
  musket: { len: 0.46, r: 0.012 },
  rifle: { len: 0.4, r: 0.011 },
  longrifle: { len: 0.5, r: 0.011 },
  grenadier: { len: 0.46, r: 0.012 },
  atrifle: { len: 0.62, r: 0.014 },
};

/**
 * A standing figure facing +x, feet at the origin, about 0.52 units tall to
 * the crown. Pose 1/2 stride, pose 3 acts (thrust, draw, swing, fire).
 */
function person(k: Kit, role: Role, mounted = false): THREE.Group {
  const g = new THREE.Group();
  const walk = k.pose === 1 ? 1 : k.pose === 2 ? -1 : 0;
  const act = k.pose === 3;
  const hip = 0.22;
  const sh = 0.4;
  const bulk = role === 'heavy' || (role === 'tube' && k.age >= 7) ? 1.18 : 1;
  const citizen = role === 'citizen';
  const spy = role === 'spy';
  const scout = role === 'scout';
  const tunic = citizen ? (k.age >= 5 ? M.flat('#c9c2b2', 0.9) : LINEN) : spy ? SPYCOAT : scout ? k.teamLight : k.team;
  if (!mounted) {
    const legs = citizen ? (k.age >= 5 ? M.flat('#3e4f66', 0.9) : LEATHER) : k.age >= 4 ? k.legs : DARKCLOTH;
    g.add(limb(legs, 0.026 * bulk, hip, walk * 0.42, 0, hip, 0.045), limb(legs, 0.026 * bulk, hip, -walk * 0.42, 0, hip, -0.045));
    const fx = Math.sin(walk * 0.42) * hip;
    const boot = k.age >= 4 && !citizen ? M.flat('#1f1c1a', 0.6) : LEATHER;
    g.add(block(boot, fx - 0.03, 0.027, fx + 0.05, 0.063, 0, 0.028), block(boot, -fx - 0.03, -0.063, -fx + 0.05, -0.027, 0, 0.028));
  }
  // body: a slightly tapered tunic with a skirt
  g.add(cylinder(tunic, 0, 0, 0.068 * bulk, hip - 0.04, hip + 0.06, 10, 0.06 * bulk));
  g.add(cylinder(tunic, 0, 0, 0.056 * bulk, hip + 0.06, sh, 10, 0.07 * bulk));
  if (citizen) g.add(cylinder(k.team, 0, 0, 0.06, hip + 0.06, hip + 0.09, 10));
  if (spy) {
    // a long coat to the shins, and a collar in the team's colour
    g.add(cylinder(SPYCOAT, 0, 0, 0.074, hip - 0.13, hip - 0.03, 10, 0.066));
    g.add(cylinder(k.team, 0, 0, 0.052, sh - 0.03, sh + 0.005, 10, 0.06));
  }
  if (scout) g.add(cylinder(LEATHER, 0, 0, 0.06, hip + 0.1, hip + 0.13, 10)); // a sash and satchel strap
  if (k.age < 4 && (role === 'heavy' || (role === 'spear' && k.age >= 2))) {
    g.add(cylinder(k.metal, 0, 0, 0.06 * bulk, hip + 0.1, sh - 0.01, 10, 0.074 * bulk));
  }
  if (!citizen && !spy && !scout && k.age === 4 && !mounted) {
    // white cross-belts over the coat
    for (const sgn of [1, -1]) {
      const belt = block(LINEN, -0.006, -0.008, 0.006, 0.008, -0.1, 0.1);
      belt.geometry.rotateX(sgn * 0.75);
      belt.geometry.translate(0.06, hip + 0.1, 0);
      g.add(belt);
    }
  }
  if (!citizen && !spy && !scout && k.age >= 6) {
    // load-bearing vest (Modern) or armour plate (Information)
    const vest = k.age >= 7 ? M.flat('#30353b', 0.5, 0.3) : M.flat('#4a5236', 0.9);
    g.add(cylinder(vest, 0, 0, 0.062 * bulk, hip + 0.08, sh - 0.02, 10, 0.075 * bulk));
  }
  // head and headgear
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), SKIN.mat);
  head.position.set(0.005, sh + 0.065, 0);
  g.add(head);
  g.add(headgear(k, role, sh + 0.065, mounted));
  // arms
  const arm = tunic;
  let rs = walk * -0.35;
  let ls = walk * 0.35;
  if (role === 'spear' || role === 'heavy') rs = act ? 1.45 : 0.55;
  if (role === 'bow') {
    rs = act ? 1.35 : 0.4;
    ls = act ? 1.55 : 0.2;
  }
  if (LONG_GUN[role]) rs = ls = act ? 1.45 : 0.6;
  if (role === 'mg') rs = ls = act ? 1.15 : 0.95;
  if (role === 'tube') rs = ls = 1.35;
  if (role === 'officer') rs = act ? 1.6 : 0.3;
  if (spy) {
    rs = act ? 1.2 : walk * -0.2;
    ls = walk * 0.2;
  }
  if (scout) rs = 2.5; // the spyglass raised to the eye
  if (citizen) rs = act ? 2.4 : 0.3;
  g.add(limb(arm, 0.021 * bulk, 0.17, rs, 0, sh - 0.005, 0.075 * bulk), limb(arm, 0.021 * bulk, 0.17, ls, 0, sh - 0.005, -0.075 * bulk));
  const hand = (sw: number, side: number): [number, number, number] => [Math.sin(sw) * 0.17, sh - Math.cos(sw) * 0.17, side * 0.075 * bulk];
  const [rx, ry, rz] = hand(rs, 1);
  const [lx, ly, lz] = hand(ls, -1);
  const gun = LONG_GUN[role];
  if (gun) {
    const tilt = act ? Math.PI / 2 : 0.25;
    const stock = role === 'musket' || role === 'grenadier' ? WOOD : M.flat('#4a3a2c', 0.7);
    const g0 = cylinder(stock, 0, 0, gun.r, -0.18, 0.06, 6, gun.r * 0.8);
    const g1 = cylinder(role === 'musket' ? WOOD : GUNMETAL, 0, 0, gun.r * 0.7, 0.06, gun.len - 0.18, 6);
    for (const m of [g0, g1]) {
      m.geometry.rotateZ(-tilt);
      m.geometry.translate(rx, ry + 0.02, (rz + lz) / 2);
      g.add(m);
    }
    const tipL = gun.len - 0.18;
    const tx = rx + Math.sin(tilt) * tipL;
    const ty = ry + 0.02 + Math.cos(tilt) * tipL;
    if (role === 'grenadier') {
      const bay = cylinder(IRON, 0, 0, 0.004, tipL, tipL + 0.09, 4, 0.001);
      bay.geometry.rotateZ(-tilt);
      bay.geometry.translate(rx, ry + 0.02, (rz + lz) / 2);
      g.add(bay);
    }
    if (role === 'atrifle') g.add(bipod(tx - 0.08, ty, (rz + lz) / 2));
    if (act && k.age >= 3) g.add(flash(tx + 0.03, ty, (rz + lz) / 2, 0.035));
  }
  switch (role) {
    case 'spear': {
      const len = 0.62;
      const tilt = act ? Math.PI / 2 - 0.05 : 0.18;
      const sp = cylinder(WOOD, 0, 0, 0.009, -len * 0.35, len * 0.65, 5);
      sp.geometry.rotateZ(-tilt);
      sp.geometry.translate(rx, ry, rz);
      const tip = cylinder(k.metal, 0, 0, 0.0, len * 0.65, len * 0.75, 5, 0.018);
      tip.geometry.rotateZ(-tilt);
      tip.geometry.translate(rx, ry, rz);
      g.add(sp, tip);
      g.add(shield(k, lx + 0.02, ly + 0.02, lz - 0.02, 0.085, k.age >= 2));
      break;
    }
    case 'heavy': {
      const sw = cylinder(IRON, 0, 0, 0.012, 0, 0.22, 5, 0.006);
      sw.geometry.rotateZ(-(act ? 1.9 : 0.5));
      sw.geometry.translate(rx, ry, rz);
      g.add(sw);
      if (k.age < 4) g.add(shield(k, lx + 0.03, ly + 0.03, lz - 0.03, 0.11, true));
      break;
    }
    case 'bow': {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.008, 5, 16, Math.PI * 0.9), WOOD.mat);
      bow.rotation.z = Math.PI / 2 - Math.PI * 0.45;
      bow.position.set(lx - 0.1, ly, lz);
      g.add(bow);
      g.add(cylinder(LEATHER, -0.07, -0.04, 0.03, sh - 0.2, sh - 0.02, 6));
      break;
    }
    case 'mg': {
      // a machine gun held at the hip: receiver, barrel jacket, ammunition box
      const y = (ry + ly) / 2 + 0.01;
      const z = (rz + lz) / 2;
      const x = (rx + lx) / 2;
      const rail = k.age >= 7;
      g.add(block(GUNMETAL, x - 0.09, z - 0.025, x + 0.05, z + 0.025, y - 0.03, y + 0.025));
      g.add(rodX(rail ? M.flat('#3a4048', 0.3, 0.8) : GUNMETAL, x + 0.05, x + 0.3, y, z, rail ? 0.018 : 0.014));
      if (rail) g.add(rodX(M.glow('#62e6ff', 2), x + 0.06, x + 0.28, y + 0.016, z, 0.005));
      g.add(block(M.flat('#4a5236', 0.8), x - 0.06, z + 0.025, x + 0.01, z + 0.06, y - 0.06, y - 0.005));
      if (act) g.add(flash(x + 0.33, y, z, 0.045));
      break;
    }
    case 'tube': {
      // a launcher on the shoulder
      const y = sh + 0.035;
      const z = 0.06;
      const smart = k.age >= 7;
      g.add(rodX(smart ? M.flat('#3a4048', 0.4, 0.6) : M.flat('#4f5a36', 0.7), -0.2, 0.2, y, z, smart ? 0.034 : 0.028));
      g.add(block(GUNMETAL, -0.02, z - 0.01, 0.04, z + 0.01, y - 0.07, y - 0.02));
      if (smart) g.add(block(M.glow('#ff5a4a', 2), 0.19, z - 0.012, 0.205, z + 0.012, y - 0.012, y + 0.012));
      if (act) {
        g.add(flash(0.24, y, z, 0.05));
        // the back-blast
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), M.flat('#d8d4cc', 1).mat);
        puff.position.set(-0.27, y, z);
        g.add(puff);
      }
      break;
    }
    case 'scout': {
      // a brass spyglass held up to the eye, pointing ahead
      g.add(rodX(GOLDEN, rx - 0.02, rx + 0.16, ry + 0.01, rz - 0.03, 0.014));
      break;
    }
    case 'officer': {
      // binoculars or a raised arm
      g.add(block(GUNMETAL, rx - 0.02, rz - 0.02, rx + 0.02, rz + 0.02, ry - 0.02, ry + 0.02));
      break;
    }
    case 'citizen': {
      const handle = cylinder(WOOD, 0, 0, 0.008, -0.04, 0.2, 5);
      handle.geometry.rotateZ(-(act ? 2.6 : 0.4));
      handle.geometry.translate(rx, ry, rz);
      const headB = block(IRON, -0.03, -0.006, 0.03, 0.006, 0.17, 0.22);
      headB.geometry.rotateZ(-(act ? 2.6 : 0.4));
      headB.geometry.translate(rx, ry, rz);
      g.add(handle, headB);
      break;
    }
    default:
      break;
  }
  return g;
}

/** A bright muzzle flash. */
function flash(x: number, y: number, z: number, r: number): THREE.Object3D {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), FLASH.mat);
  m.scale.set(1.6, 0.8, 0.8);
  m.position.set(x, y, z);
  return m;
}

function bipod(x: number, y: number, z: number): THREE.Object3D {
  const out = new THREE.Group();
  for (const sz of [1, -1]) {
    const leg = cylinder(GUNMETAL, 0, 0, 0.004, -0.09, 0, 4);
    leg.geometry.rotateX(sz * 0.35);
    leg.geometry.translate(x, y, z);
    out.add(leg);
  }
  return out;
}

function headgear(k: Kit, role: Role, y: number, mounted: boolean): THREE.Object3D {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, s: Surface, x: number, yy: number, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, s.mat);
    m.position.set(x, yy, z);
    g.add(m);
    return m;
  };
  if (role === 'scout') {
    // a soft felt cap with a feather in the team's colour
    add(new THREE.SphereGeometry(0.056, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), M.flat('#6b5236', 0.9), 0, y + 0.012);
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.006, 14), M.flat('#5e4830', 0.9), 0, y + 0.014);
    const plume = add(new THREE.ConeGeometry(0.012, 0.1, 6), k.team, -0.04, y + 0.07, 0.03);
    plume.rotation.z = 0.7;
    return g;
  }
  if (role === 'spy') {
    // a wide-brimmed hat pulled low
    add(new THREE.CylinderGeometry(0.088, 0.088, 0.008, 16), M.flat('#26221f', 0.85), 0, y + 0.02);
    add(new THREE.CylinderGeometry(0.044, 0.052, 0.05, 12), M.flat('#26221f', 0.85), 0, y + 0.045);
    add(new THREE.CylinderGeometry(0.053, 0.053, 0.01, 12), k.teamDark, 0, y + 0.03);
    return g;
  }
  if (role === 'citizen') {
    if (k.age >= 6) {
      // a hard hat
      add(new THREE.SphereGeometry(0.056, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), M.flat('#e0b530', 0.5), 0, y + 0.01);
      add(new THREE.CylinderGeometry(0.068, 0.068, 0.008, 14), M.flat('#d2a82a', 0.5), 0.008, y + 0.012);
    } else if (k.age === 5) {
      add(new THREE.CylinderGeometry(0.056, 0.058, 0.03, 12), M.flat('#4a4440', 0.9), 0, y + 0.035);
      add(new THREE.BoxGeometry(0.05, 0.006, 0.07), M.flat('#3e3834', 0.9), 0.05, y + 0.024);
    } else add(new THREE.ConeGeometry(0.075, 0.05, 12), M.flat('#c9b07a', 0.9), 0, y + 0.05);
    return g;
  }
  if (k.age >= 7) {
    add(new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), M.flat('#2c3137', 0.4, 0.4), 0, y + 0.004);
    add(new THREE.BoxGeometry(0.02, 0.022, 0.08), M.glow('#5fe2ff', 1.8), 0.05, y - 0.002);
    return g;
  }
  if (k.age === 6) {
    add(new THREE.SphereGeometry(0.062, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), M.flat('#4c5634', 0.85), 0, y + 0.004);
    return g;
  }
  if (k.age === 5) {
    // a dished steel helmet
    add(new THREE.SphereGeometry(0.052, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), M.flat('#5a6040', 0.7, 0.2), 0, y + 0.014);
    add(new THREE.CylinderGeometry(0.085, 0.085, 0.008, 16), M.flat('#555b3c', 0.7, 0.2), 0, y + 0.016);
    return g;
  }
  if (k.age === 4) {
    if (role === 'grenadier') {
      // a tall mitre cap in team colour with a brass plate
      add(new THREE.ConeGeometry(0.05, 0.14, 12), k.team, 0, y + 0.09);
      add(new THREE.BoxGeometry(0.008, 0.07, 0.06), GOLDEN, 0.045, y + 0.06);
    } else if (mounted) {
      // a hussar's shako
      add(new THREE.CylinderGeometry(0.05, 0.045, 0.09, 12), M.flat('#2a2522', 0.8), 0, y + 0.07);
      add(new THREE.SphereGeometry(0.018, 8, 6), k.teamLight, 0.02, y + 0.12);
    } else {
      // a cocked hat
      const hat = add(new THREE.CylinderGeometry(0.08, 0.08, 0.016, 3), M.flat('#24211f', 0.85), 0, y + 0.04);
      hat.rotation.y = Math.PI / 6;
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.04, 12), M.flat('#24211f', 0.85), 0, y + 0.055);
    }
    return g;
  }
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), k.metal.mat);
  helm.position.set(0, y + 0.008, 0);
  g.add(helm);
  if (k.age === 1 && role !== 'bow') {
    // a crest
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.016), k.team.mat);
    crest.position.set(-0.01, y + 0.07, 0);
    g.add(crest);
  }
  if (k.age === 3) {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 14), (role === 'musket' ? DARKCLOTH : k.metal).mat);
    brim.position.set(0, y + 0.015, 0);
    g.add(brim);
  }
  return g;
}

const GOLDEN = M.flat('#c9a243', 0.4, 0.6);

function shield(k: Kit, x: number, y: number, z: number, r: number, round: boolean): THREE.Object3D {
  const geo = round ? new THREE.CylinderGeometry(r, r, 0.014, 16) : new THREE.BoxGeometry(r * 1.1, 0.014, r * 1.8);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, k.team.mat);
  m.position.set(x, y - 0.05, z - 0.01);
  m.rotation.y = 0.5;
  const boss = new THREE.Mesh(new THREE.SphereGeometry(r * 0.25, 8, 6), k.metal.mat);
  boss.position.set(x + 0.004, y - 0.05, z - 0.02);
  const gr = new THREE.Group();
  gr.add(m, boss);
  return gr;
}

const HORSE = [M.flat('#6b4a32', 0.7), M.flat('#3f2d22', 0.7), M.flat('#8a6a4e', 0.7), M.flat('#d8d0c2', 0.7)];
const SCOUT_HORSE = M.flat('#a88a5e', 0.7);

/** A horse facing +x, hooves at y = 0. */
function horse(k: Kit, coat: Surface, gait: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), coat.mat);
  body.scale.set(2.0, 1.0, 0.95);
  body.position.set(0, 0.3, 0);
  g.add(body);
  const neck = cylinder(coat, 0, 0, 0.05, 0, 0.2, 8, 0.04);
  neck.geometry.rotateZ(-0.6);
  neck.geometry.translate(0.16, 0.32, 0);
  g.add(neck);
  const head = block(coat, -0.04, -0.035, 0.1, 0.035, -0.03, 0.03);
  head.geometry.rotateZ(-0.5);
  head.geometry.translate(0.3, 0.46, 0);
  g.add(head);
  const mane = block(M.flat('#2a1e16', 0.9), -0.01, -0.012, 0.15, 0.012, 0, 0.03);
  mane.geometry.rotateZ(0.95);
  mane.geometry.translate(0.16, 0.34, 0);
  g.add(mane);
  const tail = cylinder(M.flat('#2a1e16', 0.9), 0, 0, 0.018, -0.17, 0, 6, 0.03);
  tail.geometry.rotateZ(-0.35);
  tail.geometry.translate(-0.2, 0.34, 0);
  g.add(tail);
  for (const [x, z, ph] of [
    [0.13, 0.05, 1],
    [0.13, -0.05, -1],
    [-0.13, 0.05, -1],
    [-0.13, -0.05, 1],
  ] as const)
    g.add(limb(coat, 0.018, 0.25, gait * ph * 0.35, x, 0.26, z));
  // saddle cloth in team colour
  g.add(block(k.team, -0.08, -0.105, 0.06, 0.105, 0.33, 0.37));
  return g;
}

function rider(k: Kit, kind: 'cavalry' | 'general' | 'scout'): THREE.Group {
  const g = new THREE.Group();
  const gait = k.pose === 1 ? 1 : k.pose === 2 ? -1 : 0;
  const general = kind === 'general';
  // the scout rides a light, pale horse and carries a spyglass, not a weapon
  g.add(horse(k, general ? (HORSE[3] as Surface) : kind === 'scout' ? SCOUT_HORSE : (HORSE[k.age % 3] as Surface), gait));
  const role: Role = kind === 'scout' ? 'scout' : general ? 'heavy' : k.age >= 3 ? 'heavy' : 'spear';
  const man = person({ ...k, pose: k.pose === 3 ? 3 : 0 }, role, true);
  man.position.set(-0.02, 0.17, 0);
  man.scale.setScalar(0.95);
  g.add(man);
  // legs astride
  g.add(block(DARKCLOTH, -0.04, 0.09, 0.05, 0.12, 0.2, 0.4), block(DARKCLOTH, -0.04, -0.12, 0.05, -0.09, 0.2, 0.4));
  if (general) {
    const cape = block(k.teamDark, -0.12, -0.08, -0.07, 0.08, 0.38, 0.6);
    g.add(cape);
    g.add(cylinder(WOOD, -0.08, -0.12, 0.01, 0.3, 1.02, 5));
    const flagG = new THREE.PlaneGeometry(0.24, 0.15, 6, 1);
    const p = flagG.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) + 0.12) * 20) * 0.015);
    flagG.computeVertexNormals();
    const fm = k.team.mat.clone();
    fm.side = THREE.DoubleSide;
    const fl = new THREE.Mesh(flagG, fm);
    fl.position.set(-0.2, 0.93, -0.12);
    g.add(fl);
  }
  return g;
}

function wheel(s: Surface, x: number, y: number, z: number, r: number): THREE.Mesh {
  const m = cylinder(s, 0, 0, r, -0.015, 0.015, 14);
  m.geometry.rotateX(Math.PI / 2);
  m.geometry.translate(x, y, z);
  return m;
}

function engine(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const wd = M.wood('#7b5634');
  const act = k.pose === 3;
  if (k.age >= 3) {
    // a field gun
    g.add(wheel(WOOD, 0, 0.12, 0.13, 0.12), wheel(WOOD, 0, 0.12, -0.13, 0.12));
    g.add(block(k.age >= 4 ? k.teamDark : wd, -0.32, -0.05, 0.05, 0.05, 0.08, 0.14));
    // a Gunpowder cannon; the Enlightenment howitzer is stubbier, fatter and cocked higher
    const how = k.age >= 4;
    const barrel = cylinder(M.flat('#3a3c40', 0.35, 0.8), 0, 0, how ? 0.06 : 0.045, -0.12, how ? 0.22 : 0.3, 12, how ? 0.052 : 0.035);
    barrel.geometry.rotateZ(-Math.PI / 2 + (act ? 0.22 : 0.12) + (how ? 0.3 : 0));
    barrel.geometry.translate(0.02, 0.2, 0);
    g.add(barrel);
  } else {
    // a torsion catapult
    g.add(block(wd, -0.26, 0.1, 0.26, 0.14, 0.04, 0.1), block(wd, -0.26, -0.14, 0.26, -0.1, 0.04, 0.1));
    g.add(block(wd, -0.2, -0.14, -0.15, 0.14, 0.04, 0.1), block(wd, 0.15, -0.14, 0.2, 0.14, 0.04, 0.1));
    g.add(
      wheel(WOOD, -0.18, 0.07, 0.15, 0.07),
      wheel(WOOD, 0.18, 0.07, 0.15, 0.07),
      wheel(WOOD, -0.18, 0.07, -0.15, 0.07),
      wheel(WOOD, 0.18, 0.07, -0.15, 0.07),
    );
    g.add(block(wd, 0.0, 0.1, 0.05, 0.14, 0.1, 0.32), block(wd, 0.0, -0.14, 0.05, -0.1, 0.1, 0.32), block(wd, -0.01, -0.14, 0.06, 0.14, 0.3, 0.34));
    const armAngle = act ? 0.25 : 1.25;
    const arm = block(wd, -0.02, -0.02, 0.02, 0.02, 0, 0.42);
    arm.geometry.rotateZ(armAngle);
    arm.geometry.translate(0.02, 0.12, 0);
    g.add(arm);
    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), LEATHER.mat);
    cup.position.set(0.02 - Math.sin(armAngle) * 0.42, 0.12 + Math.cos(armAngle) * 0.42, 0);
    g.add(cup);
  }
  // a crewman in team colour behind it
  const man = person({ ...k, pose: k.pose === 3 ? 0 : k.pose }, 'citizen');
  man.scale.setScalar(0.85);
  man.position.set(-0.4, 0, 0.08);
  g.add(man);
  return g;
}

function wagon(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const wd = M.wood('#8a6440');
  g.add(wheel(WOOD, -0.18, 0.08, 0.15, 0.08), wheel(WOOD, 0.16, 0.08, 0.15, 0.08), wheel(WOOD, -0.18, 0.08, -0.15, 0.08), wheel(WOOD, 0.16, 0.08, -0.15, 0.08));
  g.add(block(wd, -0.3, -0.13, 0.26, 0.13, 0.1, 0.2));
  // a canvas tilt
  const tilt = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.5, 14, 1, true, 0, Math.PI), M.cloth('#ddd2b8').mat);
  tilt.geometry.rotateZ(Math.PI / 2);
  tilt.geometry.rotateX(-Math.PI / 2);
  tilt.position.set(-0.03, 0.2, 0);
  g.add(tilt);
  g.add(block(k.team, -0.28, -0.135, 0.22, 0.135, 0.16, 0.2));
  // a horse in the shafts
  const h = horse(k, HORSE[k.age % 3] as Surface, k.pose === 1 ? 1 : k.pose === 2 ? -1 : 0);
  h.scale.setScalar(0.8);
  h.position.set(0.5, 0, 0);
  g.add(h);
  g.add(block(WOOD, 0.24, 0.07, 0.48, 0.09, 0.2, 0.22), block(WOOD, 0.24, -0.09, 0.48, -0.07, 0.2, 0.22));
  g.scale.setScalar(0.72);
  g.position.x = -0.1;
  return group(g);
}

// ── traders ────────────────────────────────────────────────────────────────

const CRATE = M.wood('#9a7446');
const BALES = [M.flat('#c9b083', 0.95), M.flat('#a8643e', 0.9), M.flat('#7d8a5a', 0.9)];

/** A trader: pack horses under bales, then a merchant's wagon, then a freight lorry. */
function caravan(k: Kit): THREE.Group {
  if (k.age >= 5) return freight(k);
  if (k.age >= 3) return merchantWagon(k);
  return packTrain(k);
}

/** Two pack horses in file, panniers and a bale on each, led by a drover on foot. */
function packTrain(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const gait = k.pose === 1 ? 1 : k.pose === 2 ? -1 : 0;
  (
    [
      [0, 0.22, -0.03],
      [1, -0.26, 0.03],
    ] as const
  ).forEach(([i, x, z]) => {
    const h = horse(k, HORSE[i === 0 ? 0 : 2] as Surface, i ? -gait : gait);
    h.scale.setScalar(0.72);
    h.position.set(x, 0, z);
    g.add(h);
    const bale = BALES[i] as Surface;
    for (const sz of [1, -1]) g.add(block(bale, x - 0.06, z + sz * 0.06 - 0.03, x + 0.05, z + sz * 0.06 + 0.03, 0.15, 0.25));
    g.add(block(BALES[2] as Surface, x - 0.05, z - 0.05, x + 0.04, z + 0.05, 0.27, 0.33));
  });
  // a rope from the drover's hand to the lead horse
  g.add(block(M.flat('#6b5a44', 0.9), 0.38, -0.004, 0.46, 0.004, 0.24, 0.25));
  const man = person(k, 'citizen');
  man.scale.setScalar(0.9);
  man.position.set(0.5, 0, 0.1);
  g.add(man);
  g.scale.setScalar(0.9);
  return group(g);
}

/** A merchant's wagon heaped with crates, barrels and bales under a striped tilt, one horse in the shafts. */
function merchantWagon(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const wd = M.wood('#8a6440');
  g.add(wheel(WOOD, -0.18, 0.08, 0.15, 0.08), wheel(WOOD, 0.16, 0.08, 0.15, 0.08), wheel(WOOD, -0.18, 0.08, -0.15, 0.08), wheel(WOOD, 0.16, 0.08, -0.15, 0.08));
  g.add(block(wd, -0.3, -0.13, 0.26, 0.13, 0.1, 0.17));
  g.add(block(CRATE, -0.28, -0.11, -0.1, 0.02, 0.17, 0.29), block(CRATE, -0.08, -0.11, 0.1, 0.0, 0.17, 0.26));
  g.add(cylinder(M.wood('#6e4c30'), 0.17, 0.07, 0.05, 0.17, 0.3, 10), cylinder(M.wood('#6e4c30'), 0.17, -0.06, 0.05, 0.17, 0.3, 10));
  g.add(block(BALES[1] as Surface, -0.26, 0.03, -0.02, 0.12, 0.17, 0.27), block(BALES[0] as Surface, -0.02, 0.01, 0.1, 0.12, 0.17, 0.3));
  // a half tilt over the back, in the owner's colours
  const tilt = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.22, 14, 1, true, 0, Math.PI), M.cloth('#e6dcc4').mat);
  tilt.geometry.rotateZ(Math.PI / 2);
  tilt.geometry.rotateX(-Math.PI / 2);
  tilt.position.set(-0.2, 0.2, 0);
  g.add(tilt, block(k.team, -0.25, -0.135, -0.21, 0.135, 0.2, 0.34), block(k.team, -0.16, -0.135, -0.12, 0.135, 0.2, 0.34));
  const h = horse(k, HORSE[(k.age + 1) % 3] as Surface, k.pose === 1 ? 1 : k.pose === 2 ? -1 : 0);
  h.scale.setScalar(0.8);
  h.position.set(0.5, 0, 0);
  g.add(h);
  g.add(block(WOOD, 0.24, 0.07, 0.48, 0.09, 0.2, 0.22), block(WOOD, 0.24, -0.09, 0.48, -0.07, 0.2, 0.22));
  g.scale.setScalar(0.72);
  g.position.x = -0.1;
  return group(g);
}

/** A freight lorry in the owner's livery: a box body, or a white container from the Information Age. */
/** The Merchant from the Industrial Age: a small delivery van in the team's stripe. */
function deliveryVan(k: Kit): THREE.Group {
  const g = lorry({ ...k, hull: M.steel(k.age >= 6 ? '#e8e6df' : '#4f5d4a') }, 0.5, 2);
  g.add(block(M.steel(k.age >= 6 ? '#f1f0ea' : '#c9c2ae'), -0.25, -0.11, 0.1, 0.11, 0.09, 0.27));
  g.add(block(k.team, -0.25, -0.112, 0.1, 0.112, 0.16, 0.19));
  return group(g);
}

function freight(k: Kit): THREE.Group {
  const g = lorry({ ...k, hull: M.steel(k.age >= 6 ? '#d9d4c8' : '#6d4a36') }, 0.8, 3);
  const box = k.age >= 7 ? M.steel('#eef0f0') : k.age >= 6 ? M.steel('#c9cfd3') : M.wood('#8a6a46');
  g.add(block(box, -0.4, -0.12, 0.17, 0.12, 0.09, 0.3));
  g.add(block(k.team, -0.4, -0.122, 0.17, 0.122, 0.2, 0.235));
  if (k.age < 6) g.add(block(M.cloth('#d6ccb2'), -0.38, -0.12, 0.15, 0.12, 0.3, 0.34));
  return group(g);
}

// ── vehicles (Industrial Age on) ───────────────────────────────────────────

/** Two track runs with road wheels, centred on x = 0, from y = 0 up to h. */
function tracks(len: number, gauge: number, h: number, wheels: number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const w = 0.07;
  for (const sz of [1, -1]) {
    const z = sz * gauge;
    out.push(block(RUBBER, -len / 2 + h / 2, z - w / 2, len / 2 - h / 2, z + w / 2, 0, h));
    out.push(wheel(RUBBER, -len / 2 + h / 2, h / 2, z, h / 2), wheel(RUBBER, len / 2 - h / 2, h / 2, z, h / 2));
    for (let i = 0; i < wheels; i++) {
      const x = -len / 2 + h * 0.7 + ((len - h * 1.4) * i) / Math.max(1, wheels - 1);
      out.push(wheel(M.flat('#4a4a44', 0.6, 0.4), x, h * 0.42, z + sz * 0.037, h * 0.32));
    }
  }
  return out;
}

/** A tank: Industrial riveted box, Modern sloped battle tank, Information hover tank. */
function tank(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const act = k.pose === 3;
  if (k.age >= 7) {
    // no tracks: the hull rides on glowing lift pads
    const y0 = 0.09;
    g.add(
      profile(
        k.hull,
        [
          [-0.36, y0 + 0.04],
          [-0.32, y0],
          [0.32, y0],
          [0.42, y0 + 0.05],
          [0.32, y0 + 0.11],
          [-0.3, y0 + 0.11],
        ],
        -0.17,
        0.17,
      ),
    );
    g.add(block(M.glow('#58e0ff', 1.8), -0.3, -0.13, 0.28, 0.13, y0 - 0.02, y0 + 0.002));
    for (const [x, z] of [
      [-0.24, 0.13],
      [0.22, 0.13],
      [-0.24, -0.13],
      [0.22, -0.13],
    ] as const)
      g.add(cylinder(M.glow('#9af0ff', 2.2), x, z, 0.05, y0 - 0.03, y0, 14));
    g.add(block(k.mark, -0.3, 0.12, 0.3, 0.171, y0 + 0.07, y0 + 0.1), block(k.mark, -0.3, -0.171, 0.3, -0.12, y0 + 0.07, y0 + 0.1));
    const ty = y0 + 0.11;
    g.add(
      plate(
        k.hull,
        sym([
          [0.18, 0],
          [0.12, 0.1],
          [-0.16, 0.12],
          [-0.2, 0.06],
        ]),
        ty,
        0.07,
      ),
    );
    for (const z of [0.035, -0.035]) {
      g.add(rodX(M.flat('#3a4048', 0.3, 0.8), 0.1, 0.56, ty + 0.035, z, 0.013));
      g.add(rodX(M.glow('#62e6ff', 2), 0.12, 0.54, ty + 0.05, z, 0.004));
    }
    if (act) g.add(flash(0.6, ty + 0.035, 0, 0.06));
    return g;
  }
  if (k.age === 6) {
    g.add(...tracks(0.7, 0.14, 0.1, 6));
    g.add(block(k.mark, -0.34, 0.172, 0.34, 0.186, 0.05, 0.12), block(k.mark, -0.34, -0.186, 0.34, -0.172, 0.05, 0.12));
    g.add(
      profile(
        k.hull,
        [
          [-0.36, 0.07],
          [0.3, 0.07],
          [0.4, 0.12],
          [0.3, 0.17],
          [-0.36, 0.17],
        ],
        -0.17,
        0.17,
      ),
    );
    const ty = 0.17;
    g.add(
      plate(
        k.hull,
        sym([
          [0.17, 0],
          [0.17, 0.06],
          [0.08, 0.13],
          [-0.16, 0.13],
          [-0.22, 0.08],
        ]),
        ty,
        0.08,
      ),
    );
    g.add(cylinder(GUNMETAL, -0.05, 0.06, 0.03, ty + 0.08, ty + 0.11, 10));
    const back = recoil(act, 0.05);
    g.add(rodX(GUNMETAL, 0.14 - back, 0.62 - back, ty + 0.045, 0, 0.017), rodX(GUNMETAL, 0.34 - back, 0.4 - back, ty + 0.045, 0, 0.025));
    if (act) g.add(flash(0.66, ty + 0.045, 0, 0.06));
    return g;
  }
  // Industrial: a riveted box on tracks with a round turret
  g.add(...tracks(0.62, 0.13, 0.11, 5));
  g.add(block(k.mark, -0.3, 0.09, 0.3, 0.18, 0.115, 0.13), block(k.mark, -0.3, -0.18, 0.3, -0.09, 0.115, 0.13));
  g.add(
    profile(
      k.hull,
      [
        [-0.32, 0.08],
        [0.28, 0.08],
        [0.34, 0.14],
        [0.27, 0.21],
        [-0.3, 0.21],
        [-0.33, 0.16],
      ],
      -0.12,
      0.12,
    ),
  );
  g.add(cylinder(k.hull, -0.02, 0, 0.11, 0.21, 0.3, 14, 0.1), cylinder(k.hull, -0.05, 0, 0.035, 0.3, 0.33, 10));
  const back = recoil(act, 0.04);
  g.add(rodX(GUNMETAL, 0.08 - back, 0.36 - back, 0.255, 0, 0.018, 0.015));
  if (act) g.add(flash(0.4, 0.255, 0, 0.05));
  return g;
}

function recoil(act: boolean, d: number): number {
  return act ? d : 0;
}

/** Industrial field gun: spoked wheels, a shield and split trails, with its crew. */
function fieldGun(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const act = k.pose === 3;
  const paint = k.hull;
  for (const z of [0.15, -0.15]) g.add(wheel(RUBBER, 0, 0.12, z, 0.12), wheel(M.flat('#4a4a44', 0.6, 0.4), 0, 0.12, z * 1.02, 0.05));
  g.add(block(paint, 0.02, -0.14, 0.035, 0.14, 0.12, 0.32));
  for (const sz of [1, -1]) {
    const trail = block(paint, -0.42, -0.02, 0, 0.02, 0.08, 0.12);
    trail.geometry.rotateY(sz * 0.2);
    trail.geometry.rotateZ(-0.12);
    g.add(trail);
  }
  const barrel = cylinder(GUNMETAL, 0, 0, 0.026, -0.14, 0.4, 10, 0.02);
  barrel.geometry.rotateZ(-Math.PI / 2 + (act ? 0.2 : 0.12));
  barrel.geometry.translate(act ? -0.03 : 0, 0.2, 0);
  g.add(barrel);
  if (act) g.add(flash(0.44, 0.26, 0, 0.06));
  const man = person({ ...k, pose: k.pose === 3 ? 0 : k.pose }, 'citizen');
  man.scale.setScalar(0.85);
  man.position.set(-0.45, 0, 0.12);
  g.add(man);
  return g;
}

/** Modern self-propelled gun: a tracked chassis with a big turret at the back. */
function spg(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const act = k.pose === 3;
  g.add(...tracks(0.7, 0.14, 0.1, 6));
  g.add(block(k.mark, -0.34, 0.172, 0.34, 0.186, 0.05, 0.12), block(k.mark, -0.34, -0.186, 0.34, -0.172, 0.05, 0.12));
  g.add(
    profile(
      k.hull,
      [
        [-0.36, 0.07],
        [0.3, 0.07],
        [0.38, 0.13],
        [0.3, 0.16],
        [-0.36, 0.16],
      ],
      -0.17,
      0.17,
    ),
  );
  g.add(block(k.hull, -0.34, -0.15, 0.06, 0.15, 0.16, 0.32));
  const barrel = cylinder(GUNMETAL, 0, 0, 0.022, 0, 0.6, 10, 0.018);
  barrel.geometry.rotateZ(-Math.PI / 2 + (act ? 0.42 : 0.32));
  barrel.geometry.translate(0.04 - (act ? 0.04 : 0), 0.26, 0);
  g.add(barrel);
  if (act) g.add(flash(0.6, 0.53, 0, 0.07));
  return g;
}

/** A wheeled chassis: cab at the front, a flat bed behind. */
function lorry(k: Kit, len: number, axles: number): THREE.Group {
  const g = new THREE.Group();
  const paint = k.age >= 7 ? M.steel('#c9ced2') : k.hull;
  const front = len / 2;
  for (let i = 0; i < axles; i++) {
    const x = front - 0.1 - (i === 0 ? 0 : 0.26 + (i - 1) * 0.15);
    for (const z of [0.12, -0.12]) g.add(wheel(RUBBER, x, 0.065, z, 0.065));
  }
  g.add(block(GUNMETAL, -front, -0.09, front - 0.02, 0.09, 0.06, 0.09));
  g.add(block(paint, front - 0.22, -0.11, front - 0.06, 0.11, 0.09, 0.27));
  g.add(block(paint, front - 0.06, -0.1, front + 0.04, 0.1, 0.09, 0.19));
  g.add(block(M.flat('#2c3540', 0.18, 0.35), front - 0.065, -0.095, front - 0.055, 0.095, 0.19, 0.25));
  if (k.age >= 7) for (const z of [0.07, -0.07]) g.add(block(M.glow('#eaf6ff', 2), front + 0.04, z - 0.02, front + 0.045, z + 0.02, 0.15, 0.17));
  return g;
}

/** Supply truck: a lorry with a team-coloured canvas tilt. */
function truck(k: Kit): THREE.Group {
  const g = lorry(k, 0.74, 3);
  g.add(block(k.hull, -0.37, -0.12, 0.13, 0.12, 0.09, 0.12));
  const tilt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.48, 14, 1, true, 0, Math.PI),
    M.cloth(mix(k.age >= 7 ? '#e5e3dc' : '#7a7a58', '#000000', 0)).mat,
  );
  tilt.geometry.rotateZ(Math.PI / 2);
  tilt.geometry.rotateX(-Math.PI / 2);
  tilt.position.set(-0.12, 0.14, 0);
  g.add(tilt);
  g.add(block(k.mark, -0.36, -0.125, 0.12, 0.125, 0.18, 0.21));
  return group(g);
}

// ── Anti-aircraft ─────────────────────────────────────────────────────────

const SANDBAG = M.cloth('#a3926a');
const OLIVE_BOX = M.flat('#4f5636', 0.8);

/** Two long barrels side by side, raised `elev` (radians) towards +x, their breech at (x, y). */
function twinBarrels(x: number, y: number, len: number, elev: number, gap: number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const z of [gap, -gap]) {
    const b = cylinder(GUNMETAL, 0, 0, 0.014, 0, len, 8, 0.011);
    b.geometry.rotateZ(-Math.PI / 2 + elev);
    b.geometry.translate(x, y, z);
    out.push(b);
  }
  return out;
}

/** A low ring of sandbags round the origin, open at the back (-x). */
function sandbagRing(r: number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (Math.abs(Math.cos(a) + 1) < 0.25) continue; // the gap the crew comes in by
    for (const row of [0, 1]) {
      const bag = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 5), SANDBAG.mat);
      bag.scale.set(0.085, 0.035, 0.05);
      bag.rotation.y = -a + (row ? 0.2 : 0);
      bag.position.set(Math.cos(a + row * 0.22) * r, 0.03 + row * 0.055, Math.sin(a + row * 0.22) * r);
      out.push(bag);
    }
  }
  return out;
}

/** Ammunition boxes, olive with a team-coloured lid. */
function ammoBoxes(k: Kit, x: number, z: number): THREE.Object3D[] {
  return [block(OLIVE_BOX, x - 0.07, z - 0.05, x + 0.07, z + 0.05, 0, 0.07), block(k.mark, x - 0.07, z - 0.05, x + 0.07, z + 0.05, 0.07, 0.08), block(OLIVE_BOX, x - 0.05, z + 0.06, x + 0.07, z + 0.14, 0, 0.06)];
}

/**
 * Flak Gun: a twin-barrelled gun. On the move it rides its two wheels with
 * the barrels laid low; set up, it sits on its outriggers in a ring of
 * sandbags, barrels high.
 */
function flakGun(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const act = k.pose === 3;
  const moving = k.pose === 1 || k.pose === 2;
  const paint = k.hull;
  if (moving) {
    for (const z of [0.16, -0.16]) g.add(wheel(RUBBER, -0.02, 0.11, z, 0.11), wheel(M.flat('#4a4a44', 0.6, 0.4), -0.02, 0.11, z * 1.02, 0.045));
    g.add(block(paint, -0.2, -0.1, 0.2, 0.1, 0.12, 0.17), block(paint, 0.2, -0.02, 0.5, 0.02, 0.1, 0.13));
    g.add(cylinder(paint, -0.04, 0, 0.06, 0.17, 0.26, 12));
    g.add(...twinBarrels(-0.1, 0.27, 0.62, 0.1, 0.035));
    const man = person({ ...k, pose: k.pose }, 'citizen');
    man.scale.setScalar(0.85);
    man.position.set(0.62, 0, 0.1);
    g.add(man);
    return g;
  }
  g.add(...sandbagRing(0.42));
  // the outriggers: a cross on the ground, jacks at the ends
  g.add(block(paint, -0.3, -0.03, 0.3, 0.03, 0.02, 0.06), block(paint, -0.03, -0.3, 0.03, 0.3, 0.02, 0.06));
  for (const [x, z] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const) g.add(cylinder(GUNMETAL, x, z, 0.025, 0, 0.04, 8));
  g.add(cylinder(paint, 0, 0, 0.07, 0.06, 0.16, 14), cylinder(paint, 0, 0, 0.1, 0.16, 0.19, 14));
  // the cradle, a small shield and the seat
  g.add(block(paint, -0.08, -0.07, 0.06, 0.07, 0.19, 0.27), block(paint, 0.06, -0.12, 0.075, 0.12, 0.2, 0.33), block(k.mark, 0.062, -0.12, 0.074, 0.12, 0.3, 0.33));
  g.add(block(GUNMETAL, -0.16, -0.03, -0.1, 0.03, 0.2, 0.23));
  const elev = act ? 0.95 : 0.85;
  g.add(...twinBarrels(act ? -0.04 : -0.02, 0.26, 0.6, elev, 0.035));
  if (act) g.add(flash(0.02 + Math.cos(elev) * 0.62, 0.26 + Math.sin(elev) * 0.62, 0, 0.05));
  g.add(...ammoBoxes(k, -0.3, 0.22));
  const man = person({ ...k, pose: 0 }, 'citizen');
  man.scale.setScalar(0.85);
  man.position.set(-0.22, 0, -0.14);
  g.add(man);
  return g;
}

/** Flak Half-track: wheels at the front, tracks behind, a twin gun on the open bed. */
function flakTrack(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const act = k.pose === 3;
  const paint = k.hull;
  const back = group(...tracks(0.46, 0.13, 0.1, 4));
  back.position.x = -0.16;
  g.add(back);
  for (const z of [0.13, -0.13]) g.add(wheel(RUBBER, 0.3, 0.07, z, 0.07));
  // bonnet and cab, then the open armoured bed
  g.add(
    profile(
      paint,
      [
        [0.18, 0.09],
        [0.44, 0.09],
        [0.46, 0.15],
        [0.4, 0.2],
        [0.18, 0.22],
      ],
      -0.11,
      0.11,
    ),
  );
  g.add(block(M.flat('#2c3540', 0.18, 0.35), 0.17, -0.1, 0.18, 0.1, 0.22, 0.28));
  g.add(block(paint, -0.4, -0.15, 0.17, 0.15, 0.1, 0.13));
  for (const z of [0.145, -0.145]) g.add(block(paint, -0.4, z - 0.012, 0.17, z + 0.012, 0.13, 0.25));
  g.add(block(paint, -0.4, -0.15, -0.388, 0.15, 0.13, 0.25));
  g.add(block(k.mark, -0.36, 0.156, 0.1, 0.16, 0.17, 0.21), block(k.mark, -0.36, -0.16, 0.1, -0.156, 0.17, 0.21));
  // the mount on its turntable, with a gunner's shield
  g.add(cylinder(GUNMETAL, -0.14, 0, 0.08, 0.13, 0.17, 14), block(paint, -0.2, -0.06, -0.08, 0.06, 0.17, 0.26));
  g.add(block(paint, -0.06, -0.1, -0.05, 0.1, 0.19, 0.3));
  const elev = act ? 0.95 : 0.8;
  g.add(...twinBarrels(-0.16, 0.25, 0.5, elev, 0.03));
  if (act) g.add(flash(-0.16 + Math.cos(elev) * 0.52, 0.25 + Math.sin(elev) * 0.52, 0, 0.05));
  g.add(...ammoBoxes(k, -0.3, 0.05));
  return g;
}

/** Missile Truck: a lorry with four round missile tubes on a turntable, and a radar panel behind the cab. */
function missileTruck(k: Kit): THREE.Group {
  const g = lorry(k, 0.84, 3);
  const act = k.pose === 3;
  g.add(cylinder(GUNMETAL, -0.15, 0, 0.09, 0.09, 0.13, 16));
  const pod = new THREE.Group();
  const tube = M.steel('#8e969c');
  for (const y of [0.045, 0.125])
    for (const z of [-0.045, 0.045]) {
      const t = cylinder(tube, 0, 0, 0.036, -0.2, 0.2, 12);
      t.geometry.rotateZ(-Math.PI / 2);
      t.geometry.translate(0, y, z);
      pod.add(t);
      const nose = cone(M.flat('#e9e6df', 0.5), 0, 0, 0.03, 0, 0.06, 10);
      nose.geometry.rotateZ(-Math.PI / 2);
      nose.geometry.translate(0.2, y, z);
      pod.add(nose);
    }
  pod.add(block(k.mark, -0.2, -0.086, 0.12, 0.086, 0.165, 0.18));
  pod.rotation.z = act ? 0.75 : 0.55;
  pod.position.set(-0.17, 0.15, 0);
  g.add(pod);
  // the radar panel on its mast
  g.add(cylinder(GUNMETAL, 0.1, 0, 0.012, 0.27, 0.4, 6), block(M.flat('#dad8d2', 0.5), 0.09, -0.07, 0.11, 0.07, 0.37, 0.46));
  if (act) {
    const plume = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), M.flat('#e4e0d8', 1).mat);
    plume.position.set(-0.36, 0.13, 0);
    g.add(plume, flash(0.05, 0.33, 0, 0.05));
  }
  return group(g);
}

/** Information-age rocket artillery: a launcher box on a lorry. */
function rocketTruck(k: Kit): THREE.Group {
  const g = lorry(k, 0.8, 3);
  const act = k.pose === 3;
  const pod = new THREE.Group();
  pod.add(block(M.steel('#7d858d'), -0.3, -0.12, 0.02, 0.12, 0, 0.16));
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 3; c++) pod.add(block(GUNMETAL, 0.015, -0.09 + c * 0.09 - 0.03, 0.025, -0.09 + c * 0.09 + 0.03, 0.02 + r * 0.07, 0.07 + r * 0.07));
  pod.add(block(k.mark, -0.3, -0.122, 0.02, 0.122, 0.12, 0.14));
  pod.rotation.z = act ? 0.55 : 0.4;
  pod.position.set(-0.04, 0.12, 0);
  g.add(pod);
  if (act) {
    const plume = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), M.flat('#e4e0d8', 1).mat);
    plume.position.set(-0.42, 0.18, 0);
    g.add(plume, flash(0.12, 0.42, 0, 0.06));
  }
  return group(g);
}

/** The general's staff car: an open jeep, the general standing behind the wheel, a pennant (the scout's has none). */
function jeep(k: Kit, pennant = true): THREE.Group {
  const g = new THREE.Group();
  const paint = k.age >= 7 ? M.steel('#4e5862') : k.hull;
  for (const x of [0.16, -0.16]) for (const z of [0.12, -0.12]) g.add(wheel(RUBBER, x, 0.06, z, 0.06));
  g.add(block(paint, -0.24, -0.11, 0.24, 0.11, 0.06, 0.15), block(paint, 0.1, -0.1, 0.26, 0.1, 0.15, 0.18));
  g.add(block(M.flat('#2c3540', 0.18, 0.35), 0.07, -0.1, 0.08, 0.1, 0.18, 0.26));
  g.add(block(k.mark, -0.24, -0.112, 0.24, 0.112, 0.12, 0.135));
  const man = person({ ...k, pose: k.pose === 3 ? 3 : 0 }, 'officer', true);
  man.position.set(-0.08, 0.03, 0);
  man.scale.setScalar(0.92);
  g.add(man);
  if (!pennant) {
    // a whip aerial for the radio instead
    g.add(cylinder(GUNMETAL, -0.22, 0.09, 0.003, 0.15, 0.62, 4));
    return g;
  }
  g.add(cylinder(GUNMETAL, -0.2, -0.09, 0.004, 0.15, 0.7, 4));
  const flagG = new THREE.PlaneGeometry(0.16, 0.1, 6, 1);
  const p = flagG.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) + 0.08) * 24) * 0.012);
  flagG.computeVertexNormals();
  const fl = new THREE.Mesh(flagG, k.mark.mat);
  fl.position.set(-0.28, 0.64, -0.09);
  g.add(fl);
  return g;
}

// ── aircraft ───────────────────────────────────────────────────────────────

/** Team roundel, lying on a wing top at (x, y, z). */
function roundel(k: Kit, x: number, y: number, z: number, r: number): THREE.Object3D {
  const g = new THREE.Group();
  g.add(cylinder(M.flat('#f0ede4', 0.6), x, z, r, y, y + 0.004, 14), cylinder(k.mark, x, z, r * 0.62, y + 0.002, y + 0.006, 14));
  return g;
}

function biplane(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const body = M.flat('#8b815a', 0.7);
  const wing = M.cloth('#a89a6c');
  g.add(rodX(body, -0.3, 0.2, 0.06, 0, 0.026, 0.05));
  g.add(rodX(GUNMETAL, 0.2, 0.25, 0.06, 0, 0.05, 0.045));
  g.add(cylinder(M.flat('#2c3540', 0.18, 0.35), 0.02, 0, 0.03, 0.1, 0.12, 10, 0.02));
  g.add(block(wing, -0.06, -0.38, 0.08, 0.38, 0.0, 0.012), block(wing, -0.04, -0.4, 0.1, 0.4, 0.15, 0.162));
  for (const z of [0.28, -0.28]) for (const x of [-0.03, 0.07]) g.add(cylinder(WOOD, x, z, 0.005, 0.012, 0.15, 4));
  g.add(block(wing, -0.32, -0.12, -0.24, 0.12, 0.06, 0.068));
  g.add(
    profile(
      body,
      [
        [-0.33, 0.06],
        [-0.24, 0.07],
        [-0.3, 0.17],
        [-0.34, 0.17],
      ],
      -0.006,
      0.006,
    ),
  );
  g.add(block(k.mark, -0.335, -0.008, -0.3, 0.008, 0.12, 0.17));
  for (const z of [0.27, -0.27]) g.add(roundel(k, 0.03, 0.162, z, 0.045));
  // the spinning propeller: a soft disc
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), PROP);
  disc.rotation.y = Math.PI / 2;
  disc.position.set(0.26, 0.06, 0);
  g.add(disc);
  if (k.pose === 3) for (const z of [0.03, -0.03]) g.add(flash(0.3, 0.1, z, 0.025));
  g.position.y = 0.05;
  return g;
}

/** The gunship's main rotor turning: fainter than a propeller, as the renderer draws the blades over it. */
const ROTOR_BLUR = new THREE.MeshStandardMaterial({ color: '#3b3a36', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
const PROP = new THREE.MeshStandardMaterial({ color: '#3b3a36', transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });

/**
 * A gunship helicopter: a narrow armoured cabin with a stepped glass canopy,
 * stub wings with rocket pods, a chin gun, skids, and a long tail boom. The
 * main rotor is a faint disc here (the renderer draws the turning blades);
 * the Information Age's is darker and carries a radar dome over the hub.
 */
function gunship(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const late = k.age >= 7;
  const ROTOR_Y = ROTOR.y - 0.05; // the group sits 0.05 up
  const skin = M.flat(late ? '#59615d' : '#76824f', 0.65, 0.15);
  const dark = M.flat('#2e3234', 0.6, 0.3);
  const glass = M.flat('#2a3a4a', 0.15, 0.5);
  const ell = (s: Surface, x: number, y: number, rx: number, ry: number, rz: number): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), s.mat);
    m.scale.set(rx, ry, rz);
    m.position.set(x, y, 0);
    return m;
  };
  // cabin, engine hump and stepped canopy
  g.add(ell(skin, 0.04, 0.1, 0.2, 0.075, 0.07), ell(skin, -0.04, 0.16, 0.12, 0.045, 0.055));
  g.add(ell(glass, 0.15, 0.13, 0.075, 0.05, 0.05), ell(glass, 0.05, 0.155, 0.06, 0.04, 0.045));
  // tail boom, fin and tail rotor
  g.add(rodX(skin, -0.45, -0.1, 0.13, 0, 0.018, 0.034));
  g.add(
    profile(
      skin,
      [
        [-0.46, 0.11],
        [-0.38, 0.13],
        [-0.42, 0.25],
        [-0.48, 0.25],
      ],
      -0.007,
      0.007,
    ),
  );
  const tail = new THREE.Mesh(new THREE.CircleGeometry(0.055, 16), PROP);
  tail.position.set(-0.45, 0.19, 0.012);
  g.add(tail);
  g.add(block(k.mark, -0.36, -0.012, -0.27, 0.012, 0.115, 0.15));
  // stub wings with a rocket pod under each tip
  g.add(plate(skin, sym([[0.06, 0], [0.04, 0.16], [-0.04, 0.16], [-0.06, 0]]), 0.09, 0.012));
  for (const z of [0.15, -0.15]) g.add(rodX(dark, -0.05, 0.08, 0.07, z, 0.018, 0.018), block(k.mark, -0.01, z - 0.02, 0.03, z + 0.02, 0.089, 0.103));
  // chin gun and skids
  g.add(rodX(dark, 0.17, 0.3, 0.04, 0, 0.007, 0.007), cylinder(dark, 0.17, 0, 0.022, 0.03, 0.06, 10));
  for (const z of [0.075, -0.075]) {
    g.add(rodX(dark, -0.12, 0.17, 0, z, 0.007, 0.007));
    for (const x of [-0.06, 0.1]) g.add(block(dark, x - 0.006, z - 0.006, x + 0.006, z + 0.006, 0, 0.06));
  }
  // rotor mast, hub and the blur of the blades
  g.add(cylinder(dark, 0, 0, 0.014, 0.19, ROTOR_Y, 8), cylinder(dark, 0, 0, 0.03, ROTOR_Y - 0.012, ROTOR_Y + 0.006, 10));
  if (late) g.add(ell(skin, 0, ROTOR_Y + 0.04, 0.035, 0.025, 0.035));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(ROTOR.r, 32), ROTOR_BLUR);
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(0, ROTOR_Y + 0.002, 0);
  g.add(disc);
  if (k.pose === 3) g.add(flash(0.32, 0.04, 0, 0.028), flash(0.1, 0.07, 0.15, 0.022));
  g.position.y = 0.05;
  return g;
}

function exhaust(x: number, y: number, z: number, r: number): THREE.Object3D {
  const m = cylinder(M.glow('#ffb35a', 2.4), 0, 0, r, 0, r * 2.2, 10, r * 0.2);
  m.geometry.rotateZ(Math.PI / 2);
  m.geometry.translate(x, y, z);
  return m;
}

function jetFighter(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const skin = M.steel('#8d949b');
  g.add(rodX(skin, -0.32, 0.18, 0.06, 0, 0.038, 0.04), rodX(skin, 0.18, 0.34, 0.06, 0, 0.04, 0.004));
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), M.flat('#2a3a4a', 0.15, 0.5).mat);
  canopy.scale.set(2.2, 1, 0.9);
  canopy.position.set(0.12, 0.095, 0);
  g.add(canopy);
  g.add(
    plate(
      skin,
      sym([
        [0.08, 0],
        [-0.14, 0.34],
        [-0.22, 0.34],
        [-0.16, 0],
      ]),
      0.05,
      0.012,
    ),
  );
  g.add(
    plate(
      skin,
      sym([
        [-0.22, 0],
        [-0.31, 0.13],
        [-0.35, 0.13],
        [-0.32, 0],
      ]),
      0.055,
      0.01,
    ),
  );
  g.add(
    profile(
      skin,
      [
        [-0.32, 0.08],
        [-0.2, 0.08],
        [-0.3, 0.22],
        [-0.35, 0.22],
      ],
      -0.006,
      0.006,
    ),
  );
  g.add(block(k.mark, -0.345, -0.008, -0.29, 0.008, 0.15, 0.21));
  for (const z of [0.3, -0.3]) g.add(block(k.mark, -0.2, z - 0.03, -0.14, z + 0.03, 0.062, 0.064));
  g.add(exhaust(-0.33, 0.06, 0, 0.03));
  if (k.pose === 3) g.add(flash(0.36, 0.06, 0, 0.03));
  g.position.y = 0.05;
  return g;
}

function stealthFighter(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const skin = M.flat('#3a4047', 0.55, 0.3);
  g.add(
    plate(
      skin,
      sym([
        [0.36, 0],
        [0.08, 0.1],
        [-0.1, 0.32],
        [-0.2, 0.3],
        [-0.2, 0.09],
        [-0.3, 0.06],
        [-0.3, 0],
      ]),
      0.04,
      0.03,
    ),
  );
  g.add(
    plate(
      skin,
      sym([
        [0.28, 0],
        [0.06, 0.06],
        [-0.24, 0.05],
        [-0.26, 0],
      ]),
      0.07,
      0.03,
    ),
  );
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 6), M.flat('#c79a3a', 0.15, 0.7).mat);
  canopy.scale.set(2.4, 0.9, 1);
  canopy.position.set(0.14, 0.1, 0);
  g.add(canopy);
  for (const sz of [1, -1]) {
    const fin = profile(
      skin,
      [
        [-0.28, 0.1],
        [-0.16, 0.1],
        [-0.24, 0.2],
        [-0.3, 0.2],
      ],
      -0.004,
      0.004,
    );
    fin.geometry.rotateX(sz * 0.4);
    fin.geometry.translate(0, 0, sz * 0.06);
    g.add(fin);
  }
  for (const z of [0.2, -0.2])
    g.add(
      plate(
        k.mark,
        sym([
          [-0.08, 0.02],
          [-0.12, 0.05],
          [-0.14, 0.02],
        ]).map(([x, zz]) => [x, zz + z] as [number, number]),
        0.071,
        0.002,
      ),
    );
  g.add(exhaust(-0.3, 0.07, 0.03, 0.022), exhaust(-0.3, 0.07, -0.03, 0.022));
  g.position.y = 0.05;
  return g;
}

function jetBomber(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const skin = M.steel('#a3a9af');
  g.add(rodX(skin, -0.46, 0.34, 0.08, 0, 0.05, 0.052), rodX(skin, 0.34, 0.46, 0.08, 0, 0.052, 0.01));
  g.add(
    plate(
      skin,
      sym([
        [0.14, 0],
        [-0.16, 0.56],
        [-0.24, 0.56],
        [-0.06, 0],
      ]),
      0.075,
      0.014,
    ),
  );
  g.add(
    plate(
      skin,
      sym([
        [-0.36, 0],
        [-0.46, 0.18],
        [-0.5, 0.18],
        [-0.46, 0],
      ]),
      0.08,
      0.012,
    ),
  );
  g.add(
    profile(
      skin,
      [
        [-0.46, 0.1],
        [-0.32, 0.1],
        [-0.44, 0.3],
        [-0.5, 0.3],
      ],
      -0.007,
      0.007,
    ),
  );
  g.add(block(k.mark, -0.5, -0.009, -0.42, 0.009, 0.22, 0.29), block(k.mark, -0.06, -0.054, 0.0, 0.054, 0.03, 0.134));
  for (const z of [0.2, -0.2, 0.36, -0.36]) {
    const x = 0.06 - Math.abs(z) * 0.55;
    g.add(rodX(M.steel('#8a9096'), x - 0.1, x + 0.06, 0.05, z, 0.022));
    g.add(exhaust(x - 0.11, 0.05, z, 0.016));
  }
  g.add(block(M.flat('#2a3a4a', 0.15, 0.5), 0.36, -0.03, 0.42, 0.03, 0.1, 0.125));
  g.position.y = 0.05;
  return g;
}

function flyingWing(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const skin = M.flat('#3c4148', 0.55, 0.3);
  g.add(
    plate(
      skin,
      sym([
        [0.34, 0],
        [-0.12, 0.64],
        [-0.2, 0.62],
        [-0.14, 0.44],
        [-0.24, 0.32],
        [-0.14, 0.18],
        [-0.24, 0.06],
        [-0.2, 0],
      ]),
      0.05,
      0.03,
    ),
  );
  g.add(
    plate(
      skin,
      sym([
        [0.3, 0],
        [0.04, 0.12],
        [-0.16, 0.12],
        [-0.18, 0],
      ]),
      0.08,
      0.025,
    ),
  );
  g.add(block(M.flat('#c79a3a', 0.15, 0.7), 0.18, -0.05, 0.24, 0.05, 0.1, 0.11));
  for (const z of [0.42, -0.42])
    g.add(
      plate(
        k.mark,
        [
          [0.0 - Math.abs(z) * 0.3, z - 0.04],
          [-0.06 - Math.abs(z) * 0.3, z - 0.04],
          [-0.06 - Math.abs(z) * 0.3, z + 0.04],
          [0.0 - Math.abs(z) * 0.3, z + 0.04],
        ],
        0.081,
        0.002,
      ),
    );
  g.position.y = 0.05;
  return g;
}

/** A missile: upright on its launch stand, or in flight with its motor burning. */
function missile(k: Kit): THREE.Group {
  const g = new THREE.Group();
  const icbm = k.age >= 7;
  const body = M.flat(icbm ? '#dcdad4' : '#ecebe6', 0.5, 0.1);
  const r = icbm ? 0.05 : 0.04;
  const len = icbm ? 0.72 : 0.6;
  const parts = new THREE.Group();
  parts.add(cylinder(body, 0, 0, r, 0, len, 14));
  parts.add(cylinder(M.flat('#b53a2e', 0.5), 0, 0, r, len, len + r * 2.6, 14, 0.002));
  parts.add(cylinder(k.mark, 0, 0, r * 1.01, len * 0.62, len * 0.68, 14));
  if (icbm) parts.add(cylinder(M.flat('#2c2c2c', 0.6), 0, 0, r * 1.01, len * 0.3, len * 0.33, 14));
  for (let i = 0; i < 4; i++) {
    const fin = block(M.flat('#5a5d62', 0.5, 0.4), -0.004, r, 0.004, r + 0.05, 0, 0.1);
    fin.geometry.rotateY((i * Math.PI) / 2);
    parts.add(fin);
  }
  if (k.pose === 0) {
    // on the stand: an erector frame beside it
    g.add(block(GUNMETAL, -0.12, -0.12, 0.12, 0.12, 0, 0.04));
    g.add(block(M.steel('#6a6e72'), -0.1, -0.012, -0.08, 0.012, 0.04, len * 0.8));
    parts.position.y = 0.04;
    g.add(parts);
    return g;
  }
  // in flight: lying along +x, nose slightly up, flame at the tail
  parts.add(cylinder(M.glow('#ffcf6a', 3), 0, 0, r * 0.8, -r * 3, 0, 10, r * 0.2));
  parts.rotation.z = -Math.PI / 2 + 0.12;
  parts.position.set(-len / 2, 0.12, 0);
  g.add(parts);
  return g;
}
