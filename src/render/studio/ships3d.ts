/**
 * Modelled ships, one look per age: oared galleys and triremes, the high
 * castled cog, galleons and frigates under sail, ships of the line with their
 * gun decks; then steel — destroyers, dreadnoughts and battleships with their
 * turrets, the guided-missile destroyer and cruiser with radar panels and
 * launch cells, the angular stealth destroyer — and submarines; and the
 * fishing boats, from a skiff under a lateen sail to the factory trawler. Bow towards
 * +x, beam across z, the waterline at y = 0. The owner's colour flies on the
 * sails, the hull stripe, the pennant number and the flag.
 */
import * as THREE from 'three';
import type { UnitKind } from '../../sim/types';
import * as M from './materials';
import type { Surface } from './materials';
import { block, cone, cylinder, flag, mesh, plate, profile, rodX, sym } from './kit';

export interface ShipKit {
  /** Owner colours as hex. */
  team: string;
  dark: string;
  light: string;
  age: number;
  /** Firing pose (for a transport: troops aboard). */
  act: boolean;
}

type Parts = THREE.Object3D[];

const OAK = M.wood('#6b4a2e');
const OAK_DARK = M.wood('#4a3322');
const DECK = M.wood('#a1835a');
const TEAK = M.wood('#a88a5c');
const LINEN = M.cloth('#e9e2cf');
const SPAR = M.flat('#4f3a28', 0.8);
const TAR = M.flat('#1f1c1a', 0.8);
const OCHRE = M.flat('#c99a3e', 0.7);
const BRONZE = M.flat('#b08a4a', 0.4, 0.7);
const GREY = M.steel('#7e868c');
const GREY_DECK = M.flat('#6d7378', 0.75, 0.2);
const GUN = M.flat('#3b4045', 0.45, 0.6);
const BLACK = M.flat('#26292c', 0.6, 0.3);
const WINDOW = M.flat('#1f2a33', 0.2, 0.5);
const WHITE = M.flat('#eceae4', 0.6);
const BOOT = M.flat('#1c1c1c', 0.7);
const FLASH = M.glow('#ffd47a', 3);
const SMOKE = M.flat('#d8d6d0', 1);

/** A hull plan: a fine bow tapering over `bow` of the length, a transom `stern` as wide as the beam. */
class Hull {
  constructor(
    readonly len: number,
    readonly beam: number,
    readonly bow = 0.35,
    readonly stern = 0.75,
  ) {}

  /** Half-beam at x. */
  half(x: number): number {
    const L = this.len / 2;
    const bowStart = L - this.bow * this.len;
    const sternStart = -L + 0.12 * this.len;
    if (x > bowStart) {
      const t = Math.min(1, (L - x) / (this.bow * this.len));
      return (this.beam / 2) * Math.sqrt(1 - (1 - t) ** 2);
    }
    if (x < sternStart) {
      const t = (x + L) / (0.12 * this.len);
      return (this.beam / 2) * (this.stern + (1 - this.stern) * t);
    }
    return this.beam / 2;
  }

  /** The plan outline, grown by `g` all round. */
  plan(g = 0, k = 1): [number, number][] {
    const L = this.len / 2 + g;
    const half: [number, number][] = [];
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = L - t * this.bow * this.len;
      half.push([x, (this.half(Math.min(x, this.len / 2)) + (i ? g : 0)) * k]);
    }
    half.push([-this.len / 2 + 0.12 * this.len, (this.beam / 2 + g) * k]);
    half.push([-L, ((this.beam / 2) * this.stern + g) * k]);
    return sym(half);
  }

  /** The hull from just below the waterline up to `fb`, flared (k < 1 below) or tumbled home (k > 1). */
  body(s: Surface, fb: number, flare = 0.86): Parts {
    const lowK = flare;
    return [plate(s, this.plan(0, lowK), -0.01, fb * 0.45 + 0.01), plate(s, this.plan(0), fb * 0.45, fb * 0.55)];
  }

  /** A painted band around the hull from y0 to y1. */
  band(s: Surface, y0: number, y1: number, g = 0.006): THREE.Mesh {
    return plate(s, this.plan(g), y0, y1 - y0);
  }

  deck(s: Surface, y: number): THREE.Mesh {
    return plate(s, this.plan(-0.01), y, 0.006);
  }
}

/** A round spar between two points. */
function strut(s: Surface, a: [number, number, number], b: [number, number, number], r: number): THREE.Mesh {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, 6);
  const m = mesh(g, s);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

function ball(s: Surface, x: number, y: number, z: number, r: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), s.mat);
  m.position.set(x, y, z);
  return m;
}

/** A disc facing across the ship (a shield on the rail, a radar face). */
function discZ(s: Surface, x: number, y: number, z: number, r: number, seg = 10): THREE.Mesh {
  const m = cylinder(s, 0, 0, r, -0.003, 0.003, seg);
  m.geometry.rotateX(Math.PI / 2);
  m.geometry.translate(x, y, z);
  return m;
}

function discX(s: Surface, x: number, y: number, z: number, r: number, seg = 8): THREE.Mesh {
  const m = cylinder(s, 0, 0, r, -0.003, 0.003, seg);
  m.geometry.rotateZ(Math.PI / 2);
  m.geometry.translate(x, y, z);
  return m;
}

// ── sail ──────────────────────────────────────────────────────────────────

/** A mast with square sails in tiers, each a little narrower; `paint` picks the cloth of each tier. */
function squareRig(x: number, y0: number, h: number, w: number, tiers: number, paint: (i: number) => Surface): Parts {
  const out: Parts = [cylinder(SPAR, x, 0, 0.012, y0, y0 + h, 6, 0.008)];
  const tier = (h * 0.82) / tiers;
  for (let i = 0; i < tiers; i++) {
    const yb = y0 + h * 0.14 + i * tier;
    const ww = w * (1 - i * 0.16);
    // the sail bellies forward: a fuller middle panel over a flatter one
    out.push(block(paint(i), x + 0.004, -ww, x + 0.012, ww, yb + 0.012, yb + tier - 0.01));
    out.push(block(paint(i), x + 0.012, -ww * 0.7, x + 0.022, ww * 0.7, yb + 0.02, yb + tier - 0.02));
    out.push(block(SPAR, x - 0.006, -ww - 0.02, x + 0.006, ww + 0.02, yb + tier - 0.012, yb + tier - 0.002));
  }
  return out;
}

/** A fore-and-aft triangular sail (lateen or spanker) on a mast at x. */
function lateen(x: number, y0: number, h: number, len: number, cloth: Surface): Parts {
  return [cylinder(SPAR, x, 0, 0.01, y0, y0 + h, 6, 0.007), profile(cloth, [[x - 0.005, y0 + 0.05], [x - 0.005, y0 + h * 0.95], [x - len, y0 + 0.06]], -0.004, 0.004)];
}

function gunports(hull: Hull, x0: number, x1: number, y: number, n: number, s: Surface = TAR): Parts {
  const out: Parts = [];
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / n;
    const z = hull.half(x) + 0.004;
    out.push(block(s, x - 0.016, z - 0.006, x + 0.016, z + 0.004, y, y + 0.026), block(s, x - 0.016, -z - 0.004, x + 0.016, -z + 0.006, y, y + 0.026));
  }
  return out;
}

/** Broadside: flashes at the ports and puffs of powder smoke beside the hull. */
function broadside(hull: Hull, x0: number, x1: number, y: number, n: number): Parts {
  const out: Parts = [];
  for (let i = 0; i < n; i += 2) {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / n;
    for (const sz of [1, -1]) {
      const z = (hull.half(x) + 0.03) * sz;
      out.push(ball(FLASH, x, y + 0.012, z, 0.02), ball(SMOKE, x + 0.01, y + 0.03, z + 0.05 * sz, 0.045), ball(SMOKE, x - 0.03, y + 0.05, z + 0.08 * sz, 0.035));
    }
  }
  return out;
}

function ensign(k: ShipKit, x: number, y: number, pole: number, size = 0.12): Parts {
  return flag(M.cloth(k.team), x, 0, y, pole, size);
}

// ── steel ─────────────────────────────────────────────────────────────────

