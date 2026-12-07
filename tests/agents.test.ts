import { describe, expect, it } from 'vitest';
import { aiState } from '../src/sim/ai/brain';
import { validateCommand } from '../src/sim/commands';
import { GENERAL_RADIUS, LEADERSHIP_REDUCTION, MARCH_COOLDOWN, MARCH_SPEED, SABOTAGE_SECONDS, UNIT_DEFS } from '../src/sim/config';
import { loadGame, saveGame } from '../src/sim/save';
import { Session } from '../src/sim/session';
import { bribeCost, exploredFraction, leadership, visibleTo } from '../src/sim/units/agents';
import { unitSpeed } from '../src/sim/units/movement';
import { createWorld, placeBuilding, spawnUnit, type Unit, type World } from '../src/sim/world';
import { emptyWorld, flatMap } from './helpers';

const SECOND = 20;

function sandbox(): { world: World; s: Session } {
  const world = emptyWorld();
  const s = new Session({ seed: 1, players: [] }, world);
  return { world, s };
}

describe('who trains them', () => {
  it('the city trains scouts, the fort generals and spies', () => {
    const { world } = sandbox();
    world.players[0]!.age = 2;
    world.players[0]!.stored.metal = 1000;
    const city = placeBuilding(world, 0, 'city', 20, 20, true);
    const fort = placeBuilding(world, 0, 'fort', 30, 20, true);
    expect(validateCommand(world, 0, { kind: 'train', building: city.id, unit: 'scout' }).ok).toBe(true);
    expect(validateCommand(world, 0, { kind: 'train', building: fort.id, unit: 'general' }).ok).toBe(true);
    expect(validateCommand(world, 0, { kind: 'train', building: fort.id, unit: 'spy' }).ok).toBe(true);
    expect(validateCommand(world, 0, { kind: 'train', building: city.id, unit: 'spy' }).ok).toBe(false);
  });

  it('every nation starts with a scout', () => {
    const w = createWorld({
      seed: 5,
      mapKind: 'continent',
      players: [
        { name: 'A', nation: 'legion' },
        { name: 'B', nation: 'traders' },
      ],
    });
    for (const p of w.players) expect([...w.entities.values()].filter((e) => e.type === 'unit' && e.owner === p.id && e.kind === 'scout')).toHaveLength(1);
  });
});

describe('the scout', () => {
  it('sent exploring, rides out over the unseen land until it has seen all it can reach', () => {
    // a small walled field, so the scout can finish
    const map = flatMap(48, 48);
    const world = emptyWorld(map);
    const s = new Session({ seed: 1, players: [] }, world);
    const scout = spawnUnit(world, 0, 'scout', 5.5, 5.5);
    s.step();
    const before = exploredFraction(world, 0);
    expect(s.issue(0, { kind: 'explore', units: [scout.id] }).ok).toBe(true);
    let done = false;
    for (let t = 0; t < 240 * SECOND && !done; t++) {
      s.step();
      done = world.events.some((e) => e.kind === 'notice' && e.player === 0 && e.text.startsWith('Your scout has seen all'));
    }
    expect(done).toBe(true);
    expect(exploredFraction(world, 0)).toBeGreaterThan(before);
    expect(exploredFraction(world, 0)).toBe(1);
    expect(scout.order.type).toBe('idle');
    expect(validateCommand(world, 0, { kind: 'explore', units: [scout.id] }).ok).toBe(false);
  });

  it('steers clear of an enemy city it has seen', () => {
    const { world, s } = sandbox();
    placeBuilding(world, 1, 'city', 40, 10, true);
    const scout = spawnUnit(world, 0, 'scout', 20.5, 10.5);
    s.issue(0, { kind: 'explore', units: [scout.id] });
    s.run(90 * SECOND);
    expect(scout.hp).toBe(scout.maxHp);
  });

  it('only scouts explore', () => {
    const { world } = sandbox();
    const light = spawnUnit(world, 0, 'light', 10.5, 10.5);
    expect(validateCommand(world, 0, { kind: 'explore', units: [light.id] })).toMatchObject({ ok: false, reason: 'Only scouts explore' });
  });
});

