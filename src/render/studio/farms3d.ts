/**
 * Farms, every age: what the farm raises (its look variant from the
 * renderer) decides the model. Crop fields are grain, or flooded paddy
 * beside water; poultry farms have a coop and yard, cattle a fenced
 * pasture. The animals themselves are drawn live by the renderer, so the
 * yards are left clear for them.
 */
import * as M from './materials';
import { block, cone, cylinder, dome, door, fence, gable } from './kit';
import { HAY, type B, type Builder, type Parts } from './town';
import { farmLookOf, LIVESTOCK_YARD } from '../layers/livestock';

const DARKSTEEL = M.flat('#4a4f55', 0.45, 0.6);

/** The early grain field (Ancient to Enlightenment): two crop beds, a hut and stooks. */
function grainEarly(b: B, n: number): Parts {
  const out: Parts = [];
  const crop = b.age % 2 ? M.crops('#c6a84c') : M.crops('#a5ad4e');
  out.push(block(M.dirt('#7a5d3a'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.01));
  out.push(block(crop, 0.12, 0.12, n * 0.52, n - 0.12, 0, 0.045), block(M.crops('#c9ad52'), n * 0.56, 0.62, n - 0.12, n - 0.12, 0, 0.045));
  const fs = M.wood('#8a6a46');
  out.push(...fence(fs, 0.06, n - 0.04, n - 0.06, n - 0.04, 0.1), ...fence(fs, n - 0.04, 0.06, n - 0.04, n - 0.06, 0.1));
  // a little hut and stooks in the back corner
  const hut = b.st.wall;
  out.push(block(hut, n * 0.6, 0.1, n * 0.6 + 0.4, 0.42, 0, 0.22));
  out.push(...gable(b.st.roof, hut, n * 0.6, 0.1, n * 0.6 + 0.4, 0.42, 0.22, 0.16 * Math.max(0.6, b.st.pitch), true, 0.04));
  out.push(door('z', n * 0.6 + 0.12, 0.42, 0.07, 0.13));
  for (let i = 0; i < 3; i++) out.push(cone(HAY, n * 0.62 + i * 0.16, 0.56, 0.06, 0, 0.13, 8));
  return out;
}

/** The late grain field (Industrial on): crop beds, a barn and grain silos. */
function grainLate(b: B, n: number): Parts {
  const out: Parts = [];
  out.push(block(M.dirt('#7a5d3a'), 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.01));
  const crop = M.crops(b.age >= 6 ? '#c9b04e' : '#b6ad4f');
  out.push(block(crop, 0.12, 0.12, n * 0.52, n - 0.12, 0, 0.045), block(M.crops('#cdb352'), n * 0.56, 0.7, n - 0.12, n - 0.12, 0, 0.045));
  const fs = b.age >= 6 ? DARKSTEEL : M.wood('#8a6a46');
  out.push(...fence(fs, 0.06, n - 0.04, n - 0.06, n - 0.04, 0.09), ...fence(fs, n - 0.04, 0.06, n - 0.04, n - 0.06, 0.09));
  // a barn and grain silos in the back corner
  const barn = b.age >= 6 ? M.corrugated('#a8423a') : M.wood('#8e3b2e');
  out.push(block(barn, n * 0.56, 0.08, n * 0.56 + 0.46, 0.5, 0, 0.26));
  out.push(...gable(b.age >= 6 ? M.corrugated('#7d848a') : M.slate('#3f464f'), barn, n * 0.56, 0.08, n * 0.56 + 0.46, 0.5, 0.26, 0.15, true, 0.03));
  out.push(door('z', n * 0.56 + 0.23, 0.5, 0.14, 0.18, M.flat('#efe9dc', 0.8)));
  const silos = b.age >= 6 ? 2 : 1;
  for (let i = 0; i < silos; i++) {
    const x = 0.35 + i * 0.28;
    const z = 0.3;
    out.push(cylinder(M.steel('#b9bec2'), x, z, 0.12, 0, 0.55, 18), dome(M.steel('#a7adb2'), x, z, 0.12, 0.55, 0.7));
  }
  if (b.age >= 7) out.push(block(M.solar('#1f3554'), n * 0.58, 0.12, n * 0.58 + 0.42, 0.46, 0.43, 0.445));
  return out;
}

// ── shared pieces ──────────────────────────────────────────────────────────

const SOIL = M.dirt('#7a5d3a');
const PADDY_WATER = M.flat('#3f7f86', 0.1, 0.15);
const RICE = M.crops('#7fa443');
const PASTURE = M.dirt('#6a9440');
const YARD = M.dirt('#8d7350');
const WICKER = M.thatch('#9c7a48');
const PLANKS = M.wood('#7a5a3a');
const WHITEWASH = M.flat('#eeeae0', 0.75);
const TIN = M.corrugated('#8d949a');

/** A small gabled building: walls, door on its front (+z) face, roof. */
function shedHouse(b: B, wall: M.Surface, roof: M.Surface, x0: number, z0: number, x1: number, z1: number, ht: number, rise: number, alongX = true): Parts {
  return [
    block(wall, x0, z0, x1, z1, 0, ht),
    ...gable(roof, wall, x0, z0, x1, z1, ht, rise, alongX, 0.03),
    door('z', x0 + (x1 - x0) * 0.3, z1, 0.07, Math.min(0.14, ht * 0.7)),
  ];
}

/** A feed or water trough on short legs. */
function trough(x: number, z: number, len: number, alongX: boolean): Parts {
  const [hx, hz] = alongX ? [len / 2, 0.035] : [0.035, len / 2];
  return [block(PLANKS, x - hx, z - hz, x + hx, z + hz, 0.02, 0.06), block(M.flat('#4d6f78', 0.2), x - hx + 0.01, z - hz + 0.01, x + hx - 0.01, z + hz - 0.01, 0.055, 0.058)];
}

/** A round silo with a domed cap. */
function silo(x: number, z: number, r: number, ht: number, s: M.Surface = M.steel('#b9bec2')): Parts {
  return [cylinder(s, x, z, r, 0, ht, 18), dome(M.steel('#a7adb2'), x, z, r, ht, 0.7)];
}

// ── paddy ──────────────────────────────────────────────────────────────────

/** Flooded beds between earth banks, the rice in rows with the water showing between. */
function paddyBeds(x0: number, z0: number, x1: number, z1: number, bank: M.Surface): Parts {
  const out: Parts = [block(PADDY_WATER, x0, z0, x1, z1, 0.008, 0.02)];
  const cols = Math.max(1, Math.round((x1 - x0) / 0.42));
  const rows = Math.max(1, Math.round((z1 - z0) / 0.42));
  const cw = (x1 - x0) / cols;
  const rh = (z1 - z0) / rows;
  // banks round and between the beds
  for (let c = 0; c <= cols; c++) {
    const x = x0 + c * cw;
    out.push(block(bank, x - 0.02, z0 - 0.02, x + 0.02, z1 + 0.02, 0, 0.04));
  }
  for (let r = 0; r <= rows; r++) {
    const z = z0 + r * rh;
    out.push(block(bank, x0 - 0.02, z - 0.02, x1 + 0.02, z + 0.02, 0, 0.04));
  }
  // rice rows, a little gap of water between each
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < rows; r++) {
      const bx = x0 + c * cw + 0.045;
      const bz = z0 + r * rh + 0.045;
      const strips = 3;
      const sh = (rh - 0.09) / strips;
      for (let k = 0; k < strips; k++) out.push(block(RICE, bx, bz + k * sh + sh * 0.2, bx + cw - 0.09, bz + k * sh + sh * 0.8, 0.015, 0.055));
    }
  return out;
}