/** A gun turret at x on deck height y, barrels `n` facing +x (or aft with dir −1). */
function turret(x: number, y: number, size: number, n: number, dir: 1 | -1, k: ShipKit, s: Surface = GREY): Parts {
  const out: Parts = [cylinder(s, x, 0, size * 0.55, y, y + size * 0.18, 12)];
  out.push(profile(s, [[x - size * 0.55, y], [x + size * 0.5, y], [x + size * 0.42, y + size * 0.42], [x - size * 0.5, y + size * 0.42]].map(([px, py]) => [x + (px - x) * dir, py] as [number, number]), -size * 0.42, size * 0.42));
  const len = size * 1.6;
  for (let i = 0; i < n; i++) {
    const z = (i - (n - 1) / 2) * size * 0.26;
    const x0 = x + size * 0.4 * dir;
    const x1 = x0 + len * dir;
    out.push(rodX(GUN, Math.min(x0, x1), Math.max(x0, x1), y + size * 0.24, z, size * 0.06, size * 0.05));
    if (k.act && dir === 1) out.push(ball(FLASH, x1 + 0.02, y + size * 0.24, z, size * 0.14));
  }
  return out;
}

/** A funnel with a dark cap, raked aft by `rake`. */
function funnel(x: number, y: number, h: number, r: number, rake = 0.04, s: Surface = GREY): Parts {
  const f = cylinder(s, 0, 0, r, 0, h, 12, r * 0.92);
  f.geometry.scale(1.25, 1, 1);
  f.geometry.rotateZ(rake);
  f.geometry.translate(x, y, 0);
  const cap = cylinder(BLACK, 0, 0, r * 0.95, h - 0.02, h + 0.005, 12);
  cap.geometry.scale(1.25, 1, 1);
  cap.geometry.rotateZ(rake);
  cap.geometry.translate(x, y, 0);
  return [f, cap];
}

/** Vertical launch cells: a dark deck plate ruled into hatches. */
function cells(x0: number, x1: number, w: number, y: number): Parts {
  const out: Parts = [block(BLACK, x0, -w, x1, w, y, y + 0.008)];
  for (let x = x0 + 0.02; x < x1 - 0.01; x += 0.035) for (let z = -w + 0.02; z < w - 0.01; z += 0.035) out.push(block(GUN, x, z, x + 0.025, z + 0.025, y + 0.008, y + 0.011));
  return out;
}

/** The owner's mark on a steel hull: a stripe under the deck edge and a pennant number at the bow. */
function markings(hull: Hull, fb: number, k: ShipKit): Parts {
  const team = M.flat(k.team, 0.6);
  const x = hull.len / 2 - hull.len * 0.16;
  const z = hull.half(x) + 0.004;
  return [
    hull.band(BOOT, -0.01, 0.012),
    hull.band(team, fb - 0.018, fb - 0.006, 0.005),
    block(WHITE, x - 0.05, z - 0.004, x, z + 0.002, fb * 0.35, fb * 0.75),
    block(WHITE, x - 0.05, -z - 0.002, x, -z + 0.004, fb * 0.35, fb * 0.75),
  ];
}

// ── warships ──────────────────────────────────────────────────────────────

function galley(k: ShipKit, trireme: boolean): Parts {
  const hull = new Hull(trireme ? 1.15 : 1.05, trireme ? 0.22 : 0.2, 0.3, 0.55);
  const fb = 0.07;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(OAK, fb), hull.deck(DECK, fb)];
  out.push(hull.band(M.flat(k.team, 0.7), fb - 0.022, fb - 0.004));
  // the bronze ram at the waterline and the stern curling up like a tail
  out.push(rodX(BRONZE, L - 0.04, L + 0.11, 0.015, 0, 0.022, 0.006));
  out.push(profile(OAK, [[-L + 0.02, fb - 0.01], [-L + 0.12, fb - 0.01], [-L - 0.02, fb + 0.14], [-L - 0.07, fb + 0.13], [-L - 0.02, fb + 0.1]], -0.02, 0.02));
  out.push(profile(OAK, [[L - 0.1, fb - 0.01], [L - 0.02, fb - 0.01], [L + 0.02, fb + 0.06], [L - 0.02, fb + 0.06]], -0.025, 0.025));
  // eyes on the bow
  for (const sz of [1, -1]) out.push(discZ(WHITE, L - 0.13, fb * 0.55, (hull.half(L - 0.13) + 0.004) * sz, 0.014), discZ(TAR, L - 0.13, fb * 0.55, (hull.half(L - 0.13) + 0.007) * sz, 0.007));
  // oars, one or two banks a side
  const banks = trireme ? 2 : 1;
  for (let bank = 0; bank < banks; bank++) {
    const y = fb * (bank ? 0.45 : 0.85);
    for (let i = 0; i < 9; i++) {
      const x = -L + 0.24 + i * ((hull.len - 0.5) / 8) + bank * 0.03;
      for (const sz of [1, -1]) {
        const z = (hull.half(x) + 0.002) * sz;
        out.push(strut(SPAR, [x, y, z], [x - 0.05, -0.005, z + (0.2 - bank * 0.02) * sz], 0.005));
      }
    }
  }
  // shields along the rail in the owner's colour
  if (trireme) {
    for (let i = 0; i < 8; i++) {
      const x = -L + 0.28 + i * ((hull.len - 0.6) / 7);
      for (const sz of [1, -1]) out.push(discZ(M.flat(i % 2 ? k.team : k.light, 0.7), x, fb + 0.025, (hull.half(x) + 0.006) * sz, 0.026));
    }
  }
  out.push(...squareRig(0.04, fb, 0.44, 0.17, 1, () => M.cloth(k.team)));
  // a pale stripe across the sail
  out.push(block(LINEN, 0.065, -0.17, 0.068, 0.17, fb + 0.2, fb + 0.24));
  return out;
}

function cog(k: ShipKit): Parts {
  const hull = new Hull(0.95, 0.34, 0.3, 0.85);
  const fb = 0.15;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(OAK, fb, 0.8), hull.deck(DECK, fb), hull.band(OAK_DARK, fb * 0.5, fb * 0.58)];
  // fore and stern castles, battlemented, in the owner's colour
  const castle = (x0: number, x1: number, h: number) => {
    const w = Math.min(hull.half(x0), hull.half(x1)) - 0.01;
    const parts: Parts = [block(OAK, x0, -w, x1, w, fb, fb + h)];
    parts.push(block(M.flat(k.team, 0.7), x0 - 0.004, -w - 0.004, x1 + 0.004, w + 0.004, fb + h - 0.03, fb + h - 0.012));
    for (let x = x0 + 0.02; x < x1 - 0.01; x += 0.05) for (const sz of [1, -1]) parts.push(block(OAK, x, sz * w - 0.012, x + 0.025, sz * w + 0.012, fb + h, fb + h + 0.025));
    return parts;
  };
  out.push(...castle(L - 0.26, L - 0.06, 0.08), ...castle(-L + 0.02, -L + 0.28, 0.12));
  out.push(...squareRig(0.0, fb, 0.62, 0.22, 1, () => LINEN));
  // the owner's cross on the sail
  out.push(block(M.cloth(k.team), 0.024, -0.025, 0.028, 0.025, fb + 0.12, fb + 0.5), block(M.cloth(k.team), 0.024, -0.2, 0.028, 0.2, fb + 0.29, fb + 0.33));
  out.push(...ensign(k, -L + 0.08, fb + 0.12, 0.2, 0.08));
  return out;
}

