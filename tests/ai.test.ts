import { describe, expect, it } from 'vitest';
import { aiState, runAi } from '../src/sim/ai/brain';
import { validateCommand } from '../src/sim/commands';
import { replay, Session } from '../src/sim/session';
import type { AiDifficulty, NationKind, PlayerId } from '../src/sim/types';
import { buildingCenter, citiesOf, landRegionAt, type WorldSetup } from '../src/sim/world';
import { positionsHash } from './helpers';

const MINUTE = 20 * 60;

function setup(seed: number, aiSlot: PlayerId, opts: { sandbox?: boolean; ai?: AiDifficulty; nation?: NationKind } = {}): WorldSetup {
  const ai = { name: 'AI', nation: opts.nation ?? 'legion', ai: opts.ai ?? 'normal' } as const;
  const human = { name: 'Human', nation: 'traders' } as const;
  return { seed, sandbox: opts.sandbox ?? false, players: aiSlot === 0 ? [ai, human] : [human, ai] };
}

describe('AI opponent', () => {
  it.each([
    [7, 1, 'legion'],
    [42, 1, 'builders'],
    [3, 0, 'traders'],
  ] as const)('reaches the Medieval Age unassisted in under 15 minutes (seed %i, slot %i, %s)', (seed, slot, nation) => {
    // Sandbox: a passive opponent cannot end the game early, and nothing helps the AI.
    const s = new Session(setup(seed, slot, { sandbox: true, nation }));
    const me = s.world.players[slot]!;
    while (me.age < 2 && s.world.tick < 15 * MINUTE) s.step();
    expect(me.age).toBeGreaterThanOrEqual(2);
    expect(s.world.tick).toBeLessThan(15 * MINUTE);
  });

  it('survives 10 minutes against a passive human', () => {
    const s = new Session(setup(11, 1));
    s.run(10 * MINUTE);
    const ai = s.world.players[1]!;
    expect(ai.eliminated).toBe(false);
    expect(citiesOf(s.world, 1).length).toBeGreaterThanOrEqual(1);
    expect(s.world.victory.winner).toBe(-1);
    // It did more than survive: it grew.
    expect(ai.age).toBeGreaterThanOrEqual(1);
    expect(ai.pop).toBeGreaterThan(15);
  });

  it('never issues an illegal command, checked by the UI validator (AI vs AI, 20 minutes)', () => {
    const cfg: WorldSetup = {
      seed: 5,
      players: [
        { name: 'Hard', nation: 'builders', ai: 'hard' },
        { name: 'Normal', nation: 'legion', ai: 'normal' },
      ],
    };
    const s = new Session(cfg);
    let checked = 0;
    let illegal = 0;
    // Drive the AIs by hand so each command is checked by the validator against
    // the same world state the UI would see when issuing it.
    const step = (): void => {
      for (const p of s.world.players)
        runAi(s.world, p.id, (cmd) => {
          checked++;
          if (!validateCommand(s.world, p.id, cmd).ok) illegal++;
          return s.issue(p.id, cmd);
        });
      s.step();
    };
    for (let i = 0; i < 20 * MINUTE && s.world.victory.winner < 0; i++) step();
    expect(checked).toBeGreaterThan(200);
    expect(illegal).toBe(0);
    for (const p of s.world.players) {
      expect(aiState(s.world, p.id).refused).toBe(0);
      expect(s.world.stats.rejected[p.id]).toBe(0); // still valid when the tick applied it
    }
    // AI matches are deterministic: the command log alone reproduces the world.
    const again = replay(cfg, s.log, s.world.tick);
    expect(positionsHash(again)).toBe(positionsHash(s.world));
  });

  it('does not sit at home against an equal army: two normal AIs fight it out to a winner', () => {
    const s = new Session({
      seed: 3,
      players: [
        { name: 'A', nation: 'traders', ai: 'normal' },
        { name: 'B', nation: 'legion', ai: 'normal' },
      ],
    });
    while (s.world.victory.winner < 0 && s.world.tick < 50 * MINUTE) s.run(MINUTE);
    expect(s.world.victory.winner).toBeGreaterThanOrEqual(0);
  }, 300000);

  it('on islands it builds a harbour and transports, settles other islands and invades over the sea to a winner', () => {
    const s = new Session({
      seed: 7,
      mapKind: 'islands',
      players: [
        { name: 'A', nation: 'traders', ai: 'normal' },
        { name: 'B', nation: 'legion', ai: 'normal' },
      ],
    });
    const w = s.world;
    const homes = w.starts.map((st) => landRegionAt(w, st.tx + 0.5, st.ty + 0.5));
    let shipped = false;
    let colony = false;
    while (w.victory.winner < 0 && w.tick < 60 * MINUTE) {
      s.run(MINUTE);
      for (const id of w.ids) {
        const e = w.entities.get(id);
        if (e && e.type === 'unit' && e.garrisonedIn && w.entities.get(e.garrisonedIn)?.type === 'unit') shipped = true;
        if (e && e.type === 'building' && e.kind === 'city' && e.progress >= 1) {
          const c = buildingCenter(e);
          if (!homes.includes(landRegionAt(w, c.x, c.y))) colony = true;
        }
      }
    }
    expect(shipped).toBe(true);
    expect(colony).toBe(true);
    expect(s.world.victory.winner).toBeGreaterThanOrEqual(0);
  }, 300000);
});
