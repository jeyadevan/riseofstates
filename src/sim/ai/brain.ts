/**
 * The AI opponent: a priority-ordered state machine re-evaluated every
 * `interval` ticks. It
 *  - keeps citizens on the lowest-rate resource that is still under its cap,
 *  - researches toward the next age gate, then advances,
 *  - expands to the city limit,
 *  - builds an army whose mix counters what the enemy fields, with aircraft
 *    from the Industrial Age and a nuclear missile when it can afford one,
 *  - attacks when it has a material advantage, and defends its borders,
 *  - builds a fort for a general, who keeps with the army and orders forced
 *    marches, and spies, who sabotage foe buildings and bribe enemy soldiers.
 *
 * Every command goes through `validateCommand` (the UI's validator) before it
 * is issued, and a local budget tracks resources, population, tiles and units
 * already committed this decision, so a batch never conflicts with itself.
 * The AI reads world state only; all its effects are commands. Its own memory
 * lives in `world.ai[player]` as plain data.
 */
import {
  AI_CORE_CITIZENS,
  AI_DIFFICULTY,
  RARE_GOODS,
  AI_FORCED_RATIO,
  AI_RETREAT_RATIO,
  DOCK_MIN_WATER,
  DT,
  GENERAL_RADIUS,
  AI_SURPLUS,
  AGE_TECHS_REQUIRED,
  BUILDING_DEFS,
  CITY_MIN_SPACING,
  RESOURCE_MIN_AGE,
  SUPPLY_RADIUS,
  TRACKS,
  TRANSPORT_CAPACITY,
  UNIT_DEFS,
  WORKER_RATE,
} from '../config';
import { type Command, type Validation, siteKnown, validateCommand } from '../commands';
import { SABOTAGE_WORTH, spyRaid } from './spyRaid';
import { checkPlacement } from '../buildings/placement';
import { popLimit } from '../buildings/production';
import { T_FOREST, T_HILLS, T_OIL } from '../map/tiles';
import { ageAdvanceCost, ageBlocker, techCount } from '../tech/ages';
import { maxLevelForAge, researchBlocker, researchCost } from '../tech/tracks';
import { borderRadius, cityLimit } from '../territory/borders';
import { bribeBlocker, bribePrice, dangerZones, disabled, exploredAt, inDanger, restLeft, visibleTo } from '../units/agents';
import { isAir, isNaval, roleOf } from '../units/kinds';
import { missileCount } from '../units/missiles';
import { boatsPerShoal, freeShoal } from '../economy/fishing';
import { canAfford } from '../economy/resources';
import { farthestPort, nearestPort } from '../economy/trade';
import { buildCost, unitCost } from '../buildings/kinds';
import {
  LAST_AGE,
  RESOURCES,
  type AiDifficulty,
  type BuildingKind,
  type Cost,
  type EntityId,
  type MilitaryRole,
  type PlayerId,
  type ResourceKind,
  type TrackKind,
  type UnitKind,
} from '../types';
import { buildingCenter, hostile, landRegionAt, nearestPassableTile, siteCamp, type Building, type Player, type Unit, type World } from '../world';

export interface AiState {
  next: number;
  attacking: boolean;
  target: EntityId;
  /** Tick the army reached full strength without an attack (-1 = not ready). */
  readySince?: number;
  /** Commands the validator refused at issue time (should stay 0). */
  refused: number;
  /** The rival this player makes war on (with more than one, it picks one at a time). */
  foe?: PlayerId;
  /** Tick the foe was chosen. */
  foeSince?: number;
  /** Campaign battles, attacking: when the army began to gather, and whether it has set off for the city. */
  rallySince?: number;
  marching?: boolean;
  /** Rescue battles, ambushing: the tick the ambush sprang. */
  sprungAt?: number;
  /** Spy missions, defending: the tick the hideout was first seen, and the soldiers sent against it. */
  hideoutSeen?: number;
  strike?: EntityId[];
}

export type Issue = (cmd: Command) => Validation;