function galleon(k: ShipKit, frigate: boolean): Parts {
  const hull = frigate ? new Hull(1.3, 0.27, 0.32, 0.75) : new Hull(1.2, 0.3, 0.3, 0.8);
  const fb = frigate ? 0.13 : 0.14;
  const L = hull.len / 2;
  const skin = frigate ? BLACK : OAK;
  const out: Parts = [...hull.body(skin, fb, 0.84), hull.deck(DECK, fb)];
  if (frigate) out.push(hull.band(OCHRE, fb * 0.42, fb * 0.78));
  else out.push(hull.band(M.flat(k.team, 0.7), fb - 0.028, fb - 0.012));
  out.push(...gunports(hull, -L + 0.18, L - 0.3, fb * 0.5, frigate ? 9 : 6));
  // raised quarterdeck and stern; a forecastle
  const w = (x: number) => hull.half(x) - 0.004;
  if (!frigate) {
    out.push(block(OAK, -L + 0.01, -w(-L + 0.4), -L + 0.42, w(-L + 0.4), fb, fb + 0.07), block(OAK, -L + 0.01, -w(-L + 0.2) * 0.9, -L + 0.22, w(-L + 0.2) * 0.9, fb + 0.07, fb + 0.13));
    out.push(block(M.flat(k.team, 0.7), -L + 0.005, -w(-L + 0.2) * 0.9 - 0.004, -L + 0.22, w(-L + 0.2) * 0.9 + 0.004, fb + 0.1, fb + 0.115));
    out.push(block(OAK, L - 0.32, -w(L - 0.15), L - 0.12, w(L - 0.15), fb, fb + 0.05));
  } else {
    out.push(block(skin, -L + 0.01, -w(-L + 0.3), -L + 0.3, w(-L + 0.3), fb, fb + 0.04));
  }
  // stern windows
  out.push(block(WINDOW, -L - 0.006, -0.06, -L + 0.004, 0.06, fb + 0.02, fb + (frigate ? 0.035 : 0.09)));
  // bowsprit
  out.push(strut(SPAR, [L - 0.06, fb + 0.02, 0], [L + 0.2, fb + 0.12, 0], 0.008));
  const sail = (i: number) => (i === 0 ? M.cloth(frigate ? '#e9e2cf' : k.team) : LINEN);
  const tiers = frigate ? 3 : 2;
  out.push(...squareRig(L - 0.36, fb, frigate ? 0.66 : 0.6, 0.14, tiers, sail));
  out.push(...squareRig(0.0, fb, frigate ? 0.78 : 0.72, 0.17, tiers, sail));
  if (frigate) out.push(...squareRig(-L + 0.34, fb, 0.58, 0.12, 2, sail), ...lateen(-L + 0.2, fb + 0.04, 0.32, 0.18, LINEN));
  else out.push(...lateen(-L + 0.3, fb + 0.07, 0.48, 0.24, LINEN));
  out.push(...ensign(k, 0.0, fb + (frigate ? 0.78 : 0.72), 0.06, 0.1));
  if (k.act && frigate) out.push(...broadside(hull, -L + 0.18, L - 0.3, fb * 0.5, 9));
  else if (k.act) out.push(...broadside(hull, -L + 0.18, L - 0.3, fb * 0.5, 6));
  return out;
}

function destroyer(k: ShipKit): Parts {
  const hull = new Hull(1.3, 0.17, 0.3, 0.7);
  const fb = 0.08;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(GREY, fb, 0.9), hull.deck(GREY_DECK, fb), ...markings(hull, fb, k)];
  // raised forecastle
  out.push(plate(GREY, new Hull(0.5, 0.16, 0.6, 1).plan(), fb, 0.025));
  out[out.length - 1]!.position.x = L - 0.25;
  out.push(block(GREY, 0.12, -0.05, 0.3, 0.05, fb, fb + 0.1), block(WINDOW, 0.299, -0.045, 0.304, 0.045, fb + 0.07, fb + 0.09));
  out.push(block(GREY, 0.18, -0.06, 0.3, 0.06, fb + 0.1, fb + 0.115));
  out.push(cylinder(GUN, 0.17, 0, 0.008, fb + 0.1, fb + 0.38, 5), block(GUN, 0.165, -0.06, 0.175, 0.06, fb + 0.3, fb + 0.31));
  out.push(...funnel(0.0, fb, 0.17, 0.032), ...funnel(-0.14, fb, 0.15, 0.03));
  out.push(...turret(L - 0.16, fb + 0.025, 0.09, 1, 1, k), ...turret(-L + 0.14, fb, 0.09, 1, -1, k));
  // torpedo tubes amidships
  for (const z of [-0.03, 0, 0.03]) out.push(rodX(GUN, -0.36, -0.22, fb + 0.03, z, 0.012));
  out.push(...ensign(k, -L + 0.05, fb, 0.12, 0.07));
  return out;
}

function missileDestroyer(k: ShipKit, cruiser: boolean): Parts {
  const hull = cruiser ? new Hull(1.7, 0.3, 0.3, 0.8) : new Hull(1.35, 0.19, 0.32, 0.75);
  const fb = cruiser ? 0.12 : 0.09;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(GREY, fb, 0.9), hull.deck(GREY_DECK, fb), ...markings(hull, fb, k)];
  const w = cruiser ? 0.11 : 0.075;
  // the main deckhouse with sloped faces and radar arrays
  const house = (x0: number, x1: number, h: number, ww: number) => {
    const parts: Parts = [profile(GREY, [[x0, fb], [x1, fb], [x1 - 0.04, fb + h], [x0 + 0.02, fb + h]], -ww, ww)];
    parts.push(block(WINDOW, x1 - 0.045, -ww * 0.8, x1 - 0.03, ww * 0.8, fb + h * 0.75, fb + h * 0.88));
    return parts;
  };
  if (cruiser) {
    out.push(...house(0.02, 0.4, 0.26, w), ...house(-0.38, -0.08, 0.2, w * 0.9));
    for (const [x, y] of [[0.36, fb + 0.15], [-0.11, fb + 0.11]] as const) out.push(discX(M.flat('#3b4249', 0.5, 0.4), x + 0.012, y, 0, 0.055, 8));
    for (const sz of [1, -1]) out.push(discZ(M.flat('#3b4249', 0.5, 0.4), 0.2, fb + 0.15, (w + 0.004) * sz, 0.055, 8));
    out.push(...cells(L - 0.42, L - 0.2, 0.08, fb), ...cells(-L + 0.12, -L + 0.34, 0.08, fb));
    out.push(...turret(L - 0.1, fb, 0.1, 1, 1, k), ...funnel(-0.02, fb + 0.1, 0.1, 0.04, 0.05));
    out.push(cylinder(GUN, 0.22, 0, 0.012, fb + 0.26, fb + 0.5, 6), ball(WHITE, 0.22, fb + 0.52, 0, 0.035));
  } else {
    out.push(...house(-0.16, 0.3, 0.17, w));
    out.push(discX(M.flat('#3b4249', 0.5, 0.4), 0.27, fb + 0.1, 0, 0.04, 8));
    for (const sz of [1, -1]) out.push(discZ(M.flat('#3b4249', 0.5, 0.4), 0.1, fb + 0.1, (w + 0.004) * sz, 0.04, 8));
    out.push(...cells(L - 0.36, L - 0.22, 0.06, fb), ...cells(-0.32, -0.2, 0.06, fb));
    out.push(...turret(L - 0.12, fb, 0.08, 1, 1, k), ...funnel(-0.08, fb + 0.12, 0.08, 0.035, 0.06));
    out.push(cylinder(GUN, 0.1, 0, 0.01, fb + 0.17, fb + 0.42, 6), block(GUN, 0.08, -0.05, 0.12, 0.05, fb + 0.33, fb + 0.345), ball(WHITE, 0.1, fb + 0.44, 0, 0.025));
    // flight deck aft with its H
    out.push(block(GREY_DECK, -L + 0.02, -0.07, -L + 0.22, 0.07, fb + 0.003, fb + 0.008));
    out.push(block(WHITE, -L + 0.08, -0.035, -L + 0.095, 0.035, fb + 0.008, fb + 0.01), block(WHITE, -L + 0.145, -0.035, -L + 0.16, 0.035, fb + 0.008, fb + 0.01), block(WHITE, -L + 0.08, -0.006, -L + 0.16, 0.006, fb + 0.008, fb + 0.01));
  }
  if (k.act) out.push(ball(M.glow('#ffb35a', 2.4), L - 0.3, fb + 0.06, 0, 0.03), ball(SMOKE, L - 0.3, fb + 0.12, 0, 0.05), ball(SMOKE, L - 0.28, fb + 0.2, 0.01, 0.04));
  out.push(...ensign(k, -L + 0.04, fb, 0.12, 0.07));
  return out;
}

