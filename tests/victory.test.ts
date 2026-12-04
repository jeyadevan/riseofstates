import { describe, expect, it } from 'vitest';
import { validateCommand } from '../src/sim/commands';
import { Session } from '../src/sim/session';
import { Borders } from '../src/sim/territory/borders';
import { territorialTimeLeft, territoryFraction } from '../src/sim/victory';
import { placeBuilding, removeEntity, spawnUnit, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

describe('conquest', () => {
  it('a player with no cities and no citizens is eliminated, and the last one standing wins', () => {
    const world = emptyWorld(flatMap(), undefined, false);
    placeBuilding(world, 0, 'city', 20, 20, true);
    const enemyCity = placeBuilding(world, 1, 'city', 90, 90, true);
    const enemyCitizen = spawnUnit(world, 1, 'citizen', 95.5, 95.5);
    spawnUnit(world, 1, 'heavy', 96.5, 96.5); // an army alone does not keep you alive
    const s = new Session({ seed: 1, players: [] }, world);
    s.run(20);
    expect(world.victory.winner).toBe(-1);

    removeEntity(world, enemyCity.id); // scripted: the city is gone…
    s.run(20);
    expect(world.players[1]!.eliminated).toBe(false); // …but a citizen remains

    removeEntity(world, enemyCitizen.id);
    s.step();
    expect(world.players[1]!.eliminated).toBe(true); // player 1 exists
    expect(world.victory.winner).toBe(0);
    expect(world.victory.reason).toBe('conquest');
    expect(validateCommand(world, 0, { kind: 'research', track: 'civics' }).ok).toBe(false); // game over
  });

  it('losing a city to capture is survivable while another city stands', () => {
    const world = emptyWorld(flatMap(), undefined, false);
    placeBuilding(world, 0, 'city', 20, 20, true);
    const a = placeBuilding(world, 1, 'city', 90, 90, true);
    placeBuilding(world, 1, 'city', 60, 100, true);
    const s = new Session({ seed: 1, players: [] }, world);
    a.owner = 0; // as if captured
    world.bordersDirty = true;
    s.run(20);
    expect(world.players[1]!.eliminated).toBe(false); // player 1 exists
    expect(world.victory.winner).toBe(-1);
  });
});

describe('territorial victory', () => {
  /** A 24×24 map: one central city covers most of it. */
  function small(): { world: World; s: Session } {
    const world = emptyWorld(flatMap(24, 24), undefined, false);
    placeBuilding(world, 0, 'city', 10, 10, true);
    spawnUnit(world, 1, 'citizen', 1.5, 22.5); // player 1 alive, landless
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    return { world, s };
  }

  it('holding ≥ 70% of land for 3 minutes wins', () => {
    const { world, s } = small();
    expect(territoryFraction(world, 0)).toBeGreaterThanOrEqual(0.7);
    expect(world.victory.territorialHolder).toBe(0);
    s.run(20 * 179);
    expect(world.victory.winner).toBe(-1);
    expect(territorialTimeLeft(world)).toBeCloseTo(1, 0);
    s.run(20 * 2);
    expect(world.victory.winner).toBe(0);
    expect(world.victory.reason).toBe('territorial');
  });

  it('the countdown resets when territory drops below 70%', () => {
    const { world, s } = small();
    s.run(20 * 120);
    expect(world.victory.territorialTime).toBeGreaterThan(119);
    // A rival city appears in the corner and takes a slice of the land.
    placeBuilding(world, 1, 'city', 0, 0, true);
    Borders.recompute(world);
    expect(territoryFraction(world, 0)).toBeLessThan(0.7);
    s.step();
    expect(world.victory.territorialHolder).toBe(-1);
    expect(world.victory.territorialTime).toBe(0);
    s.run(20 * 200);
    expect(world.victory.winner).toBe(-1);
  });

  it('reclaiming 70% restarts the full three minutes', () => {
    const { world, s } = small();
    s.run(20 * 150);
    const rival = placeBuilding(world, 1, 'city', 0, 0, true);
    Borders.recompute(world);
    s.run(20);
    removeEntity(world, rival.id);
    Borders.recompute(world);
    s.run(20 * 60);
    expect(world.victory.winner).toBe(-1); // 150 s earlier does not count
    expect(world.victory.territorialTime).toBeCloseTo(60, 0);
  });
});
