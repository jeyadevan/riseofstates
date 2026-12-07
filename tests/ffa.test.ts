import { describe, expect, it } from 'vitest';
import { aiState, runAi } from '../src/sim/ai/brain';
import { buildCost } from '../src/sim/buildings/kinds';
import { validateCommand } from '../src/sim/commands';
import { MAP_SIZE_FOUR } from '../src/sim/config';
import { hudVictory } from '../src/game/snapshot';
import { matchMap, orbit } from '../src/sim/map/generate';
import { Session } from '../src/sim/session';
import type { NationKind } from '../src/sim/types';
import { buildingCenter, citiesOf, createWorld, landRegionAt, placeBuilding, type WorldSetup } from '../src/sim/world';

const MINUTE = 20 * 60;
const NATIONS: NationKind[] = ['legion', 'traders', 'builders', 'legion'];

function match(seed: number, players: number, kind: 'continent' | 'islands' = 'continent', ai = true): WorldSetup {
  return {
    seed,
    mapKind: kind,
    players: Array.from({ length: players }, (_, i) => ({ name: `P${i}`, nation: NATIONS[i] ?? 'legion', ...(ai ? { ai: 'normal' as const } : {}) })),
  };
}

describe('four-corner maps', () => {
  it('are larger, square, start in every corner, and look the same from each (a quarter turn maps the land onto itself)', () => {
    for (const kind of ['continent', 'islands'] as const)
      for (let seed = 0; seed < 6; seed++) {
        const m = matchMap(seed, kind, 4);
        expect(m.width).toBe(MAP_SIZE_FOUR);
        expect(m.height).toBe(MAP_SIZE_FOUR);
        expect(m.starts).toHaveLength(4);
        const at = new Set(m.starts.map((s) => `${s.tx < m.width / 2 ? 'W' : 'E'}${s.ty < m.height / 2 ? 'N' : 'S'}`));
        expect(at.size).toBe(4);
        for (let i = 0; i < m.terrain.length; i++) expect(m.terrain[orbit(i, m.width, m.height, 4)[1] as number]).toBe(m.terrain[i]);
        // three players use the same map, with one corner left free
        expect(Buffer.compare(Buffer.from(matchMap(seed, kind, 3).terrain), Buffer.from(m.terrain))).toBe(0);
        // two keep the classic map
        expect(matchMap(seed, kind, 2).width).toBe(128);
      }
  });

  it('join every corner by land on a continent, and put each on its own island over one sea on islands', () => {
    for (let seed = 0; seed < 10; seed++) {
      const land = createWorld({ ...match(seed, 4), empty: true });
      const regions = land.starts.map((s) => landRegionAt(land, s.tx + 0.5, s.ty + 0.5));
      expect(regions[0]).toBeGreaterThan(0);
      expect(new Set(regions).size).toBe(1);

      const sea = createWorld({ ...match(seed, 4, 'islands'), empty: true });
      const islands = sea.starts.map((s) => landRegionAt(sea, s.tx + 0.5, s.ty + 0.5));
      expect(islands.every((r) => r > 0)).toBe(true);
      expect(new Set(islands).size).toBe(4);
      const biggest = Math.max(...sea.waterSize);
      expect(biggest / sea.waterSize.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.95);
    }
  });

  it('share the fishing grounds out evenly, the same at every corner', () => {
    const world = createWorld({ ...match(5, 4, 'islands'), empty: true });
    const { width, height } = world.map;
    const at = new Set(world.shoals.map((s) => Math.floor(s.y) * width + Math.floor(s.x)));
    expect(world.shoals.length % 4).toBe(0);
    for (const i of at) for (const j of orbit(i, width, height, 4)) expect(at.has(j)).toBe(true);
  });

  it('a match for three starts a city in three corners and leaves the fourth to be settled', () => {
    const world = createWorld(match(9, 3, 'continent', false));
    expect(world.starts).toHaveLength(4);
    for (const p of world.players) expect(citiesOf(world, p.id)).toHaveLength(1);
    const free = world.starts[3]!;
    for (const e of world.entities.values()) {
      const { x, y } = e.type === 'building' ? buildingCenter(e) : e;
      expect(Math.hypot(x - free.tx, y - free.ty)).toBeGreaterThan(30);
    }
  });
});

describe('several rivals', () => {
  it('each computer player makes war on one living rival, and all turn on whoever is about to win on land', () => {
    const s = new Session(match(4, 4));
    s.run(3 * MINUTE);
    const w = s.world;
    for (const p of w.players) {
      const foe = aiState(w, p.id).foe ?? -1;
      expect(foe).toBeGreaterThanOrEqual(0);
      expect(foe).not.toBe(p.id);
      expect(w.players[foe]?.eliminated).toBe(false);
    }
    // player 2 holds 70%: the others drop their quarrels at their next decision
    w.victory.territorialHolder = 2;
    for (const p of w.players) {
      aiState(w, p.id).next = 0;
      runAi(w, p.id, (cmd) => validateCommand(w, p.id, cmd));
    }
    for (const id of [0, 1, 3]) expect(aiState(w, id).foe).toBe(2);
  });

  it('four computer players on a continent fight it out to a single winner', () => {
    const s = new Session(match(42, 4));
    while (s.world.victory.winner < 0 && s.world.tick < 50 * MINUTE) s.run(MINUTE);
    const w = s.world;
    expect(w.victory.winner).toBeGreaterThanOrEqual(0);
    // by conquest (all three others destroyed) or by holding most of the land
    expect(['conquest', 'territorial']).toContain(w.victory.reason);
    if (w.victory.reason === 'conquest') expect(w.players.filter((p) => p.eliminated)).toHaveLength(3);
    else expect(w.players.filter((p) => p.eliminated).length).toBeGreaterThanOrEqual(1);
  }, 300000);

  it('a player knocked out while the others fight on is told so, and the match goes on', () => {
    const s = new Session(match(3, 3, 'continent', false));
    const w = s.world;
    // the first player's city and people go over to the second
    for (const e of w.entities.values()) if (e.owner === 0) e.owner = 1;
    s.step();
    expect(w.players[0]?.eliminated).toBe(true);
    const v = hudVictory(w, 0);
    expect(v.winner).toBe(-1);
    expect(v.youOut).toBe(true);
    expect(hudVictory(w, 1).youOut).toBe(false);
  });
});

describe('a woodcutter for the stranded', () => {
  it('is free to a player with no camp and too little timber to pay for one, and only then', () => {
    const w = createWorld(match(2, 2, 'continent', false));
    const p = w.players[0]!;
    p.stored.timber = 10;
    expect(buildCost(w, p, 'woodcutter')).toEqual({});
    expect(buildCost(w, p, 'farm').timber).toBeGreaterThan(0);
    p.stored.timber = 500;
    expect(buildCost(w, p, 'woodcutter').timber).toBeGreaterThan(0);
    p.stored.timber = 10;
    placeBuilding(w, 0, 'woodcutter', 30, 30, true);
    expect(buildCost(w, p, 'woodcutter').timber).toBeGreaterThan(0);
  });
});
