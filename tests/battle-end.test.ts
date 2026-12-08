import { describe, expect, it } from 'vitest';
import { captureCity } from '../src/sim/buildings/cities';
import { TICK_RATE, UNIT_DEFS } from '../src/sim/config';
import { loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { updateVictory } from '../src/sim/victory';
import { getBuilding, removeEntity, spawnUnit, type Unit, type World } from '../src/sim/world';
import { battleSetup } from './helpers';

const units = (w: World, owner: number) => [...w.entities.values()].filter((e): e is Unit => e.type === 'unit' && e.owner === owner);
const removeMilitary = (w: World, owner: number) => {
  for (const u of units(w, owner)) if (UNIT_DEFS[u.kind].military) removeEntity(w, u.id);
};

describe('how a battle ends', () => {
  it("the attacker wins by taking the defender's city", () => {
    const s = new Session(battleSetup());
    captureCity(s.world, getBuilding(s.world, s.world.battle!.city)!, 0);
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 0, reason: 'taken' });
  });

  it("the defender wins by taking the attacker's camp", () => {
    const s = new Session(battleSetup());
    captureCity(s.world, getBuilding(s.world, s.world.battle!.camp)!, 1);
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'taken' });
  });

  it('an attacker with no military units left loses at once; a defender without an army fights on', () => {
    const s = new Session(battleSetup());
    removeMilitary(s.world, 0);
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'routed' });
    const t = new Session(battleSetup());
    removeMilitary(t.world, 1);
    t.step();
    expect(t.world.victory.winner).toBe(-1);
  });

  it('an attacker whose starting army is gone but has levies fights on', () => {
    const s = new Session(battleSetup());
    for (const v of s.world.battle!.veterans) if (v.owner === 0) removeEntity(s.world, v.id);
    const camp = getBuilding(s.world, s.world.battle!.camp)!;
    spawnUnit(s.world, 0, 'light', camp.tx + 5.5, camp.ty + 5.5, 2);
    s.step();
    expect(s.world.victory.winner).toBe(-1);
  });

  it('when time runs out the defender holds, in both goals', () => {
    for (const [goal, limit] of [['conquest', 2400], ['defence', 1800]] as const) {
      const early = new Session(battleSetup({ goal, limit }));
      early.world.tick = limit * TICK_RATE - 2;
      early.step();
      expect(early.world.victory.winner).toBe(-1);
      const s = new Session(battleSetup({ goal, limit }));
      s.world.tick = limit * TICK_RATE - 1;
      s.step();
      expect(s.world.victory).toMatchObject({ winner: 1, reason: 'held' });
    }
  });

  it('Retreat counts as a loss for the side that retreats', () => {
    const s = new Session(battleSetup());
    expect(s.issue(0, { kind: 'retreat' }).ok).toBe(true);
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'retreat' });
    expect(s.world.battle!.retreated).toBe(0);
    expect(s.issue(1, { kind: 'retreat' })).toEqual({ ok: false, reason: 'The battle is over' });
    const normal = new Session({ seed: 3, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'legion' }] });
    expect(normal.issue(0, { kind: 'retreat' })).toEqual({ ok: false, reason: 'Retreat is only for campaign battles' });
  });

  it('no territorial win and no elimination rules in a battle', () => {
    const s = new Session(battleSetup());
    s.world.players[0]!.territory = s.world.landTiles;
    updateVictory(s.world);
    expect(s.world.victory).toMatchObject({ winner: -1, territorialHolder: -1 });
    // the attacker's camp and citizens gone: the battle is lost by the camp, and nobody is "eliminated"
    for (const u of units(s.world, 0)) if (u.kind === 'citizen') removeEntity(s.world, u.id);
    removeEntity(s.world, s.world.battle!.camp);
    s.step();
    expect(s.world.victory).toMatchObject({ winner: 1, reason: 'taken' });
    expect(s.world.players.some((p) => p.eliminated)).toBe(false);
  });

  it('a battle saved partway ends the same way', () => {
    const s = new Session(battleSetup());
    s.run(600);
    const back = loadGame(saveGame(s));
    for (const t of [s, back]) {
      captureCity(t.world, getBuilding(t.world, t.world.battle!.city)!, 0);
      t.step();
    }
    expect(back.world.victory).toEqual(s.world.victory);
    expect(s.world.victory.reason).toBe('taken');
  });

  it('ages cannot be advanced in a battle', () => {
    const s = new Session(battleSetup());
    expect(s.issue(0, { kind: 'advanceAge' })).toEqual({ ok: false, reason: 'Ages are researched on the campaign map' });
  });
});
