/**
 * Rare sites and trading camps.
 *
 * A deposit is drawn for each rare good on its 2×2 site: spice bushes,
 * ironwood trees, wild horses, tin and gold in the rock, papyrus reeds, jade
 * boulders, saltpetre crust, an open pit of rare earths, lithium brine pools.
 * The trading camp a Merchant sets up stands over the deposit, which shows
 * round it: tents and crates in the early ages, a timber shed later, prefab
 * cabins and a container in the modern ages. Its crates take the good's tint.
 */
import * as THREE from 'three';
import { hash01, type Sprite } from '../art/paint';
import type { RareGood } from '../../sim/types';
import * as M from './materials';
import { block, cone, cylinder, dome, gable, group, rockMesh } from './kit';
import { banner, GOLD, HAY, POLE, type Builder, type Parts } from './town';
import { studio } from './studio';

/** Each good's tint: crates, sacks and the deposit's own colour. */
export const GOOD_TINT: Record<RareGood, string> = {
  spice: '#c4622d',
  ironwood: '#6e3426',
  horses: '#8a6a44',
  tin: '#a9b0b5',
  papyrus: '#a3a95a',
  jade: '#4f9a72',
  saltpetre: '#e6e1d3',
  gold: '#d4a83a',
  rareEarths: '#8d4a3a',
  lithium: '#d9e6e8',
};

const WATER = M.flat('#3f7f86', 0.2, 0.1);

/** A plain horse, posed standing, with its head at `face` (+1 toward +x). */
function horse(coat: M.Surface, x: number, z: number, face: number, grazing: boolean): Parts {
  const dark = M.flat('#3a2a1c', 0.9);
  const out: Parts = [];
  out.push(block(coat, x - 0.13, z - 0.045, x + 0.13, z + 0.045, 0.13, 0.23));
  for (const lx of [-0.1, 0.1]) for (const lz of [-0.03, 0.03]) out.push(cylinder(dark, x + lx, z + lz, 0.013, 0, 0.14, 6));
  const hx = x + face * 0.15;
  out.push(grazing ? block(coat, hx - 0.03, z - 0.025, hx + 0.05 * face, z + 0.025, 0.04, 0.2) : block(coat, hx - 0.02, z - 0.025, hx + 0.06 * face, z + 0.025, 0.2, 0.32));
  out.push(block(dark, x - face * 0.15, z - 0.01, x - face * 0.13, z + 0.01, 0.1, 0.22));
  return out;
}

