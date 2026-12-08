/**
 * Rare sites: placed once per generated map, fairly. Every site is chosen in
 * the first part of the map (see `orbit`) and copied to each of its symmetric
 * images, so every seat gets the same goods at the same distances.
 *
 * Three rings about the first start:
 *  near    18–26 tiles out: an early good (Classical or Medieval)
 *  middle  30–50 tiles out: a good of the Medieval or Gunpowder Age
 *  late    30+ tiles out and toward the centre: a good of the Enlightenment or later
 * A ring that finds no room (a small home island, say) tries again wider;
 * one that still finds none is skipped, and if that was the near ring the
 * middle ring takes an early good instead, so every map has one.
 *
 * Deterministic: its own RNG from the map seed (never the match RNG), integer
 * draws, and only + − × ÷ and square roots of integers.
 */
import { BORDER_RADIUS_BASE, RARE_GOODS } from '../config';
import { createRng, nextInt, type Rng } from '../rng';
import { RARE_GOODS_LIST, type RareGood, type RareSite } from '../types';
import { inFirstPart, orbit, seatsOf, type GeneratedMap } from './generate';
import { T_OIL, terrainPassable } from './tiles';

const SITE_SEED = 0x5173a11e;
/** No site this close to a start (centre to start), so none lies inside a home border. */
const HOME_CLEAR = BORDER_RADIUS_BASE + 3;
/** Least distance between two sites' corners. */
const SITE_GAP = 8;
const TRIES = 400;

interface Band {
  min: number;
  max: number;
  /** Only within this distance of the map's centre (Infinity: anywhere). */
  central: number;
}

interface Ring {
  /** Where to look, in turn, until one has room. */
  bands: readonly Band[];
  goods: readonly RareGood[];
}

const goodsOfAge = (lo: number, hi: number): RareGood[] => RARE_GOODS_LIST.filter((g) => RARE_GOODS[g].age >= lo && RARE_GOODS[g].age <= hi);

export function placeSites(map: GeneratedMap): RareSite[] {
  const { width, height, starts } = map;
  const s0 = starts[0];
  if (!s0) return [];
  const seats = seatsOf(starts);
  const rng = createRng((map.seed ^ SITE_SEED) >>> 0);
  const side = Math.min(width, height);
  const rings: Ring[] = [
    {
      bands: [
        { min: 18, max: 26, central: Infinity },
        { min: 26, max: 44, central: Infinity },
      ],
      goods: goodsOfAge(1, 2),
    },
    {
      bands: [
        { min: 30, max: 50, central: Infinity },
        { min: 50, max: 70, central: Infinity },
      ],
      goods: goodsOfAge(2, 3),
    },
    {
      bands: [
        { min: 30, max: Infinity, central: side * 0.3 },
        { min: 30, max: Infinity, central: side * 0.45 },
        { min: 30, max: Infinity, central: Infinity },
      ],
      goods: goodsOfAge(4, 6),
    },
  ];
  const sites: RareSite[] = [];
  const used = new Set<RareGood>();
  for (const ring of rings) {
    let spots: { tx: number; ty: number }[] | null = null;
    for (const band of ring.bands) if (!spots) spots = findSpot(map, rng, band, sites, seats);
    if (!spots) continue;
    const early = sites.some((s) => RARE_GOODS[s.good].age <= 2);
    const pool = ring === rings[1] && !early ? (rings[0] as Ring).goods : ring.goods;
    const choices = pool.filter((g) => !used.has(g));
    const good = pickGood(rng, choices.length ? choices : pool);
    used.add(good);
    for (const s of spots) sites.push({ good, tx: s.tx, ty: s.ty });
  }
  return sites;
}

function pickGood(rng: Rng, goods: readonly RareGood[]): RareGood {
  return goods[nextInt(rng, goods.length)] as RareGood;
}

/** Each symmetric image of the 2×2 footprint whose top-left tile is (tx, ty), the footprint itself first. */
function images(map: GeneratedMap, tx: number, ty: number, seats: 2 | 4): { tx: number; ty: number }[] {
  const { width, height } = map;
  const corners = [
    ty * width + tx,
    ty * width + tx + 1,
    (ty + 1) * width + tx,
    (ty + 1) * width + tx + 1,
  ].map((i) => orbit(i, width, height, seats));
  const n = (corners[0] as number[]).length;
  const out: { tx: number; ty: number }[] = [];
  for (let k = 0; k < n; k++) {
    let x0 = Infinity;
    let y0 = Infinity;
    for (const o of corners) {
      const i = o[k] as number;
      x0 = Math.min(x0, i % width);
      y0 = Math.min(y0, (i / width) | 0);
    }
    out.push({ tx: x0, ty: y0 });
  }
  return out;
}

function openFootprint(map: GeneratedMap, tx: number, ty: number): boolean {
  const { width, height, terrain } = map;
  if (tx < 1 || ty < 1 || tx + 2 >= width || ty + 2 >= height) return false;
  for (let y = ty; y < ty + 2; y++)
    for (let x = tx; x < tx + 2; x++) {
      const t = terrain[y * width + x] as number;
      if (!terrainPassable(t) || t === T_OIL) return false;
    }
  return true;
}

function findSpot(map: GeneratedMap, rng: Rng, ring: Band, placed: readonly RareSite[], seats: 2 | 4): { tx: number; ty: number }[] | null {
  const { width, height, starts } = map;
  const s0 = starts[0] as { tx: number; ty: number };
  const cx = width / 2;
  const cy = height / 2;
  for (let n = 0; n < TRIES; n++) {
    const tx = 1 + nextInt(rng, width - 3);
    const ty = 1 + nextInt(rng, height - 3);
    if (!inFirstPart(ty * width + tx, width, height, seats)) continue;
    const d = Math.sqrt((tx + 1 - s0.tx) ** 2 + (ty + 1 - s0.ty) ** 2);
    if (d < ring.min || d > ring.max) continue;
    if (Math.sqrt((tx + 1 - cx) ** 2 + (ty + 1 - cy) ** 2) > ring.central) continue;
    const spots = images(map, tx, ty, seats);
    const ok = spots.every(
      (s, k) =>
        openFootprint(map, s.tx, s.ty) &&
        starts.every((st) => Math.sqrt((s.tx + 1 - st.tx) ** 2 + (s.ty + 1 - st.ty) ** 2) > HOME_CLEAR) &&
        placed.every((p) => Math.sqrt((p.tx - s.tx) ** 2 + (p.ty - s.ty) ** 2) >= SITE_GAP) &&
        spots.every((o, j) => j === k || Math.sqrt((o.tx - s.tx) ** 2 + (o.ty - s.ty) ** 2) >= SITE_GAP),
    );
    if (ok) return spots;
  }
  return null;
}
