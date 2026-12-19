/**
 * The HUD snapshot: a plain, throttled (10 Hz) copy of what React needs.
 * React never reads the sim directly in a render pass.
 */
import { AGE_NAMES, AGE_TECHS_REQUIRED, BOMB_DAMAGE, BOMB_FUSE, SPY_MISSION_REACH, SPY_MISSION_SIGHT, TURNED_UNNOTICED_SECONDS, CAMP_INCOME_BASE, CAMP_INCOME_PER_AGE, CAPTURE_SECONDS, BUILDING_DEFS, DT, RARE_GOODS, buildingName, FARM_NAMES, FARM_YIELD, TRACKS, TRANSPORT_CAPACITY, UNIT_DEFS, WONDERS } from '../sim/config';
import { ageAdvanceCost, ageBlocker, agesBehind, techCount } from '../sim/tech/ages';
import { maxLevelForAge, researchBlocker, researchCost, TRACK_INFO } from '../sim/tech/tracks';
import type { Command } from '../sim/commands';
import { validateCommand } from '../sim/commands';
import { BUILD_MENU, buildCost, unitCost } from '../sim/buildings/kinds';
import { hasGood } from '../sim/economy/goods';
import { campIncome } from '../sim/economy/rare';
import { garrisonCapacity } from '../sim/buildings/cities';
import { canFight } from '../sim/units/combat';
import { cargoCount } from '../sim/units/transport';
import { territorialTimeLeft, territoryFraction } from '../sim/victory';
import { popLimit, trainTime } from '../sim/buildings/production';
import { cityLimit } from '../sim/territory/borders';
import { isAir, isNaval, unitName } from '../sim/units/kinds';
import type { BuildingKind, Cost, EntityId, RareGood, ResourceKind, TrackKind, UnitKind } from '../sim/types';
import { LAST_AGE, RARE_GOODS_LIST, RESOURCES } from '../sim/types';
import { citiesOf, type Building, type Unit, type Victory, type World } from '../sim/world';
import { inSpyMission } from '../sim/battle';
import { restLeft } from '../sim/units/agents';
import { farmKindOf } from '../sim/economy/farms';
import { placeName } from '../render/names';
import { farmVariant, type FarmVariant } from '../render/layers/livestock';

export interface HudResource {
  key: ResourceKind;
  stored: number;
  raw: number;
  effective: number;
  cap: number;
  /** What trading camps pay a minute, banked on top of `effective`, outside the limit. */
  camps: number;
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
  /** The rare goods whose bonus the player holds. */
  goods: { key: RareGood; name: string; bonus: string }[];
}

export interface HudAction {
  key: string;
  label: string;
  hotkey: string;
  cost: Cost;
  ok: boolean;
  reason: string;
  /** A special order's own help, where it differs from the usual (a spy mission's bomb and free turn). */
  note?: string;
}

export type HudSelection =
  | { type: 'none' }
  | {
      type: 'units';
      own: boolean;
      count: number;
      groups: { kind: UnitKind; name: string; count: number }[];
      single: { name: string; hp: number; maxHp: number; order: string; owner: number; note: string | null } | null;
      builds: HudAction[];
      /** What the scouts, generals and spies in the selection can do: explore, forcedMarch, sabotage, bribe. */
      abilities: HudAction[];
      canFight: boolean;
      /** Some of the selection could shelter in a city (ships and aircraft cannot). */
      canGarrison: boolean;
      /** Some of the selection are transports with troops aboard. */
      canUnload: boolean;
      /** A single transport's load. */
      cargo: { count: number; cap: number } | null;
      owner: number;
      ownerAge: number;
    }
  | {
      type: 'building';
      id: EntityId;
      own: boolean;
      owner: number;
      kind: BuildingKind;
      name: string;
      /** The city's place name (cities only). */
      place: string | null;
      /** A farm's look (grain, paddy, poultry or cattle) or a trading camp's good, for its picture; absent on other buildings. */
      look?: FarmVariant | RareGood;
      /** What the building does, when that is not plain (a wonder's power). */
      note: string | null;
      ownerAge: number;
      /** The age it is drawn in (a wonder keeps the look of the age it was founded in). */
      lookAge: number;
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
      /** Seconds it stays sabotaged (0 if it is not). */
      sabotaged: number;
    };

