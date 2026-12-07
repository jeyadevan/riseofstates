/**
 * Modelled buildings. Same footprints, sprite sizes and anchors as the
 * painted ones, so they drop into the renderer unchanged. Each age dresses
 * the same layouts in its own materials: mud brick and thatch; whitewash,
 * marble and terracotta; timber frame, stone and slate; brick, slate and
 * copper. The owner's colour flies on banners and awnings.
 */
import type { BuildingKind } from '../../sim/types';
import { palette } from '../colors';
import { hash01, type Sprite } from '../art/paint';
import type { BuildingLook } from '../art/buildings';
import * as M from './materials';
import type { Surface } from './materials';
import {
  block, columns, columnsZ, cone, crenels, cylinder, dome, door, fence, framingX, framingZ, gable, group, hip, logPile, PX_PER_UNIT, rockMesh,
  windowsX, windowsZ,
} from './kit';
import { studio } from './studio';
import { awning, banner, COPPER, DARK, GOLD, HAY, yard, type Age3, type B, type Builder, type Parts } from './town';
import * as Late from './late3d';
import { dock } from './harbour3d';
import { market, wonder } from './wonders3d';
import { headOf } from '../art/buildings';

function ageStyle(age: number): Age3 {
  switch (Math.max(0, Math.min(7, age))) {
    case 0:
      return {
        wall: M.mudbrick('#c6a06c'), wallAlt: M.mudbrick('#b48f5f'), roof: M.thatch('#c2a35e'), roofAlt: M.thatch('#ad8d4c'), pitch: 1.0,
        stone: M.stone('#a99a80'), tower: M.mudbrick('#b89462'), trim: M.wood('#6b4a2b'), ground: M.dirt('#a68d62'), framed: false,
        roofs: ['#c2a35e', '#b39350', '#cdb06a', '#a8894a'].map(M.thatch), walls: ['#c6a06c', '#b48f5f', '#cfab78', '#bb9765'].map(M.mudbrick),
      };
    case 1:
      return {
        wall: M.plaster('#ede6d6'), wallAlt: M.plaster('#e0d5bd'), roof: M.roofTiles('#b5583a'), roofAlt: M.roofTiles('#a04c32'), pitch: 0.5,
        stone: M.stone('#ddd4c2'), tower: M.stone('#d2c8b2'), trim: M.wood('#7a5a3c'), ground: M.paving('#c9b997'), framed: false,
        roofs: ['#b5583a', '#a04c32', '#c26a45', '#9a5236', '#b9613f'].map(M.roofTiles), walls: ['#ede6d6', '#e0d5bd', '#f1ead9', '#e6d9bf'].map(M.plaster),
      };
    case 2:
      return {
        wall: M.plaster('#e6dbbe'), wallAlt: M.plaster('#d9cba6'), roof: M.roofTiles('#8c5038'), roofAlt: M.slate('#5d6672'), pitch: 1.05,
        stone: M.stone('#9b958a'), tower: M.stone('#a49d90'), trim: M.wood('#4a3424'), ground: M.dirt('#a39270'), framed: true,
        roofs: [M.roofTiles('#8c5038'), M.slate('#5d6672'), M.roofTiles('#7d4632'), M.roofTiles('#97583c'), M.slate('#6a7078')], walls: ['#e6dbbe', '#d9cba6', '#ece2c8', '#dccfae'].map(M.plaster),
      };
    case 3:
      return {
        wall: M.brick('#a95c43'), wallAlt: M.plaster('#e9e2d3'), roof: M.slate('#4f5864'), roofAlt: M.slate('#5c6672'), pitch: 0.85,
        stone: M.stone('#bdb5a6'), tower: M.stone('#b3ab9c'), trim: M.wood('#5c4330'), ground: M.paving('#aa9e88'), framed: false,
        roofs: ['#4f5864', '#5c6672', '#47505b', '#57606b'].map(M.slate), walls: [M.brick('#a95c43'), M.plaster('#e9e2d3'), M.brick('#9b5440'), M.brick('#b36a4c')],
      };
    case 4:
      // Enlightenment: Georgian brick and white stucco, limestone dressings, slate
      return {
        wall: M.brick('#9e5b42'), wallAlt: M.plaster('#efe9dc'), roof: M.slate('#4b5460'), roofAlt: M.slate('#56606c'), pitch: 0.62,
        stone: M.stone('#ddd6c6'), tower: M.stone('#d4ccba'), trim: M.flat('#ece6d8', 0.8), ground: M.paving('#b4aa96'), framed: false,
        roofs: ['#4b5460', '#56606c', '#444c57', '#5a6470'].map(M.slate),
        walls: [M.brick('#9e5b42'), M.plaster('#efe9dc'), M.brick('#ad6a4c'), M.plaster('#e6dcc6'), M.brick('#93533e')],
      };
    case 5:
      // Industrial: soot-darkened red brick, slate and corrugated iron
      return {
        wall: M.brick('#8c4a37'), wallAlt: M.brick('#b49a72'), roof: M.slate('#3f464f'), roofAlt: M.corrugated('#737a80'), pitch: 0.7,
        stone: M.concrete('#aba597'), tower: M.brick('#7e4232'), trim: M.flat('#3a2f27', 0.8), ground: M.paving('#958d7e'), framed: false,
        roofs: [M.slate('#3f464f'), M.slate('#4a525b'), M.corrugated('#737a80'), M.slate('#454c55')],
        walls: [M.brick('#8c4a37'), M.brick('#9b5540'), M.brick('#b49a72'), M.brick('#7f4433'), M.plaster('#d6ccb8')],
      };
    case 6:
      // Modern: concrete and stucco in quiet pastels, flat roofs, big glass
      return {
        wall: M.concrete('#dcd7cb'), wallAlt: M.plaster('#d3dcd8'), roof: M.concrete('#a29e95'), roofAlt: M.corrugated('#9aa1a6'), pitch: 0,
        stone: M.concrete('#bfb9ad'), tower: M.concrete('#cdc8bc'), trim: M.flat('#7d868c', 0.5, 0.4), ground: M.asphalt('#77746d'), framed: false,
        roofs: ['#a29e95', '#8f8c85', '#b0aca2'].map(M.concrete),
        walls: [M.concrete('#dcd7cb'), M.plaster('#e6d9bf'), M.plaster('#cfdcd8'), M.plaster('#ebe4d6'), M.concrete('#c9c4b8')],
      };
    default:
      // Information: glass curtain walls, white panels, solar roofs and greenery
      return {
        wall: M.concrete('#ecebe6'), wallAlt: M.curtain('#5d8ea6'), roof: M.solar('#1f3554'), roofAlt: M.concrete('#d9d7d0'), pitch: 0,
        stone: M.concrete('#dddad3'), tower: M.curtain('#5f8fa3'), trim: M.flat('#b9c1c7', 0.35, 0.6), ground: M.paving('#bab6ad'), framed: false,
        roofs: [M.solar('#1f3554'), M.leaves('#5f8a3c'), M.concrete('#d9d7d0')],
        walls: [M.concrete('#ecebe6'), M.curtain('#5d8ea6'), M.curtain('#6b9c94'), M.concrete('#e2e0da'), M.curtain('#4f7f9a')],
      };
  }
}

