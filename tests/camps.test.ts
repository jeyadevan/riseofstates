import { describe, expect, it } from 'vitest';
import { siteKnown, validateCommand, type Command } from '../src/sim/commands';
import { captureCity, distinctKindsInRadius } from '../src/sim/buildings/cities';
import { destroyCamp } from '../src/sim/economy/rare';
import { tick } from '../src/sim/tick';
import { updateVictory } from '../src/sim/victory';
import type { RareGood } from '../src/sim/types';
import { exploreCells, placeBuilding, siteCamp, spawnUnit, type Building, type World } from '../src/sim/world';
import { T_GRASS, T_WATER } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { emptyWorld, flatMap, paint } from './helpers';

/** A world with one known site of `good` at (40, 40), player 0 in the Classical Age. */
function setup(good: RareGood = 'spice'): World {
  const world = emptyWorld();
  world.sites.push({ good, tx: 40, ty: 40 });
  for (const p of world.players) p.age = 1;
  world.explored[0]?.fill(1);
  world.explored[1]?.fill(1);
  return world;
}

function run(world: World, seconds: number, until?: () => boolean): void {
  for (let i = 0; i < seconds * 20; i++) {
    tick(world, []);
    if (until?.()) return;
  }
}

const deploy = (units: number[], site = 0): Command => ({ kind: 'deploy', units, site });
const camps = (world: World): Building[] =>
  world.ids.map((id) => world.entities.get(id)).filter((e): e is Building => e?.type === 'building' && e.kind === 'tradingCamp');

describe('the merchant', () => {
  it('walks to a site and becomes a trading camp there', () => {
    const world = setup();
    const m = spawnUnit(world, 0, 'factor', 30.5, 41);
    tick(world, [{ player: 0, cmd: deploy([m.id]) }]);
    const notices: string[] = [];
    for (let i = 0; i < 400 && world.entities.has(m.id); i++) {
      tick(world, []);
      for (const e of world.events) if (e.kind === 'notice' && e.player === 0) notices.push(e.text);
    }
    expect(world.entities.has(m.id)).toBe(false);
    const camp = siteCamp(world, 0);
    expect(camp).toMatchObject({ kind: 'tradingCamp', owner: 0, tx: 40, ty: 40, good: 'spice', progress: 1, hp: 500 });
    expect(notices).toContain('Trading camp set up (Spice)');
  });

  it('refuses a deploy on a good the player’s age has not opened', () => {
    const world = setup('jade');
    world.players[0]!.age = 2;
    const m = spawnUnit(world, 0, 'factor', 30.5, 41);
    expect(validateCommand(world, 0, deploy([m.id]))).toEqual({ ok: false, reason: 'Jade needs the Gunpowder Age' });
  });

  it('refuses a deploy by anything but a merchant, on an unknown site, or on a taken one', () => {
    const world = setup();
    const m = spawnUnit(world, 0, 'factor', 30.5, 41);
    const c = spawnUnit(world, 0, 'citizen', 31.5, 41);
    expect(validateCommand(world, 0, deploy([c.id]))).toEqual({ ok: false, reason: 'Only merchants set up camp' });
    expect(validateCommand(world, 0, deploy([m.id], 3))).toEqual({ ok: false, reason: 'No such site' });
    world.explored[0]?.fill(0);
    expect(validateCommand(world, 0, deploy([m.id]))).toEqual({ ok: false, reason: 'You have not found that site' });
    world.explored[0]?.fill(1);
    placeBuilding(world, 1, 'tradingCamp', 40, 40, true).good = 'spice';
    expect(validateCommand(world, 0, deploy([m.id]))).toEqual({ ok: false, reason: 'That site is already taken' });
  });

  it('may set up camp in enemy territory', () => {
    const world = setup();
    world.owner.fill(1);
    const m = spawnUnit(world, 0, 'factor', 30.5, 41);
    expect(validateCommand(world, 0, deploy([m.id]))).toEqual({ ok: true });
    tick(world, [{ player: 0, cmd: deploy([m.id]) }]);
    run(world, 20, () => !world.entities.has(m.id));
    expect(siteCamp(world, 0)?.owner).toBe(0);
  });

  it('stops with a notice when the site is taken while it walks', () => {
    const world = setup();
    const m = spawnUnit(world, 0, 'factor', 20.5, 41);
    tick(world, [{ player: 0, cmd: deploy([m.id]) }]);
    tick(world, []);
    placeBuilding(world, 1, 'tradingCamp', 40, 40, true).good = 'spice';
    const notices: string[] = [];
    for (let i = 0; i < 400; i++) {
      tick(world, []);
      for (const e of world.events) if (e.kind === 'notice' && e.player === 0) notices.push(e.text);
      if (m.order.type === 'idle') break;
    }
    expect(world.entities.has(m.id)).toBe(true);
    expect(m.order.type).toBe('idle');
    expect(notices).toContain('That site is already taken');
    expect(camps(world)).toHaveLength(1);
  });

  it('sends only the nearest of several merchants', () => {
    const world = setup();
    const far = spawnUnit(world, 0, 'factor', 20.5, 41);
    const near = spawnUnit(world, 0, 'factor', 34.5, 41);
    tick(world, [{ player: 0, cmd: deploy([far.id, near.id]) }]);
    expect(near.order.type).toBe('deploy');
    expect(far.order.type).toBe('idle');
  });
});

