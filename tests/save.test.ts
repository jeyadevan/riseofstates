import { describe, expect, it } from 'vitest';
import { hashWorld, loadGame, saveGame } from '../src/sim/save';
import { replay, Session } from '../src/sim/session';
import type { WorldSetup } from '../src/sim/world';
import { flatMap, paint, T_MOUNTAIN } from './helpers';

const MINUTE = 20 * 60;

/** A live match: a human with some orders against an AI, a few minutes in. */
function liveMatch(): Session {
  const setup: WorldSetup = {
    seed: 21,
    players: [
      { name: 'You', nation: 'traders' },
      { name: 'Rival', nation: 'legion', ai: 'hard' },
    ],
  };
  const s = new Session(setup);
  s.run(30);
  // The human sends their starting soldier and two citizens somewhere.
  const mine = s.world.ids.map((id) => s.world.entities.get(id)).filter((e) => e && e.type === 'unit' && e.owner === 0);
  s.issue(0, { kind: 'move', units: mine.slice(0, 3).map((u) => u!.id), to: { x: 40.5, y: 30.5 } }); // ids from the live world
  s.run(3 * MINUTE);
  s.issue(0, { kind: 'research', track: 'commerce' }); // left pending at save time
  return s;
}

describe('save and load', () => {
  it('a save reloaded produces an identical world hash', () => {
    const s = liveMatch();
    const before = hashWorld(s.world);
    const loaded = loadGame(saveGame(s));
    expect(hashWorld(loaded.world)).toBe(before);
    expect(loaded.world.tick).toBe(s.world.tick);
  });

  it('the reloaded match plays on identically (derived state and caches rebuilt)', () => {
    const s = liveMatch();
    const loaded = loadGame(saveGame(s));
    s.run(2 * MINUTE);
    loaded.run(2 * MINUTE);
    expect(hashWorld(loaded.world)).toBe(hashWorld(s.world));
    expect(loaded.log.length).toBe(s.log.length);
  });

  it('the saved command log replays from the setup to the same world', () => {
    const s = liveMatch();
    s.step(); // flush the pending command into the log
    const loaded = loadGame(saveGame(s));
    expect(hashWorld(replay(loaded.setup, loaded.log, loaded.world.tick))).toBe(hashWorld(s.world));
  });

  it('round-trips a custom map, non-finite numbers and the derived grids', () => {
    const map = flatMap(48, 48);
    paint(map, 10, 10, 14, 30, T_MOUNTAIN);
    const s = new Session({ seed: 2, map, sandbox: true, players: [{ name: 'A', nation: 'builders' }, { name: 'B', nation: 'traders' }] });
    s.run(5);
    const loaded = loadGame(saveGame(s));
    expect(Array.from(loaded.world.map.terrain)).toEqual(Array.from(s.world.map.terrain));
    expect(Array.from(loaded.world.passable)).toEqual(Array.from(s.world.passable));
    expect(Array.from(loaded.world.buildingAt)).toEqual(Array.from(s.world.buildingAt));
    expect(Array.from(loaded.world.owner)).toEqual(Array.from(s.world.owner));
    const unit = [...loaded.world.entities.values()].find((e) => e.type === 'unit');
    expect(unit && unit.type === 'unit' && unit.bestDist).toBe(Infinity); // idle units keep the Infinity sentinel
    expect(hashWorld(loaded.world)).toBe(hashWorld(s.world));
  });

  it('the hash notices any change to the state', () => {
    const s = liveMatch();
    const h = hashWorld(s.world);
    s.world.players[1]!.stored.food += 0.001; // player 1 exists
    expect(hashWorld(s.world)).not.toBe(h);
  });

  it('refuses a file that is not a save, or from another version, with a reason', () => {
    expect(() => loadGame('{"hello":1}')).toThrow(/not a Rise of States save/);
    const text = saveGame(liveMatch()).replace('"version":1', '"version":999');
    expect(() => loadGame(text)).toThrow(/version 999/);
  });
});