const SIDE = 18;

/** The modelled sprite for a building, or null where there is no WebGL. */
export function buildingSprite3d(look: BuildingLook): Sprite | null {
  const st3 = studio();
  if (!st3) return null;
  const n = look.size;
  const HEAD = headOf(look.kind);
  const pal = palette(look.owner);
  const b: B = { st: ageStyle(look.age), age: look.age, team: M.cloth(pal.fill), teamDark: M.flat(pal.dark, 0.8), seed: look.owner * 31 + look.age * 7 + 3, flags: [], smoke: [] };
  const parts: Parts = BUILDERS[look.kind](b, n, look.tier);
  if (look.reduced) for (let i = 0; i < 7; i++) parts.push(rockMesh(M.rock('#6d655b'), 0.3 + hash01(i, 3) * (n - 0.6), 0.3 + hash01(i, 4) * (n - 0.6), 0.08 + hash01(i, 5) * 0.06, i));
  const w = n * 64 + SIDE * 2 + 40;
  const h = HEAD + n * 32 + SIDE;
  const s = st3.render(group(parts), w, h, n * 32 + SIDE, HEAD);
  // flags wave and chimneys smoke in the renderer, so they are drawn live
  s.flags = b.flags.map(([x, z, y, size]) => [(x - z) * 32, (x + z) * 16 - y * PX_PER_UNIT, size * 32 * Math.SQRT2]);
  s.smoke = look.reduced ? [] : b.smoke.map(([x, z, y]) => [(x - z) * 32, (x + z) * 16 - y * PX_PER_UNIT]);
  if (look.reduced) {
    const ctx = s.canvas.getContext('2d');
    if (ctx) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(28,20,14,0.5)';
      ctx.fillRect(0, 0, s.canvas.width, s.canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  return s;
}

// ── shared pieces ──────────────────────────────────────────────────────────

/**
 * A dwelling: walls, door, windows and an age-appropriate roof. A city's
 * blocks pass their `size` (0 small, 1 medium, 2 large); a tall one gets a
 * row of windows on every floor.
 */
function house(b: B, x0: number, z0: number, wx: number, wz: number, ht: number, alongX: boolean, i: number, size?: number): Parts {
  if (b.age >= 4) return Late.house(b, x0, z0, wx, wz, ht, alongX, i, size);
  const { st } = b;
  const x1 = x0 + wx;
  const z1 = z0 + wz;
  const out: Parts = [];
  if (b.age === 0 && (size === undefined ? i % 3 === 0 : size === 0 && i % 2 === 0)) {
    const r = Math.min(wx, wz) * 0.5;
    const cx = x0 + wx / 2;
    const cz = z0 + wz / 2;
    out.push(cylinder(st.wall, cx, cz, r, 0, ht * 0.75), cone(st.roof, cx, cz, r * 1.22, ht * 0.7, ht * 0.95));
    if (i % 2 === 0) b.smoke.push([cx, cz, ht * 1.6]);
    out.push(block(DARK, cx - 0.04, cz + r * 0.9, cx + 0.04, cz + r + 0.01, 0, ht * 0.5));
    return out;
  }
  const wall = st.walls[(i * 3 + b.seed) % st.walls.length] ?? st.wall;
  if (b.age >= 1) out.push(block(st.stone, x0 - 0.02, z0 - 0.02, x1 + 0.02, z1 + 0.02, 0, 0.05));
  out.push(block(wall, x0, z0, x1, z1, 0, ht));
  if (st.framed) out.push(...framingZ(st.trim, x0, x1, z1, 0.05, ht), ...framingX(st.trim, z0, z1, x1, 0.05, ht));
  // Ancient houses have plain openings; later ages framed casements
  const glazed = b.age > 0;
  const nz = Math.max(1, Math.round(wx / 0.2));
  const nx = Math.max(1, Math.round(wz / 0.2));
  if (ht >= 0.45) {
    // a storey every 0.17, with a stone ledge under each upper floor
    for (let y = 0.15, k = 0; y + 0.1 <= ht - 0.06; y += FLOOR, k++) {
      out.push(...windowsZ(x0 + 0.05, x1 - 0.05, z1, y, y + 0.1, nz, glazed), ...windowsX(z0 + 0.05, z1 - 0.05, x1, y, y + 0.1, nx, glazed));
      if (k > 0 && b.age >= 1) {
        const ly = y - 0.04;
        out.push(block(st.stone, x0 - 0.01, z1 - 0.01, x1 + 0.012, z1 + 0.014, ly, ly + 0.016), block(st.stone, x1 - 0.01, z0 - 0.01, x1 + 0.014, z1 + 0.012, ly, ly + 0.016));
      }
    }
  } else {
    const wy0 = Math.max(0.2, ht * 0.48);
    const wy1 = Math.min(ht - 0.05, wy0 + 0.11);
    if (wy1 > wy0 + 0.04) out.push(...windowsZ(x0 + 0.05, x1 - 0.05, z1, wy0, wy1, nz, glazed), ...windowsX(z0 + 0.05, z1 - 0.05, x1, wy0, wy1, nx, glazed));
  }
  out.push(door('z', x0 + wx * 0.3, z1, 0.08, Math.min(0.17, ht * 0.6)));
  // a shop on the ground floor of every other town block
  if (size !== undefined && size >= 1 && b.age >= 1 && i % 2 === 1) out.push(...awning(b, x0 + wx * 0.62, z1, Math.min(0.24, wx * 0.45), 0.13));
  const roof = st.roofs[(i * 5 + b.seed * 3) % st.roofs.length] ?? st.roof;
  const rise = ((alongX ? wz : wx) / 2) * st.pitch;
  out.push(...gable(roof, wall, x0, z0, x1, z1, ht, rise, alongX, 0.05));
  if (b.age >= 2 && i % 2 === 0) {
    const cx = alongX ? x0 + wx * 0.75 : x0 + wx * 0.3;
    const cz = alongX ? z0 + wz * 0.3 : z0 + wz * 0.75;
    out.push(block(st.stone, cx - 0.035, cz - 0.035, cx + 0.035, cz + 0.035, ht, ht + rise + 0.08));
    b.smoke.push([cx, cz, ht + rise + 0.09]);
  } else if (b.age < 2 && i % 3 === 1) {
    // hearth smoke through the roof
    b.smoke.push([x0 + wx / 2, z0 + wz / 2, ht + rise]);
  }
  return out;
}


/** An open-sided shed: four posts under a gable roof. */
function shed(b: B, x0: number, z0: number, x1: number, z1: number, ht: number, alongX: boolean): Parts {
  const out: Parts = [];
  const t = 0.03;
  for (const [x, z] of [
    [x0, z0],
    [x1, z0],
    [x0, z1],
    [x1, z1],
  ] as const)
    out.push(block(b.st.trim, x - t, z - t, x + t, z + t, 0, ht));
  const roof = b.age === 0 ? b.st.roof : M.wood('#7d5d3e');
  out.push(...gable(roof, b.st.trim, x0, z0, x1, z1, ht, ((alongX ? z1 - z0 : x1 - x0) / 2) * Math.min(0.8, b.st.pitch), alongX, 0.05));
  return out;
}

/** A small round or square tower with an age-appropriate cap. */
function tower(b: B, x: number, z: number, r: number, ht: number): Parts {
  if (b.age >= 5) return Late.post(b, x, z, r, ht);
  const out: Parts = [cylinder(b.st.tower, x, z, r, 0, ht, 16)];
  if (b.age >= 2 && b.age < 3) out.push(cone(b.st.roofAlt, x, z, r * 1.25, ht - 0.02, r * 2.4, 16));
  else if (b.age === 3) {
    out.push(cylinder(b.st.stone, x, z, r * 1.12, ht - 0.03, ht + 0.03, 16));
    out.push(...ring(b.st.stone, x, z, r * 1.05, ht + 0.03, 8));
  } else out.push(cone(b.st.roof, x, z, r * 1.3, ht - 0.02, r * 1.6, 14));
  out.push(block(DARK, x - 0.02, z + r - 0.01, x + 0.02, z + r + 0.008, ht * 0.55, ht * 0.7));
  return out;
}

/** Merlons around a circle. */
function ring(s: Surface, x: number, z: number, r: number, y: number, n: number): Parts {
  const out: Parts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const cx = x + Math.cos(a) * r;
    const cz = z + Math.sin(a) * r;
    out.push(block(s, cx - 0.03, cz - 0.03, cx + 0.03, cz + 0.03, y, y + 0.07));
  }
  return out;
}

/** A curtain wall between two points on the same row or column. */
function wall(b: B, x0: number, z0: number, x1: number, z1: number, ht: number, t = 0.08): Parts {
  if (b.age >= 5) return Late.lowWall(b, x0, z0, x1, z1, ht, t);
  const out: Parts = [];
  if (b.age === 0) {
    // log palisade
    const len = Math.hypot(x1 - x0, z1 - z0);
    const k = Math.round(len / 0.07);
    const logs = M.bark('#7b5a3a');
    for (let i = 0; i <= k; i++) {
      const f = i / k;
      const x = x0 + (x1 - x0) * f;
      const z = z0 + (z1 - z0) * f;
      const hh = ht * (0.9 + hash01(i, x0 + z0) * 0.2);
      out.push(cylinder(logs, x, z, 0.035, 0, hh, 6));
      out.push(cone(logs, x, z, 0.035, hh, 0.05, 6));
    }
    return out;
  }
  const a = x0 === x1 ? [x0 - t / 2, z0, x0 + t / 2, z1] : [x0, z0 - t / 2, x1, z0 + t / 2];
  out.push(block(b.st.tower, a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0, 0, ht));
  out.push(...crenels(b.st.tower, x0, z0, x1, z1, ht, t * 0.9));
  return out;
}

// ── kinds ──────────────────────────────────────────────────────────────────

/** Storey height in a town block. */
const FLOOR = 0.17;

type BlockSize = 0 | 1 | 2;

/**
 * The blocks around the city's hall, as [x, z, width x, width z, ridge along x, size]
 * on a 3-tile plot. The large ones stand along the two back edges and make the
 * skyline behind the hall; medium ones fill the sides; small cottages line the
 * front, where they hide nothing. The front wall's gate (x 1.26 to 1.74) stays open.
 */
const CITY_BLOCKS: readonly [number, number, number, number, boolean, BlockSize][] = [
  [0.2, 0.2, 0.64, 0.6, true, 2],
  [0.94, 0.15, 0.54, 0.52, true, 2],
  [1.6, 0.18, 0.54, 0.46, true, 1],
  [2.26, 0.2, 0.54, 0.54, false, 1],
  [0.15, 0.92, 0.52, 0.56, false, 2],
  [0.17, 1.6, 0.48, 0.5, false, 1],
  [0.2, 2.26, 0.54, 0.52, true, 1],
  [2.42, 0.94, 0.38, 0.36, false, 0],
  [2.4, 1.44, 0.4, 0.4, false, 0],
  [0.86, 2.42, 0.32, 0.36, true, 0],
  [1.86, 2.42, 0.36, 0.36, true, 0],
  [2.34, 2.3, 0.44, 0.42, true, 0],
];

/** Wall height of a city block, by age and size; a town (tier 0) builds no higher than medium. */
function blockHeight(age: number, size: BlockSize, large: boolean, i: number): number {
  const s = large ? size : Math.min(size, 1);
  // medium blocks alternate two and three storeys, so the sides do not read as one wall
  const tall = i % 2 === 1 ? 1 : 0;
  const set = age === 0 ? [0.24, 0.32, 0.42] : age <= 3 ? [0.3, 0.46 + tall * FLOOR, 0.15 + FLOOR * 4 + 0.03] : [0.27, 0.38 + tall * 0.12, 0.66];
  return (set[s] ?? 0.3) + hash01(i, age) * 0.03;
}

/**
 * A stair tower rising a floor above a large block's eaves, at its right-hand
 * corner, to break the roofline (Classical to Industrial).
 */
function turret(b: B, x1: number, z0: number, w: number, top: number, i: number): Parts {
  const { st } = b;
  const wall = st.walls[(i * 3 + b.seed + 1) % st.walls.length] ?? st.wall;
  const roof = st.roofs[(i * 5 + b.seed * 3 + 1) % st.roofs.length] ?? st.roof;
  const x0 = x1 - w;
  const z1 = z0 + w;
  const out: Parts = [block(wall, x0, z0, x1 + 0.03, z1, 0, top)];
  for (let y = 0.15; y + 0.1 <= top - 0.06; y += FLOOR) out.push(...windowsZ(x0 + 0.04, x1 - 0.01, z1, y, y + 0.1, 1), ...windowsX(z0 + 0.04, z1 - 0.04, x1 + 0.03, y, y + 0.1, 1));
  out.push(block(st.stone, x0 - 0.015, z0 - 0.015, x1 + 0.045, z1 + 0.015, top - 0.03, top));
  out.push(hip(roof, x0 - 0.01, z0 - 0.01, x1 + 0.04, z1 + 0.01, top, w * 0.55, 0.02));
  return out;
}

const LEAVES = M.leaves('#557f37');
const TRUNK = M.bark('#6b4f36');

/** A small round-crowned tree. */
function tree(x: number, z: number, r: number): Parts {
  const y = r * 0.8;
  return [cylinder(TRUNK, x, z, r * 0.18, 0, y + 0.02, 6), cylinder(LEAVES, x, z, r * 0.55, y, y + r * 0.45, 12, r), dome(LEAVES, x, z, r, y + r * 0.45, 1.2)];
}

/** A well: a stone ring under a little roof (Ancient to Gunpowder). */
function well(b: B, x: number, z: number): Parts {
  const out: Parts = [cylinder(b.st.stone, x, z, 0.065, 0, 0.07, 12), cylinder(DARK, x, z, 0.045, 0.069, 0.072, 12)];
  for (const dx of [-0.055, 0.055]) out.push(block(b.st.trim, x + dx - 0.008, z - 0.008, x + dx + 0.008, z + 0.008, 0.07, 0.2));
  out.push(...gable(b.st.roof, b.st.trim, x - 0.08, z - 0.06, x + 0.08, z + 0.06, 0.2, 0.05, true, 0.01));
  return out;
}

/** A market stall: four posts under a canopy in the owner's colour. */
function stall(b: B, x: number, z: number): Parts {
  const out: Parts = [];
  for (const [dx, dz] of [
    [-0.07, -0.05],
    [0.07, -0.05],
    [-0.07, 0.05],
    [0.07, 0.05],
  ] as const)
    out.push(block(b.st.trim, x + dx - 0.006, z + dz - 0.006, x + dx + 0.006, z + dz + 0.006, 0, 0.12));
  out.push(block(M.wood('#8a6a46'), x - 0.07, z - 0.04, x + 0.07, z + 0.05, 0.05, 0.065));
  out.push(...gable(b.team, b.teamDark, x - 0.085, z - 0.065, x + 0.085, z + 0.065, 0.12, 0.04, true, 0.005));
  return out;
}

const city: Builder = (b, n, tier) => {
  const out: Parts = [];
  const large = tier >= 1;
  const scale = n / 3;
  CITY_BLOCKS.forEach(([x, z, wx, wz, ax, size], i) => {
    // a town (tier 0) has a block or two fewer at the back
    if (!large && (i === 1 || i === 4)) return;
    const ht = blockHeight(b.age, size, large, i);
    out.push(...house(b, x * scale, z * scale, wx * scale, wz * scale, ht, ax, i, size));
    if (size === 2 && large && b.age >= 1 && b.age <= 5) {
      const h = b.age >= 4 ? ht * (b.age === 4 ? 1.2 : 1.3) : ht;
      out.push(...turret(b, (x + wx) * scale, (z + 0.04) * scale, 0.22 * scale, h + 0.26, i));
    }
  });
  // a paved way from the gate up to the hall's door, with the market either side
  const c = n / 2;
  const road = b.age === 0 ? b.st.ground : b.st.stone;
  out.push(block(road, c - 0.13, c + 0.5, c + 0.13, n - 0.02, 0, 0.016));
  if (b.age >= 1 && b.age <= 5) out.push(...stall(b, c - 0.3, n - 0.68), ...stall(b, c + 0.3, n - 0.68));
  if (b.age <= 3) out.push(...well(b, n - 0.79, n - 0.79));
  out.push(...tree(0.82 * scale, 2.32 * scale, 0.085), ...tree(2.3 * scale, 0.82 * scale, 0.08), ...tree(2.24 * scale, 1.98 * scale, 0.07));
  out.push(...hall(b, n, large));
  if (large) {
    const e = 0.05;
    const ht = 0.26;
    out.push(...wall(b, e, e, n - e, e, ht), ...wall(b, e, e, e, n - e, ht));
    out.push(...wall(b, n - e, e, n - e, n - e, ht), ...wall(b, e, n - e, n * 0.42, n - e, ht), ...wall(b, n * 0.58, n - e, n - e, n - e, ht));
    for (const [x, z] of [
      [e, e],
      [n - e, e],
      [e, n - e],
      [n - e, n - e],
    ] as const)
      out.push(...tower(b, x, z, 0.12, 0.48));
    out.push(...tower(b, n * 0.4, n - e, 0.1, 0.42), ...tower(b, n * 0.6, n - e, 0.1, 0.42));
  }
  return out;
};

/** The city's central building, one per age. */
function hall(b: B, n: number, large: boolean): Parts {
  const { st } = b;
  const c = n / 2;
  const out: Parts = [block(st.ground, c - 0.62, c - 0.62, c + 0.62, c + 0.62, 0, 0.014)];
  const lift = large ? 0.12 : 0;
  if (b.age >= 4) return [...out, ...Late.hall(b, n, large)];
  switch (Math.max(0, Math.min(3, b.age))) {
    case 0: {
      out.push(block(st.wall, c - 0.5, c - 0.45, c + 0.5, c + 0.45, 0, 0.12), block(st.wallAlt, c - 0.4, c - 0.36, c + 0.4, c + 0.36, 0.12, 0.22));
      out.push(block(st.wall, c - 0.32, c - 0.24, c + 0.32, c + 0.24, 0.22, 0.52 + lift));
      out.push(...windowsZ(c - 0.28, c + 0.28, c + 0.24, 0.36, 0.44 + lift * 0.5, 3, false));
      out.push(door('z', c, c + 0.24, 0.1, 0.16), block(st.stone, c - 0.1, c + 0.24, c + 0.1, c + 0.45, 0.1, 0.12));
      out.push(...gable(st.roof, st.wall, c - 0.32, c - 0.24, c + 0.32, c + 0.24, 0.52 + lift, 0.36, true, 0.08));
      out.push(...banner(b, c + 0.42, c - 0.3, 0.12, 0.7));
      break;
    }
    case 1: {
      // a temple on a stepped podium
      out.push(block(st.stone, c - 0.52, c - 0.42, c + 0.52, c + 0.42, 0, 0.05), block(st.stone, c - 0.47, c - 0.37, c + 0.47, c + 0.37, 0.05, 0.1));
      out.push(block(st.wall, c - 0.3, c - 0.22, c + 0.3, c + 0.22, 0.1, 0.52 + lift));
      const top = 0.52 + lift;
      out.push(...columns(st.stone, c - 0.42, c + 0.42, c + 0.32, 0.1, top, 7, 0.032));
      out.push(...columnsZ(st.stone, c - 0.27, c + 0.27, c + 0.42, 0.1, top, 5, 0.032));
      out.push(...columns(st.stone, c - 0.42, c + 0.42, c - 0.32, 0.1, top, 7, 0.032));
      out.push(block(st.stone, c - 0.46, c - 0.36, c + 0.46, c + 0.36, top, top + 0.06));
      out.push(...gable(st.roof, st.stone, c - 0.46, c - 0.36, c + 0.46, c + 0.36, top + 0.06, 0.18, true, 0.03));
      out.push(door('z', c, c + 0.22, 0.12, 0.26, DARK));
      out.push(...banner(b, c + 0.5, c - 0.38, 0.1, 0.75));
      break;
    }
    case 2: {
      // a stone keep beside a great hall
      const ht = 1.0 + lift;
      out.push(block(st.tower, c - 0.42, c - 0.42, c + 0.02, c + 0.02, 0, ht));
      out.push(...crenels(st.tower, c - 0.42, c + 0.02, c + 0.02, c + 0.02, ht, 0.05), ...crenels(st.tower, c + 0.02, c - 0.42, c + 0.02, c + 0.02, ht, 0.05));
      out.push(...crenels(st.tower, c - 0.42, c - 0.42, c + 0.02, c - 0.42, ht, 0.05), ...crenels(st.tower, c - 0.42, c - 0.42, c - 0.42, c + 0.02, ht, 0.05));
      out.push(...windowsZ(c - 0.38, c - 0.02, c + 0.02, ht * 0.55, ht * 0.55 + 0.1, 2, false), ...windowsX(c - 0.38, c - 0.02, c + 0.02, ht * 0.7, ht * 0.7 + 0.1, 2, false));
      out.push(block(st.wall, c - 0.42, c + 0.02, c + 0.45, c + 0.42, 0, 0.42));
      out.push(...framingZ(st.trim, c - 0.42, c + 0.45, c + 0.42, 0.05, 0.42), ...framingX(st.trim, c + 0.02, c + 0.42, c + 0.45, 0.05, 0.42));
      out.push(...windowsZ(c - 0.3, c + 0.4, c + 0.42, 0.22, 0.34, 4));
      out.push(door('z', c - 0.34, c + 0.42, 0.1, 0.18));
      out.push(...gable(st.roofAlt, st.wall, c - 0.42, c + 0.02, c + 0.45, c + 0.42, 0.42, 0.3, true, 0.05));
      out.push(block(st.wall, c + 0.02, c - 0.42, c + 0.45, c + 0.02, 0, 0.5));
      out.push(...gable(st.roof, st.wall, c + 0.02, c - 0.42, c + 0.45, c + 0.02, 0.5, 0.26, false, 0.05));
      out.push(...banner(b, c - 0.2, c - 0.2, ht, 0.4));
      break;
    }
    default: {
      // a domed palace with wings
      out.push(block(st.stone, c - 0.55, c - 0.5, c + 0.55, c + 0.5, 0, 0.06));
      out.push(block(st.wall, c - 0.5, c - 0.45, c + 0.5, c + 0.45, 0.06, 0.48 + lift));
      out.push(block(st.wallAlt, c - 0.52, c - 0.47, c + 0.52, c + 0.47, 0.44 + lift, 0.5 + lift));
      out.push(...windowsZ(c - 0.46, c + 0.46, c + 0.45, 0.16, 0.26, 6), ...windowsZ(c - 0.46, c + 0.46, c + 0.45, 0.32, 0.4, 6));
      out.push(...windowsX(c - 0.42, c + 0.42, c + 0.5, 0.16, 0.26, 5), ...windowsX(c - 0.42, c + 0.42, c + 0.5, 0.32, 0.4, 5));
      out.push(...columns(b.st.wallAlt, c - 0.16, c + 0.16, c + 0.5, 0.06, 0.44 + lift, 4, 0.025));
      out.push(block(st.wallAlt, c - 0.2, c + 0.45, c + 0.2, c + 0.54, 0.42 + lift, 0.5 + lift));
      out.push(door('z', c, c + 0.45, 0.1, 0.2));
      out.push(hip(st.roof, c - 0.5, c - 0.45, c + 0.5, c + 0.45, 0.5 + lift, 0.18, 0.03));
      const y = 0.62 + lift;
      out.push(cylinder(st.wallAlt, c, c, 0.22, 0.5 + lift, y + 0.14, 20));
      out.push(...windowsZ(c - 0.08, c + 0.08, c + 0.215, y, y + 0.08, 2, false));
      out.push(dome(COPPER, c, c, 0.24, y + 0.14, 1.15));
      out.push(cylinder(st.wallAlt, c, c, 0.04, y + 0.4, y + 0.47, 8), cone(GOLD, c, c, 0.045, y + 0.47, 0.08, 8));
      out.push(...banner(b, c + 0.45, c - 0.4, 0.5 + lift, 0.4));
      break;
    }
  }
  return out;
}

const farm: Builder = (b, n) => {
  if (b.age >= 5) return Late.farm(b, n, 0);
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
};

const woodcutter: Builder = (b, n) => {
  if (b.age >= 5) return Late.woodcutter(b, n, 0);
  const out: Parts = [...yard(b, n)];
  out.push(...house(b, 0.18, 0.18, 0.78, 0.52, 0.34, true, 1));
  out.push(...shed(b, 1.15, 0.2, 1.8, 0.82, 0.3, false));
  const bark = M.bark('#80613f');
  out.push(...logPile(bark, 1.47, 0.5, 6, 0.5));
  out.push(...logPile(bark, 0.65, 1.38, 7, 0.62), ...logPile(bark, 1.4, 1.45, 4, 0.45));
  for (const [x, z] of [
    [0.3, 1.0],
    [1.75, 1.2],
    [1.0, 1.8],
  ] as const) {
    out.push(cylinder(bark, x, z, 0.06, 0, 0.07, 10), cylinder(M.flat('#cfae7a'), x, z, 0.055, 0.07, 0.072, 10));
  }
  out.push(...banner(b, 0.12, 0.85, 0, 0.5, 0.2));
  return out;
};

const mine: Builder = (b, n) => {
  if (b.age >= 5) return Late.mine(b, n, 0);
  const out: Parts = [...yard(b, n)];
  const rk = M.rock('#8d8273');
  out.push(rockMesh(rk, 0.62, 0.6, 0.55, b.seed + 1, 0.85, 3), rockMesh(rk, 1.35, 0.5, 0.42, b.seed + 2, 0.8, 3), rockMesh(rk, 0.45, 1.25, 0.34, b.seed + 3, 0.75, 2));
  // timbered adit in the face of the hill
  const tw = M.wood('#5e4128');
  out.push(block(DARK, 0.9, 0.98, 1.22, 1.06, 0, 0.26));
  out.push(block(tw, 0.86, 1.0, 0.92, 1.08, 0, 0.3), block(tw, 1.2, 1.0, 1.26, 1.08, 0, 0.3), block(tw, 0.82, 1.0, 1.3, 1.1, 0.28, 0.34));
  // rails and an ore cart
  const iron = M.flat('#6f6b66', 0.5, 0.6);
  out.push(block(iron, 0.97, 1.06, 0.99, 1.85, 0.005, 0.02), block(iron, 1.13, 1.06, 1.15, 1.85, 0.005, 0.02));
  out.push(block(M.wood('#6b4a2b'), 0.95, 1.4, 1.17, 1.62, 0.05, 0.17), ...cartWheels(1.06, 1.51));
  for (let i = 0; i < 6; i++) out.push(rockMesh(M.rock('#9a958c'), 1.45 + hash01(i, 1) * 0.3, 1.3 + hash01(i, 2) * 0.35, 0.05 + hash01(i, 3) * 0.03, i + 9));
  out.push(...banner(b, 1.75, 0.95, 0, 0.5, 0.2));
  return out;
};

function cartWheels(x: number, z: number): Parts {
  const s = M.flat('#3e2c1c', 0.8);
  const out: Parts = [];
  for (const dx of [-0.07, 0.07])
    for (const dz of [-0.12, 0.12]) {
      const w = cylinder(s, 0, 0, 0.045, -0.01, 0.01, 10);
      w.geometry.rotateX(Math.PI / 2);
      w.geometry.translate(x + dx, 0.05, z + dz);
      out.push(w);
    }
  return out;
}

const library: Builder = (b, n) => {
  if (b.age >= 4) return Late.library(b, n, 0);
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  const x0 = 0.25;
  const z0 = 0.3;
  const x1 = 1.65;
  const z1 = 1.35;
  const ht = 0.48;
  out.push(block(st.stone, x0 - 0.04, z0 - 0.04, x1 + 0.04, z1 + 0.04, 0, 0.06));
  out.push(block(st.wall, x0, z0, x1, z1, 0.06, ht));
  if (st.framed) out.push(...framingZ(st.trim, x0, x1, z1, 0.06, ht), ...framingX(st.trim, z0, z1, x1, 0.06, ht));
  out.push(...windowsZ(x0 + 0.08, x1 - 0.08, z1, 0.2, 0.36, 6), ...windowsX(z0 + 0.08, z1 - 0.08, x1, 0.2, 0.36, 4));
  if (b.age === 1 || b.age === 3) {
    out.push(...columns(st.stone, x0 + 0.35, x1 - 0.35, z1 + 0.16, 0.06, ht, 5, 0.03));
    out.push(block(st.stone, x0 + 0.28, z1, x1 - 0.28, z1 + 0.22, ht, ht + 0.05), block(st.stone, x0 + 0.28, z1, x1 - 0.28, z1 + 0.22, 0, 0.06));
  }
  out.push(door('z', (x0 + x1) / 2, z1, 0.12, 0.2));
  out.push(hip(st.roof, x0, z0, x1, z1, ht, (z1 - z0) * 0.5 * st.pitch * 0.8, 0.05));
  if (b.age >= 2) {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const top = ht + (z1 - z0) * 0.5 * st.pitch * 0.8;
    out.push(cylinder(st.wallAlt, cx, cz, 0.12, top - 0.1, top + 0.1, 12), dome(b.age === 3 ? COPPER : st.roofAlt, cx, cz, 0.13, top + 0.1, 1.2));
  }
  out.push(...banner(b, x1 + 0.12, z0 + 0.05, 0, 0.75));
  // a reading garden: hedges
  out.push(block(M.leaves('#4f7a35'), 0.25, 1.62, 1.2, 1.75, 0, 0.08), block(M.leaves('#4f7a35'), 1.4, 1.5, 1.75, 1.75, 0, 0.08));
  return out;
};

const university: Builder = (b, n) => {
  if (b.age >= 5) return Late.university(b, n, 0);
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  out.push(block(M.paving('#b9ac92'), 0.9, 0.9, 1.8, 1.8, 0, 0.02));
  const wing = (x0: number, z0: number, x1: number, z1: number, alongX: boolean): void => {
    out.push(block(st.stone, x0 - 0.03, z0 - 0.03, x1 + 0.03, z1 + 0.03, 0, 0.05), block(st.wall, x0, z0, x1, z1, 0.05, 0.56));
    if (st.framed) out.push(...framingZ(st.trim, x0, x1, z1, 0.05, 0.56), ...framingX(st.trim, z0, z1, x1, 0.05, 0.56));
    out.push(...windowsZ(x0 + 0.06, x1 - 0.06, z1, 0.16, 0.28, Math.round((x1 - x0) / 0.2)), ...windowsZ(x0 + 0.06, x1 - 0.06, z1, 0.36, 0.48, Math.round((x1 - x0) / 0.2)));
    out.push(...windowsX(z0 + 0.06, z1 - 0.06, x1, 0.16, 0.28, Math.round((z1 - z0) / 0.2)), ...windowsX(z0 + 0.06, z1 - 0.06, x1, 0.36, 0.48, Math.round((z1 - z0) / 0.2)));
    out.push(...gable(st.roofAlt, st.wall, x0, z0, x1, z1, 0.56, ((alongX ? z1 - z0 : x1 - x0) / 2) * st.pitch, alongX, 0.05));
  };
  wing(0.2, 0.2, 1.8, 0.8, true);
  wing(0.2, 0.8, 0.8, 1.8, false);
  out.push(door('z', 1.3, 0.8, 0.12, 0.22), door('x', 1.3, 0.8, 0.12, 0.22));
  // the tower
  const tx = 1.35;
  const tz = 1.35;
  out.push(block(st.tower, tx - 0.17, tz - 0.17, tx + 0.17, tz + 0.17, 0, 1.0));
  out.push(...windowsZ(tx - 0.12, tx + 0.12, tz + 0.17, 0.62, 0.78, 2, false), ...windowsX(tz - 0.12, tz + 0.12, tx + 0.17, 0.62, 0.78, 2, false));
  out.push(block(st.stone, tx - 0.2, tz - 0.2, tx + 0.2, tz + 0.2, 0.96, 1.02));
  if (b.age >= 2) out.push(cone(b.age === 3 ? COPPER : st.roofAlt, tx, tz, 0.2, 1.02, 0.42, 4));
  else out.push(hip(st.roof, tx - 0.17, tz - 0.17, tx + 0.17, tz + 0.17, 1.02, 0.14, 0.04));
  out.push(...banner(b, tx, tz, b.age >= 2 ? 1.4 : 1.15, 0.3, 0.18));
  return out;
};

const barracks: Builder = (b, n) => {
  if (b.age >= 5) return Late.barracks(b, n, 0);
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  out.push(...house(b, 0.18, 0.18, 1.6, 0.66, 0.42, true, 2));
  out.push(block(st.wallAlt, 1.2, 0.84, 1.78, 1.18, 0, 0.32), ...gable(st.roof, st.wallAlt, 1.2, 0.84, 1.78, 1.18, 0.32, 0.17 * st.pitch, true, 0.04));
  const fs = M.wood('#7a5a3a');
  out.push(...fence(fs, 0.16, 1.85, 1.85, 1.85, 0.12), ...fence(fs, 1.85, 1.25, 1.85, 1.85, 0.12));
  // practice posts and a weapon rack
  for (const [x, z] of [
    [0.5, 1.4],
    [0.9, 1.55],
    [1.3, 1.45],
  ] as const) {
    out.push(cylinder(fs, x, z, 0.03, 0, 0.22, 8), block(M.flat('#cdb88a'), x - 0.06, z - 0.015, x + 0.06, z + 0.015, 0.15, 0.18));
  }
  out.push(block(fs, 0.25, 1.0, 0.95, 1.04, 0.16, 0.18));
  for (let i = 0; i < 8; i++) out.push(cylinder(M.flat('#5b4636'), 0.3 + i * 0.085, 1.03, 0.008, 0, 0.3, 4), cone(M.flat('#a7adb3', 0.4, 0.7), 0.3 + i * 0.085, 1.03, 0.015, 0.3, 0.05, 4));
  out.push(...banner(b, 0.12, 0.95, 0, 0.75), ...banner(b, 1.82, 0.12, 0, 0.75));
  return out;
};

const stable: Builder = (b, n) => {
  if (b.age >= 5) return Late.stable(b, n, 0);
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  const wd = b.age === 0 ? st.wall : M.wood('#8b6744');
  out.push(block(wd, 0.18, 0.18, 1.05, 1.82, 0, 0.36));
  // stall doors down the open side
  for (let i = 0; i < 5; i++) out.push(block(DARK, 1.045, 0.3 + i * 0.3, 1.06, 0.48 + i * 0.3, 0, 0.24));
  out.push(...gable(st.roof, wd, 0.18, 0.18, 1.05, 1.82, 0.36, 0.44 * st.pitch, false, 0.07));
  const fs = M.wood('#7a5a3a');
  out.push(...fence(fs, 1.2, 0.3, 1.85, 0.3, 0.12), ...fence(fs, 1.85, 0.3, 1.85, 1.82, 0.12), ...fence(fs, 1.2, 1.82, 1.85, 1.82, 0.12));
  for (const [x, z] of [
    [1.45, 0.6],
    [1.62, 0.66],
  ] as const) {
    const bale = cylinder(HAY, 0, 0, 0.075, -0.07, 0.07, 12);
    bale.geometry.rotateZ(Math.PI / 2);
    bale.geometry.translate(x, 0.075, z);
    out.push(bale);
  }
  out.push(block(M.wood('#6b4a2b'), 1.3, 1.3, 1.6, 1.38, 0, 0.07), block(M.flat('#4a6a7a', 0.2), 1.31, 1.31, 1.59, 1.37, 0.06, 0.068));
  out.push(...banner(b, 0.12, 1.88, 0, 0.7));
  return out;
};

const siegeWorks: Builder = (b, n) => {
  if (b.age >= 4) return Late.siegeWorks(b, n, 0);
  const out: Parts = [...yard(b, n)];
  out.push(...house(b, 0.18, 0.18, 0.62, 0.9, 0.4, false, 3));
  out.push(...shed(b, 0.95, 0.2, 1.8, 0.95, 0.38, true));
  // a half-built engine in the yard
  const tw = M.wood('#7b5634');
  out.push(block(tw, 0.7, 1.3, 1.4, 1.36, 0.05, 0.1), block(tw, 0.7, 1.64, 1.4, 1.7, 0.05, 0.1));
  out.push(block(tw, 0.95, 1.3, 1.0, 1.7, 0.1, 0.42), block(tw, 0.9, 1.45, 1.4, 1.52, 0.38, 0.43));
  out.push(...cartWheels(1.05, 1.5));
  out.push(...logPile(M.bark('#80613f'), 1.45, 1.2, 6, 0.55), ...logPile(M.bark('#80613f'), 0.35, 1.5, 3, 0.4));
  out.push(...fence(M.wood('#7a5a3a'), 0.14, 1.88, 1.86, 1.88, 0.12));
  out.push(...banner(b, 1.85, 0.12, 0, 0.75));
  return out;
};

const fort: Builder = (b, n) => {
  if (b.age >= 5) return Late.fort(b, n, 0);
  const { st } = b;
  const out: Parts = [...yard(b, n)];
  const e = 0.14;
  const ht = 0.42;
  out.push(...wall(b, e, e, n - e, e, ht, 0.1), ...wall(b, e, e, e, n - e, ht, 0.1), ...wall(b, n - e, e, n - e, n - e, ht, 0.1));
  out.push(...wall(b, e, n - e, n * 0.4, n - e, ht, 0.1), ...wall(b, n * 0.6, n - e, n - e, n - e, ht, 0.1));
  out.push(block(st.tower, n * 0.38, n - e - 0.08, n * 0.62, n - e + 0.08, ht, ht + 0.12), block(DARK, n * 0.42, n - e + 0.05, n * 0.58, n - e + 0.09, 0, ht * 0.8));
  for (const [x, z] of [
    [e, e],
    [n - e, e],
    [e, n - e],
    [n - e, n - e],
  ] as const)
    out.push(...tower(b, x, z, 0.16, 0.68));
  const c = n / 2;
  out.push(block(st.tower, c - 0.32, c - 0.32, c + 0.25, c + 0.25, 0, 0.95));
  out.push(...crenels(st.tower, c - 0.32, c + 0.25, c + 0.25, c + 0.25, 0.95, 0.05), ...crenels(st.tower, c + 0.25, c - 0.32, c + 0.25, c + 0.25, 0.95, 0.05));
  out.push(...crenels(st.tower, c - 0.32, c - 0.32, c + 0.25, c - 0.32, 0.95, 0.05), ...crenels(st.tower, c - 0.32, c - 0.32, c - 0.32, c + 0.25, 0.95, 0.05));
  out.push(...windowsZ(c - 0.25, c + 0.2, c + 0.25, 0.55, 0.66, 3, false), ...windowsX(c - 0.25, c + 0.2, c + 0.25, 0.55, 0.66, 3, false));
  out.push(...banner(b, c - 0.04, c - 0.04, 0.95, 0.42));
  return out;
};

const BUILDERS: Record<BuildingKind, Builder> = {
  city, farm, woodcutter, mine, library, university, barracks, stable, siegeWorks, fort,
  oilWell: Late.oilWell, airfield: Late.airfield, missileSilo: Late.missileSilo, dock, market, wonder,
};
