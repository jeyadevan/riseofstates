/** Seeded value noise for displacing studio geometry. */
import { hash01 } from '../art/paint';

/** Smooth 3D value noise in [0, 1]. */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);
  const h = (a: number, b: number, c: number) => hash01(a * 73 + seed, b * 151 + c * 37, c * 211 + seed * 3);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const x00 = l(h(xi, yi, zi), h(xi + 1, yi, zi), sx);
  const x10 = l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), sx);
  const x01 = l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), sx);
  const x11 = l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), sx);
  return l(l(x00, x10, sy), l(x01, x11, sy), sz);
}

export function fbm(x: number, y: number, z: number, seed: number, oct = 4): number {
  let a = 0.5;
  let f = 1;
  let s = 0;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise3(x * f, y * f, z * f, seed + i * 17);
    n += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / n;
}