export interface HudMessage {
  id: number;
  text: string;
  tone: 'info' | 'warn';
  at: number;
}

export interface HudScore {
  id: number;
  name: string;
  nation: string;
  age: number;
  territoryPct: number;
  cities: number;
  pop: number;
  eliminated: boolean;
  you: boolean;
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
  /** A spy's errand waiting for its target. */
  spyArmed: 'sabotage' | 'bribe' | null;
  research: HudResearch;
  researchOpen: boolean;
  /** The economy ledger, while it is open. */
  economy: HudEconomy | null;
  victory: HudVictory;
  /** A campaign battle's goal and clock (null in a normal match). */
  battle: HudBattle | null;
  /** Match time in seconds. */
  clock: number;
  menuOpen: boolean;
  scores: HudScore[];
  /** A finger or stylus has been used: the HUD shows its touch buttons. */
  touch: boolean;
}

export const BUILD_HOTKEYS: Record<BuildingKind, string> = {
  farm: 'F',
  woodcutter: 'W',
  mine: 'M',
  library: 'L',
  university: 'U',
  barracks: 'B',
  stable: 'S',
  siegeWorks: 'G',
  fort: 'T',
  city: 'C',
  oilWell: 'O',
  airfield: 'A',
  missileSilo: 'N',
  samSite: 'Y',
  dock: 'D',
  market: 'K',
  wonder: 'V',
  tradingCamp: '',
};
export const TRAIN_HOTKEYS = ['Q', 'W', 'E', 'R'];
/** The help line for anti-aircraft and the SAM site. */
const AIR_ONLY = 'Fires only at aircraft';

export function hudPlayer(world: World, id: number): HudPlayer {
  const p = world.players[id];
  if (!p) throw new Error('no player');
  const camps = campIncome(world, id);
  return {
    name: p.name,
    nation: p.nation,
    age: p.age,
    ageName: AGE_NAMES[p.age],
    resources: RESOURCES.map((r) => ({ key: r, stored: p.stored[r], raw: p.rates[r].raw, effective: p.rates[r].effective, cap: p.rates[r].cap, camps: camps[r] })),
    pop: p.pop,
    popLimit: popLimit(world, id),
    cities: citiesOf(world, id).length,
    cityLimit: cityLimit(world, id),
    territoryPct: world.landTiles ? (100 * p.territory) / world.landTiles : 0,
    goods: RARE_GOODS_LIST.filter((g) => hasGood(p, g)).map((g) => ({ key: g, name: RARE_GOODS[g].name, bonus: RARE_GOODS[g].bonus })),
  };
}