export function aiState(world: World, player: PlayerId): AiState {
  let s = world.ai[player] as AiState | null | undefined;
  if (!s) {
    s = { next: player * 7, attacking: false, target: 0, refused: 0 };
    world.ai[player] = s;
  }
  return s;
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Decision context Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

class Ctx {
  readonly me: Player;
  readonly budget: Record<ResourceKind, number>;
  pop: number;
  readonly popCap: number;
  readonly used = new Set<EntityId>();
  readonly reservedTiles = new Set<number>();
  citiesPlanned = 0;
  /** Workers sent to a site this decision (not yet visible in world state). */
  readonly extraAssigned = new Map<EntityId, number>();
  /** Units queued at a building this decision. */
  readonly extraQueued = new Map<EntityId, number>();
  readonly cfg: (typeof AI_DIFFICULTY)[AiDifficulty];
  // inventory
  citizens: Unit[] = [];
  military: Unit[] = [];
  missiles: Unit[] = [];
  /** Ships, kept apart from the land army. */
  fleet: Unit[] = [];
  /** Fishing boats. */
  boats: Unit[] = [];
  /** Caravans and merchant ships. */
  traders: Unit[] = [];
  /** Merchants, who set up trading camps on rare sites. */
  factors: Unit[] = [];
  /** Troop transports. */
  transports: Unit[] = [];
  /** Stretches of land my citizens stand on: where they can walk to build. */
  readonly reach = new Set<number>();
  support: Unit[] = [];
  buildings: Building[] = [];
  cities: Building[] = [];
  enemyMilitary: Unit[] = [];
  /** Enemy ships: the land army ignores them (it cannot reach them). */
  enemyFleet: Unit[] = [];
  enemyCities: Building[] = [];
  /** Enemy trading camps: worth burning when no city is a better target. */
  enemyCamps: Building[] = [];
  /** The one rival the army marches on, and that rival's cities and soldiers. */
  foe: PlayerId = -1;
  foeCities: Building[] = [];
  foeMilitary: Unit[] = [];
  /** Every unit of the foe (citizens too): hunted down once its cities have fallen. */
  foeUnits: Unit[] = [];

  constructor(
    readonly world: World,
    readonly id: PlayerId,
    private readonly issueFn: Issue,
    readonly state: AiState,
  ) {
    const me = world.players[id];
    if (!me) throw new Error('AI for a missing player');
    this.me = me;
    this.cfg = AI_DIFFICULTY[me.ai ?? 'normal'];
    this.budget = { ...me.stored };
    let queued = 0;
    for (const eid of world.ids) {
      const e = world.entities.get(eid);
      if (!e) continue;
      if (e.type === 'building') {
        if (e.owner === id) {
          this.buildings.push(e);
          queued += e.queue.length;
          if (e.kind === 'city') this.cities.push(e);
        } else if (hostile(id, e.owner) && e.kind === 'city') this.enemyCities.push(e);
        else if (hostile(id, e.owner) && e.kind === 'tradingCamp') this.enemyCamps.push(e);
      } else if (!e.garrisonedIn) {
        if (e.owner === id) {
          if (e.kind === 'citizen') this.citizens.push(e);
          else if (e.kind === 'missile') this.missiles.push(e);
          else if (e.kind === 'fishingBoat') this.boats.push(e);
          else if (e.kind === 'transport') this.transports.push(e);
          else if (e.kind === 'caravan' || e.kind === 'merchant') this.traders.push(e);
          else if (e.kind === 'factor') this.factors.push(e);
          else if (isNaval(e.kind)) this.fleet.push(e);
          else if (UNIT_DEFS[e.kind].military) this.military.push(e);
          else this.support.push(e);
        } else if (hostile(id, e.owner) && UNIT_DEFS[e.kind].military && e.kind !== 'missile' && visibleTo(e, id)) {
          if (isNaval(e.kind)) this.enemyFleet.push(e);
          else this.enemyMilitary.push(e);
        }
      }
    }
    this.pop = me.pop + queued;
    this.popCap = popLimit(world, id);
    for (const u of this.citizens) {
      const r = landRegionAt(world, u.x, u.y);
      if (r) this.reach.add(r);
    }
    this.foe = chooseFoe(this);
    this.foeCities = this.enemyCities.filter((c) => c.owner === this.foe);
    this.foeMilitary = this.enemyMilitary.filter((u) => u.owner === this.foe);
    for (const eid of world.ids) {
      const e = world.entities.get(eid);
      if (e && e.type === 'unit' && e.owner === this.foe && e.owner >= 0 && !e.garrisonedIn && !isAir(e.kind) && e.kind !== 'missile' && e.kind !== 'spy' && e.kind !== 'scout') this.foeUnits.push(e);
    }
  }

  /** Is every city of my foe across the water from all my citizens (so the army must sail)? */
  get overseas(): boolean {
    return this.foeCities.length > 0 && this.foeCities.every((c) => !this.reach.has(regionOfCity(this.world, c)));
  }

  canPay(cost: Cost): boolean {
    return RESOURCES.every((r) => (cost[r] ?? 0) <= this.budget[r] + 1e-9);
  }

  /**
   * Hold resources back for a goal (e.g. the next age) so lower priorities
   * cannot spend them. Only what the goal will actually lack is held: if the
   * goal waits T minutes on its slowest resource, income over T covers the rest.
   */
  reserve(cost: Cost): void {
    let wait = 0; // minutes until the slowest resource is there
    for (const r of RESOURCES) {
      const short = (cost[r] ?? 0) - this.budget[r];
      if (short <= 0) continue;
      const rate = this.me.rates[r].effective;
      wait = Math.max(wait, rate > 0 ? short / rate : Infinity);
    }
    for (const r of RESOURCES) {
      const need = cost[r] ?? 0;
      if (need <= 0) continue;
      const income = Number.isFinite(wait) ? this.me.rates[r].effective * wait : 0;
      this.budget[r] = Math.max(0, Math.min(this.budget[r], this.budget[r] - need + income));
    }
  }

  /** Validate with the shared validator and the local budget, then issue. */
  try(cmd: Command, cost: Cost = {}, pop = 0): boolean {
    if (!this.canPay(cost)) return false;
    if (pop > 0 && this.pop + pop > this.popCap) return false;
    if (!validateCommand(this.world, this.id, cmd).ok) return false;
    const v = this.issueFn(cmd);
    if (!v.ok) {
      this.state.refused++;
      return false;
    }
    for (const r of RESOURCES) this.budget[r] -= cost[r] ?? 0;
    this.pop += pop;
    return true;
  }

  count(kind: BuildingKind, completeOnly = false): number {
    return this.buildings.filter((b) => b.kind === kind && (!completeOnly || b.progress >= 1)).length;
  }

  freeCitizen(prefer: (u: Unit) => boolean = () => true): Unit | null {
    const pool = this.citizens.filter((u) => !this.used.has(u.id));
    const idle = pool.find((u) => u.order.type === 'idle' && prefer(u));
    if (idle) return idle;
    return pool.find((u) => u.order.type === 'gather' && prefer(u)) ?? null;
  }
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Placement Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

/** The stretch of land a city stands on. */
function regionOfCity(world: World, c: Building): number {
  const { x, y } = buildingCenter(c);
  return landRegionAt(world, x, y);
}

function footprintFree(ctx: Ctx, kind: BuildingKind, tx: number, ty: number): boolean {
  const size = BUILDING_DEFS[kind].size;
  const { width, height } = ctx.world.map;
  // only where a citizen can walk to build it (not over the water on another island)
  if (!ctx.reach.has(landRegionAt(ctx.world, tx + 0.5, ty + 0.5))) return false;
  // Keep a one-tile lane around every building so paths never get sealed.
  for (let y = ty - 1; y <= ty + size; y++)
    for (let x = tx - 1; x <= tx + size; x++) {
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const i = y * width + x;
      if (ctx.world.buildingAt[i] || ctx.reservedTiles.has(i)) return false;
    }
  return true;
}

function reserve(ctx: Ctx, kind: BuildingKind, tx: number, ty: number): void {
  const size = BUILDING_DEFS[kind].size;
  for (let y = ty; y < ty + size; y++) for (let x = tx; x < tx + size; x++) ctx.reservedTiles.add(y * ctx.world.map.width + x);
}

/** First valid spot in square rings around (cx, cy). Deterministic. */
function findSpot(ctx: Ctx, kind: BuildingKind, cx: number, cy: number, maxR: number, minR = 0): { tx: number; ty: number } | null {
  const size = BUILDING_DEFS[kind].size;
  const ox = Math.floor(cx - size / 2);
  const oy = Math.floor(cy - size / 2);
  for (let r = minR; r <= maxR; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = ox + dx;
        const ty = oy + dy;
        if (!footprintFree(ctx, kind, tx, ty)) continue;
        if (checkPlacement(ctx.world, ctx.id, kind, tx, ty).ok) return { tx, ty };
      }
  return null;
}

/** Nearest owned tile of a terrain kind to one of my cities. */
function nearestOwnedTerrain(ctx: Ctx, terrain: number, region = 0): { x: number; y: number } | null {
  const { width, height } = ctx.world.map;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const c of ctx.cities) {
    if (c.progress < 1 || (region && regionOfCity(ctx.world, c) !== region)) continue;
    const { x: cx, y: cy } = buildingCenter(c);
    const r = Math.ceil(borderRadius(ctx.world, c));
    for (let y = Math.max(0, Math.floor(cy) - r); y <= Math.min(height - 1, Math.floor(cy) + r); y++)
      for (let x = Math.max(0, Math.floor(cx) - r); x <= Math.min(width - 1, Math.floor(cx) + r); x++) {
        const i = y * width + x;
        if (ctx.world.map.terrain[i] !== terrain || ctx.world.owner[i] !== ctx.id) continue;
        const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
  }
  return best;
}

function homeCity(ctx: Ctx): Building | null {
  return ctx.cities.find((c) => c.progress >= 1 && !c.reduced) ?? ctx.cities[0] ?? null;
}

/** How long a foe is kept, when not at war with it, before the choice is weighed again. */
const FOE_REVIEW = 120 / DT;

/**
 * Which rival to make war on, when there is more than one. Whoever is about
 * to win on territory, first: every other player turns on them. Otherwise the
 * current foe is kept while the army is out, and for a while after; then the
 * choice is weighed again: a rival whose soldiers stand in my land, then one
 * near and weak, over one far, strong or across the sea. Deterministic.
 */
function chooseFoe(ctx: Ctx): PlayerId {
  const world = ctx.world;
  const st = ctx.state;
  const rivals = world.players.filter((p) => hostile(ctx.id, p.id) && !p.eliminated);
  if (rivals.length === 0) return -1;
  const pick = (id: PlayerId): PlayerId => {
    if (st.foe !== id) {
      st.foe = id;
      st.foeSince = world.tick;
    }
    return id;
  };
  const holder = world.victory.territorialHolder;
  if (holder >= 0 && holder !== ctx.id && rivals.some((p) => p.id === holder)) return pick(holder);
  const kept = st.foe !== undefined && rivals.some((p) => p.id === st.foe);
  if (kept && (st.attacking || world.tick - (st.foeSince ?? 0) < FOE_REVIEW)) return st.foe as PlayerId;
  if (rivals.length === 1) return pick((rivals[0] as Player).id);
  const home = homeCity(ctx);
  const at = home ? buildingCenter(home) : ctx.citizens[0] ?? { x: world.map.width / 2, y: world.map.height / 2 };
  const { width } = world.map;
  let best: PlayerId = -1;
  let bestScore = Infinity;
  for (const p of rivals) {
    let near = Infinity;
    let sea = true;
    for (const c of ctx.enemyCities) {
      if (c.owner !== p.id) continue;
      const q = buildingCenter(c);
      near = Math.min(near, Math.hypot(q.x - at.x, q.y - at.y));
      if (ctx.reach.has(regionOfCity(world, c))) sea = false;
    }
    let strength = 0;
    let inMyLand = 0;
    for (const u of ctx.enemyMilitary) {
      if (u.owner !== p.id || !countsTowardArmy(u)) continue;
      const v = unitValue(u);
      strength += v;
      if (world.owner[Math.floor(u.y) * width + Math.floor(u.x)] === ctx.id) inMyLand += v;
    }
    const score = (Number.isFinite(near) ? near : 1000) + (sea ? 30 : 0) + strength / 80 - inMyLand / 20;
    if (score < bestScore) {
      bestScore = score;
      best = p.id;
    }
  }
  return pick(best);
}

/** Nearest tile of open sea (a body big enough for a harbour) within one of my cities' borders. */
function nearestSea(ctx: Ctx): { x: number; y: number } | null {
  const world = ctx.world;
  const { width, height } = world.map;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const c of ctx.cities) {
    if (c.progress < 1) continue;
    const { x: cx, y: cy } = buildingCenter(c);
    const r = Math.ceil(borderRadius(world, c));
    for (let y = Math.max(0, Math.floor(cy) - r); y <= Math.min(height - 1, Math.floor(cy) + r); y++)
      for (let x = Math.max(0, Math.floor(cx) - r); x <= Math.min(width - 1, Math.floor(cx) + r); x++) {
        const body = world.waterBody[y * width + x] as number;
        if (!body || (world.waterSize[body] ?? 0) < DOCK_MIN_WATER) continue;
        const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
  }
  return best;
}

/** Where to put a building: near the right terrain or a city, on one stretch of land if `region` is given. */
function siteFor(ctx: Ctx, kind: BuildingKind, region = 0): { tx: number; ty: number } | null {
  const home = homeCity(ctx);
  if (!home) return null;
  if (kind === 'dock') {
    const sea = nearestSea(ctx);
    return sea ? findSpot(ctx, kind, sea.x, sea.y, 5) : null;
  }
  if (kind === 'woodcutter' || kind === 'mine' || kind === 'oilWell') {
    const t = nearestOwnedTerrain(ctx, kind === 'woodcutter' ? T_FOREST : kind === 'mine' ? T_HILLS : T_OIL, region);
    return t ? findSpot(ctx, kind, t.x, t.y, 5) : null;
  }
  // Spread economy buildings over every city, nearest-first from the newest; a SAM site guards the home city first.
  const cities = kind === 'samSite' ? [home, ...ctx.cities.filter((c) => c !== home)] : [...ctx.cities].reverse();
  for (const c of cities) {
    if (c.progress < 1 || (region && regionOfCity(ctx.world, c) !== region)) continue;
    const { x, y } = buildingCenter(c);
    const spot = findSpot(ctx, kind, x, y, kind === 'farm' ? 8 : 10, 3);
    if (spot) return spot;
  }
  return null;
}

function build(ctx: Ctx, kind: BuildingKind, worker?: Unit | null): boolean {
  // a spy mission's defender repairs what it has but puts up nothing new
  const battle = ctx.world.battle;
  if (battle?.goal === 'spy' && ctx.id === battle.defender) return false;
  // a worker given builds on its own island (it may have no ship to cross)
  const spot = siteFor(ctx, kind, worker ? landRegionAt(ctx.world, worker.x, worker.y) : 0);
  if (!spot) return false;
  // a citizen on the same island, if there is one free (no ferry needed)
  const region = landRegionAt(ctx.world, spot.tx + 0.5, spot.ty + 0.5);
  // (one from over the water only if a transport is free to carry it: else the foundation would stand unbuilt)
  const shipping = ctx.transports.some((t) => t.order.type === 'idle' || t.order.type === 'move');
  const w = worker ?? ctx.freeCitizen((u) => landRegionAt(ctx.world, u.x, u.y) === region) ?? (shipping ? ctx.freeCitizen() : null);
  if (!w) return false;
  const ok = ctx.try({ kind: 'build', workers: [w.id], building: kind, at: spot }, buildCost(ctx.world, ctx.me, kind));
  if (ok) {
    reserve(ctx, kind, spot.tx, spot.ty);
    ctx.used.add(w.id);
  }
  return ok;
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Economy Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

const RESOURCE_BUILDINGS: Record<ResourceKind, BuildingKind[]> = {
  food: ['farm'],
  timber: ['woodcutter'],
  metal: ['mine'],
  knowledge: ['library', 'university'],
  oil: ['oilWell'],
};

function assignedTo(ctx: Ctx, site: EntityId): number {
  const now = ctx.citizens.filter((u) => (u.order.type === 'gather' || u.order.type === 'construct') && u.order.site === site).length;
  return now + (ctx.extraAssigned.get(site) ?? 0);
}

function queueLen(ctx: Ctx, b: Building): number {
  return b.queue.length + (ctx.extraQueued.get(b.id) ?? 0);
}

function trainAt(ctx: Ctx, b: Building, unit: UnitKind): boolean {
  const ok = ctx.try({ kind: 'train', building: b.id, unit }, unitCost(ctx.me, unit), 1);
  if (ok) ctx.extraQueued.set(b.id, (ctx.extraQueued.get(b.id) ?? 0) + 1);
  return ok;
}

/**
 * Projected raw rate per resource, counting citizens on their way. Camp
 * income is left out: it is banked outside the limit, so it must not count
 * toward a resource's cap and take workers off gathering.
 */
function projectedRates(ctx: Ctx): Record<ResourceKind, number> {
  const out: Record<ResourceKind, number> = { food: 0, timber: 0, metal: 0, knowledge: 0, oil: 0 };
  for (const b of ctx.buildings) {
    const res = BUILDING_DEFS[b.kind].resource;
    if (!res || ctx.me.age < RESOURCE_MIN_AGE[res]) continue;
    out[res] += Math.min(assignedTo(ctx, b.id), BUILDING_DEFS[b.kind].slots) * WORKER_RATE[res];
  }
  return out;
}

function unlocked(ctx: Ctx, r: ResourceKind): boolean {
  if (ctx.me.age < RESOURCE_MIN_AGE[r]) return false;
  if (r === 'knowledge') return ctx.count('library', true) > 0;
  // oil needs a seep inside the borders: the first well is a planned building
  if (r === 'oil') return ctx.count('oilWell', true) > 0;
  return true;
}

/** The unlocked resources still under their caps, the lowest projected rate first. */
function resourcesByNeed(ctx: Ctx, rates: Record<ResourceKind, number>): ResourceKind[] {
  const scored: [ResourceKind, number][] = [];
  for (const r of RESOURCES) {
    if (!unlocked(ctx, r)) continue;
    const cap = ctx.me.rates[r].cap || 100;
    if (rates[r] >= cap) continue;
    // Knowledge drives the ages and food is the backbone, so they win ties;
    // a resource already piling up in the stockpile is the last choice.
    const bias = r === 'knowledge' || r === 'food' ? 0.15 : 0;
    scored.push([r, rates[r] / cap - bias + (surplus(ctx, r) ? 1 : 0)]);
  }
  // stable: ties keep RESOURCES order
  return scored.sort((a, b) => a[1] - b[1]).map(([r]) => r);
}

function neediestResource(ctx: Ctx, rates: Record<ResourceKind, number>): ResourceKind | null {
  return resourcesByNeed(ctx, rates)[0] ?? null;
}

/** A stockpile this large (beyond what the next age costs) means workers are better spent elsewhere. */
function surplus(ctx: Ctx, r: ResourceKind): boolean {
  return ctx.me.stored[r] > AI_SURPLUS + (ageAdvanceCost(ctx.world, ctx.me)?.[r] ?? 0);
}

/**
 * A building of this resource with a free slot, that this citizen can reach:
 * on its own stretch of land, or over the water when a transport is free.
 */
function siteWithRoom(ctx: Ctx, r: ResourceKind, u: Unit): Building | null {
  const region = landRegionAt(ctx.world, u.x, u.y);
  const shipping = ctx.transports.some((t) => t.order.type === 'idle' || t.order.type === 'move');
  let far: Building | null = null;
  for (const b of ctx.buildings) {
    if (!RESOURCE_BUILDINGS[r].includes(b.kind)) continue;
    if (assignedTo(ctx, b.id) >= BUILDING_DEFS[b.kind].slots) continue;
    if (regionOfCity(ctx.world, b) === region) return b;
    far ??= b;
  }
  return shipping ? far : null;
}

/** Idle scouts ride out to see the land. */
function sendScouts(ctx: Ctx): void {
  const idle = ctx.support.filter((u) => u.kind === 'scout' && u.order.type === 'idle').map((u) => u.id);
  if (idle.length) ctx.try({ kind: 'explore', units: idle });
}

function manageWorkers(ctx: Ctx): void {
  const rates = projectedRates(ctx);
  // Finish foundations that nobody is building: with a citizen from the same
  // island, or one over the water only if a transport is free to carry it.
  const shipping = ctx.transports.some((t) => t.order.type === 'idle' || t.order.type === 'move');
  for (const b of ctx.buildings) {
    if (b.progress >= 1 || assignedTo(ctx, b.id) > 0) continue;
    const region = regionOfCity(ctx.world, b);
    const w = ctx.freeCitizen((u) => landRegionAt(ctx.world, u.x, u.y) === region) ?? (shipping ? ctx.freeCitizen() : null);
    if (w && ctx.try({ kind: 'construct', units: [w.id], site: b.id })) ctx.used.add(w.id);
  }
  repairBuildings(ctx);
  // Put idle citizens on the neediest resource they can work: at a site in
  // reach, or a new one on their own island (if there is room and timber).
  // A building that could not be placed or paid for on one island is not
  // tried again there this decision.
  const failed = new Set<string>();
  for (const u of ctx.citizens) {
    if (u.order.type !== 'idle' || ctx.used.has(u.id)) continue;
    const region = landRegionAt(ctx.world, u.x, u.y);
    const order = resourcesByNeed(ctx, rates);
    if (!order.includes('food')) order.push('food');
    for (const r of order) {
      const site = siteWithRoom(ctx, r, u);
      if (site) {
        if (ctx.try({ kind: 'gather', units: [u.id], site: site.id })) {
          ctx.used.add(u.id);
          rates[r] += WORKER_RATE[r];
          ctx.extraAssigned.set(site.id, (ctx.extraAssigned.get(site.id) ?? 0) + 1);
          break;
        }
        continue;
      }
      const kind = RESOURCE_BUILDINGS[r][0];
      if (r === 'knowledge' || !kind || failed.has(`${kind}@${region}`)) continue;
      if (build(ctx, kind, u)) {
        rates[r] += WORKER_RATE[r];
        break;
      }
      failed.add(`${kind}@${region}`);
    }
  }
  // Rebalance: move one worker off a resource that is over its cap or piling up.
  const need = neediestResource(ctx, rates);
  if (!need || surplus(ctx, need)) return;
  for (const r of RESOURCES) {
    if (r === need) continue;
    const overCap = rates[r] - WORKER_RATE[r] >= (ctx.me.rates[r].cap || 100);
    if (!overCap && !(surplus(ctx, r) && rates[r] > 0)) continue;
    const mover = ctx.citizens.find(
      (u) => !ctx.used.has(u.id) && u.order.type === 'gather' && RESOURCE_BUILDINGS[r].includes((ctx.world.entities.get(u.order.site) as Building | undefined)?.kind ?? 'city'),
    );
    if (!mover) break;
    const site = siteWithRoom(ctx, need, mover);
    if (site && ctx.try({ kind: 'gather', units: [mover.id], site: site.id })) {
      ctx.used.add(mover.id);
      ctx.extraAssigned.set(site.id, (ctx.extraAssigned.get(site.id) ?? 0) + 1);
    }
    else if (need !== 'knowledge') build(ctx, RESOURCE_BUILDINGS[need][0] ?? 'farm', mover);
    break;
  }
}

/**
 * Repair what the fighting left damaged, once it has moved on: a building
 * down to under 60% with no enemy soldier within 12 tiles gets a citizen from
 * its own island, a couple of buildings a decision.
 */
function repairBuildings(ctx: Ctx): void {
  let sent = 0;
  for (const b of ctx.buildings) {
    if (sent >= 2) return;
    if (b.progress < 1 || b.hp >= b.maxHp * 0.6) continue;
    const c = buildingCenter(b);
    if (ctx.enemyMilitary.some((u) => (u.x - c.x) ** 2 + (u.y - c.y) ** 2 < 144)) continue;
    if (ctx.citizens.some((u) => u.order.type === 'construct' && u.order.site === b.id)) continue;
    const region = regionOfCity(ctx.world, b);
    const w = ctx.freeCitizen((u) => landRegionAt(ctx.world, u.x, u.y) === region);
    if (w && ctx.try({ kind: 'construct', units: [w.id], site: b.id })) {
      ctx.used.add(w.id);
      sent++;
    }
  }
}

function trainCitizens(ctx: Ctx, limit: number = ctx.cfg.citizens): void {
  if (ctx.citizens.length >= limit) return;
  for (const c of ctx.cities) {
    if (c.progress < 1 || c.reduced || queueLen(ctx, c) >= 2) continue;
    if (ctx.citizens.length + queuedOf(ctx, 'citizen') >= limit) return;
    trainAt(ctx, c, 'citizen');
  }
}

/**
 * Fishing: a few boats once there is a dock (more each age, up to what the
 * reachable shoals can take), and every idle boat sent to the nearest shoal
 * with room.
 */
function manageBoats(ctx: Ctx): void {
  const world = ctx.world;
  const counts = boatsPerShoal(world, ctx.id);
  for (const u of ctx.boats) {
    if (u.order.type !== 'idle') continue;
    const shoal = freeShoal(world, ctx.id, u.x, u.y, counts);
    if (shoal < 0) continue;
    counts[shoal] = (counts[shoal] ?? 0) + 1;
    ctx.try({ kind: 'fish', units: [u.id], shoal });
  }
  const dock = ctx.buildings.find((b) => b.kind === 'dock' && b.progress >= 1 && queueLen(ctx, b) === 0);
  if (!dock) return;
  // the water the dock launches onto must have a shoal with room
  const c = buildingCenter(dock);
  const t = nearestPassableTile(world, Math.floor(c.x), Math.floor(c.y), 4, world.navigable);
  if (t < 0) return;
  const { width } = world.map;
  if (freeShoal(world, ctx.id, (t % width) + 0.5, Math.floor(t / width) + 0.5, counts) < 0) return;
  if (ctx.boats.length + queuedOf(ctx, 'fishingBoat') < Math.min(8, 2 + ctx.me.age)) trainAt(ctx, dock, 'fishingBoat');
}

function wonderOfAge(ctx: Ctx): boolean {
  return ctx.buildings.some((b) => b.kind === 'wonder' && b.era === ctx.me.age);
}

function doubled(c: Cost): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) if (c[r]) out[r] = (c[r] ?? 0) * 2;
  return out;
}

/**
 * Trade: a market once there are two cities, caravans on the longest route
 * between them (more each age), and any idle trader sent back to work.
 */
function manageTrade(ctx: Ctx): void {
  const world = ctx.world;
  for (const u of ctx.traders) {
    if (u.order.type !== 'idle' || u.kind !== 'caravan') continue;
    const home = nearestPort(world, ctx.id, 'city', u.x, u.y, null);
    const far = home ? farthestPort(world, home) : null;
    if (far) ctx.try({ kind: 'trade', units: [u.id], to: far.id });
  }
  const market = ctx.buildings.find((b) => b.kind === 'market' && b.progress >= 1 && queueLen(ctx, b) === 0);
  if (!market) return;
  const c = buildingCenter(market);
  const home = nearestPort(world, ctx.id, 'city', c.x, c.y, null);
  if (!home || !farthestPort(world, home)) return;
  const caravans = ctx.traders.filter((u) => u.kind === 'caravan').length;
  if (caravans + queuedOf(ctx, 'caravan') < Math.min(6, 1 + ctx.me.age)) trainAt(ctx, market, 'caravan');
}

/**
 * Rare sites: the AI works the free sites it knows of, that its age has
 * opened, that are not in enemy land and that its citizens can walk to —
 * one Merchant to each, trained one at a time at a Market.
 */
function manageRare(ctx: Ctx): void {
  const world = ctx.world;
  const { width } = world.map;
  const sent = new Set<number>();
  for (const u of ctx.factors) if (u.order.type === 'deploy') sent.add(u.order.site);
  const open: number[] = [];
  world.sites.forEach((s, i) => {
    if (sent.has(i) || siteCamp(world, i) || ctx.me.age < RARE_GOODS[s.good].age || !siteKnown(world, ctx.id, s)) return;
    const o = world.owner[(s.ty + 1) * width + s.tx + 1] as number;
    if (o >= 0 && hostile(ctx.id, o)) return;
    if (!ctx.reach.has(landRegionAt(world, s.tx + 1, s.ty + 1))) return;
    open.push(i);
  });
  let idle = 0;
  for (const u of ctx.factors) {
    if (u.order.type !== 'idle') continue;
    let best = -1;
    let bestD = Infinity;
    for (const i of open) {
      if (sent.has(i)) continue;
      const s = world.sites[i] as { tx: number; ty: number };
      const d = (s.tx + 1 - u.x) ** 2 + (s.ty + 1 - u.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0 && ctx.try({ kind: 'deploy', units: [u.id], site: best })) sent.add(best);
    else idle++;
  }
  if (idle > 0 || queuedOf(ctx, 'factor') > 0 || !open.some((i) => !sent.has(i))) return;
  const market = ctx.buildings.find((b) => b.kind === 'market' && b.progress >= 1 && queueLen(ctx, b) === 0);
  if (market) trainAt(ctx, market, 'factor');
}

function queuedOf(ctx: Ctx, kind: UnitKind): number {
  const world = ctx.buildings.reduce((n, b) => n + b.queue.filter((k) => k === kind).length, 0);
  // Units queued this decision: only citizens are queued before this is asked again.
  return world + (kind === 'citizen' ? [...ctx.extraQueued.values()].reduce((a, b) => a + b, 0) : 0);
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Research & ages Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

const PUSH_ORDER: readonly TrackKind[] = ['commerce', 'civics', 'military', 'science'];

/** The next track to research toward the age gate, or null if it is time to advance. */
function nextTrack(ctx: Ctx): TrackKind | null {
  const p = ctx.me;
  const target = p.age + 1;
  if (target > LAST_AGE) {
    // Final age: keep lifting caps.
    return PUSH_ORDER.find((t) => p.research[t] < maxLevelForAge(p.age)) ?? null;
  }
  const behind = TRACKS.filter((t) => p.research[t] < target - 1);
  if (behind.length) return [...behind].sort((a, b) => p.research[a] - p.research[b])[0] ?? null;
  if (TRACKS.filter((t) => p.research[t] >= target).length < 2) return PUSH_ORDER.find((t) => p.research[t] < target) ?? null;
  if (techCount(p.research) < (AGE_TECHS_REQUIRED[target] ?? 0)) return PUSH_ORDER.find((t) => p.research[t] < maxLevelForAge(p.age)) ?? null;
  return null;
}

function research(ctx: Ctx): void {
  if (ctx.count('library', true) === 0) return;
  const p = ctx.me;
  // Advance as soon as the gate is met.
  if (!ageBlocker(ctx.world, p)) {
    const cost = ageAdvanceCost(ctx.world, p) ?? {};
    if (ctx.try({ kind: 'advanceAge' }, cost)) return;
  }
  const track = nextTrack(ctx);
  if (track) {
    const cost = researchCost(p, track);
    if (!cost) return;
    if (!researchBlocker(ctx.world, p, track)) {
      if (ctx.try({ kind: 'research', track }, cost)) return;
    }
    ctx.reserve(cost); // save up: nothing below this priority may spend it
    return;
  }
  // Gate met but cost not affordable yet: save for the age.
  const ageCost = ageAdvanceCost(ctx.world, p);
  if (ageCost) ctx.reserve(ageCost);
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Buildings & expansion Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

function wantedBuilding(ctx: Ctx): BuildingKind | null {
  const p = ctx.me;
  const n = ctx.citizens.length;
  const underway = ctx.buildings.some((b) => b.progress < 1 && !BUILDING_DEFS[b.kind].resource && b.kind !== 'city');
  if (underway) return null;
  if (ctx.count('library') === 0 && n >= 6) return 'library';
  if (ctx.count('barracks') === 0 && n >= 9) return 'barracks';
  // with the enemy over the sea, a harbour comes next: without ships there is no war
  if (p.age >= 1 && ctx.overseas && ctx.count('dock') === 0 && siteFor(ctx, 'dock')) return 'dock';
  if (p.age >= 1 && ctx.count('university') === 0 && n >= 12) return 'university';
  if (p.age >= 1 && ctx.count('stable') === 0 && n >= 14) return 'stable';
  if (p.age >= 1 && ctx.count('siegeWorks') === 0 && n >= 16) return 'siegeWorks';
  // a fort, for its arrows and for the generals and spies it trains
  if (p.age >= 2 && ctx.count('fort') === 0 && n >= 18) return 'fort';
  if (p.age >= 2 && ctx.count('barracks') < 2 && n >= 20) return 'barracks';
  if (p.age >= 1 && ctx.count('dock') === 0 && n >= 18 && siteFor(ctx, 'dock')) return 'dock';
  if (p.age >= 1 && ctx.cities.length >= 2 && ctx.count('market') === 0 && n >= 16) return 'market';
  if (p.age >= 5 && ctx.count('oilWell') === 0 && siteFor(ctx, 'oilWell')) return 'oilWell';
  // a wonder, when the treasury can stand it twice over (not on easy)
  if (p.ai !== 'easy' && n >= 22 && !wonderOfAge(ctx) && canAfford(p, doubled(buildCost(ctx.world, p, 'wonder')))) return 'wonder';
  if (p.age >= 5 && ctx.count('airfield') === 0 && n >= 22) return 'airfield';
  // a SAM site once the enemy takes to the air (an aircraft or an airfield of theirs)
  if (p.age >= BUILDING_DEFS.samSite.minAge && ctx.count('samSite') === 0 && enemyFlies(ctx)) return 'samSite';
  if (p.age >= 6 && ctx.count('missileSilo') === 0 && n >= 26 && p.stored.metal > 500 && p.stored.oil > 400) return 'missileSilo';
  return null;
}

function constructBuildings(ctx: Ctx): void {
  const kind = wantedBuilding(ctx);
  if (kind) build(ctx, kind);
}

function expansionSite(ctx: Ctx): { tx: number; ty: number } | null {
  const world = ctx.world;
  const { width, height } = world.map;
  let best: { tx: number; ty: number } | null = null;
  let bestScore = -Infinity;
  const allCities: Building[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'building' && e.kind === 'city') allCities.push(e);
  }
  for (const c of ctx.cities) {
    if (c.progress < 1) continue;
    const { x: cx, y: cy } = buildingCenter(c);
    const r = Math.floor(borderRadius(world, c)) - 2;
    for (let ty = Math.floor(cy - r); ty <= cy + r; ty += 2)
      for (let tx = Math.floor(cx - r); tx <= cx + r; tx += 2) {
        if (tx < 1 || ty < 1 || tx > width - 4 || ty > height - 4) continue;
        const mx = tx + 1.5;
        const my = ty + 1.5;
        if (allCities.some((o) => {
          const oc = buildingCenter(o);
          return (oc.x - mx) ** 2 + (oc.y - my) ** 2 < CITY_MIN_SPACING * CITY_MIN_SPACING;
        }))
          continue;
        if (!footprintFree(ctx, 'city', tx, ty) || !checkPlacement(world, ctx.id, 'city', tx, ty).ok) continue;
        // Score: unclaimed land the new border would add (sampled).
        let gain = 0;
        for (let sy = -12; sy <= 12; sy += 3)
          for (let sx = -12; sx <= 12; sx += 3) {
            if (sx * sx + sy * sy > 144) continue;
            const x = Math.floor(mx + sx);
            const y = Math.floor(my + sy);
            if (x < 0 || y < 0 || x >= width || y >= height) continue;
            const i = y * width + x;
            if (world.owner[i] === -1 && world.map.terrain[i] !== 4) gain++;
          }
        if (gain > bestScore) {
          bestScore = gain;
          best = { tx, ty };
        }
      }
  }
  return bestScore > 3 ? best : null;
}

/**
 * A city site on an island no city stands on (and none of my citizens walk
 * on), for a colony: the open spot nearest the heart of the biggest such
 * island, the nearer home the better. Only with a transport to carry the
 * settlers. Null if there is none.
 */
function colonySite(ctx: Ctx): { tx: number; ty: number } | null {
  const world = ctx.world;
  if (!ctx.transports.some((t) => t.order.type === 'idle' || t.order.type === 'move')) return null;
  const { width, height } = world.map;
  const settled = new Set<number>(ctx.reach);
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'building' && e.kind === 'city') settled.add(regionOfCity(world, e));
  }
  // the unsettled islands: size and centre of each
  const sum = new Map<number, [number, number, number]>();
  for (let i = 0; i < width * height; i++) {
    const r = world.landRegion[i] as number;
    if (!r || settled.has(r)) continue;
    const a = sum.get(r) ?? [0, 0, 0];
    a[0]++;
    a[1] += i % width;
    a[2] += Math.floor(i / width);
    sum.set(r, a);
  }
  const home = homeCity(ctx);
  if (!home) return null;
  const hc = buildingCenter(home);
  let best: { tx: number; ty: number } | null = null;
  let bestScore = -Infinity;
  for (const [r, [n, sx, sy]] of [...sum].sort((a, b) => a[0] - b[0])) {
    if (n < 40) continue; // too small to be worth a city
    const cx = sx / n;
    const cy = sy / n;
    const score = n - Math.sqrt((cx - hc.x) ** 2 + (cy - hc.y) ** 2) * 4;
    if (score <= bestScore) continue;
    // the open spot nearest the island's heart
    for (let rr = 0; rr <= 8; rr++) {
      let spot: { tx: number; ty: number } | null = null;
      for (let dy = -rr; dy <= rr && !spot; dy++)
        for (let dx = -rr; dx <= rr && !spot; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rr) continue;
          const tx = Math.floor(cx) - 1 + dx;
          const ty = Math.floor(cy) - 1 + dy;
          if (landRegionAt(world, tx + 0.5, ty + 0.5) !== r) continue;
          if (checkPlacement(world, ctx.id, 'city', tx, ty).ok) spot = { tx, ty };
        }
      if (spot) {
        best = spot;
        bestScore = score;
        break;
      }
    }
  }
  return best;
}

