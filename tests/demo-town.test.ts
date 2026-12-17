/** The ?demo=town<age> showcase: every building and unit kind of the age around the home city. */
import { describe, expect, it } from 'vitest';
import { applyDemo } from '../src/game/scenarios';
import { Session } from '../src/sim/session';
import type { World } from '../src/sim/world';

function town(age: number): World {
  const s = new Session({ seed: 3, players: [{ name: 'You', nation: 'traders' }, { name: 'Rival', nation: 'legion' }] });
  applyDemo(s.world, `town${age}`);
  return s.world;
}
const kinds = (w: World, type: 'unit' | 'building') => new Set([...w.entities.values()].filter((e) => e.type === type && e.owner === 0).map((e) => e.kind));

describe('the town showcase', () => {
  it('shows anti-aircraft from the Industrial Age and a SAM site from the Modern Age', () => {
    expect(kinds(town(4), 'unit').has('antiAir')).toBe(false);
    expect(kinds(town(5), 'unit').has('antiAir')).toBe(true);
    expect(kinds(town(5), 'building').has('samSite')).toBe(false);
    expect(kinds(town(6), 'building').has('samSite')).toBe(true);
    expect(kinds(town(7), 'unit').has('antiAir')).toBe(true);
  });
});
