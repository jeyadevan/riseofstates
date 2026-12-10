/**
 * Unit figures: small painted soldiers, riders, engines and wagons in the
 * owner's colour. Four frames per kind — standing, two walking strides, and
 * an action pose (a swing, a draw, a throw) — all facing right; the renderer
 * mirrors them to face left.
 */
import type { UnitKind } from '../../sim/types';
import { palette } from '../colors';
import { line, makeSprite, shade, type Sprite } from './paint';

export type Pose = 0 | 1 | 2 | 3;

/** How high aircraft fly above their ground position, in iso pixels (a missile only once launched). */
export const AIR_ALT = { fighter: 58, bomber: 70, helicopter: 40, missile: 84 } as const;
export const POSE_STAND: Pose = 0;
export const POSE_ACT: Pose = 3;

const cache = new Map<string, Sprite>();
const SKIN = '#d6a47a';
const LEATHER = '#5e4330';
const WOOD = '#7a5636';
const IRON = '#9aa0a8';

export function unitSprite(kind: UnitKind, owner: number, pose: Pose, age = 0): Sprite {
  const key = `${kind}|${owner}|${pose}|${age}`;
  let s = cache.get(key);
  if (!s && (kind === 'warship' || kind === 'battleship' || kind === 'submarine' || kind === 'fishingBoat' || kind === 'transport' || kind === 'merchant')) {
    s = makeSprite(110, 80, 55, 54, (ctx) => paintShip(ctx, kind, owner, age));
    cache.set(key, s);
  }
  if (!s) {
    s = makeSprite(60, 56, 30, 44, (ctx) => paintUnit(ctx, kind, owner, pose, age));
    cache.set(key, s);
  }
  return s;
}

/** How tall each figure stands, in iso pixels: picking and HP bars use it. */
export const UNIT_HEIGHT: Record<UnitKind, number> = {
  citizen: 24, light: 26, heavy: 28, ranged: 26, cavalry: 34, siege: 28, supply: 26, general: 39, scout: 34, spy: 24,
  // aircraft: from the ground up to the top of the plane at its cruising height
  fighter: AIR_ALT.fighter + 16, bomber: AIR_ALT.bomber + 20, helicopter: AIR_ALT.helicopter + 20, missile: 30, antiAir: 28,
  warship: 40, battleship: 52, submarine: 18, fishingBoat: 30, transport: 40, merchant: 42, caravan: 30, factor: 28,
};
/** Half-width of each figure, in iso pixels. */
export const UNIT_HALF_W: Record<UnitKind, number> = {
  citizen: 6, light: 8, heavy: 9, ranged: 8, cavalry: 15, siege: 16, supply: 20, general: 15, scout: 15, spy: 6, fighter: 17, bomber: 24, helicopter: 18, missile: 8, antiAir: 16,
  warship: 30, battleship: 42, submarine: 26, fishingBoat: 20, transport: 32, merchant: 34, caravan: 20, factor: 14,
};

interface Kit {
  ctx: CanvasRenderingContext2D;
  team: string;
  dark: string;
  light: string;
  pose: Pose;
  age: number;
}

function paintUnit(ctx: CanvasRenderingContext2D, kind: UnitKind, owner: number, pose: Pose, age: number): void {
  const pal = palette(owner);
  const k: Kit = { ctx, team: pal.fill, dark: pal.dark, light: pal.light, pose, age };
  const air = kind === 'fighter' || kind === 'bomber' || kind === 'helicopter' || kind === 'missile';
  const wide = kind === 'cavalry' || kind === 'general' || kind === 'scout' || kind === 'siege' || kind === 'supply' || kind === 'antiAir';
  if (!air) groundShadow(ctx, wide ? 13 : 5.5, wide ? 4 : 2.3);
  if (kind === 'cavalry' && age >= 5) return tank(k);
  switch (kind) {
    case 'fighter':
    case 'bomber':
      return plane(k, kind === 'bomber');
    case 'helicopter':
      return chopper(k);
    case 'missile':
      return rocket(k);
    case 'citizen':
      return citizen(k);
    case 'light':
      return spearman(k);
    case 'heavy':
      return heavy(k);
    case 'ranged':
      return archer(k);
    case 'cavalry':
      return rider(k, false);
    case 'general':
      return rider(k, true);
    case 'scout':
      return rider(k, false);
    case 'spy':
      body(k, '#34312e');
      return;
    case 'siege':
      return engine(k);
    case 'antiAir':
      return flak(k);
    case 'supply':
      return wagon(k);
  }
}

