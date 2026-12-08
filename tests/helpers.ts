import type { GeneratedMap } from '../src/sim/map/generate';
import { T_GRASS, T_MOUNTAIN } from '../src/sim/map/tiles';
import { fnv1a } from '../src/sim/hash';
import type { BattleSetup } from '../src/sim/battle';
import { createWorld, type World, type WorldSetup } from '../src/sim/world';
import type { NationKind } from '../src/sim/types';

export function flatMap(width = 128, height = 128, fill = T_GRASS): GeneratedMap {
  return {
    seed: 0,
    width,
    height,
    terrain: new Uint8Array(width * height).fill(fill),
    starts: [
      { tx: 22, ty: 22 },
      { tx: width - 23, ty: height - 23 },
    ],
  };
}

export function paint(map: GeneratedMap, x0: number, y0: number, x1: number, y1: number, t: number): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) map.terrain[y * map.width + x] = t;
}

/** Empty two-player world on a custom map (no starting entities). Sandbox unless told otherwise. */
export function emptyWorld(map: GeneratedMap = flatMap(), nations: NationKind[] = ['traders', 'builders'], sandbox = true): World {
  return createWorld({
    seed: 1,
    map,
    empty: true,
    sandbox,
    players: nations.map((nation, i) => ({ name: `P${i}`, nation })),
  });
}

export function positionsHash(world: World): string {
  const parts: string[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'unit') parts.push(`${id}:${e.x}:${e.y}:${e.hp}`);
  }
  return fnv1a(parts.join('|'));
}

export { T_MOUNTAIN };

/** A two-player campaign battle setup (the human's side is player 0), with any part overridden. */
export function battleSetup(over: Partial<BattleSetup> = {}): WorldSetup {
  return {
    seed: 11,
    players: [
      { name: 'Us', nation: 'traders' },
      { name: 'Them', nation: 'legion', ai: 'normal' },
    ],
    battle: {
      goal: 'conquest',
      attacker: 0,
      place: 'Ostrava',
      limit: 2400,
      ground: 'coastal',
      level: 1,
      forts: 0,
      good: null,
      sides: [
        { age: 2, army: { light: 10, ranged: 5 } },
        { age: 2, army: { heavy: 6, ranged: 4 } },
      ],
      ...over,
    },
  };
}
