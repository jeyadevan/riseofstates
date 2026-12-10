/**
 * Building sprites. Each kind has its own silhouette; each age dresses it in
 * that era's materials (mud brick and thatch → whitewash and terracotta →
 * timber frame and slate → brick, slate and copper). The owner's colour shows
 * on roofs, banners and pennants. Cities grow from a hamlet into a walled
 * town when they reach Large.
 */
import type { BuildingKind } from '../../sim/types';
import { palette } from '../colors';
import {
  box, columnsV, cone, crenels, dome, flag, gable, hash01, hip, line, logs, makeSprite, mix, P, pad, poly, rocks, shade, shadow, tower,
  windowsU, windowsV, type Sprite,
} from './paint';
import { buildingSprite3d } from '../studio';

interface Style {
  wall: string;
  accentWall: string;
  roof: string;
  altRoof: string;
  trim: string;
  base: string;
  ground: string;
  window: string;
}

/** One material set per age: Ancient, Classical, Medieval, Gunpowder. */
const STYLES: readonly Style[] = [
  { wall: '#c9a676', accentWall: '#b48f5f', roof: '#bfa05a', altRoof: '#a88a48', trim: '#6b4a2b', base: '#9a8466', ground: '#b9a072', window: '#3b2a1c' },
  { wall: '#e8e1d0', accentWall: '#d6cab0', roof: '#b65b3c', altRoof: '#9c4b31', trim: '#a39985', base: '#b8ae98', ground: '#c9b994', window: '#40352a' },
  { wall: '#ddd0ae', accentWall: '#9c958a', roof: '#7f4c36', altRoof: '#5c6571', trim: '#4a3424', base: '#8f8a80', ground: '#ad9e7c', window: '#2f2a26' },
  { wall: '#b4644c', accentWall: '#e7e0d0', roof: '#4d5763', altRoof: '#5f9e8a', trim: '#efe8d8', base: '#878075', ground: '#a69a84', window: '#29303a' },
];

export interface BuildingLook {
  kind: BuildingKind;
  owner: number;
  age: number;
  size: number;
  tier: number;
  reduced: boolean;
  /** A look within the kind (a farm's grain, paddy, poultry or cattle). */
  variant?: string;
}

const cache = new Map<string, Sprite>();

/** Height above the footprint reserved in every building sprite (a wonder stands taller). */
export function headOf(kind: BuildingKind): number {
  return kind === 'wonder' ? 210 : 92;
}
const SIDE = 18;

export function buildingSprite(look: BuildingLook): Sprite {
  const key = `${look.kind}|${look.owner}|${look.age}|${look.size}|${look.tier}|${look.reduced ? 1 : 0}|${look.variant ?? ''}`;
  let s = cache.get(key);
  if (!s) {
    s = buildingSprite3d(look) ?? paintBuilding(look);
    cache.set(key, s);
  }
  return s;
}

function paintBuilding(look: BuildingLook): Sprite {
  const n = look.size;
  const HEAD = headOf(look.kind);
  const w = n * 64 + SIDE * 2 + 40;
  const h = HEAD + n * 32 + SIDE;
  const sprite = makeSprite(w, h, n * 32 + SIDE, HEAD, (ctx) => {
    const st = STYLES[Math.max(0, Math.min(STYLES.length - 1, look.age))] ?? (STYLES[0] as Style);
    const team = palette(look.owner);
    const art: Art = { ctx, st, team: team.fill, teamDark: team.dark, teamLight: team.light, age: look.age, seed: look.owner * 31 + look.age };
    PAINTERS[look.kind](art, n, look.tier);
    if (look.reduced) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(28,20,14,0.5)';
      ctx.fillRect(-n * 32 - SIDE, -HEAD, w, h);
      ctx.globalCompositeOperation = 'source-over';
      rocks(ctx, n * 0.35, n * 0.8, '#6d655b', 7, 11);
      rocks(ctx, n * 0.8, n * 0.45, '#6d655b', 6, 12);
    }
  });
  return sprite;
}

interface Art {
  ctx: CanvasRenderingContext2D;
  st: Style;
  team: string;
  teamDark: string;
  teamLight: string;
  age: number;
  seed: number;
}

type Painter = (a: Art, n: number, tier: number) => void;

// ── Shared pieces ────────────────────────────────────────────────────────────

