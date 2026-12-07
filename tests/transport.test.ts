import { describe, expect, it } from 'vitest';
import { BUILDING_DEFS, TRANSPORT_CAPACITY } from '../src/sim/config';
import { validateCommand } from '../src/sim/commands';
import { T_WATER } from '../src/sim/map/tiles';
import { hashWorld, loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { validTarget } from '../src/sim/units/combat';
import { cargoCount, coastNear } from '../src/sim/units/transport';
import { spawnUnit, type Unit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

/** Two shores and a strait between them: sea from x = 50 to x = 70, top to bottom. */
function straitWorld(): World {
  const map = flatMap();
  paint(map, 50, 0, 70, 127, T_WATER);
  return emptyWorld(map);
}

function troops(world: World, n: number, x = 40.5, y = 60.5, owner = 0): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < n; i++) out.push(spawnUnit(world, owner, i % 3 === 2 ? 'ranged' : 'light', x + (i % 4) * 0.9, y + Math.floor(i / 4) * 0.9));
  return out;
}

const aboard = (us: Unit[], ship: Unit) => us.filter((u) => u.garrisonedIn === ship.id).length;

describe('transports', () => {
  it('are built at the dock', () => {
    expect(BUILDING_DEFS.dock.trains).toContain('transport');
  });

  it('find the shore of their own water nearest a point', () => {
    const world = straitWorld();
    const body = world.waterBody[60 * 128 + 60] as number;
    const west = coastNear(world, 30.5, 60.5, body, 40);
    expect(west).toEqual({ x: 49.5, y: 60.5, wx: 50.5, wy: 60.5 });
    const east = coastNear(world, 90.5, 20.5, body, 40);
    expect(east).toEqual({ x: 71.5, y: 20.5, wx: 70.5, wy: 20.5 });
  });

  it('carry troops across the sea and land them, who march on to the mark', () => {
    const world = straitWorld();
    const ship = spawnUnit(world, 0, 'transport', 60.5, 40.5);
    const men = troops(world, 8);
    const s = new Session({ seed: 1, players: [] }, world);
    expect(s.issue(0, { kind: 'embark', units: men.map((u) => u.id), ship: ship.id }).ok).toBe(true);
    s.run(20 * 40);
    expect(aboard(men, ship)).toBe(8);
    expect(cargoCount(world, ship)).toBe(8);
    // aboard: carried with the ship, off the map for every other purpose
    expect(men.every((u) => u.x === ship.x && u.y === ship.y)).toBe(true);
    expect(validTarget(world, 1, men[0]!.id)).toBeNull();
    expect(s.issue(0, { kind: 'move', units: [men[0]!.id], to: { x: 30, y: 30 } }).ok).toBe(false);

    expect(s.issue(0, { kind: 'unload', ship: ship.id, to: { x: 85.5, y: 70.5 } }).ok).toBe(true);
    s.run(20 * 60);
    expect(aboard(men, ship)).toBe(0);
    for (const u of men) {
      expect(world.passable[Math.floor(u.y) * 128 + Math.floor(u.x)]).toBe(1);
      expect(Math.hypot(u.x - 85.5, u.y - 70.5)).toBeLessThan(5);
    }
    expect(ship.order.type).toBe('idle');
  });

  it('take no more than they hold; the rest stand on the shore', () => {
    const world = straitWorld();
    const ship = spawnUnit(world, 0, 'transport', 52.5, 60.5);
    const men = troops(world, TRANSPORT_CAPACITY + 3);
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'embark', units: men.map((u) => u.id), ship: ship.id });
    s.run(20 * 30);
    expect(aboard(men, ship)).toBe(TRANSPORT_CAPACITY);
    expect(men.filter((u) => !u.garrisonedIn).every((u) => u.order.type === 'idle' && u.x < 50)).toBe(true);
    expect(validateCommand(world, 0, { kind: 'embark', units: men.filter((u) => !u.garrisonedIn).map((u) => u.id), ship: ship.id })).toEqual({
      ok: false,
      reason: 'The transport is full',
    });
  });

  it('go down with their troops', () => {
    const world = straitWorld();
    const ship = spawnUnit(world, 0, 'transport', 52.5, 60.5);
    const men = troops(world, 4);
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'embark', units: men.map((u) => u.id), ship: ship.id });
    s.run(20 * 20);
    expect(aboard(men, ship)).toBe(4);
    ship.hp = 0;
    s.step();
    expect(world.entities.has(ship.id)).toBe(false);
    for (const u of men) expect(world.entities.has(u.id)).toBe(false);
    expect(world.players[0]!.pop).toBe(0);
  });

  it('refuse what they cannot do', () => {
    const world = straitWorld();
    const ship = spawnUnit(world, 0, 'transport', 52.5, 60.5);
    const theirs = spawnUnit(world, 1, 'transport', 54.5, 60.5);
    const men = troops(world, 2);
    const galley = spawnUnit(world, 0, 'warship', 56.5, 60.5);
    expect(validateCommand(world, 0, { kind: 'embark', units: [galley.id], ship: ship.id }).ok).toBe(false);
    expect(validateCommand(world, 0, { kind: 'embark', units: men.map((u) => u.id), ship: theirs.id }).ok).toBe(false);
    expect(validateCommand(world, 0, { kind: 'unload', ship: ship.id, to: { x: 85, y: 60 } })).toEqual({ ok: false, reason: 'The transport is empty' });
  });

  it('keep their troops aboard through a save and load', () => {
    const world = straitWorld();
    const ship = spawnUnit(world, 0, 'transport', 52.5, 60.5);
    const men = troops(world, 5);
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'embark', units: men.map((u) => u.id), ship: ship.id });
    s.run(20 * 20);
    s.issue(0, { kind: 'unload', ship: ship.id, to: { x: 90, y: 60 } });
    s.run(20 * 3);
    const t = loadGame(saveGame(s));
    expect(hashWorld(t.world)).toBe(hashWorld(s.world));
    s.run(20 * 30);
    t.run(20 * 30);
    expect(hashWorld(t.world)).toBe(hashWorld(s.world));
    expect(men.every((u) => !u.garrisonedIn && u.x > 70)).toBe(true);
  });
});
