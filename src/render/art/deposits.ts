/**
 * Rare sites' deposits, one sprite per good, framed like a 2×2 building (blit
 * at the site's top corner). The modelled deposit when the studio is loaded;
 * otherwise a painted patch in the good's colour.
 */
import type { RareGood } from '../../sim/types';
import { makeSprite, type Sprite } from './paint';
import { depositSprite3d } from '../studio';
import { GOOD_COLOR } from '../goods';

export { GOOD_COLOR };


const cache = new Map<RareGood, Sprite>();

export function depositSprite(good: RareGood): Sprite {
  let s = cache.get(good);
  if (!s) {
    s = depositSprite3d(good) ?? paintDeposit(good);
    cache.set(good, s);
  }
  return s;
}

function paintDeposit(good: RareGood): Sprite {
  const n = 2;
  const SIDE = 18;
  const HEAD = 70;
  return makeSprite(n * 64 + SIDE * 2 + 40, HEAD + n * 32 + SIDE, n * 32 + SIDE, HEAD, (ctx) => {
    ctx.fillStyle = GOOD_COLOR[good];
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(n * 32 - 6, n * 16);
    ctx.lineTo(0, n * 32 - 6);
    ctx.lineTo(-n * 32 + 6, n * 16);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(-24 + i * 12, n * 16 + ((i % 2) * 8 - 4), 5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

