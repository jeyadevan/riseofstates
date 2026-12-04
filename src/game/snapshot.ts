/**
 * The HUD snapshot: a plain, throttled (10 Hz) copy of what React needs.
 * React never reads the sim directly in a render pass.
 */
import { AGE_NAMES, AGE_TECHS_REQUIRED, CAPTURE_SECONDS, BUILDING_DEFS, TRACKS, UNIT_DEFS } from '../sim/config';
import { ageAdvanceCost, ageBlocker, agesBehind, techCount } from '../sim/tech/ages';
import { maxLevelForAge, researchBlocker, researchCost, TRACK_INFO } from '../sim/tech/tracks';
import type { Command } from '../sim/commands';
import { validateCommand } from '../sim/commands';
import { BUILD_MENU } from '../sim/buildings/kinds';
import { garrisonCapacity } from '../sim/buildings/cities';
import { canFight } from '../sim/units/combat';
import { territorialTimeLeft, territoryFraction } from '../sim/victory';
import { popLimit } from '../sim/buildings/production';
import { cityLimit } from '../sim/territory/borders';
import { unitName } from '../sim/units/kinds';
import type { BuildingKind, Cost, EntityId, ResourceKind, TrackKind, UnitKind } from '../sim/types';
import { RESOURCES } from '../sim/types';
import { citiesOf, type World } from '../sim/world';

export interface HudResource {
  key: ResourceKind;
  stored: number;
  raw: number;
  effective: number;
  cap: number;
}

export interface HudPlayer {
  name: string;
  nation: string;
  age: number;
  ageName: string;
  resources: HudResource[];
  pop: number;
  popLimit: number;
  cities: number;
  cityLimit: number;
  territoryPct: number;
}

export interface HudAction {
  key: string;
  label: string;
  hotkey: string;
  cost: Cost;
  ok: boolean;
  reason: string;
}

export type HudSelection =
  | { type: 'none' }
  | {
      type: 'units';
      own: boolean;
      count: number;
      groups: { kind: UnitKind; name: string; count: number }[];
      single: { name: string; hp: number; maxHp: number; order: string; owner: number } | null;
      builds: HudAction[];
      canFight: boolean;
    }
  | {
      type: 'building';
      id: EntityId;
      own: boolean;
      owner: number;
      kind: BuildingKind;
      name: string;
      hp: number;
      maxHp: number;
      progress: number;
      workers: number;
      slots: number;
      resource: ResourceKind | null;
      queue: { kind: UnitKind; name: string }[];
      trainFrac: number;
      trains: HudAction[];
      tier: number;
      reduced: boolean;
      garrison: number;
      garrisonCap: number;
      capture: { by: number; frac: number } | null;
    };

export interface HudMessage {
  id: number;
  text: string;
  tone: 'info' | 'warn';
  at: number;
}

export interface Snapshot {
  fps: number;
  tps: number;
  tick: number;
  player: HudPlayer;
  selection: HudSelection;
  messages: HudMessage[];
  placing: BuildingKind | null;
  attackMoveArmed: boolean;
  research: HudResearch;
  researchOpen: boolean;
  victory: HudVictory;
  /** Match time in seconds. */
  clock: number;
  menuOpen: boolean;
}

export const BUILD_HOTKEYS: Record<BuildingKind, string> = {
  farm: 'F', woodcutter: 'W', mine: 'M', library: 'L', university: 'U', barracks: 'B', stable: 'S', siegeWorks: 'G', fort: 'T', city: 'C',
};
export const TRAIN_HOTKEYS = ['Q', 'W', 'E', 'R'];

export function hudPlayer(world: World, id: number): HudPlayer {
  const p = world.players[id];
  if (!p) throw new Error('no player');
  return {
    name: p.name,
    nation: p.nation,
    age: p.age,
    ageName: AGE_NAMES[p.age],
    resources: RESOURCES.map((r) => ({ key: r, stored: p.stored[r], raw: p.rates[r].raw, effective: p.rates[r].effective, cap: p.rates[r].cap })),
    pop: p.pop,
    popLimit: popLimit(world, id),
    cities: citiesOf(world, id).length,
    cityLimit: cityLimit(world, id),
    territoryPct: world.landTiles ? (100 * p.territory) / world.landTiles : 0,
  };
}

function check(world: World, player: number, cmd: Command): { ok: boolean; reason: string } {
  const v = validateCommand(world, player, cmd);
  return v.ok ? { ok: true, reason: '' } : { ok: false, reason: v.reason };
}