/** A small dwelling: walls, a door, windows and an age-appropriate roof. */
function house(a: Art, u0: number, v0: number, wu: number, wv: number, ht: number, alongU: boolean, i: number): void {
  const { ctx, st } = a;
  const u1 = u0 + wu;
  const v1 = v0 + wv;
  if (a.age === 0 && i % 3 === 0) {
    // round hut with a thatched cone
    const r = Math.min(wu, wv) * 0.5;
    tower(ctx, u0 + wu / 2, v0 + wv / 2, r, 0, ht * 0.8, st.wall);
    cone(ctx, u0 + wu / 2, v0 + wv / 2, r, ht * 0.8, ht * 0.9, st.roof);
    return;
  }
  const wall = i % 2 ? st.wall : mix(st.wall, st.accentWall, 0.5);
  box(ctx, u0, v0, u1, v1, 0, ht, { wall });
  if (a.age === 2) {
    // timber framing
    line(ctx, P(u0, v1, ht * 0.5), P(u1, v1, ht * 0.5), st.trim, 0.8);
    line(ctx, P(u1, v0, ht * 0.5), P(u1, v1, ht * 0.5), st.trim, 0.8);
    line(ctx, P(u0 + wu / 2, v1, 0), P(u0 + wu / 2, v1, ht), st.trim, 0.8);
  }
  windowsV(ctx, u0 + 0.05, u1 - 0.05, v1, ht * 0.25, ht * 0.62, Math.max(1, Math.round(wu * 2.4)), st.window);
  windowsU(ctx, u1, v0 + 0.05, v1 - 0.05, ht * 0.4, ht * 0.7, Math.max(1, Math.round(wv * 2)), shade(st.window, 0.1));
  const roof = i % 4 === 1 && a.age >= 2 ? st.altRoof : st.roof;
  gable(ctx, u0, v0, u1, v1, ht, Math.min(wu, wv) * 13, roof, alongU);
  if (a.age === 0) thatch(a, u0, v0, u1, v1, ht, alongU);
}

/** Straw texture strokes on an Ancient roof. */
function thatch(a: Art, u0: number, v0: number, u1: number, v1: number, h: number, alongU: boolean): void {
  const { ctx } = a;
  ctx.save();
  ctx.globalAlpha = 0.35;
  const steps = 6;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (alongU) {
      const vm = (v0 + v1) / 2;
      const u = u0 + (u1 - u0) * t;
      line(ctx, P(u, vm, h + (Math.min(u1 - u0, v1 - v0) * 13)), P(u, v1 + 0.08, h), '#7d6430', 0.5);
    } else {
      const um = (u0 + u1) / 2;
      const v = v0 + (v1 - v0) * t;
      line(ctx, P(um, v, h + (Math.min(u1 - u0, v1 - v0) * 13)), P(u1 + 0.08, v, h), '#7d6430', 0.5);
    }
  }
  ctx.restore();
}

function banner(a: Art, u: number, v: number, h: number): void {
  const [x, y] = P(u, v, h);
  a.ctx.fillStyle = a.team;
  a.ctx.fillRect(x - 2.5, y, 5, 9);
  a.ctx.fillStyle = a.teamLight;
  a.ctx.fillRect(x - 2.5, y, 5, 1.5);
  poly(a.ctx, [[x - 2.5, y + 9], [x, y + 11], [x + 2.5, y + 9]], a.team);
}

function fenceU(a: Art, u0: number, u1: number, v: number): void {
  const n = Math.max(2, Math.round((u1 - u0) * 5));
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    line(a.ctx, P(u, v, 0), P(u, v, 5), '#6b4a2b', 0.9);
  }
  line(a.ctx, P(u0, v, 3.8), P(u1, v, 3.8), '#8d6840', 0.8);
  line(a.ctx, P(u0, v, 1.8), P(u1, v, 1.8), '#8d6840', 0.8);
}

function fenceV(a: Art, u: number, v0: number, v1: number): void {
  const n = Math.max(2, Math.round((v1 - v0) * 5));
  for (let i = 0; i <= n; i++) {
    const v = v0 + ((v1 - v0) * i) / n;
    line(a.ctx, P(u, v, 0), P(u, v, 5), '#6b4a2b', 0.9);
  }
  line(a.ctx, P(u, v0, 3.8), P(u, v1, 3.8), '#8d6840', 0.8);
  line(a.ctx, P(u, v0, 1.8), P(u, v1, 1.8), '#8d6840', 0.8);
}