export function hudScores(world: World, local: number): HudScore[] {
  return world.players.map((p) => ({
    id: p.id,
    name: p.name,
    nation: p.nation,
    age: p.age,
    territoryPct: world.landTiles ? (100 * p.territory) / world.landTiles : 0,
    cities: citiesOf(world, p.id).length,
    pop: p.pop,
    eliminated: p.eliminated,
    you: p.id === local,
  }));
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
    // poultry and cattle farms go by their own names; crops keep the age's
    const kindOfFarm = first.kind === 'farm' ? farmKindOf(first) : 'crops';
    const animals = kindOfFarm === 'crops' ? null : kindOfFarm;
    return {
      type: 'building',
      id: first.id,
      own,
      owner: first.owner,
      kind: first.kind,
      name:
        first.kind === 'tradingCamp'
          ? `Trading Camp (${first.good ? RARE_GOODS[first.good].name : '?'})`
          : first.kind === 'city'
          ? first.tier === 1
            ? 'Large City'
            : 'Small City'
          : animals
            ? FARM_NAMES[animals]
            : buildingName(first.kind, first.kind === 'wonder' ? first.era : (world.players[first.owner]?.age ?? 0)),
      place: first.kind === 'city' ? placeName(world, first.id) : null,
      ...(first.kind === 'farm' ? { look: farmVariant(world, first) } : first.kind === 'tradingCamp' && first.good ? { look: first.good } : {}),
      note:
        first.kind === 'tradingCamp'
          ? campNote(world, first)
          : first.kind === 'samSite'
          ? AIR_ONLY
          : first.kind === 'wonder'
          ? `${AGE_NAMES[first.era] ?? ''} wonder: ${WONDERS[first.era]?.effect ?? ''}${first.progress < 1 ? ', once finished' : ''}`
          : animals
            ? `+${Math.round((FARM_YIELD[animals] - 1) * 100)}% food per worker`
            : null,
      lookAge: first.kind === 'wonder' ? first.era : (world.players[first.owner]?.age ?? 0),
      ownerAge: world.players[first.owner]?.age ?? 0,
      hp: first.hp,
      maxHp: first.maxHp,
      progress: first.progress,
      workers: first.workers,
      slots: def.slots,
      resource: def.resource,
      queue: first.queue.map((k) => ({ kind: k, name: unitName(k, 0) })),
      trainFrac: head ? Math.min(1, first.trainElapsed / trainTime(world.players[first.owner], head)) : 0,
      trains: own
        ? (inSpyMission(world, player) ? [] : def.trains).map((k, i) => {
            const p = world.players[player];
            const tier = p && UNIT_DEFS[k].military ? Math.min(p.age, p.research.military) : 0;
            return {
              key: k,
              label: unitName(k, tier),
              hotkey: TRAIN_HOTKEYS[i] ?? '',
              cost: p ? unitCost(p, k) : UNIT_DEFS[k].cost,
              ...(k === 'antiAir' ? { note: AIR_ONLY } : {}),
              ...check(world, player, { kind: 'train', building: first.id, unit: k }),
            };
          })
        : [],
      tier: first.tier,
      reduced: first.reduced,
      garrison: first.kind === 'city' ? garrisonCount(world, first.id) : 0,
      garrisonCap: first.kind === 'city' ? garrisonCapacity(first) : 0,
      capture: first.kind === 'city' && first.captureBy >= 0 ? { by: first.captureBy, frac: first.captureTime / CAPTURE_SECONDS } : null,
      sabotaged: Math.max(0, ((first.disabledUntil ?? 0) - world.tick) * DT),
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
      ? {
          name: unitName(single.kind, single.tier),
          hp: single.hp,
          maxHp: single.maxHp,
          order: describeOrder(single.order.type, single.working, repairing(world, single.order), inSpyMission(world, single.owner)),
          owner: single.owner,
          note: agentNote(world, single, player),
        }
      : null,
    abilities: own ? abilities(world, player, units) : [],
    canFight: own && units.some((u) => canFight(u)),
    canGarrison: own && units.some((u) => !isAir(u.kind) && !isNaval(u.kind)),
    canUnload: own && units.some((u) => u.kind === 'transport' && cargoCount(world, u) > 0),
    cargo: single && single.kind === 'transport' ? { count: cargoCount(world, single), cap: TRANSPORT_CAPACITY } : null,
    owner: units[0]?.owner ?? player,
    ownerAge: world.players[units[0]?.owner ?? player]?.age ?? 0,
    builds:
      own && citizens.length > 0 && p
        ? BUILD_MENU.filter((k) => BUILDING_DEFS[k].minAge <= p.age + 1).map((k) => {
            // buildings more than one age away stay hidden, so the card stays readable
            const def = BUILDING_DEFS[k];
            const cost = buildCost(world, p, k);
            let reason = '';
            if (p.age < def.minAge) reason = `Requires the ${AGE_NAMES[def.minAge]} Age`;
            else if (k === 'wonder' && raisedThisAge(world, p.id, p.age)) reason = 'One wonder an age, and this age has its wonder';
            else if (RESOURCES.some((r) => (cost[r] ?? 0) > p.stored[r] + 1e-9)) reason = 'Not enough resources';
            const label = k === 'wonder' ? `${buildingName(k, p.age)} (${WONDERS[p.age]?.effect ?? ''})` : buildingName(k, p.age);
            return { key: k, label, hotkey: BUILD_HOTKEYS[k], cost, ok: reason === '', reason, ...(k === 'samSite' ? { note: AIR_ONLY } : {}) };
          })
        : [],
  };
}