/** Anti-aircraft (painted stand-in): a twin gun raised high in a ring of sandbags. */
function flak(k: Kit): void {
  const { ctx, pose } = k;
  ctx.fillStyle = '#a3926a';
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.ellipse(-10 + i * 3.4, -1.5 + Math.abs(i - 3) * -0.6, 2.4, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#4f5636';
  ctx.fillRect(-4, -7, 8, 4);
  ctx.fillStyle = k.team;
  ctx.fillRect(-4, -8, 8, 1.4);
  ctx.strokeStyle = '#2f3236';
  ctx.lineWidth = 1.4;
  const lift = pose === 3 ? 1 : 0;
  for (const dx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dx, -7);
    ctx.lineTo(8 + dx, -19 - lift);
    ctx.stroke();
  }
}

function groundShadow(ctx: CanvasRenderingContext2D, rx: number, ry: number): void {
  ctx.fillStyle = 'rgba(20,14,6,0.32)';
  ctx.beginPath();
  ctx.ellipse(1.5, 0.3, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Legs, torso and head of a standing figure; returns the shoulder height. */
function body(k: Kit, tunic: string, opts: { armor?: string; scale?: number } = {}): number {
  const { ctx, pose } = k;
  const s = opts.scale ?? 1;
  const stride = pose === 1 ? 2.4 : pose === 2 ? -2.4 : 0;
  // legs
  line(ctx, [0, -7 * s], [-1 - stride * 0.6, -0.2], '#3b2c22', 1.9 * s);
  line(ctx, [0, -7 * s], [1 + stride * 0.6, -0.2], '#4a382b', 1.9 * s);
  // torso
  ctx.fillStyle = opts.armor ?? tunic;
  ctx.strokeStyle = shade(opts.armor ?? tunic, -0.5);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-3.2 * s, -7.5 * s);
  ctx.lineTo(3.2 * s, -7.5 * s);
  ctx.lineTo(2.6 * s, -14.5 * s);
  ctx.lineTo(-2.6 * s, -14.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (opts.armor) {
    // team tabard over armour
    ctx.fillStyle = tunic;
    ctx.fillRect(-1.3 * s, -14 * s, 2.6 * s, 7 * s);
  }
  // belt
  ctx.fillStyle = LEATHER;
  ctx.fillRect(-3 * s, -8.6 * s, 6 * s, 1.1 * s);
  // head
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(0.4, -16.8 * s, 2.5 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,35,20,0.6)';
  ctx.stroke();
  return -13.5 * s;
}

function helmet(k: Kit, color: string, crest?: string): void {
  const { ctx } = k;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0.4, -17.4, 2.7, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(-2.3, -17.6, 5.4, 1.2);
  if (crest) {
    ctx.fillStyle = crest;
    ctx.beginPath();
    ctx.ellipse(-0.4, -20.4, 3, 1.3, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function citizen(k: Kit): void {
  const { ctx, pose } = k;
  const sh = body(k, shade(k.team, 0.25));
  // straw hat
  ctx.fillStyle = '#d9c07a';
  ctx.beginPath();
  ctx.ellipse(0.4, -18.6, 4.2, 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0.4, -18.8, 2, Math.PI, 0);
  ctx.fill();
  // tool: a hoe/axe carried on the shoulder, or swung when working
  if (pose === 3) {
    line(ctx, [1, sh], [8, sh + 7], WOOD, 1.2);
    line(ctx, [7, sh + 5.5], [9.5, sh + 8.5], IRON, 2);
  } else {
    line(ctx, [-1, sh + 1], [-6, sh - 7], WOOD, 1.2);
    line(ctx, [-6.4, sh - 7.5], [-4.2, sh - 9], IRON, 2);
  }
  line(ctx, [2.6, sh], [3.6, sh + 5], SKIN, 1.4);
}

function spearman(k: Kit): void {
  const { ctx, pose } = k;
  const sh = body(k, k.team);
  helmet(k, k.age >= 2 ? IRON : '#a8875a');
  const thrust = pose === 3 ? 5 : 0;
  line(ctx, [3 + thrust, -3], [5.5 + thrust, -28], WOOD, 1.1);
  ctx.fillStyle = IRON;
  ctx.beginPath();
  ctx.moveTo(5.5 + thrust, -31.5);
  ctx.lineTo(6.6 + thrust, -27.5);
  ctx.lineTo(4.6 + thrust, -27.8);
  ctx.closePath();
  ctx.fill();
  // round shield
  ctx.fillStyle = k.team;
  ctx.strokeStyle = shade(k.team, -0.55);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(2.2, sh + 3.5, 3.1, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = k.light;
  ctx.beginPath();
  ctx.arc(2.2, sh + 3.5, 1, 0, Math.PI * 2);
  ctx.fill();
}

function heavy(k: Kit): void {
  const { ctx, pose } = k;
  const sh = body(k, k.team, { armor: k.age >= 2 ? '#a3a8ae' : '#8e8576' });
  helmet(k, IRON, k.light);
  // sword
  if (pose === 3) line(ctx, [1, sh + 1], [10, sh - 7], '#d4d8dc', 1.3);
  else line(ctx, [-2.6, sh + 2], [-3.4, sh + 10], '#d4d8dc', 1.3);
  // tall shield
  ctx.fillStyle = k.team;
  ctx.strokeStyle = shade(k.team, -0.55);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(1.4, sh - 1.5);
  ctx.lineTo(6.2, sh - 0.5);
  ctx.lineTo(6.2, sh + 9);
  ctx.lineTo(1.4, sh + 10.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  line(ctx, [3.8, sh], [3.8, sh + 9.5], k.light, 0.9);
}

function archer(k: Kit): void {
  const { ctx, pose } = k;
  const sh = body(k, k.team, { armor: shade(k.team, -0.15) });
  // hood
  ctx.fillStyle = shade(k.team, -0.3);
  ctx.beginPath();
  ctx.arc(0.2, -17.6, 2.8, Math.PI * 0.9, Math.PI * 2.05);
  ctx.fill();
  // quiver
  line(ctx, [-2.5, sh - 1], [-4.5, sh + 5], LEATHER, 2.2);
  // bow
  const draw = pose === 3 ? 2.5 : 0;
  ctx.strokeStyle = '#6b4a2b';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(4, sh - 6);
  ctx.quadraticCurveTo(8.5, sh + 1, 4, sh + 8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,230,210,0.9)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(4, sh - 6);
  ctx.lineTo(4 - draw, sh + 1);
  ctx.lineTo(4, sh + 8);
  ctx.stroke();
  line(ctx, [2.6, sh + 1], [4 - draw, sh + 1], SKIN, 1.3);
}

function horse(k: Kit, coat: string, cloth: string): void {
  const { ctx, pose } = k;
  const g = pose === 1 ? 3 : pose === 2 ? -3 : 0;
  // legs
  for (const [x, d] of [
    [-6, g],
    [-4, -g],
    [5, -g],
    [7, g],
  ] as const) {
    line(ctx, [x, -8], [x + d * 0.6, -0.3], shade(coat, -0.35), 1.6);
  }
  // body
  ctx.fillStyle = coat;
  ctx.strokeStyle = shade(coat, -0.5);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.ellipse(0.5, -10.5, 9, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // neck and head
  ctx.beginPath();
  ctx.moveTo(6, -13);
  ctx.lineTo(10.5, -19.5);
  ctx.lineTo(14, -18);
  ctx.lineTo(13.5, -16.4);
  ctx.lineTo(10.6, -16.4);
  ctx.lineTo(8.5, -10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // tail
  line(ctx, [-8.4, -12], [-11, -6.5], shade(coat, -0.45), 1.6);
  // saddle cloth
  ctx.fillStyle = cloth;
  ctx.fillRect(-3.6, -14.2, 6.4, 5.4);
  ctx.fillStyle = shade(cloth, 0.35);
  ctx.fillRect(-3.6, -9.6, 6.4, 0.9);
}

function rider(k: Kit, general: boolean): void {
  const { ctx, pose } = k;
  horse(k, general ? '#d3ccbf' : '#7a5236', k.team);
  // rider
  if (general) {
    ctx.fillStyle = k.team;
    ctx.beginPath();
    ctx.moveTo(-1, -21);
    ctx.quadraticCurveTo(-8, -17, -10, -10);
    ctx.lineTo(-3, -12);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = general ? '#c9a456' : k.team;
  ctx.strokeStyle = 'rgba(30,20,10,0.6)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-2.6, -13.5);
  ctx.lineTo(2.4, -13.5);
  ctx.lineTo(1.8, -21);
  ctx.lineTo(-2, -21);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(0, -23.2, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = general ? '#c9a456' : IRON;
  ctx.beginPath();
  ctx.arc(0, -23.8, 2.6, Math.PI, 0);
  ctx.fill();
  if (general) {
    // plume and standard
    ctx.fillStyle = k.light;
    ctx.beginPath();
    ctx.ellipse(-1, -27, 2.6, 1.2, -0.5, 0, Math.PI * 2);
    ctx.fill();
    line(ctx, [-4, -12], [-5, -38], '#4b3626', 1.1);
    ctx.fillStyle = k.team;
    ctx.beginPath();
    ctx.moveTo(-5, -38);
    ctx.lineTo(-15, -36);
    ctx.lineTo(-13, -33);
    ctx.lineTo(-15, -30);
    ctx.lineTo(-5, -31);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e9d9a6';
    ctx.beginPath();
    ctx.arc(-9, -34, 1.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const lower = pose === 3 ? 7 : 0;
    line(ctx, [-5, -15], [17, -27 + lower], WOOD, 1.1);
    line(ctx, [16, -26.5 + lower], [19, -28.3 + lower], IRON, 1.6);
    // small pennant
    ctx.fillStyle = k.team;
    ctx.beginPath();
    ctx.moveTo(13, -24.8 + lower * 0.8);
    ctx.lineTo(9, -22.2 + lower * 0.8);
    ctx.lineTo(12.4, -21.8 + lower * 0.8);
    ctx.closePath();
    ctx.fill();
  }
}

function wheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.strokeStyle = '#3e2c1e';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  line(ctx, [x - r, y], [x + r, y], '#5a4130', 0.6);
  line(ctx, [x, y - r], [x, y + r], '#5a4130', 0.6);
}

function engine(k: Kit): void {
  const { ctx, pose, age } = k;
  // carriage
  ctx.fillStyle = WOOD;
  ctx.fillRect(-11, -8, 22, 3.6);
  ctx.fillStyle = shade(WOOD, -0.3);
  ctx.fillRect(-11, -4.6, 22, 1.2);
  if (age >= 3) {
    // a bronze cannon
    ctx.fillStyle = '#8a6b3a';
    ctx.beginPath();
    ctx.moveTo(-6, -12);
    ctx.lineTo(13, -15);
    ctx.lineTo(13, -10.5);
    ctx.lineTo(-6, -8.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5d4826';
    ctx.beginPath();
    ctx.ellipse(13, -12.8, 1.2, 2.3, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // a throwing engine: A-frame and arm
    line(ctx, [-2, -8], [1.5, -20], WOOD, 1.8);
    line(ctx, [5, -8], [1.5, -20], WOOD, 1.8);
    const arm: [number, number] = pose === 3 ? [12, -26] : [-11, -18];
    line(ctx, [4, -9], arm, '#8f6a42', 1.8);
    ctx.fillStyle = '#4b3626';
    ctx.beginPath();
    ctx.arc(arm[0], arm[1], 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  wheel(ctx, -7, -3, 3.2);
  wheel(ctx, 7, -3, 3.2);
  // crew pennant
  line(ctx, [-10, -8], [-10, -22], '#4b3626', 0.9);
  ctx.fillStyle = k.team;
  ctx.beginPath();
  ctx.moveTo(-10, -22);
  ctx.lineTo(-4, -20.5);
  ctx.lineTo(-10, -18.5);
  ctx.closePath();
  ctx.fill();
}

function wagon(k: Kit): void {
  const { ctx, pose } = k;
  // ox
  const g = pose === 1 ? 2 : pose === 2 ? -2 : 0;
  for (const [x, d] of [
    [8.5, g],
    [10, -g],
    [14.5, -g],
    [16, g],
  ] as const)
    line(ctx, [x, -6], [x + d * 0.5, -0.3], '#4a3424', 1.6);
  ctx.fillStyle = '#7d5a3c';
  ctx.beginPath();
  ctx.ellipse(12.5, -8.5, 5.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(18.2, -9.5, 2, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();
  line(ctx, [17.2, -11], [16.4, -13], '#e8dcc0', 0.8);
  line(ctx, [7, -8], [3, -7], WOOD, 1);
  // bed and canvas cover
  ctx.fillStyle = WOOD;
  ctx.fillRect(-13, -9, 17, 4.5);
  ctx.fillStyle = '#e6dcc4';
  ctx.strokeStyle = '#9d8f70';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-12.5, -9);
  ctx.quadraticCurveTo(-12.5, -19.5, -4.5, -19.5);
  ctx.quadraticCurveTo(3.5, -19.5, 3.5, -9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = k.team;
  ctx.fillRect(-11.6, -13.6, 14.2, 2.2);
  wheel(ctx, -9, -3.5, 3.4);
  wheel(ctx, 1, -3.5, 3.4);
}

/** A tank, side on: tracks, hull, turret and gun in olive with team-coloured skirts. */
function tank(k: Kit): void {
  const { ctx } = k;
  const hull = k.age >= 7 ? '#5c6670' : '#5d6340';
  ctx.fillStyle = '#2c2a26';
  ctx.beginPath();
  ctx.roundRect(-14, -6.5, 28, 6, 3);
  ctx.fill();
  ctx.fillStyle = hull;
  ctx.fillRect(-13, -11, 26, 5);
  ctx.fillStyle = k.team;
  ctx.fillRect(-13, -7.5, 26, 1.6);
  ctx.fillStyle = shade(hull, 0.12);
  ctx.beginPath();
  ctx.ellipse(-1, -13, 7, 3.4, 0, 0, Math.PI * 2);
  ctx.fill();
  line(ctx, [4, -13.5], [k.age >= 6 ? 19 : 14, -14], '#3a3c34', 1.6);
}

/** A plane from above-and-side, at its own altitude (the renderer lifts it). */
function plane(k: Kit, big: boolean): void {
  const { ctx } = k;
  const s = big ? 1.4 : 1;
  const body = k.age >= 7 ? '#3f4650' : '#8c9298';
  ctx.fillStyle = shade(body, -0.15);
  ctx.beginPath();
  ctx.moveTo(-3 * s, -10);
  ctx.lineTo(4 * s, -2);
  ctx.lineTo(7 * s, -2);
  ctx.lineTo(2 * s, -10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, -11, 13 * s, 2.4 * s, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = k.team;
  ctx.fillRect(-11 * s, -13.5 * s, 3 * s, 2 * s);
}

/** A gunship: a rounded cabin, a tail boom and a blurred rotor disc. */
function chopper(k: Kit): void {
  const { ctx } = k;
  const body = k.age >= 7 ? '#3d4440' : '#5d6b4c';
  line(ctx, [-2, -11], [-14, -13], shade(body, -0.2), 2.2);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(3, -11, 7, 4, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2b3a47';
  ctx.beginPath();
  ctx.ellipse(7, -12, 3, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = k.team;
  ctx.fillRect(-14, -16, 2.4, 3.5);
  ctx.fillStyle = 'rgba(40,44,48,0.28)';
  ctx.beginPath();
  ctx.ellipse(2, -16, 15, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** A missile standing on its stand. */
function rocket(k: Kit): void {
  const { ctx } = k;
  ctx.fillStyle = '#e8e6e0';
  ctx.fillRect(-2, -26, 4, 22);
  ctx.fillStyle = k.team;
  ctx.fillRect(-2, -12, 4, 2.5);
  ctx.fillStyle = '#c94a3a';
  ctx.beginPath();
  ctx.moveTo(-2, -26);
  ctx.lineTo(0, -31);
  ctx.lineTo(2, -26);
  ctx.closePath();
  ctx.fill();
  line(ctx, [-5, -2], [5, -2], '#4a4a48', 2);
}

/** A painted ship seen three-quarter from the side: hull, then masts and sails or a grey superstructure. */
function paintShip(ctx: CanvasRenderingContext2D, kind: UnitKind, owner: number, age: number): void {
  const pal = palette(owner);
  const len = kind === 'battleship' ? 40 : kind === 'submarine' ? 30 : kind === 'fishingBoat' ? 22 : 32;
  const steel = age >= 5 || kind === 'submarine';
  const hullC = kind === 'submarine' ? '#33383c' : steel ? '#7e868c' : '#6b4a2e';
  const fb = kind === 'submarine' ? 3 : kind === 'battleship' ? 8 : 5;
  // the hull: a long wedge rising towards the bow at the right
  ctx.fillStyle = hullC;
  ctx.beginPath();
  ctx.moveTo(-len, -fb + len * 0.2);
  ctx.lineTo(len, -fb - len * 0.25);
  ctx.lineTo(len * 0.7, -len * 0.2);
  ctx.lineTo(-len * 0.9, len * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(hullC, -0.3);
  ctx.beginPath();
  ctx.moveTo(-len * 0.9, len * 0.24);
  ctx.lineTo(len * 0.7, -len * 0.2);
  ctx.lineTo(len * 0.7, -len * 0.2 + 2);
  ctx.lineTo(-len * 0.9, len * 0.24 + 2);
  ctx.closePath();
  ctx.fill();
  line(ctx, [-len, -fb + len * 0.2], [len, -fb - len * 0.25], pal.fill, 1.6);
  if (kind === 'submarine') {
    ctx.fillStyle = hullC;
    ctx.fillRect(-2, -fb - 10, 6, 9);
    ctx.fillStyle = pal.fill;
    ctx.fillRect(-2, -fb - 10, 6, 2);
    return;
  }
  if (steel) {
    ctx.fillStyle = '#8d949a';
    ctx.fillRect(-6, -fb - 14, 14, 10);
    ctx.fillStyle = '#5b6166';
    ctx.fillRect(-2, -fb - 22, 4, 9);
    return;
  }
  // masts and sails
  const masts = kind === 'battleship' || age >= 3 ? [-14, 0, 14] : [0];
  for (const x of masts) {
    const y = -fb - x * 0.22;
    line(ctx, [x, y], [x, y - 30], '#4f3a28', 1.2);
    ctx.fillStyle = age <= 2 || x === 0 ? pal.fill : '#e9e2cf';
    ctx.fillRect(x - 7, y - 27, 14, 10);
    ctx.fillStyle = '#e9e2cf';
    ctx.fillRect(x - 6, y - 16, 12, 9);
  }
}
