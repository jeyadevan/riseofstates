import { describe, expect, it } from 'vitest';
import { T_WATER } from '../src/sim/map/tiles';
import { placeBuilding } from '../src/sim/world';
import { animalAt, farmLookOf, farmVariant, livestockCount, LIVESTOCK_YARD } from '../src/render/layers/livestock';
import { emptyWorld, flatMap, paint } from './helpers';

function wetAndDry() {
  const map = flatMap();
  paint(map, 20, 10, 20, 14, T_WATER); // a stream along x = 20
  const world = emptyWorld(map);
  const wet = placeBuilding(world, 0, 'farm', 21, 11, true); // footprint 21–22: its ring touches x = 20
  const dry = placeBuilding(world, 0, 'farm', 40, 40, true);
  return { world, wet, dry };
}

describe('farm looks', () => {
  it('shows a crop field beside water as paddy, and inland as grain', () => {
    const { world, wet, dry } = wetAndDry();
    wet.farm = 'crops';
    dry.farm = 'crops';
    expect(farmVariant(world, wet)).toBe('paddy');
    expect(farmVariant(world, dry)).toBe('grain');
  });

  it('keeps poultry and cattle whatever is next to them', () => {
    const { world, wet } = wetAndDry();
    wet.farm = 'poultry';
    expect(farmVariant(world, wet)).toBe('poultry');
    wet.farm = 'cattle';
    expect(farmVariant(world, wet)).toBe('cattle');
  });

  it('treats a farm with no kind (an old save) as crops', () => {
    const { world, wet } = wetAndDry();
    delete wet.farm;
    expect(farmVariant(world, wet)).toBe('paddy');
  });

  it('a farm at the map edge looks only at tiles on the map', () => {
    const world = emptyWorld(flatMap());
    const corner = placeBuilding(world, 0, 'farm', 0, 0, true);
    corner.farm = 'crops';
    expect(farmVariant(world, corner)).toBe('grain');
  });
});

describe('farm models', () => {
  it('draws a farm look with no variant, or an unknown one, as a grain field', () => {
    expect(farmLookOf('')).toBe('grain');
    expect(farmLookOf('unknown')).toBe('grain');
    expect(farmLookOf('paddy')).toBe('paddy');
    expect(farmLookOf('poultry')).toBe('poultry');
    expect(farmLookOf('cattle')).toBe('cattle');
  });
});

describe('farm animals', () => {
  it('puts no animals on an unfinished farm or on a crop field', () => {
    expect(livestockCount('poultry', 4, 0.6)).toBe(0);
    expect(livestockCount('cattle', 4, 0.99)).toBe(0);
    expect(livestockCount('paddy', 4, 1)).toBe(0);
    expect(livestockCount('grain', 4, 1)).toBe(0);
  });

  it('shows more animals the more hands are working', () => {
    expect(livestockCount('poultry', 0, 1)).toBe(5);
    expect(livestockCount('poultry', 4, 1)).toBe(13);
    expect(livestockCount('poultry', 9, 1)).toBe(13);
    expect(livestockCount('cattle', 0, 1)).toBe(2);
    expect(livestockCount('cattle', 4, 1)).toBe(6);
  });

  it('keeps every animal inside its yard at any moment', () => {
    for (const variant of ['poultry', 'cattle'] as const)
      for (let i = 0; i < 13; i++)
        for (let t = 0; t < 120; t += 0.37) {
          const a = animalAt(variant, 77, i, t);
          const yard = LIVESTOCK_YARD[variant];
          expect(a.x).toBeGreaterThanOrEqual(yard.x0);
          expect(a.x).toBeLessThanOrEqual(yard.x1);
          expect(a.z).toBeGreaterThanOrEqual(yard.z0);
          expect(a.z).toBeLessThanOrEqual(yard.z1);
        }
  });

  it('moves the animals over time', () => {
    const a = animalAt('poultry', 5, 0, 10);
    const b = animalAt('poultry', 5, 0, 16);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.01);
  });
});