function stealthDestroyer(k: ShipKit): Parts {
  const hull = new Hull(1.4, 0.2, 0.45, 0.8);
  const fb = 0.1;
  const L = hull.len / 2;
  const skin = M.flat('#5a6066', 0.55, 0.35);
  // tumblehome: the sides lean inward above the waterline
  const out: Parts = [plate(skin, hull.plan(), -0.01, 0.05), plate(skin, hull.plan(-0.015, 0.84), 0.04, fb - 0.04), plate(GREY_DECK, hull.plan(-0.02, 0.8), fb - 0.002, 0.006)];
  out.push(hull.band(BOOT, -0.01, 0.01), hull.band(M.flat(k.team, 0.6), 0.03, 0.04, 0.004));
  // the faceted deckhouse
  out.push(profile(skin, [[-0.3, fb], [0.26, fb], [0.18, fb + 0.2], [-0.2, fb + 0.2]], -0.07, 0.07));
  const top = cone(skin, 0.0, 0, 0.09, fb + 0.2, 0.14, 4);
  top.geometry.rotateY(Math.PI / 4);
  top.geometry.translate(0, 0, 0);
  out.push(top);
  // gun in a faceted shield
  const shield = cone(skin, 0, 0, 0.05, 0, 0.05, 4);
  shield.geometry.rotateY(Math.PI / 4);
  shield.geometry.translate(L - 0.28, fb, 0);
  out.push(shield, rodX(GUN, L - 0.26, L - 0.08, fb + 0.022, 0, 0.007));
  if (k.act) out.push(ball(FLASH, L - 0.06, fb + 0.022, 0, 0.022));
  out.push(...cells(L - 0.48, L - 0.34, 0.05, fb - 0.002), ...cells(-L + 0.18, -L + 0.34, 0.05, fb - 0.002));
  const x = L - 0.42;
  const z = hull.half(x) * 0.9;
  out.push(block(WHITE, x - 0.05, z - 0.002, x, z + 0.004, 0.045, 0.08), block(WHITE, x - 0.05, -z - 0.004, x, -z + 0.002, 0.045, 0.08));
  out.push(...ensign(k, -0.15, fb + 0.2, 0.1, 0.06));
  return out;
}

// ── battleships ───────────────────────────────────────────────────────────

function shipOfTheLine(k: ShipKit, threeDecker: boolean): Parts {
  const hull = threeDecker ? new Hull(1.55, 0.38, 0.28, 0.82) : new Hull(1.45, 0.36, 0.28, 0.82);
  const fb = threeDecker ? 0.24 : 0.2;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(threeDecker ? BLACK : OAK, fb, 0.84), hull.deck(DECK, fb)];
  const decks = threeDecker ? 3 : 2;
  for (let d = 0; d < decks; d++) {
    const y = fb * (0.26 + d * (0.6 / decks));
    out.push(hull.band(threeDecker ? OCHRE : M.flat(k.team, 0.7), y - 0.008, y + 0.034, 0.004));
    out.push(...gunports(hull, -L + 0.2, L - 0.3, y, 11 - d));
  }
  // the towering stern with its galleries
  out.push(block(threeDecker ? BLACK : OAK, -L + 0.01, -hull.half(-L + 0.3) + 0.01, -L + 0.36, hull.half(-L + 0.3) - 0.01, fb, fb + 0.08));
  out.push(block(WINDOW, -L - 0.006, -0.12, -L + 0.004, 0.12, fb - 0.05, fb + 0.06), block(OCHRE, -L - 0.008, -0.13, -L + 0.004, 0.13, fb + 0.06, fb + 0.075));
  out.push(block(M.flat(k.team, 0.7), -L + 0.005, -hull.half(-L + 0.3) + 0.005, -L + 0.36, hull.half(-L + 0.3) - 0.005, fb + 0.065, fb + 0.082));
  out.push(strut(SPAR, [L - 0.06, fb, 0], [L + 0.24, fb + 0.14, 0], 0.01));
  const sail = (i: number) => (i === 0 && !threeDecker ? M.cloth(k.team) : LINEN);
  out.push(...squareRig(L - 0.4, fb, 0.78, 0.18, 3, sail));
  out.push(...squareRig(0.0, fb, 0.94, 0.21, 3, sail));
  out.push(...squareRig(-L + 0.4, fb, 0.68, 0.15, 2, sail), ...lateen(-L + 0.22, fb + 0.08, 0.36, 0.2, LINEN));
  // the owner's colours, large, at the stern and the main top
  out.push(...ensign(k, -L + 0.04, fb + 0.08, 0.26, 0.14), ...ensign(k, 0.0, fb + 0.94, 0.07, 0.11));
  if (k.act) for (let d = 0; d < decks; d++) out.push(...broadside(hull, -L + 0.2, L - 0.3, fb * (0.26 + d * (0.6 / decks)), 11 - d));
  return out;
}

function dreadnought(k: ShipKit): Parts {
  const hull = new Hull(1.6, 0.3, 0.26, 0.8);
  const fb = 0.1;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(GREY, fb, 0.9), hull.deck(TEAK, fb), ...markings(hull, fb, k)];
  out.push(block(GREY, 0.1, -0.08, 0.34, 0.08, fb, fb + 0.12), block(WINDOW, 0.339, -0.07, 0.344, 0.07, fb + 0.09, fb + 0.11));
  // tripod mast with a spotting top
  for (const [dx, dz] of [[0.06, 0], [-0.05, 0.05], [-0.05, -0.05]] as const) out.push(strut(GUN, [0.26 + dx, fb + 0.12, dz], [0.26, fb + 0.5, 0], 0.008));
  out.push(block(GREY, 0.22, -0.04, 0.3, 0.04, fb + 0.46, fb + 0.52));
  out.push(...funnel(0.02, fb, 0.24, 0.04, 0.0), ...funnel(-0.16, fb, 0.24, 0.04, 0.0));
  out.push(...turret(L - 0.24, fb, 0.12, 2, 1, k), ...turret(-L + 0.26, fb, 0.12, 2, -1, k), ...turret(-L + 0.5, fb, 0.12, 2, -1, k));
  for (const sz of [1, -1]) {
    const t = turret(0.06, fb, 0.1, 2, 1, k);
    for (const m of t) m.position.z = 0.1 * sz;
    out.push(...t);
  }
  out.push(...ensign(k, -L + 0.05, fb, 0.16, 0.09));
  return out;
}

function battleship(k: ShipKit): Parts {
  const hull = new Hull(1.75, 0.32, 0.3, 0.75);
  const fb = 0.11;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(GREY, fb, 0.9), hull.deck(TEAK, fb), ...markings(hull, fb, k)];
  // the stepped tower bridge
  const steps: [number, number, number, number][] = [
    [0.02, 0.34, 0.11, 0.1],
    [0.08, 0.3, 0.085, 0.2],
    [0.12, 0.28, 0.06, 0.3],
    [0.16, 0.26, 0.04, 0.38],
  ];
  let y = fb;
  for (const [x0, x1, w, top] of steps) {
    out.push(block(GREY, x0, -w, x1, w, y, fb + top), block(WINDOW, x1 - 0.002, -w * 0.8, x1 + 0.003, w * 0.8, fb + top - 0.03, fb + top - 0.012));
    y = fb + top;
  }
  out.push(cylinder(GUN, 0.2, 0, 0.008, y, y + 0.16, 5), block(GUN, 0.19, -0.06, 0.21, 0.06, y + 0.11, y + 0.12));
  out.push(...funnel(-0.1, fb, 0.22, 0.055, 0.12));
  out.push(cylinder(GUN, -0.32, 0, 0.008, fb, fb + 0.3, 5));
  out.push(...turret(L - 0.28, fb, 0.14, 3, 1, k));
  const b2 = turret(L - 0.52, fb + 0.05, 0.14, 3, 1, k);
  out.push(block(GREY, L - 0.6, -0.07, L - 0.44, 0.07, fb, fb + 0.05), ...b2);
  out.push(...turret(-L + 0.34, fb, 0.14, 3, -1, k));
  // anti-aircraft guns down both sides
  for (let i = 0; i < 4; i++) for (const sz of [1, -1]) out.push(cylinder(GREY, -0.2 + i * 0.1, sz * 0.12, 0.018, fb, fb + 0.03, 8), rodX(GUN, -0.2 + i * 0.1, -0.14 + i * 0.1, fb + 0.035, sz * 0.12, 0.004));
  out.push(...ensign(k, -L + 0.06, fb, 0.18, 0.09));
  return out;
}

// ── submarines ────────────────────────────────────────────────────────────