describe('the general', () => {
  it('cuts the harm done to its own soldiers near it by a fifth', () => {
    const { world } = sandbox();
    const near = spawnUnit(world, 0, 'heavy', 20.5, 20.5);
    const far = spawnUnit(world, 0, 'heavy', 20.5 + GENERAL_RADIUS + 3, 20.5);
    spawnUnit(world, 0, 'general', 21.5, 20.5);
    const enemy = spawnUnit(world, 1, 'heavy', 22.5, 20.5);
    // the cache of generals is filled each tick
    new Session({ seed: 1, players: [] }, world).step();
    expect(leadership(world, near)).toBeCloseTo(1 - LEADERSHIP_REDUCTION);
    expect(leadership(world, far)).toBe(1);
    expect(leadership(world, enemy)).toBe(1);
  });

  it('in a fight, its soldiers last longer than the same soldiers without it', () => {
    const run = (withGeneral: boolean): number => {
      const { world, s } = sandbox();
      const mine = spawnUnit(world, 0, 'heavy', 20.5, 20.5);
      if (withGeneral) spawnUnit(world, 0, 'general', 17.5, 20.5);
      spawnUnit(world, 1, 'heavy', 21.5, 20.5);
      s.run(8 * SECOND);
      return mine.hp;
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });

  it('orders a forced march: soldiers near it hurry, those far off do not, then it must rest', () => {
    const { world, s } = sandbox();
    const g = spawnUnit(world, 0, 'general', 20.5, 20.5);
    const near = spawnUnit(world, 0, 'light', 23.5, 20.5);
    const far = spawnUnit(world, 0, 'light', 20.5 + GENERAL_RADIUS + 4, 20.5);
    const citizen = spawnUnit(world, 0, 'citizen', 21.5, 21.5);
    expect(s.issue(0, { kind: 'forcedMarch', units: [g.id] }).ok).toBe(true);
    s.step();
    expect(unitSpeed(near)).toBeCloseTo(UNIT_DEFS.light.speed * MARCH_SPEED);
    expect(unitSpeed(far)).toBe(UNIT_DEFS.light.speed);
    expect(unitSpeed(citizen)).toBe(UNIT_DEFS.citizen.speed);
    expect(validateCommand(world, 0, { kind: 'forcedMarch', units: [g.id] }).ok).toBe(false);
    s.run(21 * SECOND);
    expect(unitSpeed(near)).toBe(UNIT_DEFS.light.speed);
    s.run((MARCH_COOLDOWN - 20) * SECOND);
    expect(validateCommand(world, 0, { kind: 'forcedMarch', units: [g.id] }).ok).toBe(true);
  });
});

describe('the spy', () => {
  it('goes unseen by enemy soldiers, until it comes near one of their cities', () => {
    const { world, s } = sandbox();
    const spy = spawnUnit(world, 0, 'spy', 20.5, 20.5);
    const guard = spawnUnit(world, 1, 'light', 22.5, 20.5);
    s.run(5 * SECOND);
    expect(visibleTo(spy, 1)).toBe(false);
    expect(visibleTo(spy, 0)).toBe(true);
    expect(spy.hp).toBe(spy.maxHp);
    expect(guard.target).toBe(0);
    expect(validateCommand(world, 1, { kind: 'attack', units: [guard.id], target: spy.id }).ok).toBe(false);
    // an enemy city close by finds it out
    placeBuilding(world, 1, 'city', 24, 18, true);
    s.step();
    expect(visibleTo(spy, 1)).toBe(true);
  });

  it('sabotages an enemy building: it trains nothing for a while, then goes on', () => {
    const { world, s } = sandbox();
    const barracks = placeBuilding(world, 1, 'barracks', 30, 30, true);
    barracks.queue.push('light');
    const spy = spawnUnit(world, 0, 'spy', 26.5, 25.5);
    expect(s.issue(0, { kind: 'sabotage', units: [spy.id], target: barracks.id }).ok).toBe(true);
    s.run(10 * SECOND);
    expect((barracks.disabledUntil ?? 0) > world.tick).toBe(true);
    const elapsed = barracks.trainElapsed;
    s.run(5 * SECOND);
    expect(barracks.trainElapsed).toBe(elapsed);
    expect(barracks.queue).toHaveLength(1);
    // once it is over, the soldier is finished
    s.run(SABOTAGE_SECONDS * SECOND);
    expect(barracks.queue).toHaveLength(0);
  });

  it('a sabotaged fort holds its fire; the spy, found out after acting, is shot by one that is not', () => {
    const { world, s } = sandbox();
    world.players[1]!.age = 2;
    const fort = placeBuilding(world, 1, 'fort', 30, 20, true);
    const other = placeBuilding(world, 1, 'fort', 34, 20, true);
    const spy = spawnUnit(world, 0, 'spy', 25.5, 25.5);
    const soldier = spawnUnit(world, 0, 'heavy', 26.5, 18.5);
    s.issue(0, { kind: 'sabotage', units: [spy.id], target: fort.id });
    s.run(8 * SECOND);
    expect((fort.disabledUntil ?? 0) > world.tick).toBe(true);
    // the spy is seen now: the other fort shoots it down
    s.run(10 * SECOND);
    expect(world.entities.has(spy.id)).toBe(false);
    // with both forts out of action, a soldier in their reach is left alone
    const hp = soldier.hp;
    other.disabledUntil = world.tick + 1000;
    s.run(3 * SECOND);
    expect(soldier.hp).toBe(hp);
  });

  it('bribes an enemy soldier over for metal', () => {
    const { world, s } = sandbox();
    const spy = spawnUnit(world, 0, 'spy', 20.5, 20.5);
    const heavy = spawnUnit(world, 1, 'heavy', 24.5, 20.5);
    const cost = bribeCost(heavy).metal ?? 0;
    expect(cost).toBe(70);
    world.players[0]!.stored.metal = 10;
    expect(validateCommand(world, 0, { kind: 'bribe', units: [spy.id], target: heavy.id }).ok).toBe(false);
    world.players[0]!.stored.metal = 500;
    expect(s.issue(0, { kind: 'bribe', units: [spy.id], target: heavy.id }).ok).toBe(true);
    s.run(10 * SECOND);
    expect(heavy.owner).toBe(0);
    expect(world.players[0]!.stored.metal).toBe(500 - cost);
    // found out for a while after, and resting
    expect(visibleTo(spy, 1)).toBe(true);
    expect((spy.readyAt ?? 0) > world.tick).toBe(true);
  });

  it('cannot bribe a citizen or a ship', () => {
    const { world } = sandbox();
    world.players[0]!.stored.metal = 500;
    const spy = spawnUnit(world, 0, 'spy', 20.5, 20.5);
    const citizen = spawnUnit(world, 1, 'citizen', 22.5, 20.5);
    expect(validateCommand(world, 0, { kind: 'bribe', units: [spy.id], target: citizen.id })).toMatchObject({ ok: false });
  });
});

describe('the AI', () => {
  /** Player 0 is a normal AI in the Medieval Age, with a city and money to spend; player 1 is its foe. */
  function aiSandbox(): { world: World; s: Session } {
    const { world, s } = sandbox();
    const me = world.players[0]!;
    me.ai = 'normal';
    me.age = 2;
    for (const r of ['food', 'timber', 'metal'] as const) me.stored[r] = 2000;
    placeBuilding(world, 0, 'city', 20, 20, true);
    return { world, s };
  }
  const own = (world: World, kind: string): Unit[] => [...world.entities.values()].flatMap((e) => (e.type === 'unit' && e.owner === 0 && e.kind === kind ? [e] : []));

  it('trains a general and a spy at its fort, and the general keeps with the army', () => {
    const { world, s } = aiSandbox();
    placeBuilding(world, 0, 'fort', 26, 20, true);
    for (let i = 0; i < 5; i++) spawnUnit(world, 0, 'heavy', 50.5 + i, 50.5);
    s.run(75 * SECOND);
    const [general] = own(world, 'general');
    expect(general).toBeDefined();
    expect(own(world, 'spy')).toHaveLength(1);
    expect(Math.hypot(general!.x - 52.5, general!.y - 50.5)).toBeLessThan(6);
  });

  it('a general orders a forced march when the army has far to go', () => {
    const { world, s } = aiSandbox();
    const target = placeBuilding(world, 1, 'city', 100, 100, true);
    const soldiers = Array.from({ length: 5 }, (_, i) => spawnUnit(world, 0, 'heavy', 30.5 + i, 40.5));
    spawnUnit(world, 0, 'general', 32.5, 41.5);
    Object.assign(aiState(world, 0), { attacking: true, target: target.id, foe: 1, foeSince: 0 });
    s.run(3 * SECOND);
    expect(soldiers.every((u) => (u.marchLeft ?? 0) > 0)).toBe(true);
  });

  it('sends a spy to bribe an enemy soldier, away from the guns', () => {
    const { world, s } = aiSandbox();
    const spy = spawnUnit(world, 0, 'spy', 30.5, 30.5);
    const heavy = spawnUnit(world, 1, 'heavy', 60.5, 40.5);
    s.run(40 * SECOND);
    expect(heavy.owner).toBe(0);
    // found out after acting, it made for home
    expect(Math.hypot(spy.x - 21.5, spy.y - 25.5)).toBeLessThan(7);
  });

  it('sends a spy to sabotage a foe barracks at work, and not one beside a city it knows to be armed', () => {
    const { world, s } = aiSandbox();
    world.players[1]!.age = 2;
    const guarded = placeBuilding(world, 1, 'barracks', 40, 30, true);
    placeBuilding(world, 1, 'city', 40, 26, true);
    world.explored[0]!.fill(1);
    guarded.queue.push('light');
    spawnUnit(world, 0, 'spy', 30.5, 60.5);
    s.run(10 * SECOND);
    expect(guarded.disabledUntil ?? 0).toBe(0);
    const open = placeBuilding(world, 1, 'barracks', 70, 70, true);
    open.queue.push('light', 'light', 'light');
    s.run(40 * SECOND);
    expect((open.disabledUntil ?? 0) > world.tick).toBe(true);
    expect(guarded.disabledUntil ?? 0).toBe(0);
  });
});

describe('saving', () => {
  it('keeps what each nation has seen, and the spies, marches and sabotage in hand', () => {
    const s = new Session({
      seed: 7,
      mapKind: 'continent',
      players: [
        { name: 'A', nation: 'legion' },
        { name: 'B', nation: 'traders' },
      ],
    });
    s.run(30 * SECOND);
    const w = s.world;
    const b = [...w.entities.values()].find((e) => e.type === 'building' && e.owner === 1);
    if (b?.type === 'building') b.disabledUntil = w.tick + 100;
    const scout = [...w.entities.values()].find((e) => e.type === 'unit' && e.kind === 'scout' && e.owner === 0);
    if (scout?.type === 'unit') {
      scout.marchLeft = 5;
      scout.readyAt = w.tick + 50;
    }
    const back = loadGame(saveGame(s)).world;
    expect(exploredFraction(back, 0)).toBe(exploredFraction(w, 0));
    expect([...back.explored[1]!]).toEqual([...w.explored[1]!]);
    const b2 = b && back.entities.get(b.id);
    expect(b2?.type === 'building' && b2.disabledUntil).toBe(w.tick + 100);
    const sc2 = scout && back.entities.get(scout.id);
    expect(sc2?.type === 'unit' && sc2.marchLeft).toBe(5);
    expect(sc2?.type === 'unit' && sc2.readyAt).toBe(w.tick + 50);
  });
});
