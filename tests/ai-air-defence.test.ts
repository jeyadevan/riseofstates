import { describe, expect, it } from 'vitest';
import { countsTowardArmy, runAi } from '../src/sim/ai/brain';
import { validateCommand, type Command } from '../src/sim/commands';
import { AI_DIFFICULTY } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { Borders } from '../src/sim/territory/borders';
import type { UnitKind } from '../src/sim/types';
import { createWorld, placeBuilding, spawnUnit, type Unit, type World } from '../src/sim/world';
import { flatMap } from './helpers';

/** An AI (player 0) at `age` with a city, a library, a barracks and a siege works, and a rival city far off. */
function aiWorld(age: number): World {
  const world = createWorld({
    seed: 1,
    map: flatMap(),
    empty: true,
    sandbox: true,
    players: [
      { name: 'AI', nation: 'builders', ai: 'normal' },
      { name: 'Rival', nation: 'legion' },
    ],
  });
  world.explored[0]?.fill(1);
  for (const p of world.players) {
    p.age = age as typeof p.age;
    p.research.military = age;
    p.stored = { food: 9000, timber: 9000, metal: 9000, knowledge: 9000, oil: 9000 };
  }
  placeBuilding(world, 0, 'city', 21, 21, true);
  placeBuilding(world, 0, 'library', 26, 21, true);
  placeBuilding(world, 0, 'barracks', 21, 26, true);
  placeBuilding(world, 0, 'siegeWorks', 26, 26, true);
  for (let k = 0; k < 10; k++) spawnUnit(world, 0, 'citizen', 20.5 + k * 0.8, 30.5);
  placeBuilding(world, 1, 'city', 104, 104, true);
  Borders.recompute(world);
  return world;
}

function many(world: World, owner: number, kind: UnitKind, n: number, x: number, y: number): Unit[] {
  return Array.from({ length: n }, (_, i) => spawnUnit(world, owner, kind, x + (i % 8) * 1.1, y + Math.floor(i / 8) * 1.1, world.players[owner]!.age));
}

/** The commands the AI gives in one turn. */
function turn(world: World): Command[] {
  const out: Command[] = [];
  runAi(world, 0, (cmd) => {
    out.push(cmd);
    return validateCommand(world, 0, cmd);
  });
  return out;
}

/** The AI's SAM sites (built or begun) after it plays `minutes` on its own. */
function samSitesAfter(world: World, minutes: number): number {
  const s = new Session({ seed: 1, players: [] }, world);
  for (let i = 0; i < minutes * 60 * 20; i++) s.step();
  return world.ids.map((id) => world.entities.get(id)).filter((e) => e?.type === 'building' && e.kind === 'samSite' && e.owner === 0).length;
}

const trainsAA = (cmds: Command[]) => cmds.filter((c) => c.kind === 'train' && c.unit === 'antiAir').length;

describe('the AI and air defence', () => {
  it('trains anti-aircraft at the Siege Works when the enemy has aircraft', () => {
    const world = aiWorld(5);
    many(world, 1, 'fighter', 4, 100, 100);
    expect(trainsAA(turn(world))).toBe(1);
  });

  it('trains about one per two enemy aircraft, at most 6', () => {
    const few = aiWorld(5);
    many(few, 1, 'fighter', 4, 100, 100);
    many(few, 0, 'antiAir', 2, 30, 30);
    expect(trainsAA(turn(few))).toBe(0);
    const swarm = aiWorld(5);
    many(swarm, 1, 'fighter', 20, 100, 100);
    many(swarm, 0, 'antiAir', 6, 30, 30);
    expect(trainsAA(turn(swarm))).toBe(0);
  });

  it('trains none when the enemy has no aircraft', () => {
    expect(trainsAA(turn(aiWorld(5)))).toBe(0);
  });

  it('builds a SAM site in the Modern age once the enemy has aircraft or an airfield', () => {
    const world = aiWorld(6);
    placeBuilding(world, 1, 'airfield', 98, 104, true);
    expect(samSitesAfter(world, 2)).toBe(1);
  });

  it('builds no SAM site while the enemy has no aircraft and no airfield', () => {
    expect(samSitesAfter(aiWorld(6), 2)).toBe(0);
  });

  it('puts its SAM site by its home city, not its newest', () => {
    const world = aiWorld(6);
    placeBuilding(world, 0, 'city', 60, 21, true);
    Borders.recompute(world);
    placeBuilding(world, 1, 'airfield', 98, 104, true);
    expect(samSitesAfter(world, 2)).toBe(1);
    const site = world.ids.map((id) => world.entities.get(id)).find((e) => e?.type === 'building' && e.kind === 'samSite')!;
    if (site.type !== 'building') throw new Error('no site');
    expect(Math.hypot(site.tx - 21, site.ty - 21)).toBeLessThan(Math.hypot(site.tx - 60, site.ty - 21));
  });

  it('builds only one SAM site', () => {
    const world = aiWorld(6);
    placeBuilding(world, 1, 'airfield', 98, 104, true);
    placeBuilding(world, 0, 'samSite', 30, 21, true);
    expect(samSitesAfter(world, 2)).toBe(1);
  });

  it('anti-aircraft do not count toward the army', () => {
    const world = aiWorld(6);
    expect(countsTowardArmy(spawnUnit(world, 0, 'antiAir', 30, 30, 6))).toBe(false);
    expect(countsTowardArmy(spawnUnit(world, 0, 'heavy', 30, 31, 6))).toBe(true);
  });

  it('anti-aircraft march with the army when it attacks', () => {
    const world = aiWorld(6);
    const target = AI_DIFFICULTY.normal.armyBase + AI_DIFFICULTY.normal.armyPerAge * 6;
    many(world, 0, 'heavy', target, 34, 34);
    const aa = many(world, 0, 'antiAir', 2, 34, 44);
    const attack = turn(world).find((c) => c.kind === 'attackMove');
    expect(attack).toBeDefined();
    const sent = attack?.kind === 'attackMove' ? attack.units : [];
    expect(aa.every((u) => sent.includes(u.id))).toBe(true);
  });

  it('waits for its full ground army: anti-aircraft do not make up the numbers', () => {
    const world = aiWorld(6);
    const target = AI_DIFFICULTY.normal.armyBase + AI_DIFFICULTY.normal.armyPerAge * 6;
    many(world, 0, 'heavy', target - 1, 34, 34);
    many(world, 0, 'antiAir', 4, 34, 44);
    expect(turn(world).some((c) => c.kind === 'attackMove')).toBe(false);
  });

  it("does not take the enemy's anti-aircraft for an army: guns that cannot hit its troops do not hold it back", () => {
    const world = aiWorld(6);
    const target = AI_DIFFICULTY.normal.armyBase + AI_DIFFICULTY.normal.armyPerAge * 6;
    many(world, 0, 'heavy', target, 34, 34);
    many(world, 1, 'antiAir', 40, 96, 96);
    expect(turn(world).some((c) => c.kind === 'attackMove')).toBe(true);
  });
});
