import { describe, expect, it } from 'vitest';
import { aiState } from '../src/sim/ai/brain';
import { BUILDING_DEFS } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { createWorld, placeBuilding, siteAt, spawnUnit, type Building } from '../src/sim/world';
import { Borders } from '../src/sim/territory/borders';
import { T_FOREST } from '../src/sim/map/tiles';
import { flatMap, paint } from './helpers';

const MINUTE = 20 * 60;

describe('the AI and rare sites', () => {
  it('trains a merchant and works a nearby free site', () => {
    const world = createWorld({
      seed: 1,
      map: flatMap(),
      empty: true,
      sandbox: true,
      players: [
        { name: 'AI', nation: 'traders', ai: 'normal' },
        { name: 'Human', nation: 'builders' },
      ],
    });
    world.sites.push({ good: 'spice', tx: 44, ty: 24 });
    world.explored[0]?.fill(1);
    const me = world.players[0]!;
    me.age = 1;
    me.stored = { food: 5000, timber: 5000, metal: 5000, knowledge: 0, oil: 0 };
    placeBuilding(world, 0, 'city', 21, 21, true);
    placeBuilding(world, 0, 'market', 27, 21, true);
    for (let k = 0; k < 6; k++) spawnUnit(world, 0, 'citizen', 20.5 + k, 26.5);
    placeBuilding(world, 1, 'city', 104, 104, true);
    Borders.recompute(world);
    const s = new Session({ seed: 1, players: [] }, world);
    const camp = (): Building | undefined =>
      world.ids.map((id) => world.entities.get(id)).find((e): e is Building => e?.type === 'building' && e.kind === 'tradingCamp');
    for (let i = 0; i < 4 * MINUTE && !camp(); i++) s.step();
    expect(camp()).toMatchObject({ owner: 0, tx: 44, ty: 24, good: 'spice' });
    expect(aiState(world, 0).refused).toBe(0);
  });

  it('camp income, outside the limit, does not take its workers off gathering', () => {
    const foodWorkers = (withCamps: boolean): number => {
      // a wood by the city, so the AI has more than food to put workers on
      const map = flatMap();
      paint(map, 30, 8, 44, 18, T_FOREST);
      const world = createWorld({
        seed: 1,
        map,
        empty: true,
        sandbox: true,
        players: [
          { name: 'AI', nation: 'builders', ai: 'normal' },
          { name: 'Human', nation: 'legion' },
        ],
      });
      const me = world.players[0]!;
      me.age = 3;
      me.stored = { food: 3000, timber: 3000, metal: 3000, knowledge: 3000, oil: 0 };
      placeBuilding(world, 0, 'city', 21, 21, true);
      for (const [k, x] of [['farm', 27], ['farm', 30], ['farm', 33]] as const) placeBuilding(world, 0, k, x, 27, true);
      for (let k = 0; k < 10; k++) spawnUnit(world, 0, 'citizen', 20.5 + k * 0.5, 26.5);
      // three Spice camps far off: 3 × (30 + 5 × 3) = 135 food a minute, outside the limit
      if (withCamps) for (const x of [84, 90, 96]) placeBuilding(world, 0, 'tradingCamp', x, 10, true).good = 'spice';
      placeBuilding(world, 1, 'city', 104, 104, true);
      Borders.recompute(world);
      const s = new Session({ seed: 1, players: [] }, world);
      s.run(MINUTE);
      let n = 0;
      for (const id of world.ids) {
        const u = world.entities.get(id);
        if (!u || u.type !== 'unit' || u.owner !== 0 || u.order.type !== 'gather') continue;
        const site = world.entities.get(u.order.site);
        if (site?.type === 'building' && BUILDING_DEFS[site.kind].resource === 'food') n++;
      }
      return n;
    };
    const plain = foodWorkers(false);
    expect(plain).toBeGreaterThan(2);
    expect(foodWorkers(true)).toBeGreaterThanOrEqual(plain);
  });

  it('keeps its buildings off sites crowded round its city', () => {
    const world = createWorld({
      seed: 1,
      map: flatMap(),
      empty: true,
      sandbox: true,
      players: [
        { name: 'AI', nation: 'builders', ai: 'normal' },
        { name: 'Human', nation: 'legion' },
      ],
    });
    for (let ty = 10; ty < 40; ty += 3) for (let tx = 10; tx < 40; tx += 3) if (Math.abs(tx - 22) > 3 || Math.abs(ty - 22) > 3) world.sites.push({ good: 'tin', tx, ty });
    world.players[0]!.stored = { food: 3000, timber: 3000, metal: 3000, knowledge: 0, oil: 0 };
    placeBuilding(world, 0, 'city', 21, 21, true);
    for (let k = 0; k < 6; k++) spawnUnit(world, 0, 'citizen', 20.5 + k, 25.5);
    placeBuilding(world, 1, 'city', 104, 104, true);
    Borders.recompute(world);
    const s = new Session({ seed: 1, players: [] }, world);
    s.run(3 * MINUTE);
    // it still finds room for its economy among the sites
    const built = world.ids.map((id) => world.entities.get(id)).filter((e) => e?.type === 'building' && e.owner === 0 && e.kind !== 'city');
    expect(built.length).toBeGreaterThanOrEqual(3);
    for (const id of world.ids) {
      const b = world.entities.get(id);
      if (!b || b.type !== 'building' || b.kind === 'tradingCamp') continue;
      for (let y = b.ty; y < b.ty + b.size; y++) for (let x = b.tx; x < b.tx + b.size; x++) expect(siteAt(world, x, y)).toBe(-1);
    }
    expect(aiState(world, 0).refused).toBe(0);
  });

  it('never builds on a site, and issues nothing refused', () => {
    for (const seed of [5, 12]) {
      const s = new Session({
        seed,
        players: [
          { name: 'Hard', nation: 'builders', ai: 'hard' },
          { name: 'Normal', nation: 'legion', ai: 'normal' },
        ],
      });
      s.run(12 * MINUTE);
      const w = s.world;
      expect(w.sites.length).toBeGreaterThan(0);
      for (const id of w.ids) {
        const b = w.entities.get(id);
        if (!b || b.type !== 'building' || b.kind === 'tradingCamp') continue;
        for (let y = b.ty; y < b.ty + b.size; y++) for (let x = b.tx; x < b.tx + b.size; x++) expect(siteAt(w, x, y)).toBe(-1);
      }
      for (const p of w.players) expect(aiState(w, p.id).refused).toBe(0);
    }
  });
});
