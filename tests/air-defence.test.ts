import { describe, expect, it } from 'vitest';
import { validateCommand, type Command } from '../src/sim/commands';
import { tick } from '../src/sim/tick';
import { canHit, damageMultiplier } from '../src/sim/units/combat';
import { tierScale, unitName } from '../src/sim/units/kinds';
import { dangerZones, exploredAt } from '../src/sim/units/agents';
import { Fog } from '../src/render/fog';
import { BUILDING_DEFS, UNIT_DEFS } from '../src/sim/config';
import { placeBuilding, spawnUnit, type World } from '../src/sim/world';
import { hudSelection } from '../src/game/snapshot';
import { emptyWorld, flatMap } from './helpers';

const SECOND = 20;

function run(world: World, seconds: number): void {
  for (let i = 0; i < seconds * SECOND; i++) tick(world, []);
}

function atAge(world: World, player: number, age: number): void {
  const p = world.players[player]!;
  p.age = age as typeof p.age;
  p.research.military = age;
  for (const r of Object.keys(p.stored) as (keyof typeof p.stored)[]) p.stored[r] = 5000;
}

describe('anti-aircraft', () => {
  it('hits aircraft and nothing else', () => {
    const world = emptyWorld(flatMap());
    const at = (k: Parameters<typeof spawnUnit>[2], x: number) => spawnUnit(world, 1, k, x, 20, 6);
    for (const k of ['fighter', 'bomber', 'helicopter'] as const) expect(canHit('antiAir', at(k, 10))).toBe(true);
    for (const k of ['light', 'heavy', 'siege', 'warship', 'missile'] as const) expect(canHit('antiAir', at(k, 30))).toBe(false);
    expect(canHit('antiAir', placeBuilding(world, 1, 'barracks', 60, 60, true))).toBe(false);
  });

  it('deals 2.5× to aircraft', () => {
    const world = emptyWorld(flatMap());
    expect(damageMultiplier('antiAir', spawnUnit(world, 1, 'bomber', 10, 10, 6))).toBe(2.5);
  });

  it('is named by tier', () => {
    expect(unitName('antiAir', 3)).toBe('Flak Gun');
    expect(unitName('antiAir', 5)).toBe('Flak Gun');
    expect(unitName('antiAir', 6)).toBe('Flak Half-track');
    expect(unitName('antiAir', 7)).toBe('Missile Truck');
  });

  it('the Siege Works trains it from the Industrial age', () => {
    const world = emptyWorld(flatMap());
    placeBuilding(world, 0, 'city', 40, 40, true);
    const works = placeBuilding(world, 0, 'siegeWorks', 50, 40, true);
    atAge(world, 0, 4);
    const train = { kind: 'train', building: works.id, unit: 'antiAir' } as const;
    const early = validateCommand(world, 0, train);
    expect(early.ok).toBe(false);
    expect(early.ok ? '' : early.reason).toBe('Requires the Industrial Age');
    atAge(world, 0, 5);
    expect(validateCommand(world, 0, train).ok).toBe(true);
  });

  it('leaves ground troops and buildings alone, and shoots an aircraft', () => {
    const world = emptyWorld(flatMap());
    atAge(world, 0, 5);
    atAge(world, 1, 5);
    const aa = spawnUnit(world, 0, 'antiAir', 40, 40, 5);
    const light = spawnUnit(world, 1, 'light', 43, 40, 5);
    const barracks = placeBuilding(world, 1, 'barracks', 38, 42, true);
    run(world, 3);
    expect(light.hp).toBe(light.maxHp);
    expect(barracks.hp).toBe(barracks.maxHp);
    // the light is taken away before it can finish the gun; the gun turns to an aircraft
    light.hp = 0;
    aa.hp = aa.maxHp;
    const bomber = spawnUnit(world, 1, 'bomber', 44, 40, 5);
    run(world, 5);
    expect(bomber.hp).toBeLessThan(bomber.maxHp);
  });

  it('refuses an order to attack a ground unit', () => {
    const world = emptyWorld(flatMap());
    atAge(world, 0, 5);
    const aa = spawnUnit(world, 0, 'antiAir', 40, 40, 5);
    const light = spawnUnit(world, 1, 'light', 45, 40, 5);
    expect(validateCommand(world, 0, { kind: 'attack', units: [aa.id], target: light.id }).ok).toBe(false);
  });
});

/** The damage of the first shot a player's finished SAM site lands on a bomber, its owner at `age`. */
function firstSamShot(age: number): number {
  const world = emptyWorld(flatMap());
  atAge(world, 0, age);
  atAge(world, 1, age);
  placeBuilding(world, 0, 'samSite', 60, 60, true);
  const bomber = spawnUnit(world, 1, 'bomber', 67, 61, 6);
  for (let i = 0; i < 10 * SECOND && bomber.hp === bomber.maxHp; i++) tick(world, []);
  return bomber.maxHp - bomber.hp;
}