function deposit(good: RareGood): Parts {
  const out: Parts = [];
  const n = 2;
  const tint = GOOD_TINT[good];
  const ground = (c: string) => out.push(block(M.dirt(c), 0.08, 0.08, n - 0.08, n - 0.08, 0, 0.012));
  const rocks = (s: M.Surface, k: number, seed: number, r = 0.16) => {
    for (let i = 0; i < k; i++) out.push(rockMesh(s, 0.3 + hash01(seed, i) * 1.4, 0.3 + hash01(seed, i + 9) * 1.4, r * (0.7 + hash01(seed, i + 17) * 0.6), seed + i, 0.6, 2));
  };
  switch (good) {
    case 'spice': {
      ground('#7d6a3e');
      const pods = M.crops(tint);
      for (let i = 0; i < 9; i++) {
        const x = 0.35 + (i % 3) * 0.6;
        const z = 0.35 + Math.floor(i / 3) * 0.6;
        out.push(dome(M.leaves('#4f6b2e'), x, z, 0.17, 0, 0.9), dome(pods, x + 0.03, z - 0.02, 0.09, 0.12, 0.7));
      }
      for (const [x, z] of [
        [1.55, 0.25],
        [1.7, 0.4],
      ] as const)
        out.push(cylinder(M.cloth('#b68a52'), x, z, 0.07, 0, 0.14, 10, 0.05));
      break;
    }
    case 'ironwood': {
      ground('#5a5035');
      const bark = M.bark(tint);
      for (const [x, z, h] of [
        [0.55, 0.5, 0.75],
        [1.4, 0.7, 0.9],
        [0.8, 1.45, 0.7],
      ] as const) {
        out.push(cylinder(bark, x, z, 0.05, 0, h, 8, 0.035));
        out.push(dome(M.leaves('#2f4a2a'), x, z, 0.3, h - 0.05, 0.7));
      }
      for (let i = 0; i < 3; i++) out.push(cylinder(bark, 1.3 + i * 0.05, 1.5, 0.035, 0.035 + i * 0.07, 0.035 + i * 0.07 + 0.001, 6));
      break;
    }
    case 'horses': {
      ground('#6f8a3e');
      for (let i = 0; i < 6; i++) out.push(cone(M.leaves('#5f7f34'), 0.3 + hash01(3, i) * 1.4, 0.3 + hash01(4, i) * 1.4, 0.07, 0, 0.12, 6));
      out.push(...horse(M.flat('#8a5a34', 0.8), 0.7, 0.8, 1, true), ...horse(M.flat('#5a3a24', 0.8), 1.3, 1.25, -1, false), ...horse(M.flat('#c9b38a', 0.8), 0.9, 1.55, 1, true));
      break;
    }
    case 'tin': {
      ground('#7b766c');
      rocks(M.rock('#8b8f92'), 5, 11, 0.2);
      for (let i = 0; i < 6; i++) out.push(block(M.flat(tint, 0.3, 0.8), 0.4 + hash01(12, i) * 1.2, 0.4 + hash01(13, i) * 1.2, 0.45 + hash01(12, i) * 1.2, 0.47 + hash01(13, i) * 1.2, 0.05, 0.16));
      break;
    }
    case 'papyrus': {
      ground('#6d7a44');
      out.push(block(WATER, 0.35, 0.35, 1.55, 1.2, 0, 0.02));
      const reed = M.leaves('#7d9a3e');
      for (let i = 0; i < 22; i++) {
        const x = 0.25 + hash01(21, i) * 1.5;
        const z = 0.25 + hash01(22, i) * 1.5;
        const h = 0.3 + hash01(23, i) * 0.22;
        out.push(cylinder(reed, x, z, 0.008, 0, h, 5), dome(M.leaves(tint), x, z, 0.05, h, 0.6));
      }
      break;
    }
    case 'jade': {
      ground('#6a6a52');
      rocks(M.flat(tint, 0.25, 0.1), 4, 31, 0.24);
      rocks(M.rock('#8a8576'), 3, 37, 0.14);
      break;
    }
    case 'saltpetre': {
      ground('#9a8f74');
      for (let i = 0; i < 7; i++) {
        const x = 0.25 + hash01(41, i) * 1.3;
        const z = 0.25 + hash01(42, i) * 1.3;
        out.push(block(M.flat(tint, 0.95), x, z, x + 0.2 + hash01(43, i) * 0.2, z + 0.16 + hash01(44, i) * 0.2, 0.012, 0.03));
      }
      rocks(M.rock('#c8bfa8'), 3, 45, 0.13);
      break;
    }
    case 'gold': {
      ground('#7a6a4c');
      rocks(M.rock('#867a68'), 4, 51, 0.24);
      for (let i = 0; i < 8; i++) out.push(block(GOLD, 0.4 + hash01(52, i) * 1.2, 0.4 + hash01(53, i) * 1.2, 0.46 + hash01(52, i) * 1.2, 0.45 + hash01(53, i) * 1.2, 0.08, 0.2));
      break;
    }
    case 'rareEarths': {
      // an open pit: terraces stepping down
      for (let k = 0; k < 4; k++) {
        const e = 0.08 + k * 0.2;
        out.push(block(M.dirt(k % 2 ? tint : '#6e4a36'), e, e, n - e, n - e, 0, 0.012 + (3 - k) * 0.03));
      }
      rocks(M.rock('#5e4a40'), 3, 61, 0.1);
      break;
    }
    case 'lithium': {
      ground('#cfd4cf');
      out.push(block(M.flat(tint, 0.6), 0.1, 0.1, n - 0.1, n - 0.1, 0, 0.018));
      for (const [x0, z0, x1, z1] of [
        [0.25, 0.25, 0.9, 0.85],
        [1.05, 0.3, 1.75, 0.8],
        [0.3, 1.05, 1.7, 1.7],
      ] as const)
        out.push(block(M.flat('#5fc4c4', 0.15, 0.1), x0, z0, x1, z1, 0.018, 0.026));
      break;
    }
  }
  return out;
}

const SIDE = 18;
const HEAD = 70;

/** A rare site's deposit, framed like a 2×2 building (blit at the site's top corner); null without WebGL. */
export function depositSprite3d(good: RareGood): Sprite | null {
  const st3 = studio();
  if (!st3) return null;
  const n = 2;
  return st3.render(group(deposit(good)), n * 64 + SIDE * 2 + 40, HEAD + n * 32 + SIDE, n * 32 + SIDE, HEAD);
}