function submarine(k: ShipKit): Parts {
  const age = k.age;
  const len = age >= 7 ? 1.3 : age === 6 ? 1.2 : 1.1;
  const r = age >= 6 ? 0.08 : 0.065;
  const skin = age >= 6 ? M.flat('#2a2d30', 0.55, 0.3) : M.flat('#4c545a', 0.6, 0.35);
  const g = new THREE.SphereGeometry(1, 24, 12);
  // a teardrop from the Modern Age (blunt bow, long taper), a cigar before
  g.scale(len / 2, r, r * 1.05);
  if (age >= 6) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      if (x < 0) {
        const t = -x / (len / 2);
        p.setY(i, p.getY(i) * (1 - 0.45 * t * t));
        p.setZ(i, p.getZ(i) * (1 - 0.45 * t * t));
      }
    }
    g.computeVertexNormals();
  }
  const hull = mesh(g, skin);
  hull.position.y = r * 0.15;
  const out: Parts = [hull];
  if (age === 5) out.push(block(skin, -len * 0.4, -0.035, len * 0.42, 0.035, r * 0.9, r * 1.05));
  // the sail (conning tower) with the owner's band
  const sx = age >= 6 ? len * 0.15 : 0.02;
  const sh = age >= 6 ? 0.16 : 0.12;
  out.push(profile(skin, [[sx - 0.1, r * 0.9], [sx + 0.08, r * 0.9], [sx + 0.06, r + sh], [sx - 0.06, r + sh]], -0.028, 0.028));
  out.push(block(M.flat(k.team, 0.6), sx - 0.065, -0.031, sx + 0.065, 0.031, r + sh - 0.035, r + sh - 0.015));
  if (age >= 6) out.push(block(skin, sx - 0.02, -0.11, sx + 0.04, 0.11, r + sh * 0.6, r + sh * 0.6 + 0.008));
  if (age === 5) out.push(cylinder(GUN, len * 0.2, 0, 0.018, r * 1.05, r * 1.05 + 0.03, 8), rodX(GUN, len * 0.2, len * 0.2 + 0.1, r * 1.05 + 0.025, 0, 0.007));
  // the tail: a cross of fins (an X from the Information Age)
  const fin = (rot: number) => {
    const m = block(skin, -0.05, -0.004, 0.04, 0.004, 0, 0.09);
    m.geometry.translate(0, -0.045, 0);
    m.geometry.rotateX(rot);
    m.geometry.translate(-len / 2 + 0.06, r * 0.15, 0);
    return m;
  };
  if (age >= 7) out.push(fin(Math.PI / 4), fin(-Math.PI / 4), fin((3 * Math.PI) / 4), fin((-3 * Math.PI) / 4));
  else out.push(fin(0), fin(Math.PI / 2), fin(-Math.PI / 2));
  if (k.act) out.push(ball(M.flat('#f3f6f6', 1), len / 2 + 0.04, 0.01, 0, 0.04), ball(M.flat('#f3f6f6', 1), len / 2 + 0.1, 0.01, 0.02, 0.03));
  return out;
}

/** The ship for a kind and age, as a group with the bow along +x. */
// ── fishing boats ─────────────────────────────────────────────────────────

const NET = M.flat('#5a4b36', 0.95);
const CATCH = M.flat('#b9c3c6', 0.3, 0.5);
const ORANGE = M.flat('#d9772e', 0.6, 0.2);

/** A heap of net on deck, and a basket of the catch glinting beside it. */
function netPile(x: number, y: number, r: number): Parts {
  const heap = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), NET.mat);
  heap.scale.set(1.3, 0.55, 1);
  heap.position.set(x, y, 0);
  const out: Parts = [heap, cylinder(M.wood('#8a6a3c'), x + r * 1.6, r * 0.5, r * 0.45, y, y + r * 0.5, 10)];
  for (let i = 0; i < 4; i++) out.push(ball(CATCH, x + r * 1.6 + (i % 2 ? 0.01 : -0.01), y + r * 0.52, r * 0.5 + (i < 2 ? 0.012 : -0.012), 0.012));
  return out;
}

/** An open wooden fishing boat under one sail (lateen, or square from the Medieval Age), its net heaped aft. */
function fishingSail(k: ShipKit, square: boolean): Parts {
  const hull = new Hull(0.64, 0.21, 0.32, 0.6);
  const fb = 0.07;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(OAK, fb, 0.8), hull.deck(DECK, fb - 0.02), hull.band(M.flat(k.team, 0.7), fb - 0.02, fb - 0.004)];
  // stem and sternpost rising a little
  out.push(profile(OAK, [[L - 0.06, fb - 0.01], [L, fb - 0.01], [L + 0.03, fb + 0.05], [L - 0.01, fb + 0.05]], -0.012, 0.012));
  out.push(...netPile(-L + 0.14, fb - 0.02, 0.06));
  if (square) {
    out.push(...squareRig(0.05, fb, 0.36, 0.12, 1, () => LINEN));
    out.push(block(M.cloth(k.team), 0.074, -0.12, 0.077, 0.12, fb + 0.17, fb + 0.21));
  } else {
    out.push(...lateen(0.08, fb, 0.36, 0.26, LINEN));
    out.push(profile(M.cloth(k.team), [[0.074, fb + 0.26], [0.074, fb + 0.32], [0.0, fb + 0.2]], -0.005, 0.005));
  }
  return out;
}

/** A decked fishing smack: two masts under gaff sails, a deckhouse aft and nets on the rail. */
function smack(k: ShipKit, decked: boolean): Parts {
  const hull = new Hull(0.78, 0.23, 0.32, 0.7);
  const fb = 0.09;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(decked ? BLACK : OAK, fb, 0.82), hull.deck(DECK, fb), hull.band(M.flat(k.team, 0.7), fb - 0.024, fb - 0.008)];
  out.push(strut(SPAR, [L - 0.05, fb + 0.01, 0], [L + 0.16, fb + 0.06, 0], 0.006));
  out.push(...lateen(0.12, fb, 0.48, 0.3, LINEN), ...lateen(-0.2, fb, 0.36, 0.2, M.cloth(k.team)));
  // a jib from the bowsprit to the foremast
  out.push(profile(LINEN, [[L + 0.15, fb + 0.06], [0.13, fb + 0.44], [0.13, fb + 0.08]], -0.003, 0.003));
  if (decked) out.push(block(OAK, -L + 0.06, -0.06, -L + 0.2, 0.06, fb, fb + 0.07), block(WINDOW, -L + 0.198, -0.04, -L + 0.202, 0.04, fb + 0.03, fb + 0.055));
  out.push(...netPile(-0.04, fb, 0.055));
  return out;
}

/** A steam trawler: a black hull, a tall thin funnel amidships, the wheelhouse behind it and the trawl gallows. */
function steamTrawler(k: ShipKit): Parts {
  const hull = new Hull(0.84, 0.2, 0.3, 0.75);
  const fb = 0.1;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(BLACK, fb, 0.86), hull.deck(DECK, fb), hull.band(M.flat(k.team, 0.6), fb - 0.02, fb - 0.006), hull.band(M.flat('#7a2a22', 0.8), -0.01, 0.012)];
  // raised forecastle
  out.push(block(BLACK, L - 0.22, -hull.half(L - 0.12) + 0.004, L - 0.05, hull.half(L - 0.12) - 0.004, fb, fb + 0.03));
  out.push(block(WHITE, -0.12, -0.06, 0.0, 0.06, fb, fb + 0.1), block(WINDOW, -0.002, -0.05, 0.002, 0.05, fb + 0.06, fb + 0.085));
  out.push(...funnel(0.07, fb, 0.2, 0.026, 0.06, BLACK));
  out.push(block(M.flat(k.team, 0.6), 0.04, -0.034, 0.1, 0.034, fb + 0.12, fb + 0.145));
  out.push(cylinder(SPAR, L - 0.16, 0, 0.007, fb, fb + 0.34, 6), cylinder(SPAR, -L + 0.12, 0, 0.006, fb, fb + 0.24, 6));
  // gallows: arched frames on the side that hauls the trawl
  for (const x of [L - 0.26, -L + 0.2]) out.push(strut(GUN, [x - 0.03, fb, 0.08], [x, fb + 0.1, 0.13], 0.006), strut(GUN, [x + 0.03, fb, 0.08], [x, fb + 0.1, 0.13], 0.006));
  out.push(...netPile(-L + 0.1, fb, 0.04));
  return out;
}

