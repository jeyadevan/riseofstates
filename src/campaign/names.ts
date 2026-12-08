/**
 * Invented names for provinces and powers, built from syllables, so no real
 * place or country turns up. Each name is drawn again until it is not in
 * `taken`, then added to it.
 */
import { nextInt, pick, type Rng } from '../sim/rng';

const ONSETS = ['b', 'br', 'c', 'd', 'dr', 'f', 'g', 'gr', 'h', 'k', 'kh', 'l', 'm', 'n', 'p', 'r', 's', 'st', 't', 'th', 'v', 'z', 'sh', 'tr'];
const VOWELS = ['a', 'e', 'i', 'o', 'u', 'ai', 'ea', 'io', 'ou', 'ae'];
const CODAS = ['', '', '', 'n', 'r', 's', 'l', 'th', 'm', 'nd', 'rk'];
const PROVINCE_ENDS = ['a', 'ia', 'or', 'en', 'is', 'ane', 'wick', 'mar', 'dun', 'esh', 'ova', 'ar'];
const POWER_ENDS = ['ia', 'an', 'or', 'ira', 'osh', 'ene', 'avia', 'und'];

function stem(rng: Rng, syllables: number): string {
  let s = '';
  for (let i = 0; i < syllables; i++) s += pick(rng, ONSETS) + pick(rng, VOWELS) + (i < syllables - 1 ? '' : pick(rng, CODAS));
  return s;
}

function capitalised(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function unique(rng: Rng, taken: Set<string>, make: () => string): string {
  for (let i = 0; i < 100; i++) {
    const name = make();
    if (name.length >= 4 && name.length <= 11 && !taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  // practically unreachable: number the last draw
  let n = 2;
  const base = make();
  while (taken.has(`${base} ${n}`)) n++;
  taken.add(`${base} ${n}`);
  return `${base} ${n}`;
}

export function provinceName(rng: Rng, taken: Set<string>): string {
  return unique(rng, taken, () => capitalised(stem(rng, 1 + nextInt(rng, 2)) + pick(rng, PROVINCE_ENDS)));
}

export function powerName(rng: Rng, taken: Set<string>): string {
  return unique(rng, taken, () => capitalised(stem(rng, 1 + nextInt(rng, 2)) + pick(rng, POWER_ENDS)));
}
