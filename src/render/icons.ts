/**
 * HUD icons, painted from the same sprites as the map so a button or a
 * portrait shows exactly what appears in the world. Returned as data URLs and
 * cached; they only change with owner and age.
 */
import type { BuildingKind, UnitKind } from '../sim/types';
import { BUILDING_DEFS } from '../sim/config';
import { buildingSprite } from './art/buildings';
import { SPRITE_SCALE } from './art/paint';
import { unitSprite } from './art/units';
import { FIGURE_SCALE, headingsOf, unitSprite3d } from './studio';

const SIZE = 64;
/** Icons show a unit in three-quarter view, turned a little toward the viewer (13.5° below screen-right). */
const ICON_HEADING = 13.5 / 360;
const cache = new Map<string, string>();

function render(key: string, paint: (ctx: CanvasRenderingContext2D) => void): string {
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  // a dusk-to-meadow backdrop
  const g = ctx.createLinearGradient(0, 0, 0, SIZE);
  g.addColorStop(0, '#3a4a5c');
  g.addColorStop(0.55, '#5d6e4a');
  g.addColorStop(1, '#4a5a34');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  paint(ctx);
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

export function unitIcon(kind: UnitKind, owner: number, age: number): string {
  return render(`u|${kind}|${owner}|${age}`, (ctx) => {
    const model = unitSprite3d(kind, owner, 0, age, headingsOf(kind) * ICON_HEADING, true);
    const s = model ?? unitSprite(kind, owner, 0, age);
    if (kind === 'warship' || kind === 'battleship' || kind === 'submarine' || kind === 'fishingBoat' || kind === 'transport' || kind === 'merchant') {
      // ships are long: fit the hull across the icon
      const k = (kind === 'battleship' ? 0.62 : kind === 'fishingBoat' ? 1.05 : 0.78) / (model ? FIGURE_SCALE : 1);
      ctx.drawImage(s.canvas, SIZE / 2 - 4 * k - s.ax * k, SIZE / 2 + 12 * k - s.ay * k, s.w * k, s.h * k);
      return;
    }
    const wide = kind === 'cavalry' || kind === 'general' || kind === 'scout' || kind === 'siege' || kind === 'supply';
    // modelled figures are drawn a quarter larger than the painted ones
    const k = (wide ? 1.55 : 2.05) / (model ? FIGURE_SCALE : 1);
    // centre the figure (its body spans roughly x −14…18, y −40…2 around the anchor)
    const cx = SIZE / 2 - 2 * k;
    const cy = SIZE / 2 + 18 * k;
    ctx.drawImage(s.canvas, cx - s.ax * k, cy - s.ay * k, s.w * k, s.h * k);
  });
}

/** A building's picture; `variant` is a look within the kind (a farm's grain, paddy, poultry or cattle). */
export function buildingIcon(kind: BuildingKind, owner: number, age: number, variant?: string): string {
  return render(`b|${kind}|${owner}|${age}|${variant ?? ''}`, (ctx) => {
    const n = BUILDING_DEFS[kind].size;
    const s = buildingSprite({ kind, owner, age, size: n, tier: kind === 'city' ? 1 : 0, reduced: false, variant });
    const k = (SIZE - 4) / (n * 64 + 20);
    // content spans x −n·32…n·32 and y −(30 + 12n)…n·32 around the anchor
    const top = 30 + 12 * n;
    const cx = SIZE / 2;
    const cy = (SIZE - (top + n * 32) * k) / 2 + top * k;
    ctx.drawImage(s.canvas, 0, 0, s.w * SPRITE_SCALE, s.h * SPRITE_SCALE, cx - s.ax * k, cy - s.ay * k, s.w * k, s.h * k);
  });
}

export type CommandGlyph = 'attackMove' | 'stop' | 'garrison' | 'release' | 'library' | 'home' | 'idle' | 'explore' | 'forcedMarch' | 'sabotage' | 'bribe';

export function commandIcon(glyph: CommandGlyph): string {
  return render(`c|${glyph}`, (ctx) => {
    ctx.fillStyle = 'rgba(16,20,28,0.55)';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const steel = '#dfe3e8';
    const brass = '#d9b465';
    const C = SIZE / 2;
    switch (glyph) {
      case 'attackMove': {
        for (const d of [-1, 1]) {
          ctx.strokeStyle = steel;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(C - 17 * d, 14);
          ctx.lineTo(C + 13 * d, 46);
          ctx.stroke();
          ctx.strokeStyle = brass;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(C + 8 * d, 46);
          ctx.lineTo(C + 19 * d, 37);
          ctx.stroke();
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(C + 14 * d, 47);
          ctx.lineTo(C + 18 * d, 51);
          ctx.stroke();
        }
        break;
      }
      case 'stop': {
        ctx.fillStyle = '#b8483a';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = Math.PI / 8 + (i * Math.PI) / 4;
          ctx.lineTo(C + Math.cos(a) * 21, C + Math.sin(a) * 21);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#f3e6d0';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#f3e6d0';
        ctx.fillRect(C - 11, C - 3, 22, 6);
        break;
      }
      case 'garrison':
      case 'release': {
        ctx.fillStyle = '#9c9282';
        ctx.fillRect(C - 20, 18, 40, 32);
        ctx.fillStyle = '#7d7466';
        for (let i = 0; i < 4; i++) ctx.fillRect(C - 20 + i * 11, 12, 7, 7);
        ctx.fillStyle = '#2a1f17';
        ctx.beginPath();
        ctx.moveTo(C - 9, 50);
        ctx.lineTo(C - 9, 32);
        ctx.arc(C, 32, 9, Math.PI, 0);
        ctx.lineTo(C + 9, 50);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = brass;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        const inward = glyph === 'garrison';
        const y = 42;
        ctx.moveTo(inward ? C - 24 : C + 2, y);
        ctx.lineTo(inward ? C + 2 : C - 24, y);
        ctx.moveTo(inward ? C - 4 : C - 18, y - 6);
        ctx.lineTo(inward ? C + 2 : C - 24, y);
        ctx.lineTo(inward ? C - 4 : C - 18, y + 6);
        ctx.stroke();
        break;
      }
      case 'library': {
        ctx.fillStyle = '#efe6cf';
        ctx.beginPath();
        ctx.moveTo(C, 22);
        ctx.quadraticCurveTo(C - 12, 15, C - 24, 19);
        ctx.lineTo(C - 24, 46);
        ctx.quadraticCurveTo(C - 12, 42, C, 49);
        ctx.quadraticCurveTo(C + 12, 42, C + 24, 46);
        ctx.lineTo(C + 24, 19);
        ctx.quadraticCurveTo(C + 12, 15, C, 22);
        ctx.fill();
        ctx.strokeStyle = '#8a7a5a';
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(C - 19, 26 + i * 5);
          ctx.lineTo(C - 5, 27 + i * 5);
          ctx.moveTo(C + 5, 27 + i * 5);
          ctx.lineTo(C + 19, 26 + i * 5);
          ctx.stroke();
        }
        ctx.strokeStyle = '#6b5a3c';
        ctx.beginPath();
        ctx.moveTo(C, 22);
        ctx.lineTo(C, 49);
        ctx.stroke();
        break;
      }
      case 'explore': {
        // a spyglass over a dotted trail
        ctx.fillStyle = '#efe6cf';
        for (let i = 0; i < 5; i++) {
          ctx.beginPath();
          ctx.arc(12 + i * 7, 52 - (i % 2) * 4, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.save();
        ctx.translate(C + 2, C - 4);
        ctx.rotate(-0.55);
        ctx.fillStyle = brass;
        ctx.fillRect(-22, -5, 16, 10);
        ctx.fillStyle = '#b8923f';
        ctx.fillRect(-7, -6.5, 14, 13);
        ctx.fillStyle = brass;
        ctx.fillRect(6, -8, 13, 16);
        ctx.fillStyle = '#9ed0e6';
        ctx.fillRect(18, -6.5, 3, 13);
        ctx.restore();
        break;
      }
      case 'forcedMarch': {
        // three chevrons pressing forward
        ctx.strokeStyle = brass;
        ctx.lineWidth = 5;
        for (let i = 0; i < 3; i++) {
          const x = 16 + i * 12;
          ctx.globalAlpha = 0.5 + i * 0.25;
          ctx.beginPath();
          ctx.moveTo(x, 18);
          ctx.lineTo(x + 12, C);
          ctx.lineTo(x, 46);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        break;
      }
      case 'sabotage': {
        // a round bomb with a lit fuse
        ctx.fillStyle = '#25272b';
        ctx.beginPath();
        ctx.arc(C - 3, C + 5, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4a4e55';
        ctx.beginPath();
        ctx.arc(C - 8, C, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c9b07a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(C + 7, C - 6);
        ctx.quadraticCurveTo(C + 12, C - 16, C + 18, C - 16);
        ctx.stroke();
        ctx.fillStyle = '#ffcf5a';
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5;
          const r = i % 2 ? 3 : 7;
          ctx.lineTo(C + 19 + Math.cos(a) * r, C - 17 + Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'bribe': {
        // a purse of coin
        ctx.fillStyle = '#8a6440';
        ctx.beginPath();
        ctx.moveTo(C - 8, 22);
        ctx.quadraticCurveTo(C - 24, 36, C - 16, 50);
        ctx.lineTo(C + 16, 50);
        ctx.quadraticCurveTo(C + 24, 36, C + 8, 22);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#c9b07a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(C - 9, 23);
        ctx.lineTo(C + 9, 23);
        ctx.stroke();
        ctx.fillStyle = '#e7c35a';
        ctx.strokeStyle = '#9c7a2a';
        ctx.lineWidth = 1.2;
        for (const [x, y] of [
          [C + 14, 48],
          [C + 20, 44],
          [C + 9, 43],
        ] as const) {
          ctx.beginPath();
          ctx.ellipse(x, y, 6, 3.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        break;
      }
      case 'home':
      case 'idle':
        break;
    }
  });
}