function paddy(b: B, n: number): Parts {
  const out: Parts = [block(SOIL, 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.01)];
  const bank = b.age >= 6 ? M.concrete('#8f8b80') : M.dirt(b.age >= 4 ? '#77593a' : '#86663f');
  out.push(...paddyBeds(0.12, 0.62, n - 0.12, n - 0.12, bank), ...paddyBeds(0.12, 0.12, n * 0.5, 0.56, bank));
  if (b.age >= 6) {
    // a pump house and its pipe to the beds
    out.push(...shedHouse(b, M.concrete('#d6d2c8'), TIN, n * 0.58, 0.1, n * 0.58 + 0.36, 0.42, 0.22, 0.06));
    out.push(cylinder(DARKSTEEL, n * 0.58 + 0.08, 0.46, 0.022, 0.02, 0.05, 8));
  } else if (b.age >= 4) {
    // a stone granary on staddles
    out.push(...shedHouse(b, b.st.stone, b.st.roof, n * 0.6, 0.1, n * 0.6 + 0.4, 0.44, 0.26, 0.14));
  } else {
    // a thatched hut on stilts by the water
    for (const [x, z] of [[n * 0.6 + 0.04, 0.14], [n * 0.6 + 0.34, 0.14], [n * 0.6 + 0.04, 0.4], [n * 0.6 + 0.34, 0.4]] as const)
      out.push(block(PLANKS, x - 0.012, z - 0.012, x + 0.012, z + 0.012, 0, 0.08));
    out.push(block(b.st.wall, n * 0.6, 0.1, n * 0.6 + 0.38, 0.44, 0.08, 0.26));
    out.push(...gable(HAY, b.st.wall, n * 0.6, 0.1, n * 0.6 + 0.38, 0.44, 0.26, 0.17, true, 0.05));
    out.push(door('z', n * 0.6 + 0.12, 0.44, 0.07, 0.11));
  }
  return out;
}

