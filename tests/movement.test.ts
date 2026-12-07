import { describe, expect, it } from 'vitest';
import { UNIT_DEFS } from '../src/sim/config';
import { generateMap } from '../src/sim/map/generate';
import { T_MOUNTAIN, T_WATER } from '../src/sim/map/tiles';
import { replay, Session } from '../src/sim/session';
import { PathFinder } from '../src/sim/units/pathfinding';
import { spawnUnit, type Unit } from '../src/sim/world';
import { emptyWorld, flatMap, paint, positionsHash } from './helpers';

function units(session: Session): Unit[] {
  const out: Unit[] = [];
  for (const id of session.world.ids) {
    const e = session.world.entities.get(id);
    if (e && e.type === 'unit') out.push(e);
  }
  return out;
}

describe('group movement', () => {
  it('200 units ordered to one point arrive without overlapping or sticking to terrain', () => {
    const map = flatMap();
    // A mountain wall with two gaps, and a lake, between the army and the goal.
    paint(map, 60, 10, 62, 117, T_MOUNTAIN);
    paint(map, 60, 40, 62, 45, 0);
    paint(map, 60, 82, 62, 87, 0);
    paint(map, 75, 55, 80, 62, T_WATER);
    const world = emptyWorld(map);
    const session = new Session({ seed: 1, players: [] }, world);
    const ids: number[] = [];
    for (let i = 0; i < 200; i++) {
      const u = spawnUnit(world, 0, 'light', 20 + (i % 20) * 1.0 + 0.5, 50 + Math.floor(i / 20) * 1.0 + 0.5);
      ids.push(u.id);
    }
    const goal = { x: 92.5, y: 64.5 };
    expect(session.issue(0, { kind: 'move', units: ids, to: goal }).ok).toBe(true);

    session.step(); // the order applies on the next tick
    let t = 0;
    while (t < 20 * 180 && units(session).some((u) => u.order.type !== 'idle')) {
      session.step();
      t++;
    }
    session.run(100); // let separation settle

    const all = units(session);
    expect(all.every((u) => u.order.type === 'idle')).toBe(true);
    // nobody stuck behind the wall or inside terrain
    for (const u of all) {
      expect(world.passable[Math.floor(u.y) * map.width + Math.floor(u.x)]).toBe(1);
      expect(u.x).toBeGreaterThan(63);
      expect(Math.hypot(u.x - goal.x, u.y - goal.y)).toBeLessThan(14);
    }
    // no overlaps
    let worst = Infinity;
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i] as Unit;
        const b = all[j] as Unit;
        const ratio = Math.hypot(a.x - b.x, a.y - b.y) / (UNIT_DEFS[a.kind].radius + UNIT_DEFS[b.kind].radius);
        worst = Math.min(worst, ratio);
      }
    expect(worst).toBeGreaterThanOrEqual(0.9);
  });

  it('a single unit uses A* around an obstacle and arrives', () => {
    const map = flatMap();
    paint(map, 50, 20, 52, 100, T_MOUNTAIN);
    const world = emptyWorld(map);
    const session = new Session({ seed: 1, players: [] }, world);
    const u = spawnUnit(world, 0, 'heavy', 40.5, 60.5);
    session.issue(0, { kind: 'move', units: [u.id], to: { x: 70.5, y: 60.5 } });
    session.run(20 * 60);
    expect(u.order.type).toBe('idle');
    expect(Math.hypot(u.x - 70.5, u.y - 60.5)).toBeLessThan(0.5);
  });
});

describe('pathfinding performance', () => {
  // forest blocks troops, so a route across the map winds round woods: allow 3 ms
  it('A* finds a 128-tile route in under 3 ms', () => {
    const map = generateMap(42);
    const world = emptyWorld(map);
    const pf = new PathFinder(map.width, map.height);
    const out: number[] = [];
    const [a, b] = map.starts;
    const start = a!.ty * map.width + a!.tx; // starts always exist on a generated map
    const goal = b!.ty * map.width + b!.tx;
    for (let i = 0; i < 5; i++) pf.find(world.passable, start, goal, out); // warm up the JIT
    const times: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t0 = process.hrtime.bigint();
      const ok = pf.find(world.passable, start, goal, out);
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
      expect(ok).toBe(true);
    }
    expect(out.length).toBeGreaterThanOrEqual(80);
    // the fastest of 30 runs: the long AI matches share the CPU while this runs, and only slow it down
    expect(Math.min(...times)).toBeLessThan(3);

    // straight 128-tile route across an open map
    const flat = emptyWorld(flatMap());
    const times2: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t0 = process.hrtime.bigint();
      pf.find(flat.passable, 64 * 128, 64 * 128 + 127, out);
      times2.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    expect(out.length).toBe(127);
    expect(Math.min(...times2)).toBeLessThan(2);
  });
});

describe('determinism', () => {
  function scripted() {
    const map = generateMap(7);
    const setup = { seed: 7, map, players: [{ name: 'A', nation: 'legion' as const }, { name: 'B', nation: 'traders' as const }] };
    const session = new Session(setup);
    const w = session.world;
    const extra: number[] = [];
    for (let i = 0; i < 40; i++) extra.push(spawnUnit(w, 0, i % 2 ? 'cavalry' : 'heavy', 30 + (i % 8), 30 + Math.floor(i / 8)).id);
    // the extra units are part of the setup for replay purposes; recreate them identically
    for (let t = 0; t < 900; t++) {
      if (t === 0) session.issue(0, { kind: 'move', units: extra, to: { x: 64.5, y: 64.5 } });
      if (t === 200) session.issue(0, { kind: 'move', units: extra.slice(0, 10), to: { x: 40.5, y: 80.5 } });
      if (t === 450) session.issue(0, { kind: 'stop', units: extra.slice(10, 20) });
      if (t === 500) session.issue(0, { kind: 'move', units: [extra[3]!], to: { x: 100.5, y: 100.5 } }); // index exists
      session.step();
    }
    return session;
  }

  it('same seed + same command log = identical final positions', () => {
    const a = scripted();
    const b = scripted();
    expect(positionsHash(a.world)).toBe(positionsHash(b.world));
    expect(a.log.length).toBe(4);
  });

  it('replaying the log from setup reproduces the world', () => {
    const map = generateMap(3);
    const setup = { seed: 3, map, players: [{ name: 'A', nation: 'legion' as const }, { name: 'B', nation: 'builders' as const }] };
    const s = new Session(setup);
    const mine = s.world.ids.filter((id) => s.world.entities.get(id)?.type === 'unit' && s.world.entities.get(id)?.owner === 0);
    s.issue(0, { kind: 'move', units: mine, to: { x: 50.5, y: 40.5 } });
    s.run(300);
    s.issue(0, { kind: 'move', units: mine.slice(0, 2), to: { x: 30.5, y: 60.5 } });
    s.run(300);
    const r = replay(setup, s.log, s.world.tick);
    expect(positionsHash(r)).toBe(positionsHash(s.world));
  });
});
