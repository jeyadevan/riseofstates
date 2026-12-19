/**
 * A new World Campaign: a fictional world of provinces, generated from the
 * campaign seed, and the powers that share it.
 *
 * The world is a raster of WORLD_W × WORLD_H cells: one continent with a few
 * islands off its coast. Province seeds are scattered over the land and each
 * land cell joins the nearest seed of its own landmass (a multi-source BFS,
 * so every province is one contiguous region). Provinces touching across
 * land are neighbours; sea lanes join the landmasses into one graph. Each
 * power gets a capital, spread far apart on the continent, and grows a block
 * of provinces round it until every province is owned, or until each holds
 * `setup.realm` and the rest is left as free land.
 */
import { RARE_GOODS } from '../sim/config';
import { createRng, nextFloat, nextInt, nextU32, pick, type Rng } from '../sim/rng';
import { RARE_GOODS_LIST, type RareGood } from '../sim/types';
import { MILITIA, MILITIA_RARE, PROVINCES_PER_POWER, START_TREASURY, WORLD_H, WORLD_W, startGarrison } from './config';
import { powerName, provinceName } from './names';
import { nationsFor } from './nations';
import { newCards } from './cards';
import { makeRegions } from './regions';
import type { Campaign, CampaignSetup, Power, Province } from './types';

/** Landmass pieces smaller than this are washed away. */
const MIN_SPECK = 40;
/** An island smaller than this is dropped. */
const MIN_ISLAND = 60;
/** Sea lanes added beyond those that join the landmasses, and how far they may reach (cells, centre to centre). */
const EXTRA_LANES = 3;
const LANE_REACH = 25;
/** Share of ordinary provinces that hold a rare good. */
const GOOD_SHARE = 0.25;

const W = WORLD_W;
const H = WORLD_H;

/** Smooth value noise in [0, 1): random values on a lattice `step` cells apart, blended. */
function valueNoise(rng: Rng, step: number): Float32Array {
  const lw = Math.ceil(W / step) + 2;
  const lh = Math.ceil(H / step) + 2;
  const lattice = new Float32Array(lw * lh);
  for (let i = 0; i < lattice.length; i++) lattice[i] = nextFloat(rng);
  const out = new Float32Array(W * H);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const gx = x / step;
      const gy = y / step;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = smooth(gx - x0);
      const ty = smooth(gy - y0);
      const v = (i: number, j: number) => lattice[j * lw + i] as number;
      const top = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx;
      const bottom = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx;
      out[y * W + x] = top + (bottom - top) * ty;
    }
  return out;
}

/** 4-connected components of the cells `inside` accepts: a component id per cell (-1 outside) and each component's cells. */
function components(inside: (i: number) => boolean): { label: Int32Array; parts: number[][] } {
  const label = new Int32Array(W * H).fill(-1);
  const parts: number[][] = [];
  for (let start = 0; start < W * H; start++) {
    if (label[start] !== -1 || !inside(start)) continue;
    const id = parts.length;
    const cells = [start];
    label[start] = id;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k] as number;
      for (const j of neighbours4(i)) {
        if (label[j] !== -1 || !inside(j)) continue;
        label[j] = id;
        cells.push(j);
      }
    }
    parts.push(cells);
  }
  return { label, parts };
}

function neighbours4(i: number): number[] {
  const x = i % W;
  const y = (i / W) | 0;
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < W - 1) out.push(i + 1);
  if (y > 0) out.push(i - W);
  if (y < H - 1) out.push(i + W);
  return out;
}