/** A word on a general's or spy's state: resting, marching, hidden or found out. */
/** A trading camp's income a minute and its good's bonus (noting when an older camp of the same good already gives it). */
function campNote(world: World, b: Building): string {
  if (!b.good) return '';
  const age = world.players[b.owner]?.age ?? 0;
  const income = CAMP_INCOME_BASE + CAMP_INCOME_PER_AGE * age;
  let counted = false;
  for (const id of world.ids) {
    if (id >= b.id) break;
    const o = world.entities.get(id);
    if (o && o.type === 'building' && o.kind === 'tradingCamp' && o.owner === b.owner && o.good === b.good && o.progress >= 1) counted = true;
  }
  return `+${Math.round(income)}/min · ${RARE_GOODS[b.good].bonus}${counted ? ' (already counted)' : ''}`;
}

function agentNote(world: World, u: Unit, player: number): string | null {
  if (u.kind === 'factor') return u.owner === player ? 'Right-click a rare site to set up camp' : null;
  const rest = Math.ceil(restLeft(world, u));
  if (u.kind === 'general') return rest > 0 ? `Forced march ready in ${rest} s` : 'Forced march ready';
  if (u.kind === 'spy') {
    if (u.owner !== player) return null;
    const rivals = (u.seenBy ?? 0) & ~(1 << u.owner);
    const seen = rivals ? 'Found out: rivals can see it' : 'Unseen by rivals';
    return rest > 0 ? `${seen}. Ready again in ${rest} s` : seen;
  }
  if (u.marchLeft) return `Forced march: ${Math.ceil(u.marchLeft)} s left`;
  return null;
}

/** The special orders the scouts, generals and spies among `units` can be given. */
function abilities(world: World, player: number, units: readonly Unit[]): HudAction[] {
  const out: HudAction[] = [];
  const ids = (kind: UnitKind) => units.filter((u) => u.kind === kind && !u.garrisonedIn).map((u) => u.id);
  const scouts = ids('scout');
  if (scouts.length) out.push({ key: 'explore', label: 'Explore', hotkey: 'E', cost: {}, ...check(world, player, { kind: 'explore', units: scouts }) });
  const generals = ids('general');
  if (generals.length)
    out.push({ key: 'forcedMarch', label: 'Forced march', hotkey: 'F', cost: {}, ...check(world, player, { kind: 'forcedMarch', units: generals }) });
  // a resting spy may still set out: it waits by its target until it is ready
  // in a spy mission sabotage plants a bomb and a bribe turns a soldier, both free
  if (ids('spy').length) {
    const mission = inSpyMission(world, player);
    if (mission) {
      const note = `Then click an enemy building: ${BOMB_FUSE} s later the bomb takes ${Math.round(100 * BOMB_DAMAGE)}% of its full strength; a city brought to nothing loses its defences. Free.`;
      out.push({ key: 'sabotage', label: 'Plant a bomb', hotkey: 'S', cost: {}, ok: true, reason: '', note });
      const turn = `Then click an enemy unit on land up to ${SPY_MISSION_REACH} tiles away: it joins you, free, and goes unnoticed by its side for ${TURNED_UNNOTICED_SECONDS} s (unless it strikes) while it walks back to your hideout. Enemy soldiers within ${SPY_MISSION_SIGHT} tiles see your spy.`;
      out.push({ key: 'bribe', label: 'Turn unit', hotkey: 'B', cost: {}, ok: true, reason: '', note: turn });
    } else {
      out.push({ key: 'sabotage', label: 'Sabotage', hotkey: 'S', cost: {}, ok: true, reason: '' });
      out.push({ key: 'bribe', label: 'Bribe', hotkey: 'B', cost: {}, ok: true, reason: '' });
    }
  }
  return out;
}

/** Is this a construct order on a finished building (a repair)? */
function repairing(world: World, o: { type: string; site?: EntityId }): boolean {
  if (o.type !== 'construct' || !o.site) return false;
  const b = world.entities.get(o.site);
  return !!b && b.type === 'building' && b.progress >= 1;
}