function cropRows(a: Art, u0: number, v0: number, u1: number, v1: number, crop: string): void {
  const { ctx } = a;
  pad(ctx, u0, v0, u1, v1, shade(crop, -0.22));
  const rows = Math.round((v1 - v0) * 7);
  for (let i = 0; i < rows; i++) {
    const v = v0 + ((v1 - v0) * (i + 0.5)) / rows;
    line(ctx, P(u0 + 0.04, v, 1.6), P(u1 - 0.04, v, 1.6), crop, 2.6);
    line(ctx, P(u0 + 0.04, v - 0.02, 2.6), P(u1 - 0.04, v - 0.02, 2.6), shade(crop, 0.25), 0.8);
  }
}

// ── Painters ────────────────────────────────────────────────────────────────

const city: Painter = (a, n, tier) => {
  const { ctx, st } = a;
  const large = tier === 1;
  shadow(ctx, 0.1, 0.1, n - 0.1, n - 0.1, 0.55, 0.22);
  pad(ctx, -0.05, -0.05, n + 0.05, n + 0.05, st.ground, shade(st.ground, -0.25));
  // paving pattern
  ctx.save();
  ctx.globalAlpha = 0.18;
  for (let k = 1; k < n * 3; k++) {
    line(ctx, P(k / 3, 0), P(k / 3, n), shade(st.ground, -0.5), 0.5);
    line(ctx, P(0, k / 3), P(n, k / 3), shade(st.ground, -0.5), 0.5);
  }
  ctx.restore();

  if (large) {
    // town wall along the back edges, with a corner tower
    box(ctx, 0, 0, n, 0.14, 0, 11, { wall: st.base });
    box(ctx, 0, 0, 0.14, n, 0, 11, { wall: st.base });
    crenels(ctx, 0, 0, n, 0.14, 11, shade(st.base, 0.05));
    tower(ctx, 0.18, 0.18, 0.22, 0, 22, st.base);
    cone(ctx, 0.18, 0.18, 0.22, 22, 14, mix(st.roof, a.team, 0.55));
  }

  // dwellings around the square, drawn back to front
  const slots: [number, number, number, number, boolean][] = [
    [0.25, 0.25, 0.62, 0.55, true],
    [1.15, 0.2, 0.7, 0.5, true],
    [2.15, 0.28, 0.6, 0.62, false],
    [0.2, 1.15, 0.55, 0.7, false],
    [2.2, 1.12, 0.58, 0.68, false],
    [0.28, 2.18, 0.62, 0.58, true],
    [1.2, 2.25, 0.64, 0.55, true],
    [2.2, 2.2, 0.6, 0.6, false],
  ];
  const pick = large ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 2, 3, 5, 7];
  const hall = () => cityHall(a, n);
  let hallDrawn = false;
  const order = pick.map((i) => ({ i, d: (slots[i]?.[0] ?? 0) + (slots[i]?.[1] ?? 0) })).sort((p, q) => p.d - q.d);
  for (const { i } of order) {
    const s = slots[i];
    if (!s) continue;
    if (!hallDrawn && s[0] + s[1] > 2.6) {
      hall();
      hallDrawn = true;
    }
    const ht = (large ? 13 : 10) + hash01(a.seed, i) * 4;
    house(a, s[0], s[1], s[2], s[3], ht, s[4], i);
  }
  if (!hallDrawn) hall();
  if (large) {
    tower(ctx, n - 0.2, 0.2, 0.17, 0, 18, st.base);
    cone(ctx, n - 0.2, 0.2, 0.17, 18, 11, mix(st.roof, a.team, 0.55));
    tower(ctx, 0.2, n - 0.2, 0.17, 0, 18, st.base);
    cone(ctx, 0.2, n - 0.2, 0.17, 18, 11, mix(st.roof, a.team, 0.55));
  }
};