/** A modern stern trawler: a high bow, the bridge forward, a net drum and an orange gantry over the stern ramp; bigger again as a factory ship. */
function sternTrawler(k: ShipKit, factory: boolean): Parts {
  const hull = new Hull(factory ? 1.0 : 0.86, factory ? 0.24 : 0.21, 0.3, 0.92);
  const fb = factory ? 0.13 : 0.11;
  const L = hull.len / 2;
  const paint = M.flat(k.dark, 0.6, 0.1);
  const out: Parts = [...hull.body(paint, fb, 0.88), hull.deck(GREY_DECK, fb), hull.band(BOOT, -0.01, 0.014), hull.band(WHITE, fb - 0.014, fb - 0.004)];
  const w = (x: number) => hull.half(x) - 0.01;
  // the bridge block forward, white, with its windows and a mast with radar
  const b0 = L - (factory ? 0.42 : 0.36);
  const b1 = L - 0.14;
  out.push(block(paint, b0, -w(b1), b1, w(b1), fb, fb + 0.04), block(WHITE, b0 + 0.02, -w(b1) + 0.02, b1 - 0.02, w(b1) - 0.02, fb + 0.04, fb + (factory ? 0.15 : 0.12)));
  out.push(block(WINDOW, b1 - 0.024, -w(b1) + 0.03, b1 - 0.016, w(b1) - 0.03, fb + (factory ? 0.11 : 0.085), fb + (factory ? 0.135 : 0.108)));
  const top = fb + (factory ? 0.15 : 0.12);
  out.push(cylinder(GREY, b0 + 0.08, 0, 0.007, top, top + 0.16, 6), block(WHITE, b0 + 0.05, -0.035, b0 + 0.11, 0.035, top + 0.12, top + 0.13));
  out.push(block(M.flat(k.team, 0.6), b0 + 0.02, -w(b1) + 0.015, b1 - 0.02, w(b1) - 0.015, top - 0.012, top));
  // the working deck aft: net drum and the gantry over the stern
  const drum = cylinder(NET, 0, 0, 0.05, -0.09, 0.09, 12);
  drum.geometry.rotateX(Math.PI / 2);
  drum.geometry.translate(-L + 0.24, fb + 0.05, 0);
  out.push(drum, block(GUN, -L + 0.2, -0.1, -L + 0.28, -0.09, fb, fb + 0.06), block(GUN, -L + 0.2, 0.09, -L + 0.28, 0.1, fb, fb + 0.06));
  const gx = -L + 0.06;
  for (const z of [-w(gx) + 0.01, w(gx) - 0.01]) out.push(strut(ORANGE, [gx, fb, z], [gx - 0.02, fb + 0.2, z * 0.9], 0.009));
  out.push(rodX(ORANGE, gx - 0.035, gx - 0.005, fb + 0.2, 0, 0.012), block(ORANGE, gx - 0.03, -w(gx) + 0.005, gx - 0.01, w(gx) - 0.005, fb + 0.19, fb + 0.21));
  if (factory) {
    // the factory deck: a long housing amidships with a second, smaller funnel
    out.push(block(WHITE, -L + 0.34, -w(0) + 0.02, b0, w(0) - 0.02, fb, fb + 0.06));
    out.push(...funnel(b0 - 0.08, fb + 0.06, 0.1, 0.03, 0.05, M.flat(k.team, 0.6)));
  } else out.push(...funnel(b0 - 0.04, fb, 0.12, 0.022, 0.05, M.flat(k.team, 0.6)));
  return out;
}

function fishingBoat(k: ShipKit): Parts {
  const age = k.age;
  if (age >= 6) return sternTrawler(k, age >= 7);
  if (age === 5) return steamTrawler(k);
  if (age >= 3) return smack(k, age === 4);
  return fishingSail(k, age === 2);
}

// ── transports ────────────────────────────────────────────────────────────

const SKIN = M.flat('#c79a74', 0.8);
const KHAKI = M.flat('#6b6a48', 0.85);
const OLIVE = M.steel('#59603f');

/**
 * Troops standing on deck in ranks between x0 and x1, up to `w` either side
 * of the keel: a body in the owner's colour (khaki from the Industrial Age),
 * a head and a helmet. Shown only when the ship is carrying troops.
 */
function troops(k: ShipKit, x0: number, x1: number, w: number, y: number): Parts {
  const out: Parts = [];
  const body = k.age >= 5 ? KHAKI : M.flat(k.team, 0.75);
  const helm = k.age >= 5 ? OLIVE : k.age <= 1 ? BRONZE : M.steel('#8e9399');
  const files = Math.max(2, Math.round((2 * w) / 0.045));
  for (let x = x0; x <= x1; x += 0.05) {
    for (let f = 0; f < files; f++) {
      const z = -w + ((f + 0.5) * 2 * w) / files + ((Math.round(x * 100) % 2) - 0.5) * 0.008;
      out.push(cylinder(body, x, z, 0.012, y, y + 0.04, 6, 0.01), ball(SKIN, x, y + 0.05, z, 0.01), ball(helm, x, y + 0.056, z, 0.011));
    }
  }
  if (k.age < 5) for (let x = x0; x <= x1; x += 0.1) out.push(cylinder(SPAR, x + 0.01, -w * 0.5, 0.003, y + 0.03, y + 0.11, 4), cylinder(SPAR, x + 0.01, w * 0.5, 0.003, y + 0.03, y + 0.11, 4));
  return out;
}

/** A broad oared barge (a troop galley from the Classical Age), shields on the rail and a square sail. */
function troopGalley(k: ShipKit, galleyBuilt: boolean): Parts {
  const hull = new Hull(galleyBuilt ? 1.0 : 0.9, galleyBuilt ? 0.3 : 0.32, 0.26, 0.8);
  const fb = 0.08;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(OAK, fb, 0.84), hull.deck(DECK, fb), hull.band(M.flat(k.team, 0.7), fb - 0.024, fb - 0.006)];
  // a stern post curling up, a blunt stem
  out.push(profile(OAK, [[-L + 0.02, fb - 0.01], [-L + 0.12, fb - 0.01], [-L - 0.02, fb + 0.12], [-L - 0.06, fb + 0.11], [-L - 0.02, fb + 0.08]], -0.02, 0.02));
  out.push(profile(OAK, [[L - 0.08, fb - 0.01], [L - 0.01, fb - 0.01], [L + 0.02, fb + 0.05], [L - 0.03, fb + 0.05]], -0.025, 0.025));
  for (let i = 0; i < 7; i++) {
    const x = -L + 0.2 + i * ((hull.len - 0.42) / 6);
    for (const sz of [1, -1]) {
      const z = (hull.half(x) + 0.002) * sz;
      out.push(strut(SPAR, [x, fb * 0.8, z], [x - 0.05, -0.005, z + 0.2 * sz], 0.005));
      if (galleyBuilt) out.push(discZ(M.flat(i % 2 ? k.team : k.light, 0.7), x + 0.04, fb + 0.022, (hull.half(x + 0.04) + 0.006) * sz, 0.024));
    }
  }
  out.push(...squareRig(0.08, fb, galleyBuilt ? 0.46 : 0.38, galleyBuilt ? 0.18 : 0.15, 1, () => (galleyBuilt ? M.cloth(k.team) : LINEN)));
  if (k.act) out.push(...troops(k, -L + 0.16, L - 0.2, hull.beam / 2 - 0.05, fb));
  return out;
}

/** A broad cog with a stern castle and open waist for the troops (the Medieval and Gunpowder transports). */
function transportCog(k: ShipKit, twoMasts: boolean): Parts {
  const hull = new Hull(twoMasts ? 1.15 : 1.0, 0.34, 0.28, 0.85);
  const fb = 0.14;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(OAK, fb, 0.8), hull.deck(DECK, fb), hull.band(OAK_DARK, fb * 0.5, fb * 0.58)];
  const w = (x: number) => hull.half(x) - 0.012;
  out.push(block(OAK, -L + 0.02, -w(-L + 0.26), -L + 0.26, w(-L + 0.26), fb, fb + 0.1));
  out.push(block(M.flat(k.team, 0.7), -L + 0.016, -w(-L + 0.26) - 0.004, -L + 0.264, w(-L + 0.26) + 0.004, fb + 0.07, fb + 0.088));
  out.push(block(WINDOW, -L - 0.004, -0.05, -L + 0.022, 0.05, fb + 0.03, fb + 0.07));
  out.push(strut(SPAR, [L - 0.06, fb + 0.02, 0], [L + 0.16, fb + 0.1, 0], 0.008));
  out.push(...squareRig(twoMasts ? 0.1 : 0.04, fb, 0.62, 0.2, twoMasts ? 2 : 1, (i) => (i === 0 ? M.cloth(k.team) : LINEN)));
  if (twoMasts) out.push(...squareRig(L - 0.3, fb, 0.48, 0.15, 1, () => LINEN), ...lateen(-L + 0.18, fb + 0.1, 0.34, 0.16, LINEN));
  out.push(...ensign(k, -L + 0.06, fb + 0.1, 0.18, 0.08));
  if (k.act) out.push(...troops(k, -L + 0.32, L - 0.22, hull.beam / 2 - 0.06, fb));
  return out;
}

