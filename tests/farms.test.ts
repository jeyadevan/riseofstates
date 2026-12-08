import { describe, expect, it } from 'vitest';
import { buildingName } from '../src/sim/config';
import { farmKindOf, farmYield, rollFarmKind } from '../src/sim/economy/farms';
import { updateEconomy } from '../src/sim/economy/gather';
import { createRng } from '../src/sim/rng';
import { loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { FARM_KINDS, type FarmKind } from '../src/sim/types';
import { placeBuilding, spawnUnit, type Building } from '../src/sim/world';
import { hudSelection } from '../src/game/snapshot';
import { emptyWorld, flatMap, paint } from './helpers';
import { T_WATER } from '../src/sim/map/tiles';

describe('farm kinds', () => {
  it('draws crops three times in five, poultry and cattle once each', () => {
    const rng = createRng(7);
    const n: Record<FarmKind, number> = { crops: 0, poultry: 0, cattle: 0 };
    for (let i = 0; i < 5000; i++) n[rollFarmKind(rng)]++;
    expect(n.crops / 5000).toBeCloseTo(0.6, 1);
    expect(n.poultry / 5000).toBeCloseTo(0.2, 1);
    expect(n.cattle / 5000).toBeCloseTo(0.2, 1);
  });

  it('gives every placed farm a kind, and nothing else one', () => {
    const world = emptyWorld(flatMap());
    const farm = placeBuilding(world, 0, 'farm', 30, 30, false);
    const built = placeBuilding(world, 0, 'farm', 40, 30, true);
    const mine = placeBuilding(world, 0, 'mine', 50, 30, true);
    expect(FARM_KINDS).toContain(farm.farm);
    expect(FARM_KINDS).toContain(built.farm);
    expect(mine.farm).toBeUndefined();
  });

  it('draws the same kinds for the same seed and orders', () => {
    const kinds = () => {
      const w = emptyWorld(flatMap());
      return Array.from({ length: 12 }, (_, i) => placeBuilding(w, 0, 'farm', 10 + (i % 4) * 3, 10 + Math.floor(i / 4) * 3, true).farm);
    };
    const a = kinds();
    expect(a).toEqual(kinds());
    // twelve draws at 3:1:1 should not all come out the same
    expect(new Set(a).size).toBeGreaterThan(1);
  });

  it('poultry yields ×1.2 and cattle ×1.3 what crops do, before the commerce limit', () => {
    const world = emptyWorld(flatMap(), ['traders', 'traders', 'traders']);
    const kinds: FarmKind[] = ['crops', 'poultry', 'cattle'];
    kinds.forEach((kind, p) => {
      const b = placeBuilding(world, p, 'farm', 20 + p * 20, 40, true);
      b.farm = kind;
      for (let k = 0; k < 4; k++) {
        const u = spawnUnit(world, p, 'citizen', b.tx + 0.5 + k * 0.4, b.ty + 2.4);
        u.order = { type: 'gather', site: b.id };
        u.working = true;
      }
    });
    updateEconomy(world);
    const raw = (p: number) => world.players[p]!.rates.food.raw;
    expect(raw(0)).toBeGreaterThan(0);
    expect(raw(1) / raw(0)).toBeCloseTo(1.2, 5);
    expect(raw(2) / raw(0)).toBeCloseTo(1.3, 5);
  });

  it('loads a save from before farm kinds as crop fields', () => {
    const world = emptyWorld(flatMap());
    const s = new Session({ seed: 1, players: [] }, world);
    const b = placeBuilding(world, 0, 'farm', 30, 30, true);
    b.farm = 'poultry';
    const old = JSON.parse(saveGame(s), (key, value: unknown) => (key === 'farm' ? undefined : value)) as unknown;
    const loaded = loadGame(JSON.stringify(old));
    const farm = loaded.world.entities.get(b.id) as Building;
    expect(farm.farm).toBeUndefined();
    expect(farmKindOf(farm)).toBe('crops');
    expect(farmYield(farm)).toBe(1);
  });

  it('names the kind and its bonus in the selection panel', () => {
    const world = emptyWorld(flatMap());
    const at = (kind: FarmKind, x: number) => {
      const b = placeBuilding(world, 0, 'farm', x, 30, true);
      b.farm = kind;
      const sel = hudSelection(world, 0, [b.id]);
      if (sel.type !== 'building') throw new Error('not a building');
      return sel;
    };
    expect(at('poultry', 20)).toMatchObject({ name: 'Poultry Farm', note: '+20% food per worker' });
    expect(at('cattle', 30)).toMatchObject({ name: 'Cattle Pasture', note: '+30% food per worker' });
    expect(at('crops', 40)).toMatchObject({ name: buildingName('farm', world.players[0]!.age), note: null });
  });

  it('a mine is unaffected by farm yields', () => {
    const world = emptyWorld(flatMap());
    expect(farmYield(placeBuilding(world, 0, 'mine', 30, 30, true))).toBe(1);
  });
});

describe('the selected farm', () => {
  it('carries its look, so the panel picture matches its name', () => {
    const map = flatMap();
    paint(map, 20, 10, 20, 14, T_WATER);
    const world = emptyWorld(map);
    const look = (kind: FarmKind, x: number, y: number) => {
      const b = placeBuilding(world, 0, 'farm', x, y, true);
      b.farm = kind;
      const sel = hudSelection(world, 0, [b.id]);
      return sel.type === 'building' ? sel.look : 'not a building';
    };
    expect(look('poultry', 40, 40)).toBe('poultry');
    expect(look('cattle', 44, 40)).toBe('cattle');
    expect(look('crops', 48, 40)).toBe('grain');
    expect(look('crops', 21, 11)).toBe('paddy');
    const mine = placeBuilding(world, 0, 'mine', 60, 60, true);
    const sel = hudSelection(world, 0, [mine.id]);
    expect(sel.type === 'building' ? sel.look : 'x').toBeUndefined();
  });
});