describe('the trading camp', () => {
  it('frees its site when destroyed, telling its owner', () => {
    const world = setup('jade');
    const camp = placeBuilding(world, 0, 'tradingCamp', 40, 40, true);
    camp.good = 'jade';
    destroyCamp(world, camp);
    expect(siteCamp(world, 0)).toBeNull();
    expect(world.events).toContainEqual({ kind: 'notice', player: 0, text: 'Your trading camp (Jade) was destroyed' });
  });

  it('burnt down in battle tells its owner the same way', () => {
    const world = setup('jade');
    const camp = placeBuilding(world, 0, 'tradingCamp', 40, 40, true);
    camp.good = 'jade';
    camp.hp = 1;
    const army = [0, 1, 2].map((k) => spawnUnit(world, 1, 'heavy', 39 + k, 42.6));
    const notices: string[] = [];
    for (let i = 0; i < 200 && world.entities.has(camp.id); i++) {
      tick(world, i === 0 ? [{ player: 1, cmd: { kind: 'attack', units: army.map((u) => u.id), target: camp.id } }] : []);
      for (const e of world.events) if (e.kind === 'notice' && e.player === 0) notices.push(e.text);
    }
    expect(world.entities.has(camp.id)).toBe(false);
    expect(notices).toContain('Your trading camp (Jade) was destroyed');
  });

  it('is destroyed when the city whose borders hold it is captured — only its owner’s', () => {
    const world = emptyWorld(undefined, ['traders', 'builders', 'legion']);
    world.sites.push({ good: 'spice', tx: 40, ty: 40 }, { good: 'tin', tx: 44, ty: 36 });
    const city = placeBuilding(world, 0, 'city', 38, 34, true);
    const mine = placeBuilding(world, 0, 'tradingCamp', 40, 40, true);
    mine.good = 'spice';
    const theirs = placeBuilding(world, 2, 'tradingCamp', 44, 36, true);
    theirs.good = 'tin';
    captureCity(world, city, 1);
    expect(world.entities.has(mine.id)).toBe(false);
    expect(world.entities.get(theirs.id)).toMatchObject({ owner: 2 });
    expect(siteCamp(world, 0)).toBeNull();
  });

  it('is destroyed when its owner is eliminated', () => {
    const world = setup();
    world.sandbox = false;
    placeBuilding(world, 1, 'city', 90, 90, true);
    const camp = placeBuilding(world, 0, 'tradingCamp', 40, 40, true);
    camp.good = 'spice';
    updateVictory(world);
    expect(world.players[0]?.eliminated).toBe(true);
    expect(world.entities.has(camp.id)).toBe(false);
  });

  it('does not count toward a large city', () => {
    const world = setup();
    const city = placeBuilding(world, 0, 'city', 36, 36, true);
    const before = distinctKindsInRadius(world, city);
    placeBuilding(world, 0, 'tradingCamp', 40, 40, true).good = 'spice';
    expect(distinctKindsInRadius(world, city)).toBe(before);
  });
});

describe('finding and reaching a site', () => {
  it('a site inside your borders, or under any explored cell of its footprint, counts as found', () => {
    const world = emptyWorld();
    world.players[0]!.age = 1;
    // straddles four explore cells (4 tiles each): tiles 39..40 on both axes
    world.sites.push({ good: 'spice', tx: 39, ty: 39 });
    const s = world.sites[0]!;
    const m = spawnUnit(world, 0, 'factor', 20.5, 20.5);
    expect(siteKnown(world, 0, s)).toBe(false);
    expect(validateCommand(world, 0, deploy([m.id]))).toMatchObject({ ok: false, reason: 'You have not found that site' });
    // only the bottom-right cell (tiles 40..43) has been seen
    const cells = exploreCells(world.map);
    world.explored[0]![10 * cells.w + 10] = 1;
    expect(siteKnown(world, 0, s)).toBe(true);
    world.explored[0]!.fill(0);
    // the player's borders reach one of its tiles
    world.owner[40 * world.map.width + 40] = 0;
    expect(siteKnown(world, 0, s)).toBe(true);
    expect(validateCommand(world, 0, deploy([m.id])).ok).toBe(true);
    expect(siteKnown(world, 1, s)).toBe(false);
  });

  it('a merchant sent to a site over the water is ferried there and sets up camp', () => {
    const map = flatMap();
    paint(map, 50, 0, 127, 127, T_WATER);
    paint(map, 70, 30, 90, 50, T_GRASS);
    const world = emptyWorld(map);
    world.players[0]!.age = 2;
    world.explored[0]?.fill(1);
    world.sites.push({ good: 'spice', tx: 80, ty: 40 });
    placeBuilding(world, 0, 'city', 30, 40, true);
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    spawnUnit(world, 0, 'transport', 55.5, 40.5, 2);
    const m = spawnUnit(world, 0, 'factor', 36.5, 44.5, 2);
    expect(s.issue(0, deploy([m.id])).ok).toBe(true);
    s.step();
    expect(m.order.type).toBe('embark');
    for (let i = 0; i < 20 * 180 && camps(world).length === 0; i++) s.step();
    expect(camps(world)).toHaveLength(1);
    expect(camps(world)[0]).toMatchObject({ owner: 0, tx: 80, ty: 40, good: 'spice' });
  });

  it('with no transport to cross, the player is told so', () => {
    const map = flatMap();
    paint(map, 50, 0, 127, 127, T_WATER);
    paint(map, 70, 30, 90, 50, T_GRASS);
    const world = emptyWorld(map);
    world.players[0]!.age = 2;
    world.explored[0]?.fill(1);
    world.sites.push({ good: 'spice', tx: 80, ty: 40 });
    placeBuilding(world, 0, 'city', 30, 40, true);
    const m = spawnUnit(world, 0, 'factor', 36.5, 44.5, 2);
    tick(world, [{ player: 0, cmd: deploy([m.id]) }]);
    const notices = world.events.filter((e) => e.kind === 'notice' && e.player === 0).map((e) => (e.kind === 'notice' ? e.text : ''));
    expect(notices.some((t) => /transport/.test(t))).toBe(true);
  });
});
