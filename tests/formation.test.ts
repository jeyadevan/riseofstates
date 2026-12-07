import { describe, expect, it } from 'vitest';
import { DT, UNIT_ACCEL, UNIT_DEFS } from '../src/sim/config';
import { T_WATER } from '../src/sim/map/tiles';
import { Session } from '../src/sim/session';
import { spawnUnit, type Unit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

function mean(us: Unit[], f: (u: Unit) => number): number {
  return us.reduce((s, u) => s + f(u), 0) / us.length;
}

function army(world: World): { heavy: Unit[]; ranged: Unit[]; siege: Unit[]; cav: Unit[] } {
  const heavy: Unit[] = [];
  const ranged: Unit[] = [];
  const siege: Unit[] = [];
  const cav: Unit[] = [];
  // a muddle: kinds interleaved across the blob
  for (let i = 0; i < 16; i++) {
    const x = 20.5 + (i % 4) * 1.1;
    const y = 60.5 + Math.floor(i / 4) * 1.1;
    const k = i % 4;
    const list = k === 0 ? ranged : k === 1 ? heavy : k === 2 ? cav : siege;
    list.push(spawnUnit(world, 0, k === 0 ? 'ranged' : k === 1 ? 'heavy' : k === 2 ? 'cavalry' : 'siege', x, y));
  }
  return { heavy, ranged, siege, cav };
}

describe('formations', () => {
  it('march with the fighting line in front, archers behind and engines at the back', () => {
    const world = emptyWorld(flatMap());
    const a = army(world);
    const all = [...a.heavy, ...a.ranged, ...a.siege, ...a.cav];
    const s = new Session({ seed: 1, players: [] }, world);
    expect(s.issue(0, { kind: 'move', units: all.map((u) => u.id), to: { x: 70.5, y: 62.5 } }).ok).toBe(true);
    s.run(20 * 40);
    expect(all.every((u) => u.order.type === 'idle')).toBe(true);
    const hx = mean(a.heavy, (u) => u.x);
    const rx = mean(a.ranged, (u) => u.x);
    const sx = mean(a.siege, (u) => u.x);
    expect(hx).toBeGreaterThan(rx);
    expect(rx).toBeGreaterThan(sx);
    for (const u of all) expect(Math.hypot(u.x - 70.5, u.y - 62.5)).toBeLessThan(5);
  });

  it('keep the pace of the slowest unit: horsemen do not ride off and leave the engines', () => {
    const world = emptyWorld(flatMap());
    const a = army(world);
    const all = [...a.heavy, ...a.ranged, ...a.siege, ...a.cav];
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'move', units: all.map((u) => u.id), to: { x: 100.5, y: 62.5 } });
    s.run(20 * 12);
    // halfway there, still a block
    const cx = mean(a.cav, (u) => u.x);
    const gx = mean(a.siege, (u) => u.x);
    expect(cx - gx).toBeLessThan(5);
    expect(gx).toBeGreaterThan(30);
    const xs = all.map((u) => u.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(8);
    // and moving at about the siege engines' speed
    const v = mean(all, (u) => u.mvx);
    expect(v).toBeGreaterThan(UNIT_DEFS.siege.speed * 0.8);
    expect(v).toBeLessThan(UNIT_DEFS.siege.speed * 1.25);
  });

  it('are given to each layer apart: a mixed order forms ships and troops separately', () => {
    const map = flatMap();
    paint(map, 60, 40, 90, 70, T_WATER);
    const world = emptyWorld(map);
    const ships = [spawnUnit(world, 0, 'warship', 70.5, 50.5, 6), spawnUnit(world, 0, 'warship', 72.5, 50.5, 6)];
    const men = [spawnUnit(world, 0, 'light', 40.5, 50.5), spawnUnit(world, 0, 'light', 41.5, 50.5)];
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'move', units: [...ships, ...men].map((u) => u.id), to: { x: 61.5, y: 55.5 } });
    s.step();
    const f = (u: Unit) => (u.order.type === 'move' ? u.order.form : undefined);
    expect(f(ships[0] as Unit)?.key).toBe(f(ships[1] as Unit)?.key);
    expect(f(men[0] as Unit)?.key).not.toBe(f(ships[0] as Unit)?.key);
    // the troops' places are on dry land
    for (const u of men) {
      const slot = f(u);
      expect(slot).toBeDefined();
      if (slot) expect(world.passable[Math.floor(slot.sy) * 128 + Math.floor(slot.sx)]).toBe(1);
    }
  });
});

describe('momentum', () => {
  it('a ship gathers way slowly and coasts to a stop at its mark', () => {
    const map = flatMap();
    paint(map, 30, 30, 100, 90, T_WATER);
    const world = emptyWorld(map);
    const ship = spawnUnit(world, 0, 'battleship', 40.5, 60.5, 6);
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'move', units: [ship.id], to: { x: 60.5, y: 60.5 } });
    s.step();
    s.step();
    expect(Math.hypot(ship.mvx, ship.mvy)).toBeLessThanOrEqual(UNIT_ACCEL.battleship * DT * 2 + 1e-9);
    let maxX = 0;
    for (let i = 0; i < 20 * 30; i++) {
      s.step();
      maxX = Math.max(maxX, ship.x);
    }
    expect(ship.order.type).toBe('idle');
    expect(Math.abs(ship.x - 60.5)).toBeLessThan(0.6);
    expect(maxX).toBeLessThan(61.2); // no great overshoot
  });

  it('a soldier is at a run almost at once', () => {
    const world = emptyWorld(flatMap());
    const u = spawnUnit(world, 0, 'light', 40.5, 60.5);
    const s = new Session({ seed: 1, players: [] }, world);
    s.issue(0, { kind: 'move', units: [u.id], to: { x: 60.5, y: 60.5 } });
    s.run(6);
    expect(u.mvx).toBeCloseTo(UNIT_DEFS.light.speed, 5);
  });
});