// ── poultry ────────────────────────────────────────────────────────────────


function poultry(b: B, n: number): Parts {
  const out: Parts = [block(SOIL, 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.01)];
  const { x0, z0, x1, z1 } = LIVESTOCK_YARD.poultry;
  out.push(block(YARD, x0 - 0.04, z0 - 0.04, x1 + 0.04, z1 + 0.04, 0, 0.014));
  // a strip of kitchen garden beside the yard
  out.push(block(M.crops('#8aa24a'), x1 + 0.14, z0 + 0.1, n - 0.12, z1, 0, 0.04));
  const yardFence = b.age >= 6 ? DARKSTEEL : b.age >= 4 ? M.wood('#8a6a46') : WICKER;
  out.push(...fence(yardFence, x0 - 0.04, z1 + 0.06, x1 + 0.06, z1 + 0.06, 0.07), ...fence(yardFence, x1 + 0.06, z0 - 0.04, x1 + 0.06, z1 + 0.06, 0.07));
  out.push(...fence(yardFence, x0 - 0.06, z0 - 0.04, x0 - 0.06, z1 + 0.06, 0.07));
  out.push(...trough(0.7, 1.3, 0.34, true));
  if (b.age >= 6) {
    // a long white poultry barn across the back, roof vents along its ridge, a feed silo
    out.push(block(WHITEWASH, 0.1, 0.1, n - 0.1, 0.5, 0, 0.24), ...gable(TIN, WHITEWASH, 0.1, 0.1, n - 0.1, 0.5, 0.24, 0.1, true, 0.03));
    for (let i = 0; i < 4; i++) out.push(cylinder(M.steel('#a7adb2'), 0.35 + i * 0.4, 0.3, 0.035, 0.3, 0.38, 10));
    for (let i = 0; i < 6; i++) out.push(block(M.flat('#3c4a52', 0.3), 0.18 + i * 0.28, 0.499, 0.3 + i * 0.28, 0.506, 0.1, 0.15));
    out.push(door('z', n - 0.4, 0.5, 0.12, 0.18, M.flat('#c9c3b6', 0.7)));
    out.push(...silo(n - 0.32, 0.86, 0.1, 0.48));
  } else if (b.age >= 4) {
    // a long timber henhouse with little windows and a feed bin
    out.push(...shedHouse(b, PLANKS, b.st.roof, 0.12, 0.12, 1.25, 0.46, 0.22, 0.12));
    for (let i = 0; i < 4; i++) out.push(block(M.flat('#2a2018', 0.9), 0.3 + i * 0.24, 0.459, 0.36 + i * 0.24, 0.466, 0.12, 0.16));
    out.push(cylinder(PLANKS, 1.55, 0.3, 0.1, 0, 0.26, 12), cone(b.st.roof, 1.55, 0.3, 0.12, 0.26, 0.08, 12));
    out.push(...shedHouse(b, b.st.wall, b.st.roof, n - 0.5, 0.1, n - 0.1, 0.48, 0.3, 0.16));
  } else {
    // woven coops raised on posts, a ladder up, and the farmer's hut
    for (const cx of [0.4, 0.95]) {
      for (const [dx, dz] of [[-0.1, -0.08], [0.1, -0.08], [-0.1, 0.08], [0.1, 0.08]] as const)
        out.push(block(PLANKS, cx + dx - 0.01, 0.3 + dz - 0.01, cx + dx + 0.01, 0.3 + dz + 0.01, 0, 0.08));
      out.push(block(WICKER, cx - 0.13, 0.19, cx + 0.13, 0.41, 0.08, 0.2), ...gable(HAY, WICKER, cx - 0.15, 0.17, cx + 0.15, 0.43, 0.2, 0.1, true, 0.02));
      out.push(block(M.flat('#2a2018', 0.9), cx - 0.03, 0.409, cx + 0.03, 0.414, 0.1, 0.16));
    }
    out.push(...shedHouse(b, b.st.wall, b.st.roof, n - 0.55, 0.1, n - 0.12, 0.48, 0.24, 0.16 * Math.max(0.6, b.st.pitch)));
  }
  return out;
}