/** The civic centre of a city, distinct per age. */
function cityHall(a: Art, n: number): void {
  const { ctx, st } = a;
  const c = n / 2;
  const teamRoof = mix(st.roof, a.team, 0.62);
  if (a.age === 0) {
    // a great longhouse on a mound
    box(ctx, c - 0.62, c - 0.5, c + 0.62, c + 0.5, 0, 3, { wall: st.base });
    box(ctx, c - 0.5, c - 0.38, c + 0.5, c + 0.38, 3, 17, { wall: st.accentWall });
    windowsV(ctx, c - 0.4, c + 0.4, c + 0.38, 5, 12, 3, st.window);
    gable(ctx, c - 0.5, c - 0.38, c + 0.5, c + 0.38, 17, 15, teamRoof, true, 0.14);
    thatch(a, c - 0.5, c - 0.38, c + 0.5, c + 0.38, 17, true);
    flag(ctx, c, c, 31, 14, a.team);
  } else if (a.age === 1) {
    // a temple-forum: stepped podium, columns, pediment
    box(ctx, c - 0.62, c - 0.55, c + 0.62, c + 0.6, 0, 3, { wall: st.base });
    box(ctx, c - 0.55, c - 0.48, c + 0.55, c + 0.5, 3, 6, { wall: shade(st.base, 0.15) });
    box(ctx, c - 0.45, c - 0.4, c + 0.45, c + 0.15, 6, 22, { wall: st.wall });
    columnsV(ctx, c - 0.48, c + 0.48, c + 0.45, 16, 6, '#f4efe3');
    box(ctx, c - 0.52, c - 0.45, c + 0.52, c + 0.5, 22, 25, { wall: st.accentWall });
    gable(ctx, c - 0.52, c - 0.45, c + 0.52, c + 0.5, 25, 10, teamRoof, false, 0.04);
    flag(ctx, c + 0.52, c - 0.45, 25, 14, a.team);
  } else if (a.age === 2) {
    // a stone keep with a hall at its foot
    box(ctx, c - 0.6, c - 0.1, c + 0.35, c + 0.55, 0, 14, { wall: st.wall });
    windowsV(ctx, c - 0.5, c + 0.3, c + 0.55, 4, 10, 3, st.window);
    gable(ctx, c - 0.6, c - 0.1, c + 0.35, c + 0.55, 14, 11, st.roof, true);
    box(ctx, c - 0.15, c - 0.55, c + 0.45, c + 0.05, 0, 36, { wall: st.base });
    windowsV(ctx, c - 0.05, c + 0.35, c + 0.05, 20, 27, 2, st.window);
    crenels(ctx, c - 0.15, c - 0.55, c + 0.45, c + 0.05, 36, shade(st.base, 0.08), 0.15);
    hip(ctx, c - 0.1, c - 0.5, c + 0.4, c, 40, 14, teamRoof, 0);
    flag(ctx, c + 0.15, c - 0.25, 52, 12, a.team);
    banner(a, c + 0.2, c + 0.05, 30);
  } else {
    // a domed palace with wings
    box(ctx, c - 0.7, c - 0.3, c + 0.7, c + 0.45, 0, 16, { wall: st.wall });
    windowsV(ctx, c - 0.62, c + 0.62, c + 0.45, 5, 12, 6, st.trim);
    box(ctx, c - 0.7, c - 0.3, c + 0.7, c + 0.45, 16, 18, { wall: st.trim });
    hip(ctx, c - 0.7, c - 0.3, c + 0.7, c + 0.45, 18, 7, st.roof, 0.03);
    tower(ctx, c, c + 0.07, 0.32, 18, 30, st.accentWall);
    dome(ctx, c, c + 0.07, 0.32, 30, teamRoof);
    flag(ctx, c, c + 0.07, 52, 12, a.team);
  }
}

const farm: Painter = (a, n) => {
  const { ctx, st } = a;
  const crop = a.age >= 2 ? '#d7b552' : '#c9ad55';
  cropRows(a, 0.05, 0.05, n - 0.05, n * 0.48, crop);
  cropRows(a, 0.05, n * 0.52, n - 0.05, n - 0.05, a.age >= 1 ? '#9bab4c' : crop);
  fenceU(a, 0.05, n - 0.05, n - 0.02);
  fenceV(a, n - 0.02, 0.05, n - 0.05);
  if (a.age >= 2) {
    // windmill
    tower(ctx, 0.35, 0.35, 0.2, 0, 24, st.wall);
    cone(ctx, 0.35, 0.35, 0.2, 24, 9, st.roof);
    const [x, y] = P(0.35, 0.55, 22);
    for (let k = 0; k < 4; k++) {
      const ang = Math.PI / 4 + (k * Math.PI) / 2;
      line(ctx, [x, y], [x + Math.cos(ang) * 15, y + Math.sin(ang) * 15], '#5b4530', 1.2);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(240,232,214,0.9)';
      ctx.fillRect(4, -1.5, 11, 3);
      ctx.restore();
    }
    flag(ctx, 0.35, 0.35, 33, 7, a.team);
  } else {
    house(a, 0.12, 0.12, 0.5, 0.45, 9, true, 2);
    flag(ctx, 0.62, 0.12, 0, 16, a.team);
  }
};