export function hudSelection(world: World, player: number, ids: readonly EntityId[]): HudSelection {
  const ents = ids.map((id) => world.entities.get(id)).filter((e) => e !== undefined);
  if (ents.length === 0) return { type: 'none' };
  const first = ents[0];
  if (first && first.type === 'building' && ents.length === 1) {
    const def = BUILDING_DEFS[first.kind];
    const own = first.owner === player;
    const head = first.queue[0];
    return {
      type: 'building',
      id: first.id,
      own,
      owner: first.owner,
      kind: first.kind,
      name: first.kind === 'city' ? (first.tier === 1 ? 'Large City' : 'Small City') : def.name,
      hp: first.hp,
      maxHp: first.maxHp,
      progress: first.progress,
      workers: first.workers,
      slots: def.slots,
      resource: def.resource,
      queue: first.queue.map((k) => ({ kind: k, name: unitName(k, 0) })),
      trainFrac: head ? Math.min(1, first.trainElapsed / UNIT_DEFS[head].trainTime) : 0,
      trains: own
        ? def.trains.map((k, i) => {
            const p = world.players[player];
            const tier = p && UNIT_DEFS[k].military ? Math.min(p.age, p.research.military) : 0;
            return {
              key: k,
              label: unitName(k, tier),
              hotkey: TRAIN_HOTKEYS[i] ?? '',
              cost: UNIT_DEFS[k].cost,
              ...check(world, player, { kind: 'train', building: first.id, unit: k }),
            };
          })
        : [],
      tier: first.tier,
      reduced: first.reduced,
      garrison: first.kind === 'city' ? garrisonCount(world, first.id) : 0,
      garrisonCap: first.kind === 'city' ? garrisonCapacity(first) : 0,
      capture: first.kind === 'city' && first.captureBy >= 0 ? { by: first.captureBy, frac: first.captureTime / CAPTURE_SECONDS } : null,
    };
  }
  const units = ents.filter((e) => e.type === 'unit');
  const counts = new Map<UnitKind, number>();
  for (const u of units) counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
  const own = units.length > 0 && units.every((u) => u.owner === player);
  const citizens = units.filter((u) => u.kind === 'citizen').map((u) => u.id);
  const single = units.length === 1 ? units[0] : undefined;
  const p = world.players[player];
  return {
    type: 'units',
    own,
    count: units.length,
    groups: [...counts.entries()].map(([kind, count]) => ({ kind, count, name: unitName(kind, units.find((u) => u.kind === kind)?.tier ?? 0) })),
    single: single
      ? { name: unitName(single.kind, single.tier), hp: single.hp, maxHp: single.maxHp, order: describeOrder(single.order.type, single.working), owner: single.owner }
      : null,
    canFight: own && units.some((u) => canFight(u)),
    builds:
      own && citizens.length > 0 && p
        ? BUILD_MENU.map((k) => {
            const def = BUILDING_DEFS[k];
            let reason = '';
            if (p.age < def.minAge) reason = `Requires the ${AGE_NAMES[def.minAge]} Age`;
            else if (RESOURCES.some((r) => (def.cost[r] ?? 0) > p.stored[r] + 1e-9)) reason = 'Not enough resources';
            return { key: k, label: def.name, hotkey: BUILD_HOTKEYS[k], cost: def.cost, ok: reason === '', reason };
          })
        : [],
  };
}

function describeOrder(type: string, working: boolean): string {
  switch (type) {
    case 'gather':
      return working ? 'Gathering' : 'Walking to work';
    case 'construct':
      return working ? 'Building' : 'Walking to build';
    case 'move':
      return 'Moving';
    case 'attackMove':
      return 'Attack-moving';
    case 'attack':
      return 'Attacking';
    case 'garrison':
      return 'Garrisoning';
    default:
      return 'Idle';
  }
}

// ── Research ────────────────────────────────────────────────────────────────

export interface HudTrack {
  key: TrackKind;
  name: string;
  effect: string;
  level: number;
  maxForAge: number;
  cost: Cost | null;
  ok: boolean;
  reason: string;
}

export interface HudResearch {
  tracks: HudTrack[];
  age: number;
  nextAge: string | null;
  techs: number;
  techsNeeded: number;
  advanceCost: Cost | null;
  advanceOk: boolean;
  advanceReason: string;
  catchUp: 0 | 1 | 2;
}

export function hudResearch(world: World, id: number): HudResearch {
  const p = world.players[id];
  if (!p) throw new Error('no player');
  const next = p.age < 3 ? p.age + 1 : null;
  const advanceReason = ageBlocker(world, p);
  const behind = agesBehind(world, p);
  return {
    tracks: TRACKS.map((t) => {
      const reason = researchBlocker(world, p, t);
      return {
        key: t,
        name: TRACK_INFO[t].name,
        effect: TRACK_INFO[t].effect,
        level: p.research[t],
        maxForAge: maxLevelForAge(p.age),
        cost: researchCost(p, t),
        ok: reason === null,
        reason: reason ?? '',
      };
    }),
    age: p.age,
    nextAge: next === null ? null : AGE_NAMES[next] ?? null,
    techs: techCount(p.research),
    techsNeeded: next === null ? 0 : AGE_TECHS_REQUIRED[next] ?? 0,
    advanceCost: ageAdvanceCost(world, p),
    advanceOk: advanceReason === null,
    advanceReason: advanceReason ?? '',
    catchUp: behind >= 2 ? 2 : behind >= 1 ? 1 : 0,
  };
}

export function garrisonCount(world: World, city: EntityId): number {
  let n = 0;
  for (const id of world.ids) {
    const u = world.entities.get(id);
    if (u && u.type === 'unit' && u.garrisonedIn === city) n++;
  }
  return n;
}

// ── Victory ─────────────────────────────────────────────────────────────────

export interface HudVictory {
  winner: number;
  reason: '' | 'conquest' | 'territorial';
  youWon: boolean;
  winnerName: string;
  holder: number;
  holderName: string;
  holderIsYou: boolean;
  holderPct: number;
  timeLeft: number;
}

export function hudVictory(world: World, local: number): HudVictory {
  const v = world.victory;
  const holder = world.players[v.territorialHolder];
  const winner = world.players[v.winner];
  return {
    winner: v.winner,
    reason: v.reason,
    youWon: v.winner === local,
    winnerName: winner?.name ?? '',
    holder: v.territorialHolder,
    holderName: holder?.name ?? '',
    holderIsYou: v.territorialHolder === local,
    holderPct: holder ? (100 * territoryFraction(world, holder.id)) : 0,
    timeLeft: territorialTimeLeft(world),
  };
}