/** Are there islands left to settle (so a transport is wanted for settlers)? */
function islandsToSettle(ctx: Ctx): boolean {
  return ctx.me.age >= 1 && ctx.cities.length + ctx.citiesPlanned < cityLimit(ctx.world, ctx.id) && ctx.world.landRegion.some((r) => r > 0 && !ctx.reach.has(r)) && !expansionSite(ctx);
}

function expand(ctx: Ctx): void {
  if (ctx.cities.length + ctx.citiesPlanned >= cityLimit(ctx.world, ctx.id)) return;
  if (ctx.citizens.length < 10) return;
  if (ctx.cities.some((c) => c.progress < 1)) return;
  const cost = BUILDING_DEFS.city.cost;
  if (!ctx.canPay(cost)) {
    if (ctx.me.age >= 1) ctx.reserve(cost);
    return;
  }
  const spot = expansionSite(ctx) ?? colonySite(ctx);
  const w = ctx.freeCitizen();
  if (!spot || !w) return;
  // Two builders for a city.
  const helper = ctx.freeCitizen((u) => u.id !== w.id);
  const workers = helper ? [w.id, helper.id] : [w.id];
  if (ctx.try({ kind: 'build', workers, building: 'city', at: spot }, cost)) {
    reserve(ctx, 'city', spot.tx, spot.ty);
    for (const id of workers) ctx.used.add(id);
    ctx.citiesPlanned++;
  }
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Army Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

const COUNTER: Record<MilitaryRole, MilitaryRole> = {
  light: 'heavy',
  heavy: 'ranged',
  ranged: 'cavalry',
  cavalry: 'heavy',
  siege: 'cavalry',
};

function available(ctx: Ctx, role: MilitaryRole): boolean {
  const def = UNIT_DEFS[role];
  return ctx.me.age >= def.minAge && ctx.count(def.trainedAt, true) > 0;
}

/** Counter-aware choice: answer the enemy's most common role; otherwise a balanced line. */
function desiredRole(ctx: Ctx): MilitaryRole | null {
  const enemy: Record<MilitaryRole, number> = { light: 0, heavy: 0, ranged: 0, cavalry: 0, siege: 0 };
  for (const u of ctx.enemyMilitary) {
    const r = roleOf(u.kind);
    if (r) enemy[r]++;
  }
  const mine: Record<MilitaryRole, number> = { light: 0, heavy: 0, ranged: 0, cavalry: 0, siege: 0 };
  for (const u of ctx.military) {
    const r = roleOf(u.kind);
    if (r) mine[r]++;
  }
  for (const b of ctx.buildings)
    for (const k of b.queue) {
      const r = roleOf(k);
      if (r) mine[r]++;
    }

  // Siege for breaking cities: about one in six once available.
  const total = Object.values(mine).reduce((a, b) => a + b, 0);
  if (available(ctx, 'siege') && mine.siege < Math.max(1, Math.floor(total / 6))) return 'siege';

  const order = (Object.keys(enemy) as MilitaryRole[]).filter((r) => enemy[r] > 0).sort((a, b) => enemy[b] - enemy[a]);
  for (const threat of order) {
    const answer = COUNTER[threat];
    if (available(ctx, answer) && mine[answer] < enemy[threat] * 1.2 + 1) return answer;
  }
  // Baseline mix: heavy line, ranged behind it, cavalry on the flanks.
  const mix: [MilitaryRole, number][] = [
    ['heavy', 0.35],
    ['ranged', 0.35],
    ['cavalry', 0.2],
    ['light', 0.1],
  ];
  let best: MilitaryRole | null = null;
  let bestGap = -Infinity;
  for (const [role, share] of mix) {
    if (!available(ctx, role)) continue;
    const gap = share * (total + 1) - mine[role];
    if (gap > bestGap) {
      bestGap = gap;
      best = role;
    }
  }
  return best;
}

function armyTarget(ctx: Ctx): number {
  return ctx.cfg.armyBase + ctx.cfg.armyPerAge * ctx.me.age;
}

function trainArmy(ctx: Ctx): void {
  // Supply wagon from the Medieval Age, so invasions survive attrition.
  if (ctx.me.age >= 2 && ctx.support.filter((u) => u.kind === 'supply').length + queuedOf(ctx, 'supply') === 0) {
    const city = ctx.cities.find((c) => c.progress >= 1 && !c.reduced && queueLen(ctx, c) < 2);
    if (city) trainAt(ctx, city, 'supply');
  }
  const queuedMilitary = ctx.buildings.reduce((n, b) => n + b.queue.filter((k) => UNIT_DEFS[k].military).length, 0);
  let room = armyTarget(ctx) + 4 - ctx.military.filter(countsTowardArmy).length - queuedMilitary;
  trainAir(ctx);
  trainAntiAir(ctx);
  trainTransports(ctx);
  trainFleet(ctx);
  // one missile in the silo when it can be afforded
  if (ctx.missiles.length === 0 && missileCount(ctx.world, ctx.id) === 0) {
    const silo = ctx.buildings.find((b) => b.kind === 'missileSilo' && b.progress >= 1 && queueLen(ctx, b) === 0);
    if (silo) trainAt(ctx, silo, 'missile');
  }
  for (let i = 0; i < 4 && room > 0; i++) {
    const role = desiredRole(ctx);
    if (!role) return;
    const where = ctx.buildings.find((b) => b.progress >= 1 && b.kind === UNIT_DEFS[role].trainedAt && queueLen(ctx, b) < 2);
    if (!where) return;
    if (!trainAt(ctx, where, role)) return;
    room--;
  }
}

/** Ships to carry half the army at a time, when the enemy lies over the sea (shuttles fetch the rest). */
function transportsWanted(ctx: Ctx): number {
  return ctx.overseas ? Math.max(1, Math.min(3, Math.ceil(armyTarget(ctx) / 2 / TRANSPORT_CAPACITY))) : 0;
}

function trainTransports(ctx: Ctx): void {
  // one for settlers as soon as there are islands to claim; more for war once the army is half built
  const settlers = ctx.transports.length + queuedOf(ctx, 'transport') === 0 && islandsToSettle(ctx);
  const want = settlers ? 1 : ctx.military.length >= armyTarget(ctx) / 2 ? transportsWanted(ctx) : 0;
  if (!want) return;
  if (ctx.transports.length + queuedOf(ctx, 'transport') >= want) return;
  const dock = ctx.buildings.find((b) => b.kind === 'dock' && b.progress >= 1 && queueLen(ctx, b) < 2);
  if (dock) trainAt(ctx, dock, 'transport');
}

/** A modest fleet once the land army is half built: warships, battleships one in three, submarines to answer big ships. */
function trainFleet(ctx: Ctx): void {
  const dock = ctx.buildings.find((b) => b.kind === 'dock' && b.progress >= 1 && queueLen(ctx, b) < 2);
  if (!dock || ctx.military.length < armyTarget(ctx) / 2) return;
  const queued = (k: UnitKind) => ctx.buildings.reduce((n, b) => n + b.queue.filter((q) => q === k).length, 0);
  const have = (k: UnitKind) => ctx.fleet.filter((u) => u.kind === k).length + queued(k);
  const total = have('warship') + have('battleship') + have('submarine');
  const age = ctx.me.age;
  if (total >= 2 + Math.floor(age / 2) * 2) return;
  const theirs = (k: UnitKind) => ctx.enemyFleet.filter((u) => u.kind === k).length;
  if (age >= UNIT_DEFS.submarine.minAge && have('submarine') < theirs('battleship')) trainAt(ctx, dock, 'submarine');
  else if (age >= UNIT_DEFS.battleship.minAge && have('battleship') * 3 < total) trainAt(ctx, dock, 'battleship');
  else trainAt(ctx, dock, 'warship');
}

/**
 * The fleet sails once it is three ships strong: for the enemy's docks first
 * (sink the fleet where it is built), then the enemy building nearest the
 * water. Under strength, or with nothing in reach, it waits off its own dock.
 */
function commandFleet(ctx: Ctx): void {
  const world = ctx.world;
  const ships = ctx.fleet.filter((u) => !ctx.used.has(u.id));
  if (ships.length === 0) return;
  const { width } = world.map;
  const first = ships[0] as Unit;
  const body = world.waterBody[Math.floor(first.y) * width + Math.floor(first.x)] as number;
  // enemy buildings near this water: docks first, then whatever lies closest to the shore
  let best: Building | null = null;
  let bestScore = Infinity;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || !hostile(ctx.id, b.owner) || b.hp <= 0 || (b.kind === 'city' && b.reduced)) continue;
    const shore = shoreDistance(world, b, body);
    if (shore > 6) continue;
    const score = shore + (b.kind === 'dock' ? -100 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  const idle = ships.filter((u) => u.order.type === 'idle');
  if (best && ships.length >= 3) {
    if (idle.length) ctx.try({ kind: 'attackMove', units: idle.map((u) => u.id), to: buildingCenter(best) });
    return;
  }
  const dock = ctx.buildings.find((b) => b.kind === 'dock');
  if (!dock || !idle.length) return;
  const c = buildingCenter(dock);
  const away = idle.filter((u) => (u.x - c.x) ** 2 + (u.y - c.y) ** 2 > 64);
  if (away.length) ctx.try({ kind: 'move', units: away.map((u) => u.id), to: c });
}

/** Tiles from a building's footprint to the nearest water of one body (within 6), or Infinity. */
function shoreDistance(world: World, b: Building, body: number): number {
  const { width, height } = world.map;
  let best = Infinity;
  for (let y = Math.max(0, b.ty - 6); y < Math.min(height, b.ty + b.size + 6); y++)
    for (let x = Math.max(0, b.tx - 6); x < Math.min(width, b.tx + b.size + 6); x++) {
      if (world.waterBody[y * width + x] !== body) continue;
      const dx = Math.max(b.tx - x, 0, x - (b.tx + b.size - 1));
      const dy = Math.max(b.ty - y, 0, y - (b.ty + b.size - 1));
      best = Math.min(best, Math.max(dx, dy));
    }
  return best;
}

const GUNSHIPS_MAX = 4;
const GROUND_PER_GUNSHIP = 8;

/**
 * Fighters to match the enemy's aircraft (at least two); a gunship for every
 * eight soldiers the enemy has on the ground (up to four); bombers about one
 * in six of the army.
 */
function trainAir(ctx: Ctx): void {
  const field = ctx.buildings.find((b) => b.kind === 'airfield' && b.progress >= 1 && queueLen(ctx, b) < 2);
  if (!field) return;
  const queued = (k: UnitKind) => ctx.buildings.reduce((n, b) => n + b.queue.filter((q) => q === k).length, 0);
  const have = (k: UnitKind) => ctx.military.filter((u) => u.kind === k).length + queued(k);
  const enemyAir = ctx.enemyMilitary.filter((u) => isAir(u.kind)).length;
  if (have('fighter') < Math.max(2, enemyAir)) {
    trainAt(ctx, field, 'fighter');
    return;
  }
  const enemyGround = ctx.enemyMilitary.filter((u) => !isAir(u.kind) && !isNaval(u.kind)).length;
  if (ctx.me.age >= UNIT_DEFS.helicopter.minAge && have('helicopter') < Math.min(GUNSHIPS_MAX, Math.floor(enemyGround / GROUND_PER_GUNSHIP))) {
    trainAt(ctx, field, 'helicopter');
    return;
  }
  if (ctx.me.age >= UNIT_DEFS.bomber.minAge && have('bomber') < Math.max(1, Math.floor(ctx.military.length / 6))) trainAt(ctx, field, 'bomber');
}

const AA_MAX = 6;
const AIR_PER_AA = 2;

/** Does the enemy fly: an aircraft of theirs, or an airfield? */
function enemyFlies(ctx: Ctx): boolean {
  if (ctx.enemyMilitary.some((u) => isAir(u.kind))) return true;
  for (const id of ctx.world.ids) {
    const e = ctx.world.entities.get(id);
    if (e && e.type === 'building' && e.kind === 'airfield' && hostile(ctx.id, e.owner)) return true;
  }
  return false;
}

/** Anti-aircraft at the Siege Works: about one for every two enemy aircraft, up to six. */
function trainAntiAir(ctx: Ctx): void {
  if (ctx.me.age < UNIT_DEFS.antiAir.minAge) return;
  const works = ctx.buildings.find((b) => b.kind === 'siegeWorks' && b.progress >= 1 && queueLen(ctx, b) < 2);
  if (!works) return;
  const enemyAir = ctx.enemyMilitary.filter((u) => isAir(u.kind)).length;
  const have = ctx.military.filter((u) => u.kind === 'antiAir').length + queuedOf(ctx, 'antiAir');
  if (have < Math.min(AA_MAX, Math.ceil(enemyAir / AIR_PER_AA))) trainAt(ctx, works, 'antiAir');
}

/** Does a unit count toward the army the AI builds and weighs? Anti-aircraft cannot hit troops: it only escorts. */
export function countsTowardArmy(u: Unit): boolean {
  return u.kind !== 'antiAir';
}

/** Send a ready missile at the enemy city with the most soldiers around it (within range). */
function launchMissiles(ctx: Ctx): void {
  const m = ctx.missiles.find((u) => u.order.type === 'idle');
  if (!m) return;
  let best: { x: number; y: number } | null = null;
  let bestScore = 0;
  for (const c of ctx.enemyCities) {
    if (c.reduced) continue;
    const p = buildingCenter(c);
    const near = ctx.enemyMilitary.filter((u) => (u.x - p.x) ** 2 + (u.y - p.y) ** 2 < 49).length;
    const score = 4 + near;
    if (score > bestScore && validateCommand(ctx.world, ctx.id, { kind: 'move', units: [m.id], to: p }).ok) {
      bestScore = score;
      best = p;
    }
  }
  if (best) ctx.try({ kind: 'move', units: [m.id], to: best });
}

function unitValue(u: Unit): number {
  const c = UNIT_DEFS[u.kind].cost;
  return ((c.food ?? 0) + (c.timber ?? 0) + (c.metal ?? 0) + (c.oil ?? 0)) * (u.hp / u.maxHp) * (1 + 0.25 * u.tier);
}

/** Where an attack target stands. */
function targetPoint(e: Building | Unit): { x: number; y: number } {
  return e.type === 'building' ? buildingCenter(e) : { x: e.x, y: e.y };
}

/**
 * What to march on: the foe's cities, reduced ones first (one hold from
 * capture), then the one that is near and lightly defended. With its cities
 * all fallen, the foe lives on while it has citizens: hunt the nearest down
 * (the land army only; ships at sea are the fleet's).
 */
function attackTarget(ctx: Ctx, from: { x: number; y: number }): Building | Unit | null {
  if (ctx.foeCities.length === 0) {
    let near: Unit | null = null;
    let nearD = Infinity;
    for (const u of ctx.foeUnits) {
      if (isNaval(u.kind)) continue;
      const d = (u.x - from.x) ** 2 + (u.y - from.y) ** 2;
      if (d < nearD) {
        nearD = d;
        near = u;
      }
    }
    return near;
  }
  let best: Building | null = null;
  let bestScore = Infinity;
  for (const c of ctx.foeCities) {
    const p = buildingCenter(c);
    let guard = 0;
    for (const u of ctx.enemyMilitary) if (countsTowardArmy(u) && (u.x - p.x) ** 2 + (u.y - p.y) ** 2 < 144) guard += unitValue(u);
    const score = Math.sqrt((p.x - from.x) ** 2 + (p.y - from.y) ** 2) + guard / 60 - (c.reduced ? 1000 : 0) + (c.kind === 'city' && c.tier === 1 ? 6 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  // the foe's trading camps, if one lies handier than any city
  for (const c of ctx.enemyCamps) {
    if (c.owner !== ctx.foe) continue;
    const p = buildingCenter(c);
    const score = Math.sqrt((p.x - from.x) ** 2 + (p.y - from.y) ** 2) + 12;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function centroid(units: Unit[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const u of units) {
    x += u.x;
    y += u.y;
  }
  return { x: x / Math.max(1, units.length), y: y / Math.max(1, units.length) };
}

function commandArmy(ctx: Ctx): void {
  const st = ctx.state;
  const world = ctx.world;
  const army = ctx.military.filter((u) => !ctx.used.has(u.id));
  const { width } = world.map;

  // Defend: enemy soldiers inside my borders take priority.
  const intruders = ctx.enemyMilitary.filter((u) => world.owner[Math.floor(u.y) * width + Math.floor(u.x)] === ctx.id);
  if (intruders.length > 0 && !st.attacking) {
    const at = centroid(intruders);
    const idle = army.filter((u) => u.order.type === 'idle' || u.order.type === 'move');
    if (idle.length) ctx.try({ kind: 'attackMove', units: idle.map((u) => u.id), to: at });
    return;
  }

  // anti-aircraft march with the army but are not weighed or counted: they cannot hit troops
  const fighting = army.filter(countsTowardArmy);
  const mine = fighting.reduce((s, u) => s + unitValue(u), 0);
  // measured against the foe alone: the others are not the ones being fought
  const theirs = ctx.foeMilitary.filter(countsTowardArmy).reduce((s, u) => s + unitValue(u), 0);
  if (st.attacking) {
    const found = world.entities.get(st.target);
    // gone, taken (by me or by a third party), or the foe has changed
    const target = found && found.owner === ctx.foe ? found : null;
    const lost = !target;
    if (fighting.length < 3 || mine < theirs * AI_RETREAT_RATIO) {
      // Retreat and regroup at home.
      st.attacking = false;
      st.readySince = -1;
      const home = homeCity(ctx);
      if (home && army.length) ctx.try({ kind: 'move', units: army.map((u) => u.id), to: { x: home.tx + 1.5, y: home.ty + home.size + 2.5 } });
      return;
    }
    if (lost) {
      const next = attackTarget(ctx, centroid(army));
      if (!next) {
        st.attacking = false;
        return;
      }
      st.target = next.id;
      const c = targetPoint(next);
      const wagons = ctx.support.filter((u) => u.kind === 'supply' || u.kind === 'general').map((u) => u.id);
      ctx.try({ kind: 'attackMove', units: [...army.map((u) => u.id), ...wagons], to: c });
      return;
    }
    // Send stragglers and reinforcements to the front (a hunted unit moves: follow it).
    const c = targetPoint(target);
    const front = target.type === 'building' ? regionOfCity(world, target) : landRegionAt(world, c.x, c.y);
    // over the sea with every transport lost and nobody landed: call it off (the ready check waits for new ships)
    if (ctx.transports.length === 0 && !army.some((u) => landRegionAt(world, u.x, u.y) === front)) {
      st.attacking = false;
      st.readySince = -1;
      return;
    }
    const stale = (u: Unit) => target.type === 'unit' && u.order.type === 'attackMove' && (u.order.x - c.x) ** 2 + (u.order.y - c.y) ** 2 > 64;
    const idle = army.filter((u) => (u.order.type === 'idle' || stale(u)) && (u.x - c.x) ** 2 + (u.y - c.y) ** 2 > 100);
    // troops left on the wrong shore sail as soon as a transport is free to fetch them
    const ashore = army.filter((u) => u.order.type !== 'embark' && landRegionAt(world, u.x, u.y) !== front && !idle.includes(u));
    const send = ctx.transports.some((t) => t.order.type === 'idle') ? [...idle, ...ashore] : idle;
    if (send.length) ctx.try({ kind: 'attackMove', units: send.map((u) => u.id), to: c });
    return;
  }

  // Built up: attack when clearly stronger, or, having waited long enough, when not clearly weaker.
  if (fighting.length < armyTarget(ctx)) {
    st.readySince = -1;
    return;
  }
  if (st.readySince === undefined || st.readySince < 0) st.readySince = world.tick;
  const waited = (world.tick - st.readySince) * DT;
  const ready = mine >= theirs * ctx.cfg.attackRatio || (waited >= ctx.cfg.patience && mine >= theirs * AI_FORCED_RATIO);
  if (!ready) return;
  // over the sea, wait for the ships to carry the first wave
  if (ctx.overseas && ctx.transports.filter((t) => t.order.type === 'idle' || t.order.type === 'move').length < transportsWanted(ctx)) return;
  const target = attackTarget(ctx, centroid(army));
  if (!target) return;
  st.readySince = -1;
  st.attacking = true;
  st.target = target.id;
  const wagons = ctx.support.filter((u) => u.kind === 'supply' || u.kind === 'general').map((u) => u.id);
  ctx.try({ kind: 'attackMove', units: [...army.map((u) => u.id), ...wagons], to: targetPoint(target) });
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Generals and spies Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

/**
 * The army in a campaign battle. Attacking: gather in front of the camp (until
 * every starting unit is there, or BATTLE_RALLY_SECONDS), then drive at the
 * city and never fall back; levies follow. Defending: stay within BATTLE_GUARD
 * of the city, and fight whatever comes within BATTLE_REACT of it.
 */
function battleArmy(ctx: Ctx): void {
  const world = ctx.world;
  const b = world.battle;
  const city = b ? world.entities.get(b.city) : undefined;
  if (!b || !city || city.type !== 'building') return;
  const c = buildingCenter(city);
  let army = ctx.military.filter((u) => !ctx.used.has(u.id));
  if (army.length === 0) return;
  const ids = (us: readonly Unit[]) => us.map((u) => u.id);
  const camp = world.entities.get(b.camp);
  const a = camp && camp.type === 'building' ? buildingCenter(camp) : centroid(army);
  const len = Math.hypot(c.x - a.x, c.y - a.y) || 1;
  const ux = (c.x - a.x) / len;
  const uy = (c.y - a.y) / len;

  if (ctx.id === b.attacker) {
    const st = ctx.state;
    if (!st.marching) {
      const rally = { x: a.x + ux * 6, y: a.y + uy * 6 };
      if (st.rallySince === undefined) st.rallySince = world.tick;
      const mine = b.veterans.filter((v) => v.owner === ctx.id).map((v) => world.entities.get(v.id));
      const gathered = mine.every((u) => !u || u.type !== 'unit' || u.owner !== ctx.id || Math.hypot(u.x - rally.x, u.y - rally.y) <= 8);
      if (!gathered && (world.tick - st.rallySince) * DT < BATTLE_RALLY_SECONDS) {
        const far = army.filter((u) => u.order.type !== 'move' && Math.hypot(u.x - rally.x, u.y - rally.y) > 6);
        if (far.length) ctx.try({ kind: 'move', units: ids(far), to: rally });
        return;
      }
      st.marching = true;
      const wagons = ctx.support.filter((u) => u.kind === 'supply' || u.kind === 'general');
      ctx.try({ kind: 'attackMove', units: [...ids(army), ...ids(wagons)], to: c });
      return;
    }
    const idle = army.filter((u) => u.order.type === 'idle' || u.order.type === 'move');
    if (idle.length) ctx.try({ kind: 'attackMove', units: ids(idle), to: c });
    // supply wagons keep up with the army, or attrition wears it away on enemy ground
    // (to the soldier nearest the army's middle: the middle itself may be a building the army surrounds)
    const heart = centroid(army);
    let core = army[0]!;
    for (const u of army) if (Math.hypot(u.x - heart.x, u.y - heart.y) < Math.hypot(core.x - heart.x, core.y - heart.y)) core = u;
    const lagging = ctx.support.filter(
      (u) => u.kind === 'supply' && Math.hypot(u.x - heart.x, u.y - heart.y) > SUPPLY_RADIUS / 2 && !(u.order.type === 'move' && Math.hypot(u.order.x - core.x, u.order.y - core.y) < 3),
    );
    if (lagging.length) ctx.try({ kind: 'move', units: ids(lagging), to: { x: core.x, y: core.y } });
    return;
  }

  if (b.goal === 'spy') army = strikeHideout(ctx, army);
  if (army.length === 0) return;
  const near = ctx.enemyMilitary.filter((u) => Math.hypot(u.x - c.x, u.y - c.y) <= BATTLE_REACT);
  if (near.length) {
    const at = centroid(near);
    const free = army.filter((u) => u.order.type !== 'attack' && !(u.order.type === 'attackMove' && Math.hypot(u.order.x - at.x, u.order.y - at.y) < 4));
    if (free.length) ctx.try({ kind: 'attackMove', units: ids(free), to: at });
    return;
  }
  const front = { x: c.x - ux * 3, y: c.y - uy * 3 };
  const strays = army.filter((u) => Math.hypot(u.x - c.x, u.y - c.y) > BATTLE_GUARD && !(u.order.type === 'move' && Math.hypot(u.order.x - front.x, u.order.y - front.y) < 2));
  if (strays.length) ctx.try({ kind: 'move', units: ids(strays), to: front });
}

/**
 * A spy mission, defending: once the hideout has been seen, a third of the
 * free soldiers (nearest it first) go to destroy it, one strike at a time: a
 * new one only when every soldier of the last is dead or turned. Returns the
 * soldiers left for the city's defence.
 */
function strikeHideout(ctx: Ctx, army: Unit[]): Unit[] {
  const world = ctx.world;
  const b = world.battle!;
  const st = ctx.state;
  const hideout = world.entities.get(b.camp);
  if (!hideout || hideout.type !== 'building' || hideout.hp <= 0 || !hostile(ctx.id, hideout.owner)) return army;
  const h = buildingCenter(hideout);
  if (st.hideoutSeen === undefined) {
    if (!exploredAt(world, ctx.id, h.x, h.y)) return army;
    st.hideoutSeen = world.tick;
  }
  const alive = (st.strike ?? []).filter((id) => {
    const u = world.entities.get(id);
    return u && u.type === 'unit' && u.owner === ctx.id && u.hp > 0;
  });
  if (alive.length === 0) {
    const d = (u: Unit) => Math.hypot(u.x - h.x, u.y - h.y);
    const picked = [...army].sort((p, q) => d(p) - d(q) || p.id - q.id).slice(0, Math.ceil(army.length / 3));
    st.strike = picked.map((u) => u.id);
    ctx.try({ kind: 'attack', units: st.strike, target: hideout.id });
    alive.push(...st.strike);
  }
  const busy = new Set(alive);
  return army.filter((u) => !busy.has(u.id));
}

/**
 * The ambush in a rescue battle. It waits where it stands (fighting only what
 * comes within its reach) until a convoy unit comes within AMBUSH_SPRING of
 * any of it, or AMBUSH_WAIT has passed. Then each unit not already on a
 * convoy unit attacks the one nearest it. With no convoy left on the field,
 * idle units attack-move to the enemy army.
 */
function ambush(ctx: Ctx): void {
  const world = ctx.world;
  const b = world.battle;
  const r = b?.rescue;
  if (!b || !r) return;
  const army = ctx.military.filter((u) => !ctx.used.has(u.id));
  if (army.length === 0) return;
  const convoy: Unit[] = [];
  for (const c of r.convoy) {
    const u = world.entities.get(c.id);
    if (u && u.type === 'unit' && u.owner === b.defender && u.hp > 0 && !u.garrisonedIn) convoy.push(u);
  }
  const st = ctx.state;
  if (st.sprungAt === undefined) {
    const close = convoy.some((c) => army.some((u) => Math.hypot(u.x - c.x, u.y - c.y) <= AMBUSH_SPRING));
    if (!close && world.tick * DT < AMBUSH_WAIT) return;
    st.sprungAt = world.tick;
  }
  if (convoy.length === 0) {
    if (ctx.enemyMilitary.length === 0) return;
    const idle = army.filter((u) => u.order.type === 'idle');
    if (idle.length) ctx.try({ kind: 'attackMove', units: idle.map((u) => u.id), to: centroid(ctx.enemyMilitary) });
    return;
  }
  const hunted = new Set(convoy.map((u) => u.id));
  // one attack per target, by everyone it is nearest to (in the order they come)
  const after = new Map<EntityId, EntityId[]>();
  for (const u of army) {
    if (u.order.type === 'attack' && hunted.has(u.order.target)) continue;
    let best = convoy[0]!;
    for (const c of convoy) if (Math.hypot(c.x - u.x, c.y - u.y) < Math.hypot(best.x - u.x, best.y - u.y)) best = c;
    after.set(best.id, [...(after.get(best.id) ?? []), u.id]);
  }
  for (const [target, units] of after) ctx.try({ kind: 'attack', units, target });
}

/** Rescue battles: how close (tiles) a convoy unit must come to the ambush for it to spring. */
export const AMBUSH_SPRING = 24;
/** Rescue battles: the longest the ambush waits before it springs (s). */
export const AMBUSH_WAIT = 60;
/** Farther than this (tiles) from where it is bound, an army led by a general goes on a forced march. */
const MARCH_FAR = 20;
/** Campaign battles: how far from its city a defender's army stays (tiles). */
export const BATTLE_GUARD = 12;
/** Campaign battles: the longest an attacker waits for its army to gather (s). */
export const BATTLE_RALLY_SECONDS = 120;
/** Campaign battles: how close to the city an enemy must come for the defender to fight it (tiles). */
export const BATTLE_REACT = 18;
/** Metal a bribe must leave in the treasury. */
const BRIBE_KEEP = 100;

/** The fort's people, once there is an army: a general to lead it, then spies, as many as the difficulty keeps. */
function trainAgents(ctx: Ctx): void {
  if (ctx.military.length < 3) return;
  const fort = ctx.buildings.find((b) => b.kind === 'fort' && b.progress >= 1 && queueLen(ctx, b) < 2);
  if (!fort) return;
  // counting those aboard a ship too
  const have = (k: UnitKind) => {
    let n = queuedOf(ctx, k);
    for (const id of ctx.world.ids) {
      const u = ctx.world.entities.get(id);
      if (u && u.type === 'unit' && u.owner === ctx.id && u.kind === k) n++;
    }
    return n;
  };
  if (have('general') < ctx.cfg.generals) trainAt(ctx, fort, 'general');
  else if (have('spy') < ctx.cfg.spies) trainAt(ctx, fort, 'spy');
}

/** The soldiers a general leads: the army on land. */
function landArmy(ctx: Ctx): Unit[] {
  return ctx.military.filter((u) => !isAir(u.kind));
}

/** The soldier nearest the army's middle: always on land, where the middle itself may not be. */
function heartOf(army: readonly Unit[]): Unit | null {
  const c = centroid([...army]);
  let best: Unit | null = null;
  let bestD = Infinity;
  for (const u of army) {
    const d = (u.x - c.x) ** 2 + (u.y - c.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

/** Where the army is bound: the target of its attack, or intruders it is driving out. */
function armyGoal(ctx: Ctx): { x: number; y: number } | null {
  if (ctx.state.attacking) {
    const t = ctx.world.entities.get(ctx.state.target);
    return t ? targetPoint(t) : null;
  }
  const { width } = ctx.world.map;
  const intruders = ctx.enemyMilitary.filter((u) => ctx.world.owner[Math.floor(u.y) * width + Math.floor(u.x)] === ctx.id);
  return intruders.length ? centroid(intruders) : null;
}

/**
 * Generals keep to the heart of the army on their own land (their leadership
 * reaches only the soldiers near them), and order a forced march when it has
 * far to go. They cross the sea only with the army, when it sets out (as the
 * supply wagons do): following it over on their own would keep a transport
 * from the troops.
 */
function commandGenerals(ctx: Ctx): void {
  const generals = ctx.support.filter((u) => u.kind === 'general');
  if (generals.length === 0) return;
  const world = ctx.world;
  const army = landArmy(ctx);
  const goal = armyGoal(ctx);
  const r2 = GENERAL_RADIUS * GENERAL_RADIUS;
  for (const g of generals) {
    if (g.order.type !== 'idle' && g.order.type !== 'move' && g.order.type !== 'attackMove') continue; // boarding a ship, or fighting
    const region = landRegionAt(world, g.x, g.y);
    const heart = heartOf(army.filter((u) => landRegionAt(world, u.x, u.y) === region));
    if (!heart) continue; // no army on its land: it waits
    const d2 = (g.x - heart.x) ** 2 + (g.y - heart.y) ** 2;
    const bound = g.order.type === 'move' ? (g.order.x - heart.x) ** 2 + (g.order.y - heart.y) ** 2 : Infinity;
    if (d2 > 16 && bound > 16) ctx.try({ kind: 'move', units: [g.id], to: { x: heart.x, y: heart.y } });
    if (!goal || d2 > r2 / 4 || (heart.x - goal.x) ** 2 + (heart.y - goal.y) ** 2 <= MARCH_FAR * MARCH_FAR) continue;
    const led = army.filter((u) => (u.x - g.x) ** 2 + (u.y - g.y) ** 2 <= r2).length;
    if (led >= 4) ctx.try({ kind: 'forcedMarch', units: [g.id] });
  }
}

/**
 * Work for a spy, best first: silence the city the army is storming; buy
 * the dearest enemy soldier it can afford; put a foe building out of
 * action, one turning out soldiers before one gathering. Only targets on its
 * own land, and (but for the city stormed) away from the guns of cities and
 * forts, since a spy that has acted is seen for a while.
 */
function spyMission(ctx: Ctx, spy: Unit, taken: ReadonlySet<EntityId>): { kind: 'sabotage' | 'bribe'; target: EntityId; cost: Cost } | null {
  const world = ctx.world;
  const region = landRegionAt(world, spy.x, spy.y);
  const dist = (x: number, y: number) => Math.hypot(x - spy.x, y - spy.y);
  if (ctx.state.attacking) {
    const t = world.entities.get(ctx.state.target);
    const heart = heartOf(landArmy(ctx));
    if (t && t.type === 'building' && !t.reduced && !taken.has(t.id) && !disabled(world, t) && heart) {
      const c = buildingCenter(t);
      if ((heart.x - c.x) ** 2 + (heart.y - c.y) ** 2 < 15 * 15 && landRegionAt(world, c.x, c.y) === region) return { kind: 'sabotage', target: t.id, cost: {} };
    }
  }
  const danger = dangerZones(world, ctx.id);
  let bribe: { target: EntityId; cost: Cost } | null = null;
  let bribeScore = 0;
  for (const u of ctx.enemyMilitary) {
    if (taken.has(u.id) || bribeBlocker(world, ctx.id, u) || landRegionAt(world, u.x, u.y) !== region || inDanger(danger, u.x, u.y)) continue;
    const d = dist(u.x, u.y);
    const cost = bribePrice(world, ctx.id, u);
    if (d > 40 || (cost.metal ?? 0) > ctx.budget.metal - BRIBE_KEEP) continue;
    const score = unitValue(u) / (1 + d / 12);
    if (score > bribeScore) {
      bribeScore = score;
      bribe = { target: u.id, cost };
    }
  }
  if (bribe) return { kind: 'bribe', ...bribe };
  let best: EntityId = 0;
  let bestScore = 0;
  for (const id of world.ids) {
    const b = world.entities.get(id);
    if (!b || b.type !== 'building' || b.owner !== ctx.foe || b.progress < 1 || taken.has(id) || disabled(world, b)) continue;
    const worth = SABOTAGE_WORTH[b.kind];
    if (!worth) continue;
    const c = buildingCenter(b);
    const d = dist(c.x, c.y);
    if (d > 60 || landRegionAt(world, c.x, c.y) !== region || inDanger(danger, c.x, c.y)) continue;
    const training = BUILDING_DEFS[b.kind].trains.length === 0 || b.queue.length > 0;
    const score = (worth * (training ? 1 : 0.2)) / (1 + d / 15);
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best ? { kind: 'sabotage', target: best, cost: {} } : null;
}

/** Spies go about their work; one found out, or resting, slips back home. */
function commandSpies(ctx: Ctx): void {
  const world = ctx.world;
  const spies = ctx.support.filter((u) => u.kind === 'spy');
  if (spies.length === 0) return;
  const taken = new Set<EntityId>();
  for (const s of spies) if (s.order.type === 'sabotage' || s.order.type === 'bribe') taken.add(s.order.target);
  for (const s of spies) {
    if (s.order.type === 'sabotage' || s.order.type === 'bribe' || s.order.type === 'embark') continue;
    if ((s.revealedUntil ?? -1) > world.tick || restLeft(world, s) > 0) {
      // home: an own city on its land (it does not take ship)
      const region = landRegionAt(world, s.x, s.y);
      const home = ctx.cities.find((c) => c.progress >= 1 && regionOfCity(world, c) === region);
      if (!home || s.order.type !== 'idle') continue;
      const to = { x: home.tx + 1.5, y: home.ty + home.size + 2.5 };
      if ((s.x - to.x) ** 2 + (s.y - to.y) ** 2 > 36) ctx.try({ kind: 'move', units: [s.id], to });
      continue;
    }
    const m = spyMission(ctx, s, taken);
    if (m && ctx.try({ kind: m.kind, units: [s.id], target: m.target }, m.cost)) taken.add(m.target);
  }
}

// Ã¢â€â‚¬Ã¢â€â‚¬ Entry point Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

export function aiInterval(d: AiDifficulty): number {
  return AI_DIFFICULTY[d].interval;
}

/** Runs one decision for `player` if it is due. Returns true if it decided. */
export function runAi(world: World, player: PlayerId, issue: Issue): boolean {
  const p = world.players[player];
  if (!p || !p.ai || p.eliminated || world.victory.winner >= 0) return false;
  const st = aiState(world, player);
  if (world.tick < st.next) return false;
  st.next = world.tick + aiInterval(p.ai);
  const ctx = new Ctx(world, player, issue, st);
  // a rescue: the ambush has no buildings and no economy, only its army
  if (world.battle?.rescue) {
    if (player === world.battle.attacker) ambush(ctx);
    return true;
  }
  // a spy mission's spy side: a hideout and spies, no city
  if (world.battle?.goal === 'spy' && player === world.battle.attacker) {
    spyRaid(world, player, issue);
    return true;
  }
  if (ctx.cities.length === 0 && ctx.citizens.length === 0) return true;
  // a spy mission's defender keeps no agents (and puts up no new buildings: see build): the mission is the player's alone
  const spyDefence = world.battle?.goal === 'spy' && player === world.battle.defender;
  // Priority order: earlier steps spend (or reserve) first.
  manageWorkers(ctx);
  sendScouts(ctx);
  trainCitizens(ctx, AI_CORE_CITIZENS); // a working core before anything else
  if (!world.battle) research(ctx); // then the next tech or age, which may reserve what it is saving for
  trainCitizens(ctx);
  manageBoats(ctx);
  manageTrade(ctx);
  manageRare(ctx);
  // a campaign battle: no new cities, no ages (they are the campaign's), and the army plays for the goal
  if (!world.battle) expand(ctx);
  constructBuildings(ctx);
  if (!spyDefence) trainAgents(ctx);
  trainArmy(ctx);
  if (world.battle) battleArmy(ctx);
  else commandArmy(ctx);
  commandGenerals(ctx);
  if (!spyDefence) commandSpies(ctx);
  commandFleet(ctx);
  launchMissiles(ctx);
  return true;
}