/** The land: one continent and a few islands, as landmass id per cell (-1 sea), continent first. */
function makeLand(rng: Rng): { mass: Int32Array; masses: number[][] } {
  const coarse = valueNoise(rng, 24);
  const fine = valueNoise(rng, 9);
  const land = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = (x - W / 2) / (W * 0.4);
      const dy = (y - H / 2) / (H * 0.38);
      const d = Math.hypot(dx, dy);
      const i = y * W + x;
      const score = 1 - d * d + 0.55 * ((coarse[i] as number) - 0.5) + 0.25 * ((fine[i] as number) - 0.5);
      land[i] = score > 0.32 && x > 1 && y > 1 && x < W - 2 && y < H - 2 ? 1 : 0;
    }
  // keep the largest piece as the continent
  const first = components((i) => land[i] === 1);
  let biggest = 0;
  first.parts.forEach((p, k) => {
    if (p.length > (first.parts[biggest] as number[]).length) biggest = k;
  });
  land.fill(0);
  for (const i of first.parts[biggest] as number[]) land[i] = 1;
  // islands: noisy discs out at sea, clear of the continent
  const near = nearLand(land, 4);
  const islands = 2 + nextInt(rng, 3);
  for (let n = 0, tries = 0; n < islands && tries < 200; tries++) {
    const r = 5 + nextFloat(rng) * 3.5;
    const cx = 4 + r + nextFloat(rng) * (W - 8 - 2 * r);
    const cy = 4 + r + nextFloat(rng) * (H - 8 - 2 * r);
    const cells: number[] = [];
    let clash = false;
    for (let y = Math.floor(cy - r - 2); y <= cy + r + 2 && !clash; y++)
      for (let x = Math.floor(cx - r - 2); x <= cx + r + 2; x++) {
        const i = y * W + x;
        if (Math.hypot(x - cx, y - cy) > r + 2 * ((fine[i] as number) - 0.5) * 2) continue;
        if (near[i] || land[i]) {
          clash = true;
          break;
        }
        cells.push(i);
      }
    if (clash || cells.length < MIN_ISLAND) continue;
    for (const i of cells) land[i] = 1;
    const grown = nearLand(land, 4);
    near.set(grown);
    n++;
  }
  // wash away specks, continent first
  const all = components((i) => land[i] === 1);
  const kept = all.parts.filter((p) => p.length >= MIN_SPECK).sort((a, b) => b.length - a.length || (a[0] as number) - (b[0] as number));
  const mass = new Int32Array(W * H).fill(-1);
  kept.forEach((p, k) => {
    for (const i of p) mass[i] = k;
  });
  return { mass, masses: kept };
}

/** Cells within `r` (square distance) of land. */
function nearLand(land: Uint8Array, r: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!land[y * W + x]) continue;
      for (let yy = Math.max(0, y - r); yy <= Math.min(H - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(W - 1, x + r); xx++) out[yy * W + xx] = 1;
    }
  return out;
}

/** Province seeds on each landmass, at least one per island, spread by rejection sampling. */
function placeSeeds(rng: Rng, masses: number[][], total: number): number[][] {
  const land = masses.reduce((a, m) => a + m.length, 0);
  const counts = masses.map((m, k) => (k === 0 ? 0 : Math.max(1, Math.round((m.length / land) * total))));
  counts[0] = Math.max(1, total - counts.reduce((a, b) => a + b, 0));
  return masses.map((cells, k) => {
    const want = counts[k] as number;
    let spacing = Math.sqrt(cells.length / want) * 0.85;
    const seeds: number[] = [];
    while (seeds.length < want) {
      for (let tries = 0; tries < 400 && seeds.length < want; tries++) {
        const c = pick(rng, cells);
        const x = c % W;
        const y = (c / W) | 0;
        if (seeds.every((s) => Math.hypot((s % W) - x, ((s / W) | 0) - y) >= spacing)) seeds.push(c);
      }
      spacing *= 0.9;
    }
    return seeds;
  });
}