/** A steam transport: a long black hull, two funnels, white saloon deckhouses and boats on davits. */
function steamTransport(k: ShipKit): Parts {
  const hull = new Hull(1.3, 0.26, 0.28, 0.8);
  const fb = 0.12;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(BLACK, fb, 0.88), hull.deck(DECK, fb), hull.band(M.flat('#7a2a22', 0.8), -0.01, 0.014), hull.band(M.flat(k.team, 0.6), fb - 0.02, fb - 0.006)];
  out.push(block(WHITE, -0.34, -0.09, 0.22, 0.09, fb, fb + 0.07), block(WHITE, -0.2, -0.07, 0.14, 0.07, fb + 0.07, fb + 0.12));
  for (let x = -0.3; x < 0.2; x += 0.06) for (const sz of [1, -1]) out.push(block(WINDOW, x, sz * 0.09 - 0.002, x + 0.03, sz * 0.09 + 0.002, fb + 0.03, fb + 0.05));
  out.push(block(WINDOW, 0.138, -0.06, 0.142, 0.06, fb + 0.09, fb + 0.11));
  out.push(...funnel(0.0, fb + 0.12, 0.17, 0.034, 0.06, M.flat(k.team, 0.6)), ...funnel(-0.14, fb + 0.12, 0.17, 0.034, 0.06, M.flat(k.team, 0.6)));
  out.push(cylinder(SPAR, L - 0.2, 0, 0.008, fb, fb + 0.4, 6), cylinder(SPAR, -L + 0.18, 0, 0.007, fb, fb + 0.34, 6));
  // lifeboats along the deckhouse
  for (const x of [-0.28, -0.06, 0.16]) for (const sz of [1, -1]) out.push(block(WHITE, x - 0.04, sz * 0.11 - 0.012, x + 0.04, sz * 0.11 + 0.012, fb + 0.1, fb + 0.125));
  out.push(...ensign(k, -L + 0.04, fb, 0.12, 0.07));
  if (k.act) out.push(...troops(k, 0.26, L - 0.2, 0.08, fb), ...troops(k, -L + 0.12, -0.4, 0.08, fb));
  return out;
}

/** A landing ship: flat-bottomed and slab-sided, bow doors forward, the bridge aft and the tank deck open between. */
function landingShip(k: ShipKit, assault: boolean): Parts {
  const hull = new Hull(assault ? 1.4 : 1.3, assault ? 0.28 : 0.24, 0.16, 0.95);
  const fb = assault ? 0.14 : 0.11;
  const L = hull.len / 2;
  const skin = assault ? GREY : M.steel('#6f7a72');
  const out: Parts = [...hull.body(skin, fb, 0.94), hull.deck(GREY_DECK, fb), ...markings(hull, fb, k)];
  const w = (x: number) => hull.half(x) - 0.012;
  // bow doors: a blunt, split prow
  out.push(block(BLACK, L - 0.035, -0.003, L - 0.01, 0.003, 0.02, fb - 0.01));
  // the bridge block aft, stepped, with a mast
  const b0 = -L + 0.04;
  const b1 = -L + (assault ? 0.4 : 0.32);
  out.push(block(skin, b0, -w(b1), b1, w(b1), fb, fb + 0.08), block(skin, b0 + 0.04, -w(b1) + 0.03, b1 - 0.03, w(b1) - 0.03, fb + 0.08, fb + 0.15));
  out.push(block(WINDOW, b1 - 0.034, -w(b1) + 0.04, b1 - 0.026, w(b1) - 0.04, fb + 0.115, fb + 0.138));
  out.push(cylinder(GUN, b0 + 0.14, 0, 0.007, fb + 0.15, fb + 0.36, 5), block(GUN, b0 + 0.135, -0.05, b0 + 0.145, 0.05, fb + 0.3, fb + 0.31));
  out.push(...funnel(b0 + 0.06, fb + 0.15, 0.06, 0.026, 0.03, skin));
  if (assault) {
    // the flight deck forward: a helicopter spot, and landing craft on davits
    out.push(block(BLACK, b1, -w(0) + 0.01, L - 0.08, w(0) - 0.01, fb, fb + 0.006));
    out.push(block(WHITE, 0.24, -0.003, 0.36, 0.003, fb + 0.006, fb + 0.009), block(WHITE, 0.297, -0.06, 0.303, 0.06, fb + 0.006, fb + 0.009));
    for (const sz of [1, -1]) out.push(block(M.steel('#8d948c'), -0.2, sz * (w(-0.1) + 0.005) - 0.02, 0.0, sz * (w(-0.1) + 0.005) + 0.02, fb - 0.02, fb + 0.02));
    if (k.act) out.push(...troops(k, -0.3, 0.12, w(0) - 0.05, fb));
  } else {
    // the open tank deck, with trucks and tanks when loaded
    out.push(block(BLACK, b1 + 0.02, -w(0) + 0.025, L - 0.12, w(0) - 0.025, fb - 0.004, fb + 0.002));
    if (k.act) {
      for (const x of [b1 + 0.1, b1 + 0.26]) out.push(block(OLIVE, x - 0.05, -0.05, x + 0.05, 0.05, fb, fb + 0.04), block(OLIVE, x - 0.02, -0.03, x + 0.03, 0.03, fb + 0.04, fb + 0.065), rodX(GUN, x + 0.02, x + 0.1, fb + 0.055, 0, 0.007));
      out.push(...troops(k, b1 + 0.42, L - 0.16, w(0) - 0.05, fb));
    }
  }
  out.push(...ensign(k, -L + 0.02, fb + 0.08, 0.1, 0.06));
  return out;
}

function transport(k: ShipKit): Parts {
  const age = k.age;
  if (age >= 6) return landingShip(k, age >= 7);
  if (age === 5) return steamTransport(k);
  if (age >= 3) return transportCog(k, age === 4);
  return troopGalley(k, age >= 1);
}

// ── merchantmen ───────────────────────────────────────────────────────────

const CRATE = M.wood('#9a7446');
const AMPHORA = M.flat('#b8683f', 0.8);
const BALE = M.flat('#cdb68a', 0.95);
const CONTAINERS = ['#b8442f', '#2f6a8f', '#d9a92e', '#3f7d4a', '#8c8f93', '#c96a2b', '#5a4a8c'].map((c) => M.flat(c, 0.7, 0.2));

/** Cargo stowed on deck between x0 and x1: crates, barrels and bales. */
function deckCargo(x0: number, x1: number, w: number, y: number, seed: number): Parts {
  const out: Parts = [];
  let i = seed;
  for (let x = x0; x < x1 - 0.04; x += 0.085) {
    for (const z of [-w * 0.5, w * 0.5]) {
      const kind = i++ % 3;
      if (kind === 0) out.push(block(CRATE, x, z - 0.035, x + 0.07, z + 0.035, y, y + 0.06));
      else if (kind === 1) out.push(cylinder(M.wood('#6e4c30'), x + 0.035, z, 0.032, y, y + 0.07, 10));
      else out.push(block(BALE, x, z - 0.04, x + 0.07, z + 0.04, y, y + 0.05));
    }
  }
  return out;
}

/** A merchant galley's cargo: amphorae standing in rows. */
function amphorae(x0: number, x1: number, w: number, y: number): Parts {
  const out: Parts = [];
  for (let x = x0; x < x1; x += 0.06)
    for (let z = -w; z <= w + 1e-6; z += 0.06) out.push(cylinder(AMPHORA, x, z, 0.022, y, y + 0.05, 8, 0.012), cylinder(AMPHORA, x, z, 0.01, y + 0.05, y + 0.07, 6));
  return out;
}

