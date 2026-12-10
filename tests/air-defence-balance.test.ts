import { describe, expect, it } from 'vitest';
import type { Command } from '../src/sim/commands';
import { LARGE_CITY_HP } from '../src/sim/config';
import { tick } from '../src/sim/tick';
import type { UnitKind } from '../src/sim/types';
import { placeBuilding, spawnUnit, type Building, type Unit, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

const SECOND = 20;
const CAP = 180;

function world(tier: number): World {
  const w = emptyWorld(flatMap());
  for (const p of w.players) {
    p.age = tier as typeof p.age;
    p.research.military = tier;
  }
  return w;
}

function squad(w: World, owner: number, kind: UnitKind, n: number, x: number, y: number, tier: number): Unit[] {
  return Array.from({ length: n }, (_, i) => spawnUnit(w, owner, kind, x + (i % 4) * 1.2, y + Math.floor(i / 4) * 1.2, tier));
}

const alive = (w: World, us: readonly Unit[]) => us.filter((u) => w.entities.has(u.id) && u.hp > 0).length;
const standing = (w: World, b: Building) => w.entities.has(b.id) && b.hp > 0;

/** Tick until `done` or the cap; the first tick carries the attackers' order. */
function fight(w: World, order: { player: number; cmd: Command }, done: () => boolean): void {
  tick(w, [order]);
  for (let i = 0; i < CAP * SECOND && !done(); i++) tick(w, []);
}

for (const tier of [6, 7]) {
  describe(`air defence balance at tier ${tier}`, () => {
    it('4 anti-aircraft beat 4 bombers that attack them, with at least 2 left', () => {
      const w = world(tier);
      const aa = squad(w, 0, 'antiAir', 4, 60, 60, tier);
      const bombers = squad(w, 1, 'bomber', 4, 60, 72, tier);
      fight(w, { player: 1, cmd: { kind: 'attack', units: bombers.map((u) => u.id), target: aa[0]!.id } }, () => alive(w, aa) === 0 || alive(w, bombers) === 0);
      expect(alive(w, bombers)).toBe(0);
      expect(alive(w, aa)).toBeGreaterThanOrEqual(2);
    });

    it('4 anti-aircraft beat 4 gunships that attack them', () => {
      const w = world(tier);
      const aa = squad(w, 0, 'antiAir', 4, 60, 60, tier);
      const gunships = squad(w, 1, 'helicopter', 4, 60, 72, tier);
      fight(w, { player: 1, cmd: { kind: 'attack', units: gunships.map((u) => u.id), target: aa[0]!.id } }, () => alive(w, aa) === 0 || alive(w, gunships) === 0);
      expect(alive(w, gunships)).toBe(0);
      expect(alive(w, aa)).toBeGreaterThan(0);
    });

    it('a lone SAM site shoots down at least 2 of 4 bombers sent at it', () => {
      const w = world(tier);
      const site = placeBuilding(w, 0, 'samSite', 60, 60, true);
      const bombers = squad(w, 1, 'bomber', 4, 60, 76, tier);
      fight(w, { player: 1, cmd: { kind: 'attack', units: bombers.map((u) => u.id), target: site.id } }, () => !standing(w, site) || alive(w, bombers) === 0);
      expect(4 - alive(w, bombers)).toBeGreaterThanOrEqual(2);
    });

    it('4 heavy infantry beat 4 anti-aircraft units', () => {
      const w = world(tier);
      const aa = squad(w, 0, 'antiAir', 4, 60, 60, tier);
      const heavy = squad(w, 1, 'heavy', 4, 60, 70, tier);
      fight(w, { player: 1, cmd: { kind: 'attackMove', units: heavy.map((u) => u.id), to: { x: 61, y: 60 } } }, () => alive(w, aa) === 0 || alive(w, heavy) === 0);
      expect(alive(w, aa)).toBe(0);
      expect(alive(w, heavy)).toBeGreaterThan(0);
    });

    it('8 bombers bring down a city guarded by 2 SAM sites, losing at least 4', () => {
      const w = world(tier);
      const city = placeBuilding(w, 1, 'city', 60, 60, true);
      city.maxHp = LARGE_CITY_HP;
      city.hp = LARGE_CITY_HP;
      placeBuilding(w, 1, 'samSite', 64, 60, true);
      placeBuilding(w, 1, 'samSite', 60, 64, true);
      const bombers = squad(w, 0, 'bomber', 8, 58, 44, tier);
      fight(w, { player: 0, cmd: { kind: 'attack', units: bombers.map((u) => u.id), target: city.id } }, () => city.reduced || alive(w, bombers) === 0);
      expect(city.reduced).toBe(true);
      expect(8 - alive(w, bombers)).toBeGreaterThanOrEqual(4);
    });
  });
}