describe('the SAM site', () => {
  it('is built from the Modern age', () => {
    const world = emptyWorld(flatMap());
    placeBuilding(world, 0, 'city', 40, 40, true);
    const worker = spawnUnit(world, 0, 'citizen', 45, 45);
    run(world, 1); // the city's borders are drawn
    const build = { kind: 'build', workers: [worker.id], building: 'samSite', at: { tx: 46, ty: 40 } } as Command;
    atAge(world, 0, 5);
    const early = validateCommand(world, 0, build);
    expect(early.ok ? '' : early.reason).toBe('SAM Site requires the Modern Age');
    atAge(world, 0, 6);
    expect(validateCommand(world, 0, build).ok).toBe(true);
  });

  it('fires only at aircraft, never at a nuclear missile', () => {
    const world = emptyWorld(flatMap());
    atAge(world, 0, 6);
    atAge(world, 1, 6);
    placeBuilding(world, 0, 'samSite', 60, 60, true);
    const light = spawnUnit(world, 1, 'light', 66, 61, 6);
    const missile = spawnUnit(world, 1, 'missile', 61, 67, 6);
    const bomber = spawnUnit(world, 1, 'bomber', 54, 61, 6);
    run(world, 6);
    expect(missile.hp).toBe(missile.maxHp);
    expect(bomber.hp).toBeLessThan(bomber.maxHp);
    expect(light.hp).toBe(light.maxHp);
  });

  it("hits harder as its owner's age rises", () => {
    expect(firstSamShot(7) / firstSamShot(6)).toBeCloseTo(tierScale(7) / tierScale(6), 6);
  });

  it('sees as far as it fires', () => {
    const def = BUILDING_DEFS.samSite;
    expect(def.sight ?? 0).toBeGreaterThanOrEqual(def.attack!.range);
    const world = emptyWorld(flatMap(), undefined, false);
    atAge(world, 0, 6);
    placeBuilding(world, 0, 'samSite', 60, 60, true);
    run(world, 1);
    expect(exploredAt(world, 0, 62 + 10, 61)).toBe(true);
  });

  it('does not fire while under construction', () => {
    const world = emptyWorld(flatMap());
    atAge(world, 0, 6);
    atAge(world, 1, 6);
    const site = placeBuilding(world, 0, 'samSite', 60, 60, true);
    site.progress = 0.5;
    const bomber = spawnUnit(world, 1, 'bomber', 66, 61, 6);
    run(world, 6);
    expect(bomber.hp).toBe(bomber.maxHp);
  });
});

describe('air defence in the HUD', () => {
  it("says what anti-aircraft and the SAM site are for, and offers the SAM site to citizens", () => {
    const world = emptyWorld(flatMap());
    atAge(world, 0, 6);
    const works = placeBuilding(world, 0, 'siegeWorks', 50, 40, true);
    const site = placeBuilding(world, 0, 'samSite', 60, 40, true);
    const worker = spawnUnit(world, 0, 'citizen', 45, 45);
    const trains = hudSelection(world, 0, [works.id]);
    expect(trains.type === 'building' && trains.trains.find((a) => a.key === 'antiAir')?.note).toBe('Fires only at aircraft');
    const builds = hudSelection(world, 0, [worker.id]);
    expect(builds.type === 'units' && builds.builds.find((a) => a.key === 'samSite')?.note).toBe('Fires only at aircraft');
    const sel = hudSelection(world, 0, [site.id]);
    expect(sel.type === 'building' && sel.note).toBe('Fires only at aircraft');
  });
});

describe('air defence: final review fixes', () => {
  it('a SAM site puts no danger zone in the way of scouts and spies, which it cannot hurt', () => {
    const world = emptyWorld(flatMap());
    world.explored[0]?.fill(1);
    placeBuilding(world, 1, 'samSite', 60, 60, true);
    expect(dangerZones(world, 0)).toEqual([]);
  });

  it("the player's fog shows as far as their SAM site fires", () => {
    const world = emptyWorld(flatMap());
    placeBuilding(world, 0, 'samSite', 60, 60, true);
    const fog = new Fog(world, 0);
    fog.update(true);
    expect(fog.sees(62 + BUILDING_DEFS.samSite.attack!.range - 0.5, 61)).toBe(true);
  });

  it('a SAM site costs at least as much as the two bombers it must stop', () => {
    const sum = (c: Record<string, number | undefined>) => Object.values(c).reduce<number>((n, v) => n + (v ?? 0), 0);
    expect(sum(BUILDING_DEFS.samSite.cost)).toBeGreaterThanOrEqual(2 * sum(UNIT_DEFS.bomber.cost));
  });
});