/** A clipper: a long, fine black hull with a gilded band under clouds of sail on three masts. */
function clipper(k: ShipKit): Parts {
  const hull = new Hull(1.35, 0.24, 0.38, 0.75);
  const fb = 0.11;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(BLACK, fb, 0.84), hull.deck(DECK, fb), hull.band(OCHRE, fb - 0.03, fb - 0.018), hull.band(M.flat('#7a2a22', 0.8), -0.01, 0.012)];
  out.push(strut(SPAR, [L - 0.06, fb + 0.02, 0], [L + 0.26, fb + 0.1, 0], 0.008));
  const sail = () => LINEN;
  out.push(...squareRig(L - 0.36, fb, 0.74, 0.15, 3, sail), ...squareRig(0.0, fb, 0.84, 0.17, 3, sail), ...squareRig(-L + 0.34, fb, 0.66, 0.13, 3, sail));
  out.push(profile(LINEN, [[L + 0.24, fb + 0.1], [L - 0.34, fb + 0.62], [L - 0.34, fb + 0.12]], -0.003, 0.003));
  out.push(block(OAK, -L + 0.06, -0.06, -L + 0.22, 0.06, fb, fb + 0.06), ...deckCargo(-0.24, 0.3, 0.08, fb, 1));
  out.push(...ensign(k, -L + 0.03, fb, 0.12, 0.08));
  return out;
}

/** A tramp steamer: a black hull, a deckhouse and funnel amidships, derricks over the hatches fore and aft. */
function steamer(k: ShipKit): Parts {
  const hull = new Hull(1.25, 0.24, 0.3, 0.8);
  const fb = 0.11;
  const L = hull.len / 2;
  const out: Parts = [...hull.body(BLACK, fb, 0.88), hull.deck(DECK, fb), hull.band(M.flat('#7a2a22', 0.8), -0.01, 0.014), hull.band(WHITE, fb - 0.012, fb - 0.004)];
  out.push(block(WHITE, -0.12, -0.08, 0.12, 0.08, fb, fb + 0.09), block(WHITE, -0.04, -0.06, 0.1, 0.06, fb + 0.09, fb + 0.14), block(WINDOW, 0.098, -0.05, 0.102, 0.05, fb + 0.11, fb + 0.13));
  out.push(...funnel(-0.06, fb + 0.09, 0.18, 0.036, 0.05, M.flat(k.team, 0.6)));
  for (const x of [L - 0.3, -L + 0.28]) {
    out.push(block(DECK, x - 0.1, -0.07, x + 0.1, 0.07, fb, fb + 0.025), block(TAR, x - 0.09, -0.06, x + 0.09, 0.06, fb + 0.025, fb + 0.028));
    out.push(cylinder(SPAR, x + (x > 0 ? -0.14 : 0.14), 0, 0.009, fb, fb + 0.38, 6));
    out.push(strut(SPAR, [x + (x > 0 ? -0.14 : 0.14), fb + 0.05, 0], [x, fb + 0.26, 0.05], 0.005));
  }
  out.push(...deckCargo(L - 0.38, L - 0.2, 0.06, fb + 0.028, 2));
  out.push(...ensign(k, -L + 0.03, fb, 0.12, 0.07));
  return out;
}

/** A cargo freighter: the bridge and funnel aft, cranes over a long run of hatches. */
function freighter(k: ShipKit): Parts {
  const hull = new Hull(1.45, 0.26, 0.24, 0.9);
  const fb = 0.12;
  const L = hull.len / 2;
  const paint = M.flat(k.dark, 0.6, 0.1);
  const out: Parts = [...hull.body(paint, fb, 0.92), hull.deck(M.flat('#7a3a2c', 0.8), fb), hull.band(M.flat('#7a2a22', 0.8), -0.01, 0.016), hull.band(WHITE, fb - 0.012, fb - 0.004)];
  const w = (x: number) => hull.half(x) - 0.012;
  const b0 = -L + 0.05;
  const b1 = -L + 0.3;
  out.push(block(WHITE, b0, -w(b1), b1, w(b1), fb, fb + 0.2), block(WINDOW, b1 - 0.006, -w(b1) + 0.02, b1 + 0.002, w(b1) - 0.02, fb + 0.16, fb + 0.185));
  out.push(block(WHITE, b0 + 0.03, -w(b1) - 0.03, b1 - 0.04, w(b1) + 0.03, fb + 0.2, fb + 0.215));
  out.push(...funnel(b0 + 0.06, fb + 0.2, 0.1, 0.04, 0.03, M.flat(k.team, 0.6)));
  const yellow = M.flat('#d9a92e', 0.6, 0.2);
  for (let i = 0; i < 4; i++) {
    const x = b1 + 0.08 + i * ((L - 0.18 - b1) / 4);
    out.push(block(M.flat(k.team, 0.6), x, -w(x) + 0.03, x + 0.2, w(x) - 0.03, fb, fb + 0.04));
    if (i % 2 === 0) out.push(cylinder(yellow, x + 0.22, 0, 0.018, fb, fb + 0.22, 8), strut(yellow, [x + 0.22, fb + 0.2, 0], [x + 0.06, fb + 0.3, 0.06], 0.008));
  }
  out.push(...ensign(k, -L + 0.02, fb + 0.2, 0.08, 0.06));
  return out;
}

/** A container ship: a long hull stacked with boxes in many colours, the bridge aft. */
function containerShip(k: ShipKit): Parts {
  const hull = new Hull(1.55, 0.28, 0.22, 0.95);
  const fb = 0.12;
  const L = hull.len / 2;
  const paint = M.flat('#2e3d52', 0.6, 0.1);
  const out: Parts = [...hull.body(paint, fb, 0.94), hull.deck(GREY_DECK, fb), hull.band(M.flat('#8a2a24', 0.8), -0.01, 0.018), hull.band(M.flat(k.team, 0.6), fb - 0.02, fb - 0.008)];
  const w = (x: number) => hull.half(x) - 0.016;
  const b0 = -L + 0.05;
  const b1 = -L + 0.26;
  out.push(block(WHITE, b0, -w(b1), b1, w(b1), fb, fb + 0.3), block(WINDOW, b1 - 0.006, -w(b1) - 0.04, b1 + 0.002, w(b1) + 0.04, fb + 0.26, fb + 0.285));
  out.push(block(WHITE, b0 + 0.02, -w(b1) - 0.04, b1, w(b1) + 0.04, fb + 0.285, fb + 0.3));
  out.push(...funnel(b0 + 0.04, fb + 0.3, 0.07, 0.035, 0.02, M.flat(k.team, 0.6)));
  let i = 0;
  for (let x = b1 + 0.03; x < L - 0.16; x += 0.13) {
    const half = w(x + 0.12);
    const rows = Math.max(2, Math.floor((half * 2) / 0.062));
    const tiers = 2 + ((i * 7) % 3);
    for (let t = 0; t < tiers; t++)
      for (let r = 0; r < rows; r++) {
        const z = -half + 0.004 + r * ((half * 2) / rows);
        const c = CONTAINERS[(i * 5 + r * 3 + t * 2) % CONTAINERS.length] as M.Surface;
        out.push(block(c, x, z, x + 0.12, z + (half * 2) / rows - 0.006, fb + t * 0.05, fb + t * 0.05 + 0.046));
      }
    i++;
  }
  return out;
}

function merchantShip(k: ShipKit): Parts {
  const age = k.age;
  const calm = { ...k, act: false };
  if (age >= 7) return containerShip(k);
  if (age === 6) return freighter(k);
  if (age === 5) return steamer(k);
  if (age === 4) return clipper(k);
  if (age >= 2) return [...transportCog(calm, age === 3), ...deckCargo(-0.18, 0.28, 0.09, 0.14, age)];
  return [...troopGalley(calm, false), ...amphorae(-0.24, 0.22, 0.08, 0.08)];
}

export function shipModel(kind: UnitKind, k: ShipKit): THREE.Group {
  const g = new THREE.Group();
  const age = k.age;
  let parts: Parts;
  if (kind === 'fishingBoat') parts = fishingBoat(k);
  else if (kind === 'transport') parts = transport(k);
  else if (kind === 'merchant') parts = merchantShip(k);
  else if (kind === 'submarine') parts = submarine(k);
  else if (kind === 'battleship') parts = age >= 7 ? missileDestroyer(k, true) : age === 6 ? battleship(k) : age === 5 ? dreadnought(k) : shipOfTheLine(k, age === 4);
  else if (age >= 7) parts = stealthDestroyer(k);
  else if (age === 6) parts = missileDestroyer(k, false);
  else if (age === 5) parts = destroyer(k);
  else if (age >= 3) parts = galleon(k, age === 4);
  else if (age === 2) parts = cog(k);
  else parts = galley(k, age === 1);
  for (const p of parts) g.add(p);
  return g;
}