function describeOrder(type: string, working: boolean, repair = false, mission = false): string {
  if (repair) return working ? 'Repairing' : 'Walking to repair';
  switch (type) {
    case 'gather':
      return working ? 'Gathering' : 'Walking to work';
    case 'fish':
      return working ? 'Fishing' : 'Sailing to the fishing grounds';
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
    case 'embark':
      return 'Boarding a transport';
    case 'trade':
      return 'Trading';
    case 'unload':
      return 'Sailing to land the troops';
    case 'ferry':
      return 'Taking troops aboard';
    case 'explore':
      return 'Exploring';
    case 'sabotage':
      return mission ? 'Going to plant a bomb' : 'Going to sabotage a building';
    case 'bribe':
      return mission ? 'Going to turn a unit' : 'Going to bribe a soldier';
    case 'deploy':
      return 'Going to set up camp';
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
  const next = p.age < LAST_AGE ? p.age + 1 : null;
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
    nextAge: next === null ? null : (AGE_NAMES[next] ?? null),
    techs: techCount(p.research),
    techsNeeded: next === null ? 0 : (AGE_TECHS_REQUIRED[next] ?? 0),
    advanceCost: ageAdvanceCost(world, p),
    advanceOk: advanceReason === null,
    advanceReason: advanceReason ?? '',
    catchUp: behind >= 2 ? 2 : behind >= 1 ? 1 : 0,
  };
}

// ── Economy ledger ──────────────────────────────────────────────────────────

/** One kind of workplace for a resource: how many work there, of how many places. */
export interface HudSource {
  name: string;
  sites: number;
  working: number;
  slots: number;
}

export interface HudLedgerRow {
  key: ResourceKind;
  stored: number;
  raw: number;
  effective: number;
  cap: number;
  /** What trading camps pay a minute, banked on top of `effective`, outside the limit. */
  camps: number;
  sources: HudSource[];
}

export interface HudEconomy {
  rows: HudLedgerRow[];
  citizens: number;
  idle: number;
  /** Caravans and merchant ships, and how many of them are on a route. */
  traders: number;
  trading: number;
}

const SOURCES: Record<ResourceKind, [BuildingKind | 'fishing', string][]> = {
  food: [
    ['farm', 'Farms'],
    ['fishing', 'Fishing boats'],
  ],
  timber: [['woodcutter', 'Woodcutters']],
  metal: [['mine', 'Mines']],
  knowledge: [
    ['library', 'Libraries'],
    ['university', 'Universities'],
  ],
  oil: [['oilWell', 'Oil wells']],
};

/** Where each resource comes from, for the ledger opened from the resource bar. */
export function hudEconomy(world: World, id: number): HudEconomy {
  const p = world.players[id];
  if (!p) throw new Error('no player');
  const camps = campIncome(world, id);
  const tally = new Map<string, HudSource>();
  const at = (k: string): HudSource => {
    let t = tally.get(k);
    if (!t) tally.set(k, (t = { name: '', sites: 0, working: 0, slots: 0 }));
    return t;
  };
  let citizens = 0;
  let idle = 0;
  let traders = 0;
  let trading = 0;
  for (const eid of world.ids) {
    const e = world.entities.get(eid);
    if (!e || e.owner !== id) continue;
    if (e.type === 'building') {
      const def = BUILDING_DEFS[e.kind];
      if (!def.resource || e.progress < 1) continue;
      const t = at(e.kind);
      t.sites++;
      t.slots += def.slots;
      t.working += Math.min(e.workers, def.slots);
    } else if (e.kind === 'fishingBoat') {
      const t = at('fishing');
      t.sites++;
      t.slots++;
      if (e.working && e.order.type === 'fish') t.working++;
    } else if (e.kind === 'caravan' || e.kind === 'merchant') {
      traders++;
      if (e.order.type === 'trade') trading++;
    } else if (e.kind === 'citizen') {
      citizens++;
      if (e.order.type === 'idle' && !e.garrisonedIn) idle++;
    }
  }
  return {
    rows: RESOURCES.map((r) => ({
      key: r,
      stored: p.stored[r],
      raw: p.rates[r].raw,
      effective: p.rates[r].effective,
      cap: p.rates[r].cap,
      camps: camps[r],
      sources: SOURCES[r].map(([k, name]) => ({ ...(tally.get(k) ?? { sites: 0, working: 0, slots: 0 }), name })),
    })),
    citizens,
    idle,
    traders,
    trading,
  };
}

