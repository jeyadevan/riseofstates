/**
 * The dock, through the ages: a timber quay with a hull taking shape on the
 * slipway and a boathouse; a stone shipyard with sheer-legs and a warehouse;
 * an iron yard with a gantry crane over a steel hull; and the naval base with
 * a hammerhead crane, a concrete control block and its radar. The open sides
 * (+x, +z) are the quay edge, lined with bollards.
 */
import * as M from './materials';
import { block, cylinder, dome, gable, hip, logPile, quonset, rodX, windowsX, windowsZ } from './kit';
import { shipModel } from './ships3d';
import { banner, DARK, type Builder, type Parts } from './town';

const OAK = M.wood('#6b4a2e');
const PLANK = M.wood('#8a6a46');
const IRON = M.flat('#3f4448', 0.5, 0.6);
const YELLOW = M.flat('#d9a92e', 0.6, 0.2);
const GLASS = M.flat('#2b3a47', 0.12, 0.55);
const WHITE = M.flat('#efede7', 0.7);

/** A spar between two points (x, y, z). */
function spar(s: M.Surface, a: [number, number, number], b: [number, number, number], r: number): Parts {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const m = cylinder(s, 0, 0, r, 0, len, 6);
  // aim the cylinder (built along +y) from a to b
  const yaw = Math.atan2(dz, dx);
  const pitch = Math.acos(Math.max(-1, Math.min(1, dy / len)));
  m.geometry.rotateZ(-pitch);
  m.geometry.rotateY(-yaw);
  m.geometry.translate(a[0], a[1], a[2]);
  return [m];
}

/** A hull in frame on the slipway: keel, ribs, the lower strakes planked, shores propping it. */
function hullInFrame(x0: number, x1: number, z: number, y: number): Parts {
  const out: Parts = [rodX(OAK, x0, x1, y + 0.02, z, 0.018)];
  out.push(block(OAK, x0 + 0.05, z - 0.13, x1 - 0.2, z + 0.13, y, y + 0.09));
  const n = 9;
  for (let i = 0; i <= n; i++) {
    const x = x0 + 0.06 + ((x1 - x0 - 0.12) * i) / n;
    const t = i / n;
    // the frames narrow towards the bow (+x)
    const w = 0.2 * (t > 0.7 ? Math.sqrt(Math.max(0, 1 - ((t - 0.7) / 0.32) ** 2)) : 1);
    for (const sz of [1, -1]) out.push(...spar(OAK, [x, y + 0.08, z + w * 0.65 * sz], [x, y + 0.26, z + w * sz], 0.008));
  }
  for (const sz of [1, -1]) for (const x of [x0 + 0.2, (x0 + x1) / 2, x1 - 0.3]) out.push(...spar(PLANK, [x, 0.02, z + 0.38 * sz], [x, y + 0.14, z + 0.15 * sz], 0.01));
  return out;
}

