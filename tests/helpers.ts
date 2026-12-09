import type { GeneratedMap } from '../src/sim/map/generate';
import { T_GRASS, T_MOUNTAIN } from '../src/sim/map/tiles';
import { fnv1a } from '../src/sim/hash';
import type { BattleSetup } from '../src/sim/battle';
import { createWorld, type World, type WorldSetup } from '../src/sim/world';
import { launchAttack } from '../src/campaign/battle';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand } from '../src/campaign/rules';
import type { Army, Campaign } from '../src/campaign/types';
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

/** A spy mission (the player's spy is player 0, the defended province player 1), with any part overridden. */
export function spySetup(over: Partial<BattleSetup> = {}): WorldSetup {
  return battleSetup({
    goal: 'spy',
    attacker: 0,
    limit: 1200,
    ground: 'inland',
    forts: 1,
    sides: [
      { age: 2, army: {} },
      { age: 2, army: { light: 6, ranged: 4 } },
    ],
    ...over,
  });
}

/** A rescue battle (the convoy's side is player 0, the ambush player 1), with any part overridden. */
export function rescueSetup(over: Partial<BattleSetup> = {}): WorldSetup {
  return battleSetup({
    goal: 'rescue',
    attacker: 1,
    limit: 1200,
    ground: 'inland',
    sides: [
      { age: 2, army: { light: 4 } },
      { age: 2, army: { light: 5, ranged: 3 } },
    ],
    rescue: { cargo: 'supplies', wagons: 6, generals: 0, troops: {}, need: 4 },
    ...over,
  });
}

/**
 * A campaign with a battle waiting between the player (power 0) and an AI
 * neighbour: the player attacking from `p` into `q`, or the AI attacking
 * from `q` into `p`. Both garrisons are { heavy: 10, ranged: 6 }, with no
 * forts, so neither side overpowers the other. With `capital`, `p` is the
 * player's capital and its first land neighbour is handed to power 1.
 */
export function pendingCampaign(kind: 'attack' | 'defence', over: { capital?: boolean } = {}): { c: Campaign; p: number; q: number; army: Army } {
  const c = newCampaign({ seed: 3, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
  const owned = (id: number) => c.provinces[id]!.owner;
  let p: number;
  let q: number;
  if (over.capital) {
    p = c.powers[0]!.capital;
    q = c.provinces[p]!.land[0]!;
    if (owned(q) === 0) c.provinces[q]!.owner = 1;
  } else {
    const isCapital = (id: number) => c.powers.some((w) => w.capital === id);
    const from = c.provinces.find((r) => r.owner === 0 && !isCapital(r.id) && r.land.some((j) => owned(j) !== 0 && !isCapital(j)));
    if (!from) throw new Error('No border province to fight over');
    p = from.id;
    q = from.land.find((j) => owned(j) !== 0 && !isCapital(j))!;
  }
  for (const id of [p, q]) {
    const r = c.provinces[id]!;
    r.garrison = { heavy: 10, ranged: 6 };
    r.fresh = {};
    r.forts = 0;
  }
  const army: Army = { heavy: 8, ranged: 4 };
  if (kind === 'attack') {
    const r = applyCampaignCommand(c, 0, { kind: 'attack', from: p, to: q, army });
    if (!r.ok) throw new Error(r.reason);
  } else {
    c.turn = owned(q);
    launchAttack(c, owned(q), { from: q, to: p, army });
  }
  if (!c.pending) throw new Error('No battle waiting');
  return { c, p, q, army };
}

/**
 * A campaign where the player (power 0) has one ally: `p` is a non-capital
 * province of the player with a land neighbour held by the AI power `enemy`
 * (a garrison of 10 light and 6 ranged, none fresh); `ally` is the
 * lowest-numbered living AI power other than `enemy`.
 */
export function allyCampaign(): { c: Campaign; p: number; enemy: number; ally: number } {
  const c = newCampaign({ seed: 3, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
  const isCapital = (id: number) => c.powers.some((w) => w.capital === id);
  const from = c.provinces.find((r) => r.owner === 0 && !isCapital(r.id) && r.land.some((j) => c.provinces[j]!.owner !== 0));
  if (!from) throw new Error('No border province');
  const enemy = c.provinces[from.land.find((j) => c.provinces[j]!.owner !== 0)!]!.owner;
  const ally = c.powers.find((w) => w.alive && w.ai !== null && w.id !== enemy)!.id;
  c.allies = [ally];
  from.garrison = { light: 10, ranged: 6 };
  from.fresh = {};
  return { c, p: from.id, enemy, ally };
}