function raisedThisAge(world: World, player: number, age: number): boolean {
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'building' && e.kind === 'wonder' && e.owner === player && e.era === age) return true;
  }
  return false;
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
  reason: Victory['reason'];
  youWon: boolean;
  /** You have fallen while others still fight on (several rivals). */
  youOut: boolean;
  winnerName: string;
  holder: number;
  holderName: string;
  holderIsYou: boolean;
  holderPct: number;
  timeLeft: number;
  /** A campaign battle's province ('' in a normal match). */
  place: string;
  /** In a campaign battle: you are the attacker. */
  youAttack: boolean;
  /** A rescue battle's convoy (null in any other match). */
  rescue: 'supplies' | 'troops' | 'relief' | null;
  /** A spy mission. */
  spy: boolean;
  /** A campaign battle's defender ('' in a normal match). */
  defenderName: string;
}

export interface HudBattle {
  /** "Take Ostrava within 40:00" for the attacker, "Hold Ostrava for 40:00" for the defender; a rescue's convoy to bring in; a spy mission's city to capture. */
  goal: string;
  /** A rescue: how far the convoy has got ("2 of 4 wagons in"); a spy mission: soldiers turned and bombs set off; null in other battles. */
  progress: string | null;
  timeLeft: number;
  youAttack: boolean;
  over: boolean;
}

/** m:ss, as the battle's goal and clock read. */
export function battleClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function hudBattle(world: World, local: number): HudBattle | null {
  const b = world.battle;
  if (!b) return null;
  const youAttack = b.attacker === local;
  const clock = battleClock(b.limit);
  const r = b.rescue;
  let goal = youAttack ? `Take ${b.place} within ${clock}` : `Hold ${b.place} for ${clock}`;
  let progress: string | null = null;
  if (b.spy) {
    const city = world.entities.get(b.city);
    goal = youAttack ? `Capture ${b.place} within ${clock}` : `Hold ${b.place} for ${clock}: find the spies`;
    const bombs = `${b.spy.bombs} ${b.spy.bombs === 1 ? 'bomb' : 'bombs'}`;
    progress =
      city && city.type === 'building' && city.reduced
        ? `${b.place}'s defences are down: hold the city`
        : youAttack
          ? `${b.spy.turned} ${b.spy.turned === 1 ? 'soldier' : 'soldiers'} turned, ${bombs} set off`
          : `${b.spy.turned} of your soldiers turned, ${bombs} went off`;
  }
  if (r) {
    const soldiers = r.convoy.length + r.arrived.length;
    if (youAttack) goal = r.cargo === 'relief' ? `Stop the relief of ${b.place} within ${clock}` : `Stop the convoy to ${b.place} within ${clock}`;
    else
      goal =
        r.cargo === 'supplies'
          ? `Bring ${r.need} of ${r.wagons} wagons to ${b.place} within ${clock}`
          : r.cargo === 'relief'
            ? `Bring ${r.need} of ${soldiers} soldiers into ${b.place} within ${clock}`
            : `Bring the general to ${b.place} within ${clock}`;
    progress =
      r.cargo === 'supplies'
        ? `${r.arrived.filter((a) => a.kind === 'supply').length} of ${r.need} wagons in`
        : r.cargo === 'relief'
          ? `${r.arrived.length} of ${r.need} soldiers in`
          : r.arrived.some((a) => a.kind === 'general')
          ? `The general is in ${b.place}`
          : 'The general is on the road';
  }
  return {
    goal,
    progress,
    timeLeft: Math.max(0, b.limit - world.tick * DT),
    youAttack,
    over: world.victory.winner >= 0,
  };
}

export function hudVictory(world: World, local: number): HudVictory {
  const v = world.victory;
  const holder = world.players[v.territorialHolder];
  const winner = world.players[v.winner];
  return {
    winner: v.winner,
    reason: v.reason,
    youWon: v.winner === local,
    youOut: v.winner < 0 && (world.players[local]?.eliminated ?? false),
    winnerName: winner?.name ?? '',
    holder: v.territorialHolder,
    holderName: holder?.name ?? '',
    holderIsYou: v.territorialHolder === local,
    holderPct: holder ? 100 * territoryFraction(world, holder.id) : 0,
    timeLeft: territorialTimeLeft(world),
    place: world.battle?.place ?? '',
    youAttack: world.battle?.attacker === local,
    rescue: world.battle?.rescue?.cargo ?? null,
    spy: world.battle?.goal === 'spy',
    defenderName: world.battle ? (world.players[world.battle.defender]?.name ?? '') : '',
  };
}