export const dock: Builder = (b, n) => {
  const { st, age } = b;
  const out: Parts = [];
  const steel = age >= 5;
  const quay = steel ? M.concrete('#a9a49a') : age >= 3 ? st.stone : PLANK;
  out.push(block(age >= 3 ? M.paving('#9d9688') : M.dirt('#8a7a5e'), 0.05, 0.05, n - 0.05, n - 0.05, 0, 0.02));
  // the quay edge along the open sides, with bollards
  out.push(block(quay, n - 0.16, 0.05, n - 0.04, n - 0.04, 0, 0.07), block(quay, 0.05, n - 0.16, n - 0.04, n - 0.04, 0, 0.07));
  for (let k = 0; k < 4; k++) {
    const t = 0.25 + k * 0.45;
    out.push(cylinder(DARK, n - 0.1, t, 0.022, 0.07, 0.11, 8), cylinder(DARK, t, n - 0.1, 0.022, 0.07, 0.11, 8));
  }
  // the slipway, running out to the quay edge
  const sz = 1.3;
  out.push(block(steel ? M.concrete('#b8b3a8') : PLANK, 0.3, sz - 0.34, n - 0.16, sz + 0.34, 0.02, 0.04));
  for (const dz of [-0.12, 0.12]) out.push(block(IRON, 0.3, sz + dz - 0.012, n - 0.16, sz + dz + 0.012, 0.04, 0.05));
  if (!steel) {
    out.push(...hullInFrame(0.42, 1.72, sz, 0.05));
    if (age >= 3) {
      // sheer-legs: an A-frame leaning over the slip
      out.push(...spar(OAK, [0.35, 0.04, sz - 0.42], [0.95, 0.9, sz], 0.016), ...spar(OAK, [0.35, 0.04, sz + 0.42], [0.95, 0.9, sz], 0.016));
      out.push(cylinder(M.flat('#cdb88a', 0.9), 1.05, sz, 0.004, 0.3, 0.9, 4));
    }
  } else {
    // a hull fitting out, still in yard grey
    const ship = shipModel('warship', { team: '#8a8f94', dark: '#5d6266', light: '#b5b9bc', age: Math.min(age, 7), act: false });
    ship.scale.setScalar(0.85);
    ship.position.set(1.0, 0.06, sz);
    out.push(ship);
    if (age === 5) {
      // a gantry crane straddling the slip
      for (const z of [sz - 0.42, sz + 0.42]) out.push(block(YELLOW, 1.2, z - 0.03, 1.26, z + 0.03, 0.04, 0.95));
      out.push(block(YELLOW, 1.16, sz - 0.48, 1.3, sz + 0.48, 0.95, 1.02), block(IRON, 1.19, sz - 0.05, 1.27, sz + 0.05, 0.84, 0.95));
    }
  }
  // the yard building
  if (age <= 2) {
    const wall = M.wood('#7a5a3a');
    out.push(block(wall, 0.12, 0.12, 0.92, 0.72, 0, 0.32), ...gable(st.roof, wall, 0.12, 0.12, 0.92, 0.72, 0.32, 0.22, true, 0.05));
    out.push(block(DARK, 0.919, 0.25, 0.93, 0.6, 0, 0.26));
    out.push(...logPile(OAK, 1.35, 0.35, 3, 0.55));
  } else if (age <= 4) {
    out.push(block(st.wall, 0.1, 0.1, 1.0, 0.68, 0, 0.46), hip(st.roof, 0.1, 0.1, 1.0, 0.68, 0.46, 0.18, 0.05));
    out.push(...windowsZ(0.18, 0.92, 0.68, 0.2, 0.34, 4), ...windowsX(0.18, 0.6, 1.0, 0.2, 0.34, 2));
    out.push(block(b.team, 0.999, 0.28, 1.01, 0.5, 0, 0.18));
    out.push(...logPile(OAK, 1.45, 0.35, 3, 0.45));
  } else if (age === 5) {
    out.push(quonset(M.corrugated('#7c7f74'), 0.1, 1.0, 0.4, 0.3));
    out.push(block(b.team, 0.995, 0.22, 1.005, 0.58, 0, 0.2));
    for (let k = 0; k < 3; k++) out.push(block(k % 2 ? b.team : M.flat('#4f6d7a', 0.6, 0.2), 1.3 + k * 0.17, 0.12, 1.45 + k * 0.17, 0.42, 0.02, 0.17));
  } else {
    // the naval base: a concrete control block and a hammerhead crane
    out.push(block(st.wall, 0.1, 0.1, 0.8, 0.62, 0, 0.42), block(b.team, 0.1, 0.1, 0.8, 0.62, 0.42, 0.45));
    out.push(block(GLASS, 0.15, 0.618, 0.75, 0.628, 0.12, 0.34), block(GLASS, 0.798, 0.15, 0.808, 0.57, 0.12, 0.34));
    if (age >= 7) out.push(dome(WHITE, 0.45, 0.36, 0.12, 0.45, 1));
    else out.push(cylinder(IRON, 0.45, 0.36, 0.01, 0.45, 0.75, 5), block(IRON, 0.36, 0.34, 0.54, 0.38, 0.7, 0.73));
    const cx = 1.0;
    const cz = 0.35;
    out.push(block(YELLOW, cx - 0.06, cz - 0.06, cx + 0.06, cz + 0.06, 0.02, 1.15));
    out.push(block(YELLOW, cx - 0.45, cz - 0.035, cx + 0.75, cz + 0.035, 1.15, 1.22), block(M.concrete('#8d8a83'), cx - 0.45, cz - 0.07, cx - 0.28, cz + 0.07, 1.06, 1.15));
    out.push(block(IRON, cx + 0.62, cz - 0.025, cx + 0.68, cz + 0.025, 0.98, 1.15));
    for (let k = 0; k < 3; k++) out.push(block(k % 2 ? b.team : M.flat('#4f6d7a', 0.6, 0.2), 1.35 + k * 0.17, 0.12, 1.5 + k * 0.17, 0.42, 0.02, 0.17));
  }
  out.push(...banner(b, n - 0.12, 0.12, 0.07, 0.6, 0.2));
  return out;
};