const woodcutter: Painter = (a, n) => {
  const { ctx } = a;
  shadow(ctx, 0.2, 0.2, 1.1, 1.0, 0.35);
  pad(ctx, 0.02, 0.02, n - 0.02, n - 0.02, '#8b7550');
  house(a, 0.2, 0.2, 0.85, 0.7, 11, true, 1);
  logs(ctx, 1.2, 0.25, 6);
  logs(ctx, 0.35, 1.25, 5);
  // chopping stump and planks
  tower(ctx, 1.4, 1.35, 0.1, 0, 4, '#7a5a38');
  line(ctx, P(1.4, 1.35, 4), P(1.5, 1.3, 11), '#4b3a2b', 1.1);
  box(ctx, 1.1, 1.5, 1.7, 1.75, 0, 3, { wall: '#c8a472' });
  flag(ctx, 1.05, 0.2, 0, 18, a.team);
};

const mine: Painter = (a, n) => {
  const { ctx } = a;
  // a rocky mound with a timbered adit
  poly(ctx, [P(0, n * 0.9), P(0, 0.1), P(0.9, 0, 26), P(n * 0.95, 0), P(n * 0.75, n * 0.45, 6), P(n * 0.5, n * 0.75)], '#8a7d66', 'rgba(40,30,20,0.4)');
  poly(ctx, [P(0.9, 0, 26), P(n * 0.95, 0), P(n * 0.75, n * 0.45, 6), P(0.9, 0.55, 14)], '#6e634f');
  rocks(ctx, 0.3, 0.6, '#8e8472', 6, 21);
  const u = 0.75;
  const v = 1.05;
  poly(ctx, [P(u, v, 0), P(u + 0.5, v, 0), P(u + 0.5, v, 13), P(u, v, 13)], '#231a12');
  line(ctx, P(u, v, 0), P(u, v, 14), '#7a5a38', 2);
  line(ctx, P(u + 0.5, v, 0), P(u + 0.5, v, 14), '#7a5a38', 2);
  line(ctx, P(u - 0.06, v, 14), P(u + 0.56, v, 14), '#8d6840', 2.4);
  // rails and an ore cart
  line(ctx, P(u + 0.12, v, 0), P(u + 0.12, n, 0), '#5d5348', 0.8);
  line(ctx, P(u + 0.38, v, 0), P(u + 0.38, n, 0), '#5d5348', 0.8);
  box(ctx, u + 0.08, v + 0.35, u + 0.42, v + 0.62, 2, 7, { wall: '#6a5440' });
  rocks(ctx, u + 0.25, v + 0.48, '#b06a3a', 3, 3);
  rocks(ctx, 1.55, 1.45, a.age >= 2 ? '#8e98a3' : '#b07040', 6, 5);
  flag(ctx, 1.4, 0.95, 0, 18, a.team);
};

const library: Painter = (a, n) => {
  const { ctx, st } = a;
  shadow(ctx, 0.25, 0.3, n - 0.25, n - 0.3, 0.6);
  pad(ctx, 0.1, 0.1, n - 0.1, n - 0.1, st.ground);
  box(ctx, 0.2, 0.25, n - 0.2, n - 0.2, 0, 3, { wall: st.base });
  box(ctx, 0.3, 0.35, n - 0.3, n - 0.55, 3, 22, { wall: st.wall });
  windowsU(ctx, n - 0.3, 0.45, n - 0.65, 9, 17, 3, st.window);
  columnsV(ctx, 0.32, n - 0.32, n - 0.3, 18, 5, a.age === 0 ? '#b48f5f' : '#f1ece0');
  box(ctx, 0.28, 0.33, n - 0.28, n - 0.28, 21, 24, { wall: st.accentWall });
  gable(ctx, 0.28, 0.33, n - 0.28, n - 0.28, 24, 11, mix(st.roof, a.team, 0.35), false, 0.04);
  if (a.age >= 2) {
    tower(ctx, 0.55, 0.55, 0.2, 24, 34, st.accentWall);
    dome(ctx, 0.55, 0.55, 0.2, 34, st.altRoof);
  }
  flag(ctx, n - 0.28, 0.33, 24, 14, a.team);
};