export function newCampaign(setup: CampaignSetup): Campaign {
  const rng = createRng((setup.seed ^ 0xca3a16e5) >>> 0);
  const powers = setup.rivals + 1;
  const { mass, masses } = makeLand(rng);
  const seedsByMass = placeSeeds(rng, masses, PROVINCES_PER_POWER * powers);

  // grow provinces from their seeds, each within its own landmass
  const cells = new Array<number>(W * H).fill(-1);
  const seeds = seedsByMass.flat();
  const queue: number[] = [];
  seeds.forEach((s, id) => {
    cells[s] = id;
    queue.push(s);
  });
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k] as number;
    for (const j of neighbours4(i)) {
      if (cells[j] !== -1 || mass[j] !== mass[i]) continue;
      cells[j] = cells[i] as number;
      queue.push(j);
    }
  }

  const n = seeds.length;
  const massOf = seeds.map((s) => mass[s] as number);
  const sumX = new Array<number>(n).fill(0);
  const sumY = new Array<number>(n).fill(0);
  const size = new Array<number>(n).fill(0);
  const coastal = new Array<boolean>(n).fill(false);
  const land = Array.from({ length: n }, () => new Set<number>());
  for (let i = 0; i < W * H; i++) {
    const p = cells[i] as number;
    if (p < 0) continue;
    sumX[p] = (sumX[p] as number) + (i % W);
    sumY[p] = (sumY[p] as number) + ((i / W) | 0);
    size[p] = (size[p] as number) + 1;
    const x = i % W;
    const y = (i / W) | 0;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) coastal[p] = true;
    for (const j of neighbours4(i)) {
      const q = cells[j] as number;
      if (q < 0) coastal[p] = true;
      else if (q !== p) (land[p] as Set<number>).add(q);
    }
  }
  const cx = sumX.map((s, p) => s / (size[p] as number));
  const cy = sumY.map((s, p) => s / (size[p] as number));
  const dist = (a: number, b: number) => Math.hypot((cx[a] as number) - (cx[b] as number), (cy[a] as number) - (cy[b] as number));

  // sea lanes: join every landmass into one graph, then a few more across the water
  const sea = Array.from({ length: n }, () => new Set<number>());
  const lane = (a: number, b: number) => {
    (sea[a] as Set<number>).add(b);
    (sea[b] as Set<number>).add(a);
  };
  const group = masses.map((_, k) => k);
  const root = (k: number): number => (group[k] === k ? k : (group[k] = root(group[k] as number)));
  const coasts = [...Array(n).keys()].filter((p) => coastal[p]);
  for (;;) {
    const lonely = masses.findIndex((_, k) => root(k) !== root(0));
    if (lonely < 0) break;
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const a of coasts) {
      if (root(massOf[a] as number) !== root(lonely)) continue;
      for (const b of coasts) {
        if (root(massOf[b] as number) === root(lonely)) continue;
        const d = dist(a, b);
        if (d < bestD) {
          bestD = d;
          best = [a, b];
        }
      }
    }
    if (!best) break;
    lane(best[0], best[1]);
    group[root(massOf[best[0]] as number)] = root(massOf[best[1]] as number);
  }
  const extras: [number, number, number][] = [];
  for (const a of coasts)
    for (const b of coasts) {
      if (b <= a || massOf[a] === massOf[b] || (sea[a] as Set<number>).has(b)) continue;
      const d = dist(a, b);
      if (d < LANE_REACH) extras.push([d, a, b]);
    }
  extras.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  for (const [, a, b] of extras.slice(0, EXTRA_LANES)) lane(a, b);

  const links = (p: number) => [...(land[p] as Set<number>), ...(sea[p] as Set<number>)].sort((a, b) => a - b);
  const hops = (from: number): number[] => {
    const d = new Array<number>(n).fill(Infinity);
    d[from] = 0;
    const q = [from];
    for (let k = 0; k < q.length; k++) {
      const p = q[k] as number;
      for (const r of links(p))
        if (d[r] === Infinity) {
          d[r] = (d[p] as number) + 1;
          q.push(r);
        }
    }
    return d;
  };

  // capitals: far apart, on the continent
  const onContinent = [...Array(n).keys()].filter((p) => massOf[p] === 0);
  const capitals = [pick(rng, onContinent)];
  const fromCapitals = [hops(capitals[0] as number)];
  while (capitals.length < powers) {
    let best = -1;
    let bestD = -1;
    for (const p of onContinent) {
      if (capitals.includes(p)) continue;
      const d = Math.min(...fromCapitals.map((h) => h[p] as number));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    capitals.push(best);
    fromCapitals.push(hops(best));
  }

  // territories: the smallest realm that can still grow takes its nearest free neighbour, until all are owned (or each realm has its size)
  const owner = new Array<number>(n).fill(-1);
  const held = new Array<number>(powers).fill(1);
  capitals.forEach((c, k) => (owner[c] = k));
  const shared = setup.realm === undefined ? n : Math.min(n, powers * setup.realm);
  for (let left = shared - powers; left > 0; left--) {
    let pickK = -1;
    let pickP = -1;
    let pickD = Infinity;
    for (let k = 0; k < powers; k++) {
      if (pickK >= 0 && (held[k] as number) > (held[pickK] as number)) continue;
      let best = -1;
      let bestD = Infinity;
      for (let p = 0; p < n; p++) {
        if (owner[p] !== k) continue;
        for (const r of links(p)) {
          if (owner[r] !== -1) continue;
          const d = (fromCapitals[k] as number[])[r] as number;
          if (d < bestD || (d === bestD && r < best)) {
            bestD = d;
            best = r;
          }
        }
      }
      if (best < 0) continue;
      if (pickK < 0 || (held[k] as number) < (held[pickK] as number) || bestD < pickD) {
        pickK = k;
        pickP = best;
        pickD = bestD;
      }
    }
    if (pickK < 0) break;
    owner[pickP] = pickK;
    held[pickK] = (held[pickK] as number) + 1;
  }

  // even the realms out: a realm two or more larger than a neighbour hands it a border province, staying in one piece
  const whole = (k: number, without: number): boolean => {
    const start = capitals[k] as number;
    const seen = new Set([start]);
    const q = [start];
    for (let i = 0; i < q.length; i++)
      for (const r of links(q[i] as number))
        if (r !== without && owner[r] === k && !seen.has(r)) {
          seen.add(r);
          q.push(r);
        }
    return seen.size === (held[k] as number) - 1;
  };
  for (let round = 0; round < 400; round++) {
    let move: [number, number] | null = null;
    let gap = 1;
    for (let p = 0; p < n; p++) {
      const a = owner[p] as number;
      if (a < 0 || capitals.includes(p)) continue;
      for (const r of links(p)) {
        const b = owner[r] as number;
        if (b < 0) continue;
        const g = (held[a] as number) - (held[b] as number);
        if (b === a || g <= gap || !whole(a, p)) continue;
        move = [p, b];
        gap = g;
      }
    }
    if (!move) break;
    const [p, b] = move;
    held[owner[p] as number] = (held[owner[p] as number] as number) - 1;
    owner[p] = b;
    held[b] = (held[b] as number) + 1;
  }

  // rare goods: a quarter of the ordinary provinces, later goods further from the capitals
  const ordinary = [...Array(n).keys()].filter((p) => !capitals.includes(p));
  for (let i = ordinary.length - 1; i > 0; i--) {
    const j = nextInt(rng, i + 1);
    [ordinary[i], ordinary[j]] = [ordinary[j] as number, ordinary[i] as number];
  }
  const chosen = ordinary.slice(0, Math.round(ordinary.length * GOOD_SHARE));
  const far = (p: number) => Math.min(...capitals.map((c) => dist(p, c)));
  chosen.sort((a, b) => far(a) - far(b) || a - b);
  const byAge = [...RARE_GOODS_LIST].sort((a, b) => RARE_GOODS[a].age - RARE_GOODS[b].age);
  const goodOf = new Map<number, RareGood>();
  chosen.forEach((p, rank) => {
    const age = RARE_GOODS[byAge[Math.floor((rank / chosen.length) * byAge.length)] as RareGood].age;
    goodOf.set(p, pick(rng, byAge.filter((g) => RARE_GOODS[g].age === age)));
  });

  const taken = new Set<string>();
  const provinces: Province[] = [...Array(n).keys()].map((p) => {
    const capital = capitals.includes(p);
    const good = goodOf.get(p) ?? null;
    const free = owner[p] === -1;
    return {
      id: p,
      name: provinceName(rng, taken),
      owner: free ? powers : (owner[p] as number),
      level: capital ? 3 : good ? 2 : 1,
      good,
      forts: capital ? 1 : 0,
      garrison: free ? { ...(good ? MILITIA_RARE : MILITIA) } : startGarrison(setup.startAge, capital),
      fresh: {},
      land: [...(land[p] as Set<number>)].sort((a, b) => a - b),
      sea: [...(sea[p] as Set<number>)].sort((a, b) => a - b),
      coastal: coastal[p] as boolean,
      seed: nextU32(rng),
      cx: cx[p] as number,
      cy: cy[p] as number,
      stores: 0,
      alertUntil: 0,
      seen: null,
      built: 0,
      builtRound: 0,
    };
  });
  const nations = nationsFor(setup.nations === true).map((n) => n.kind);
  const powerList: Power[] = capitals.map((capital, k) => ({
    id: k,
    name: powerName(rng, taken),
    nation: k === 0 ? setup.nation : pick(rng, nations),
    ai: k === 0 && !setup.allAi ? null : setup.difficulty,
    capital,
    age: setup.startAge,
    treasury: START_TREASURY,
    alive: true,
    attacked: false,
    refusedUntil: 0,
    helpFrom: 0,
    spyFrom: 0,
    peaceFrom: [0, 0, 0],
    offerFrom: 0,
    dealFrom: 0,
    quietUntil: 0,
    refusedDemand: false,
  }));
  if (owner.includes(-1))
    powerList.push({
      id: powers,
      name: 'Local militia',
      free: true,
      nation: 'traders',
      ai: 'easy',
      capital: -1,
      age: setup.startAge,
      treasury: 0,
      alive: false,
      attacked: false,
      refusedUntil: 0,
      helpFrom: 0,
      spyFrom: 0,
      peaceFrom: [0, 0, 0],
      offerFrom: 0,
      dealFrom: 0,
      quietUntil: 0,
      refusedDemand: false,
    });

  // drawn last, so a world is the same with and without regions
  const regions = setup.regions ? makeRegions(rng, provinces, capitals) : [];

  return {
    version: 1,
    setup: { ...setup },
    rng,
    round: 1,
    turn: 0,
    powers: powerList,
    provinces,
    grid: { w: W, h: H, cells },
    pending: null,
    outcome: 'playing',
    winner: -1,
    log: [],
    allies: [],
    distrustUntil: 0,
    proposedRound: -1,
    convoy: null,
    treaties: [],
    peaceOffers: [],
    raidsOnPlayer: { round: 0, count: 0 },
    skips: 0,
    regions,
    wonders: [],
    cards: setup.cards && !setup.allAi ? newCards(provinces, 0) : null,
    routes: [],
    pacts: [],
    musters: [],
    rescuedRound: -1,
    deals: [],
    dealRound: -1,
  };
}