/** Crates, sacks and a barrel in the good's tint, about (x, z). */
function goods(tint: string, x: number, z: number): Parts {
  const crate = M.wood(tint);
  return [
    block(crate, x, z, x + 0.16, z + 0.16, 0, 0.14),
    block(crate, x + 0.18, z + 0.02, x + 0.32, z + 0.16, 0, 0.12),
    block(crate, x + 0.04, z + 0.03, x + 0.18, z + 0.15, 0.14, 0.25),
    cylinder(M.cloth('#b9a079'), x + 0.08, z + 0.27, 0.06, 0, 0.13, 10, 0.045),
    cylinder(M.wood('#6b4a2b'), x + 0.27, z + 0.3, 0.055, 0, 0.15, 10),
  ];
}

/** A tent: a ridge of cloth over (x0, z0)–(x1, z1). */
function tent(cloth: M.Surface, x0: number, z0: number, x1: number, z1: number, h: number): Parts {
  return gable(cloth, cloth, x0, z0, x1, z1, 0, h, true, 0);
}

/**
 * The trading camp. It leaves the middle of the site open, so the deposit
 * shows round it; `b.variant` is its good, which tints its crates.
 */
export const tradingCamp: Builder = (b) => {
  const out: Parts = [];
  const good = (b.variant in GOOD_TINT ? b.variant : 'spice') as RareGood;
  const tint = GOOD_TINT[good];
  if (b.age <= 3) {
    out.push(...tent(M.cloth('#d8c8a4'), 0.15, 0.15, 0.85, 0.6, 0.38));
    out.push(...tent(M.cloth(b.age >= 2 ? '#b9533a' : '#c9b48a'), 1.2, 0.2, 1.85, 0.62, 0.34));
    out.push(...goods(tint, 1.2, 1.25));
    // a fire with a ring of stones
    for (let i = 0; i < 6; i++) out.push(rockMesh(M.rock('#7a7266'), 0.55 + Math.cos(i) * 0.1, 1.3 + Math.sin(i) * 0.1, 0.035, i, 0.6, 1));
    out.push(cone(M.glow('#ff9a3c', 1.4), 0.55, 1.3, 0.05, 0.02, 0.1, 8));
    out.push(...horse(M.flat('#7a5a3c', 0.8), 0.45, 1.75, 1, true));
    out.push(cylinder(POLE, 0.2, 1.75, 0.015, 0, 0.22, 6));
    out.push(cone(HAY, 1.75, 1.0, 0.09, 0, 0.16, 8));
  } else if (b.age <= 5) {
    const wall = M.wood('#8a6440');
    out.push(block(wall, 0.15, 0.15, 1.0, 0.65, 0, 0.32));
    out.push(...gable(M.wood('#5e4630'), wall, 0.15, 0.15, 1.0, 0.65, 0.32, 0.2, true, 0.05));
    out.push(block(M.flat('#2a2018', 0.9), 0.5, 0.645, 0.65, 0.66, 0, 0.22));
    out.push(...tent(M.cloth('#c9b48a'), 1.2, 0.2, 1.85, 0.62, 0.32));
    out.push(...goods(tint, 1.2, 1.2), ...goods(tint, 0.3, 1.3));
    out.push(...horse(M.flat('#5a3a24', 0.8), 1.4, 1.8, -1, true));
  } else {
    const panel = M.steel('#c9ccc8');
    out.push(block(panel, 0.15, 0.15, 1.05, 0.62, 0, 0.3), block(M.flat('#6c7076', 0.5, 0.4), 0.12, 0.12, 1.08, 0.65, 0.3, 0.33));
    out.push(block(M.glow('#bfe3ff', 0.6), 0.3, 0.618, 0.55, 0.625, 0.12, 0.22));
    out.push(block(M.corrugated(tint), 1.2, 0.2, 1.85, 0.62, 0, 0.3));
    out.push(...goods(tint, 0.35, 1.25));
    out.push(block(M.flat('#d9b33a', 0.6), 1.25, 1.2, 1.6, 1.38, 0, 0.13));
  }
  out.push(...banner(b, 0.12, 0.12, 0.3, 0.55, 0.2));
  return out;
};

/** The Merchant on foot: a trader leading a laden pack animal (ages up to the Enlightenment). */
export function packMule(person: THREE.Object3D): THREE.Group {
  const g = new THREE.Group();
  for (const p of horse(M.flat('#7d6b58', 0.85), -0.12, 0, 1, false)) g.add(p);
  const bale = M.cloth('#b49a6e');
  g.add(block(bale, -0.2, -0.08, -0.04, -0.045, 0.17, 0.28), block(bale, -0.2, 0.045, -0.04, 0.08, 0.17, 0.28), block(M.wood('#8a6440'), -0.18, -0.04, -0.06, 0.04, 0.24, 0.31));
  g.add(block(M.flat('#6b5a44', 0.9), 0.05, -0.004, 0.18, 0.004, 0.22, 0.23));
  person.position.set(0.24, 0, 0.04);
  g.add(person);
  return group(g);
}