const university: Painter = (a, n) => {
  const { ctx, st } = a;
  shadow(ctx, 0.2, 0.2, n - 0.2, n - 0.2, 0.75);
  pad(ctx, 0.05, 0.05, n - 0.05, n - 0.05, st.ground);
  // a cloister of two wings
  box(ctx, 0.15, 0.15, n - 0.15, 0.85, 0, 18, { wall: st.wall });
  windowsV(ctx, 0.25, n - 0.25, 0.85, 6, 13, 5, st.window);
  gable(ctx, 0.15, 0.15, n - 0.15, 0.85, 18, 12, st.roof, true);
  box(ctx, 0.15, 0.85, 0.85, n - 0.15, 0, 18, { wall: st.accentWall });
  windowsU(ctx, 0.85, 0.95, n - 0.25, 6, 13, 3, st.window);
  gable(ctx, 0.15, 0.85, 0.85, n - 0.15, 18, 12, st.roof, false);
  // the observatory tower
  tower(ctx, n - 0.55, n - 0.55, 0.3, 0, 38, st.base);
  windowsV(ctx, n - 0.75, n - 0.35, n - 0.3, 24, 30, 2, st.window);
  dome(ctx, n - 0.55, n - 0.55, 0.3, 38, a.age >= 3 ? st.altRoof : mix(st.roof, a.team, 0.5));
  flag(ctx, n - 0.55, n - 0.55, 60, 12, a.team);
};