// ── cattle ─────────────────────────────────────────────────────────────────


function cattle(b: B, n: number): Parts {
  const out: Parts = [block(PASTURE, 0.06, 0.06, n - 0.06, n - 0.06, 0, 0.012)];
  // trampled earth round the trough and the gate
  out.push(block(YARD, 1.3, 1.25, 1.75, 1.6, 0, 0.016));
  out.push(...trough(1.52, 1.42, 0.32, false));
  const rails = b.age >= 6 ? DARKSTEEL : M.wood('#8a6a46');
  const { x0, z0, x1, z1 } = LIVESTOCK_YARD.cattle;
  out.push(...fence(rails, x0 - 0.08, z1 + 0.1, x1 + 0.1, z1 + 0.1, 0.1), ...fence(rails, x1 + 0.1, z0 - 0.06, x1 + 0.1, z1 + 0.1, 0.1));
  out.push(...fence(rails, x0 - 0.08, z0 - 0.06, x0 - 0.08, z1 + 0.1, 0.1));
  if (b.age >= 6) {
    // a big barn, corrugated, with a silo and round bales
    const barn = b.age >= 7 ? M.corrugated('#9b3c34') : M.corrugated('#a8423a');
    out.push(...shedHouse(b, barn, TIN, 0.12, 0.1, 1.15, 0.48, 0.3, 0.16));
    out.push(door('z', 0.75, 0.48, 0.16, 0.22, M.flat('#efe9dc', 0.8)));
    out.push(...silo(1.45, 0.28, 0.13, 0.62));
    for (const x of [1.72, 1.86]) {
      const bale = cylinder(HAY, 0, 0, 0.06, -0.05, 0.05, 14);
      bale.geometry.rotateX(Math.PI / 2);
      bale.geometry.translate(x, 0.06, 0.34);
      out.push(bale);
    }
  } else if (b.age >= 4) {
    // a timber barn with a hay loft door and a rick beside it
    out.push(...shedHouse(b, M.wood('#8e3b2e'), b.st.roof, 0.12, 0.1, 1.05, 0.48, 0.3, 0.18));
    out.push(block(M.flat('#efe9dc', 0.8), 0.56, 0.479, 0.66, 0.486, 0.2, 0.27));
    out.push(cone(HAY, 1.4, 0.3, 0.16, 0, 0.3, 12));
  } else {
    // a thatched lean-to on posts, and a hayrick
    for (const x of [0.14, 0.5, 0.86]) out.push(block(PLANKS, x - 0.015, 0.4 - 0.015, x + 0.015, 0.4 + 0.015, 0, 0.2));
    out.push(block(b.st.wall, 0.12, 0.1, 0.9, 0.16, 0, 0.26));
    out.push(block(HAY, 0.08, 0.08, 0.94, 0.3, 0.24, 0.29), block(HAY, 0.08, 0.3, 0.94, 0.46, 0.2, 0.25));
    out.push(cone(HAY, 1.35, 0.3, 0.15, 0, 0.28, 12));
  }
  return out;
}

// ── the farm ───────────────────────────────────────────────────────────────

export const farm: Builder = (b, n) => {
  switch (farmLookOf(b.variant)) {
    case 'paddy':
      return paddy(b, n);
    case 'poultry':
      return poultry(b, n);
    case 'cattle':
      return cattle(b, n);
    default:
      return b.age >= 5 ? grainLate(b, n) : grainEarly(b, n);
  }
};
