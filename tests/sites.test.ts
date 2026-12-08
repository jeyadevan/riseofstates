import { describe, expect, it } from 'vitest';
import { BORDER_RADIUS_BASE, RARE_GOODS } from '../src/sim/config';
import { checkPlacement } from '../src/sim/buildings/placement';
import { loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { createWorld, placeBuilding, spawnUnit } from '../src/sim/world';
import { Fog } from '../src/render/fog';
import { deploySite, siteSeen, siteStatus } from '../src/render/layers/sites';
import { emptyWorld } from './helpers';

const two = [
  { name: 'A', nation: 'traders' as const },
  { name: 'B', nation: 'builders' as const },
];

describe('rare sites', () => {
  it('places the same sites for the same seed, and none for a test map', () => {
    const a = createWorld({ seed: 9, players: two });
    const b = createWorld({ seed: 9, players: two });
    expect(a.sites.length).toBeGreaterThanOrEqual(4);
    expect(a.sites).toEqual(b.sites);
    expect(emptyWorld().sites).toEqual([]);
  });

  it('gives every seat the same goods, mirrored', () => {
    for (const players of [2, 4]) {
      const w = createWorld({ seed: 3, players: Array.from({ length: players }, (_, i) => ({ name: `P${i}`, nation: 'traders' as const })) });
      const goods = w.sites.map((s) => s.good).sort();
      expect(goods.length).toBeGreaterThan(0);
      for (const g of new Set(goods)) expect(goods.filter((x) => x === g).length % players).toBe(0);
    }
  });

  it('keeps sites on open land, apart, and outside every home border', () => {
    for (const seed of [1, 2, 3, 4, 5])
      for (const mapKind of ['continent', 'islands'] as const) {
        const w = createWorld({ seed, mapKind, players: two });
        expect(w.sites.length).toBeGreaterThan(0);
        for (const s of w.sites) {
          for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ] as const)
            expect(w.passable[(s.ty + dy) * w.map.width + s.tx + dx]).toBe(1);
          for (const st of w.starts) expect(Math.hypot(s.tx + 1 - st.tx, s.ty + 1 - st.ty)).toBeGreaterThan(BORDER_RADIUS_BASE + 3);
          for (const o of w.sites) if (o !== s) expect(Math.hypot(o.tx - s.tx, o.ty - s.ty)).toBeGreaterThanOrEqual(8);
        }
      }
  });

  it('mixes early and late goods, on islands too', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9])
      for (const [mapKind, players] of [
        ['continent', two],
        ['islands', two],
        ['islands', [...two, { name: 'C', nation: 'legion' as const }]],
      ] as const) {
      const w = createWorld({ seed, mapKind, players: [...players] });
      const ages = w.sites.map((s) => RARE_GOODS[s.good].age);
      expect(Math.min(...ages)).toBeLessThanOrEqual(2);
      expect(Math.max(...ages)).toBeGreaterThanOrEqual(4);
      }
  });

  it('refuses an ordinary building on a site', () => {
    const w = emptyWorld();
    w.sites.push({ good: 'spice', tx: 30, ty: 30 });
    w.owner.fill(0);
    expect(checkPlacement(w, 0, 'library', 29, 29)).toEqual({ ok: false, reason: 'A rare site: send a Merchant to set up camp' });
    expect(checkPlacement(w, 0, 'library', 32, 32).ok).toBe(true);
  });

  it('saves and loads sites; a save from before them loads with none', () => {
    const world = createWorld({ seed: 5, players: two });
    const s = new Session({ seed: 5, players: two }, world);
    const text = saveGame(s);
    expect(loadGame(text).world.sites).toEqual(world.sites);
    const old = JSON.parse(text) as { world: Record<string, unknown> };
    delete old.world.sites;
    expect(loadGame(JSON.stringify(old)).world.sites).toEqual([]);
  });
});

describe('rare sites on the screen', () => {
  const setup = () => {
    const world = emptyWorld();
    world.players[0]!.age = 1;
    world.sites.push({ good: 'spice', tx: 40, ty: 40 });
    return { world, fog: new Fog(world, 0) };
  };

  it('shows a site exactly when the rules count it found', () => {
    const { world, fog } = setup();
    // ground the fog has uncovered, but no explore cell of the site yet
    fog.explored[40 * world.map.width + 40] = 1;
    expect(siteSeen(world, fog, 0)).toBe(false);
    // the borders reach it
    world.owner[41 * world.map.width + 41] = 0;
    expect(siteSeen(world, fog, 0)).toBe(true);
  });

  it('a right-click sets up camp only on a seen site with nothing of note on it', () => {
    const { world, fog } = setup();
    expect(deploySite(world, fog, 0, 40.5, 40.5, undefined)).toBe(-1); // not found: no leak, just a move
    world.explored[0]!.fill(1);
    expect(deploySite(world, fog, 0, 40.5, 40.5, undefined)).toBe(0);
    expect(deploySite(world, fog, 0, 30.5, 40.5, undefined)).toBe(-1);
    const foe = spawnUnit(world, 1, 'heavy', 40.5, 40.5, 1);
    expect(deploySite(world, fog, 0, 40.5, 40.5, foe)).toBe(-1); // the soldiers attack it instead
    world.entities.delete(foe.id);
    const camp = placeBuilding(world, 1, 'tradingCamp', 40, 40, true);
    camp.good = 'spice';
    expect(deploySite(world, fog, 0, 40.5, 40.5, camp)).toBe(-1);
    camp.owner = 0;
    expect(deploySite(world, fog, 0, 40.5, 40.5, camp)).toBe(-1); // citizens repair it, the rest move
  });

  it('with the fog off, a site not yet found says so', () => {
    const { world, fog } = setup();
    fog.enabled = false;
    expect(siteSeen(world, fog, 0)).toBe(true);
    expect(siteStatus(world, fog, 0, 0)).toBe('Not found yet: explore it first');
    world.explored[0]!.fill(1);
    expect(siteStatus(world, fog, 0, 0)).toBe('Free: send a Merchant');
    world.players[0]!.age = 0;
    expect(siteStatus(world, fog, 0, 0)).toBe('Needs the Classical Age');
  });
});