const barracks: Painter = (a, n) => {
  const { ctx, st } = a;
  shadow(ctx, 0.15, 0.15, n - 0.15, 0.95, 0.6);
  pad(ctx, 0.03, 0.03, n - 0.03, n - 0.03, '#a28c66', shade('#a28c66', -0.25));
  box(ctx, 0.15, 0.15, n - 0.15, 0.95, 0, 16, { wall: a.age >= 2 ? st.base : st.wall });
  windowsV(ctx, 0.25, n - 0.25, 0.95, 6, 11, 5, st.window);
  poly(ctx, [P(0.85, 0.95, 0), P(1.15, 0.95, 0), P(1.15, 0.95, 11), P(0.85, 0.95, 11)], '#2a1d14');
  gable(ctx, 0.15, 0.15, n - 0.15, 0.95, 16, 12, mix(st.roof, a.team, 0.5), true);
  banner(a, 0.6, 0.95, 15);
  banner(a, 1.4, 0.95, 15);
  // training yard: dummies and a weapon rack
  for (const [u, v] of [
    [0.5, 1.45],
    [1.0, 1.6],
    [1.5, 1.4],
  ] as const) {
    line(ctx, P(u, v, 0), P(u, v, 12), '#6b4a2b', 1.4);
    line(ctx, P(u - 0.12, v, 9), P(u + 0.12, v, 9), '#6b4a2b', 1.2);
    ctx.fillStyle = '#c7b48a';
    const [x, y] = P(u, v, 13.5);
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  fenceU(a, 0.1, n - 0.1, n - 0.05);
  fenceV(a, n - 0.05, 1.05, n - 0.1);
  flag(ctx, n - 0.15, 0.15, 16, 16, a.team);
};

const stable: Painter = (a, n) => {
  const { ctx, st } = a;
  shadow(ctx, 0.15, 0.15, 1.25, 1.25, 0.6);
  pad(ctx, 0.03, 0.03, n - 0.03, n - 0.03, '#9a8a5e');
  box(ctx, 0.15, 0.15, 1.25, 1.25, 0, 15, { wall: '#9c6b46' });
  poly(ctx, [P(0.45, 1.25, 0), P(0.95, 1.25, 0), P(0.95, 1.25, 11), P(0.45, 1.25, 11)], '#3a281a');
  line(ctx, P(0.45, 1.25, 0), P(0.95, 1.25, 11), '#c8a472', 0.8);
  line(ctx, P(0.95, 1.25, 0), P(0.45, 1.25, 11), '#c8a472', 0.8);
  gable(ctx, 0.15, 0.15, 1.25, 1.25, 15, 15, mix(st.roof, a.team, 0.45), false);
  // paddock
  fenceU(a, 0.1, n - 0.1, n - 0.08);
  fenceV(a, n - 0.08, 0.15, n - 0.1);
  fenceU(a, 1.3, n - 0.1, 0.15);
  // hay bales
  for (const [u, v] of [
    [1.5, 0.45],
    [1.7, 0.7],
  ] as const) {
    tower(ctx, u, v, 0.1, 0, 5, '#d8bb63');
  }
  flag(ctx, 1.25, 0.15, 15, 14, a.team);
};

const siegeWorks: Painter = (a, n) => {
  const { ctx, st } = a;
  shadow(ctx, 0.15, 0.15, n - 0.2, 1.0, 0.6);
  pad(ctx, 0.03, 0.03, n - 0.03, n - 0.03, '#8e7a58');
  // open-sided workshop: roof on posts
  for (const [u, v] of [
    [0.2, 0.2],
    [n - 0.25, 0.2],
    [0.2, 1.05],
    [n - 0.25, 1.05],
  ] as const) {
    line(ctx, P(u, v, 0), P(u, v, 15), '#5b4330', 1.8);
  }
  box(ctx, 0.25, 0.25, n - 0.3, 0.55, 0, 13, { wall: st.accentWall });
  // a half-built engine inside
  line(ctx, P(0.6, 0.85, 3), P(1.4, 0.85, 3), '#7a5a38', 2.4);
  line(ctx, P(0.9, 0.85, 3), P(1.2, 0.85, 14), '#7a5a38', 1.6);
  line(ctx, P(1.3, 0.85, 3), P(1.2, 0.85, 14), '#7a5a38', 1.6);
  gable(ctx, 0.15, 0.15, n - 0.2, 1.1, 15, 9, mix(st.roof, a.team, 0.4), true, 0.04);
  // crane
  const [bx, by] = P(1.55, 1.55);
  line(ctx, [bx - 5, by], [bx, by - 26], '#5b4330', 1.6);
  line(ctx, [bx + 5, by], [bx, by - 26], '#5b4330', 1.6);
  line(ctx, [bx, by - 26], [bx - 16, by - 20], '#5b4330', 1.4);
  line(ctx, [bx - 15, by - 20], [bx - 15, by - 9], '#2b2b2b', 0.6);
  logs(ctx, 0.35, 1.35, 4);
  flag(ctx, n - 0.25, 0.2, 15, 14, a.team);
};

const fort: Painter = (a, n) => {
  const { ctx, st } = a;
  const stone = a.age >= 3 ? '#8c8478' : st.base;
  shadow(ctx, 0, 0, n, n, 0.8, 0.3);
  pad(ctx, 0, 0, n, n, shade(stone, -0.1));
  const t = 0.2;
  const hw = 14;
  box(ctx, 0, 0, n, t, 0, hw, { wall: stone });
  box(ctx, 0, 0, t, n, 0, hw, { wall: stone });
  // keep
  box(ctx, 0.55, 0.55, 1.45, 1.45, 0, 30, { wall: shade(stone, 0.08) });
  windowsV(ctx, 0.7, 1.3, 1.45, 16, 22, 3, '#2a2622');
  crenels(ctx, 0.55, 0.55, 1.45, 1.45, 30, shade(stone, 0.12), 0.15);
  flag(ctx, 1.0, 1.0, 34, 16, a.team);
  box(ctx, n - t, 0, n, n, 0, hw, { wall: stone });
  box(ctx, 0, n - t, n, n, 0, hw, { wall: stone });
  crenels(ctx, 0, n - t, n, n, hw, shade(stone, 0.1));
  crenels(ctx, n - t, 0, n, n, hw, shade(stone, 0.1));
  poly(ctx, [P(0.8, n, 0), P(1.2, n, 0), P(1.2, n, 10), P(0.8, n, 10)], '#2a1d14');
  for (const [u, v] of [
    [0.1, 0.1],
    [n - 0.1, 0.1],
    [0.1, n - 0.1],
    [n - 0.1, n - 0.1],
  ] as const) {
    tower(ctx, u, v, 0.22, 0, 24, shade(stone, 0.05));
    cone(ctx, u, v, 0.22, 24, 13, mix(st.roof, a.team, 0.6));
  }
};

/** Oil well: a pumpjack and a storage tank (painted stand-in). */
const oilWell: Painter = (a, n) => {
  const { ctx } = a;
  pad(ctx, 0.05, 0.05, n - 0.05, n - 0.05, '#4a4238', shade('#4a4238', -0.25));
  line(ctx, P(0.5, 0.9, 0), P(0.75, 0.9, 20), '#5c636a', 1.6);
  line(ctx, P(1.0, 0.9, 0), P(0.75, 0.9, 20), '#5c636a', 1.6);
  line(ctx, P(0.3, 0.9, 16), P(1.25, 0.9, 24), '#5c636a', 2.2);
  tower(ctx, 1.42, 1.38, 0.3, 0, 16, '#9aa0a5');
  banner(a, 1.8, 0.3, 0);
};

/** Airfield: runway, hangar and tower (painted stand-in). */
const airfield: Painter = (a, n) => {
  const { ctx, st } = a;
  pad(ctx, 0.05, 0.05, n - 0.05, n - 0.05, '#8c8c5c', shade('#8c8c5c', -0.25));
  pad(ctx, 0.1, 1.95, n - 0.1, 2.6, '#5e5c58');
  box(ctx, 0.2, 0.3, 1.55, 1.25, 0, 18, { wall: '#8d949a' });
  gable(ctx, 0.2, 0.3, 1.55, 1.25, 18, 10, '#7d848a', true);
  tower(ctx, 2.35, 0.7, 0.14, 0, 30, st.base);
  banner(a, 0.16, 1.55, 0);
};

/** Missile silo: a pad, the open silo and a blockhouse (painted stand-in). */
const missileSilo: Painter = (a, n) => {
  const { ctx } = a;
  pad(ctx, 0.08, 0.08, n - 0.08, n - 0.08, '#a9a59c', shade('#a9a59c', -0.25));
  pad(ctx, 0.85, 0.85, 1.35, 1.35, '#141414');
  box(ctx, 0.15, 1.55, 0.75, 1.9, 0, 12, { wall: '#bdb8ad' });
  banner(a, 1.8, 1.8, 0);
};

/** Dock: a quay, a shed and a hull on the slipway (painted stand-in). */
const dock: Painter = (a, n) => {
  const { ctx, st } = a;
  pad(ctx, 0.05, 0.05, n - 0.05, n - 0.05, '#9d9384', shade('#9d9384', -0.25));
  box(ctx, 0.15, 0.15, 0.95, 0.9, 0, 18, { wall: st.base });
  gable(ctx, 0.15, 0.15, 0.95, 0.9, 18, 9, st.roof, true);
  box(ctx, 1.1, 0.35, 1.8, 0.75, 0, 6, { wall: '#6b4a2e' });
  banner(a, 1.85, 1.85, 0);
};

/** SAM site: a pad, sandbags and a raised launcher with two missiles (painted stand-in). */
const samSite: Painter = (a, n) => {
  const { ctx } = a;
  pad(ctx, 0.05, 0.05, n - 0.05, n - 0.05, '#8f8a63', shade('#8f8a63', -0.25));
  pad(ctx, 0.35, 0.35, n - 0.35, n - 0.35, '#aaa79e');
  box(ctx, 0.85, 0.85, 1.15, 1.15, 0, 6, { wall: '#5d6347' });
  line(ctx, P(0.85, 0.87, 8), P(1.4, 0.87, 22), '#efede7', 2.4);
  line(ctx, P(0.85, 1.13, 8), P(1.4, 1.13, 22), '#efede7', 2.4);
  banner(a, 1.8, 1.8, 0);
};

const PAINTERS: Record<BuildingKind, Painter> = {
  city, farm, woodcutter, mine, library, university, barracks, stable, siegeWorks, fort, oilWell, airfield, missileSilo, dock,
  // without WebGL these two borrow the nearest painted look
  market: barracks,
  samSite,
  wonder: university,
  tradingCamp: woodcutter,
};

/** Buildings that lie flat enough that units walk over them (drawn beneath units on them). */
export const FLAT_BUILDINGS: ReadonlySet<BuildingKind> = new Set(['farm']);
