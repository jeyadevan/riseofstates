/**
 * The AI opponent: a priority-ordered state machine re-evaluated every
 * `interval` ticks. It
 *  - keeps citizens on the lowest-rate resource that is still under its cap,
 *  - researches toward the next age gate, then advances,
 *  - expands to the city limit,
 *  - builds an army whose mix counters what the enemy fields,
 *  - attacks when it has a material advantage, and defends its borders.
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
  AI_SURPLUS,
  AGE_TECHS_REQUIRED,
  BUILDING_DEFS,
  CITY_MIN_SPACING,
  RESOURCE_MIN_AGE,
  TRACKS,
  UNIT_DEFS,
  WORKER_RATE,
} from '../config';
import { type Command, type Validation, validateCommand } from '../commands';
import { checkPlacement } from '../buildings/placement';
import { popLimit } from '../buildings/production';
import { T_FOREST, T_HILLS } from '../map/tiles';
import { ageAdvanceCost, ageBlocker, techCount } from '../tech/ages';
import { maxLevelForAge, researchBlocker, researchCost } from '../tech/tracks';
import { borderRadius, cityLimit } from '../territory/borders';
import {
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
import { buildingCenter, hostile, type Building, type Player, type Unit, type World } from '../world';

export interface AiState {
  next: number;
  attacking: boolean;
  target: EntityId;
  /** Commands the validator refused at issue time (should stay 0). */
  refused: number;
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

// ── Decision context ────────────────────────────────────────────────────────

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
  support: Unit[] = [];
  buildings: Building[] = [];
  cities: Building[] = [];
  enemyMilitary: Unit[] = [];
  enemyCities: Building[] = [];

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
      } else if (!e.garrisonedIn) {
        if (e.owner === id) {
          if (e.kind === 'citizen') this.citizens.push(e);
          else if (UNIT_DEFS[e.kind].military) this.military.push(e);
          else this.support.push(e);
        } else if (hostile(id, e.owner) && UNIT_DEFS[e.kind].military) this.enemyMilitary.push(e);
      }
    }
    this.pop = me.pop + queued;
    this.popCap = popLimit(world, id);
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

// ── Placement ───────────────────────────────────────────────────────────────

function footprintFree(ctx: Ctx, kind: BuildingKind, tx: number, ty: number): boolean {
  const size = BUILDING_DEFS[kind].size;
  const { width, height } = ctx.world.map;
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
function nearestOwnedTerrain(ctx: Ctx, terrain: number): { x: number; y: number } | null {
  const { width, height } = ctx.world.map;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const c of ctx.cities) {
    if (c.progress < 1) continue;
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

function siteFor(ctx: Ctx, kind: BuildingKind): { tx: number; ty: number } | null {
  const home = homeCity(ctx);
  if (!home) return null;
  if (kind === 'woodcutter' || kind === 'mine') {
    const t = nearestOwnedTerrain(ctx, kind === 'woodcutter' ? T_FOREST : T_HILLS);
    return t ? findSpot(ctx, kind, t.x, t.y, 5) : null;
  }
  // Spread economy buildings over every city, nearest-first from the newest.
  for (const c of [...ctx.cities].reverse()) {
    if (c.progress < 1) continue;
    const { x, y } = buildingCenter(c);
    const spot = findSpot(ctx, kind, x, y, kind === 'farm' ? 8 : 10, 3);
    if (spot) return spot;
  }
  return null;
}

function build(ctx: Ctx, kind: BuildingKind, worker?: Unit | null): boolean {
  const w = worker ?? ctx.freeCitizen();
  if (!w) return false;
  const spot = siteFor(ctx, kind);
  if (!spot) return false;
  const ok = ctx.try({ kind: 'build', workers: [w.id], building: kind, at: spot }, BUILDING_DEFS[kind].cost);
  if (ok) {
    reserve(ctx, kind, spot.tx, spot.ty);
    ctx.used.add(w.id);
  }
  return ok;
}

// ── Economy ─────────────────────────────────────────────────────────────────

const RESOURCE_BUILDINGS: Record<ResourceKind, BuildingKind[]> = {
  food: ['farm'],
  timber: ['woodcutter'],
  metal: ['mine'],
  knowledge: ['library', 'university'],
};

function assignedTo(ctx: Ctx, site: EntityId): number {
  const now = ctx.citizens.filter((u) => (u.order.type === 'gather' || u.order.type === 'construct') && u.order.site === site).length;
  return now + (ctx.extraAssigned.get(site) ?? 0);
}

function queueLen(ctx: Ctx, b: Building): number {
  return b.queue.length + (ctx.extraQueued.get(b.id) ?? 0);
}

function trainAt(ctx: Ctx, b: Building, unit: UnitKind): boolean {
  const ok = ctx.try({ kind: 'train', building: b.id, unit }, UNIT_DEFS[unit].cost, 1);
  if (ok) ctx.extraQueued.set(b.id, (ctx.extraQueued.get(b.id) ?? 0) + 1);
  return ok;
}

/** Projected raw rate per resource, counting citizens on their way. */
function projectedRates(ctx: Ctx): Record<ResourceKind, number> {
  const out: Record<ResourceKind, number> = { food: 0, timber: 0, metal: 0, knowledge: 0 };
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
  return true;
}

/** The unlocked resource with the lowest projected rate that is still under its cap. */
function neediestResource(ctx: Ctx, rates: Record<ResourceKind, number>): ResourceKind | null {
  let best: ResourceKind | null = null;
  let bestScore = Infinity;
  for (const r of RESOURCES) {
    if (!unlocked(ctx, r)) continue;
    const cap = ctx.me.rates[r].cap || 100;
    if (rates[r] >= cap) continue;
    // Knowledge drives the ages and food is the backbone, so they win ties;
    // a resource already piling up in the stockpile is the last choice.
    const bias = r === 'knowledge' || r === 'food' ? 0.15 : 0;
    const score = rates[r] / cap - bias + (surplus(ctx, r) ? 1 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

/** A stockpile this large means workers are better spent elsewhere. */
function surplus(ctx: Ctx, r: ResourceKind): boolean {
  return ctx.me.stored[r] > AI_SURPLUS;
}

function siteWithRoom(ctx: Ctx, r: ResourceKind): Building | null {
  for (const b of ctx.buildings) {
    if (!RESOURCE_BUILDINGS[r].includes(b.kind)) continue;
    if (assignedTo(ctx, b.id) < BUILDING_DEFS[b.kind].slots) return b;
  }
  return null;
}

function manageWorkers(ctx: Ctx): void {
  const rates = projectedRates(ctx);
  // Finish foundations that nobody is building.
  for (const b of ctx.buildings) {
    if (b.progress >= 1 || assignedTo(ctx, b.id) > 0) continue;
    const w = ctx.freeCitizen();
    if (w && ctx.try({ kind: 'construct', units: [w.id], site: b.id })) ctx.used.add(w.id);
  }
  // Put idle citizens on the neediest resource.
  for (const u of ctx.citizens) {
    if (u.order.type !== 'idle' || ctx.used.has(u.id)) continue;
    const r = neediestResource(ctx, rates) ?? 'food';
    const site = siteWithRoom(ctx, r);
    if (site) {
      if (ctx.try({ kind: 'gather', units: [u.id], site: site.id })) {
        ctx.used.add(u.id);
        rates[r] += WORKER_RATE[r];
        ctx.extraAssigned.set(site.id, (ctx.extraAssigned.get(site.id) ?? 0) + 1);
      }
    } else if (r !== 'knowledge') {
      if (build(ctx, RESOURCE_BUILDINGS[r][0] ?? 'farm', u)) rates[r] += WORKER_RATE[r];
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
    const site = siteWithRoom(ctx, need);
    if (site && ctx.try({ kind: 'gather', units: [mover.id], site: site.id })) {
      ctx.used.add(mover.id);
      ctx.extraAssigned.set(site.id, (ctx.extraAssigned.get(site.id) ?? 0) + 1);
    }
    else if (need !== 'knowledge') build(ctx, RESOURCE_BUILDINGS[need][0] ?? 'farm', mover);
    break;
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

function queuedOf(ctx: Ctx, kind: UnitKind): number {
  const world = ctx.buildings.reduce((n, b) => n + b.queue.filter((k) => k === kind).length, 0);
  // Units queued this decision: only citizens are queued before this is asked again.
  return world + (kind === 'citizen' ? [...ctx.extraQueued.values()].reduce((a, b) => a + b, 0) : 0);
}

// ── Research & ages ─────────────────────────────────────────────────────────

const PUSH_ORDER: readonly TrackKind[] = ['commerce', 'civics', 'military', 'science'];

/** The next track to research toward the age gate, or null if it is time to advance. */
function nextTrack(ctx: Ctx): TrackKind | null {
  const p = ctx.me;
  const target = p.age + 1;
  if (target > 3) {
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

// ── Buildings & expansion ───────────────────────────────────────────────────

function wantedBuilding(ctx: Ctx): BuildingKind | null {
  const p = ctx.me;
  const n = ctx.citizens.length;
  const underway = ctx.buildings.some((b) => b.progress < 1 && !BUILDING_DEFS[b.kind].resource && b.kind !== 'city');
  if (underway) return null;
  if (ctx.count('library') === 0 && n >= 6) return 'library';
  if (ctx.count('barracks') === 0 && n >= 9) return 'barracks';
  if (p.age >= 1 && ctx.count('university') === 0 && n >= 12) return 'university';
  if (p.age >= 1 && ctx.count('stable') === 0 && n >= 14) return 'stable';
  if (p.age >= 1 && ctx.count('siegeWorks') === 0 && n >= 16) return 'siegeWorks';
  if (p.age >= 2 && ctx.count('barracks') < 2 && n >= 20) return 'barracks';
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

function expand(ctx: Ctx): void {
  if (ctx.cities.length + ctx.citiesPlanned >= cityLimit(ctx.world, ctx.id)) return;
  if (ctx.citizens.length < 10) return;
  if (ctx.cities.some((c) => c.progress < 1)) return;
  const cost = BUILDING_DEFS.city.cost;
  if (!ctx.canPay(cost)) {
    if (ctx.me.age >= 1) ctx.reserve(cost);
    return;
  }
  const spot = expansionSite(ctx);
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

// ── Army ────────────────────────────────────────────────────────────────────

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
  for (const u of ctx.enemyMilitary) enemy[u.kind as MilitaryRole] = (enemy[u.kind as MilitaryRole] ?? 0) + 1;
  const mine: Record<MilitaryRole, number> = { light: 0, heavy: 0, ranged: 0, cavalry: 0, siege: 0 };
  for (const u of ctx.military) mine[u.kind as MilitaryRole] = (mine[u.kind as MilitaryRole] ?? 0) + 1;
  for (const b of ctx.buildings) for (const k of b.queue) if (k in mine) mine[k as MilitaryRole]++;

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
  let room = armyTarget(ctx) + 4 - ctx.military.length - queuedMilitary;
  for (let i = 0; i < 4 && room > 0; i++) {
    const role = desiredRole(ctx);
    if (!role) return;
    const where = ctx.buildings.find((b) => b.progress >= 1 && b.kind === UNIT_DEFS[role].trainedAt && queueLen(ctx, b) < 2);
    if (!where) return;
    if (!trainAt(ctx, where, role)) return;
    room--;
  }
}

function unitValue(u: Unit): number {
  const c = UNIT_DEFS[u.kind].cost;
  return ((c.food ?? 0) + (c.timber ?? 0) + (c.metal ?? 0)) * (u.hp / u.maxHp) * (1 + 0.25 * u.tier);
}

function nearestEnemyCity(ctx: Ctx, from: { x: number; y: number }): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  for (const c of ctx.enemyCities) {
    const p = buildingCenter(c);
    // Reduced cities first: they are one hold away from being ours.
    const d = (p.x - from.x) ** 2 + (p.y - from.y) ** 2 - (c.reduced ? 1e6 : 0);
    if (d < bestD) {
      bestD = d;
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

  const mine = army.reduce((s, u) => s + unitValue(u), 0);
  const theirs = ctx.enemyMilitary.reduce((s, u) => s + unitValue(u), 0);
  if (st.attacking) {
    const target = world.entities.get(st.target);
    const lost = !target || target.type !== 'building' || target.owner === ctx.id;
    if (army.length < 3 || mine < theirs * 0.6) {
      // Retreat and regroup at home.
      st.attacking = false;
      const home = homeCity(ctx);
      if (home && army.length) ctx.try({ kind: 'move', units: army.map((u) => u.id), to: { x: home.tx + 1.5, y: home.ty + home.size + 2.5 } });
      return;
    }
    if (lost) {
      const next = nearestEnemyCity(ctx, centroid(army));
      if (!next) {
        st.attacking = false;
        return;
      }
      st.target = next.id;
      const c = buildingCenter(next);
      const wagons = ctx.support.filter((u) => u.kind === 'supply').map((u) => u.id);
      ctx.try({ kind: 'attackMove', units: [...army.map((u) => u.id), ...wagons], to: c });
      return;
    }
    // Send stragglers and reinforcements to the front.
    const c = buildingCenter(target);
    const idle = army.filter((u) => u.order.type === 'idle' && (u.x - c.x) ** 2 + (u.y - c.y) ** 2 > 100);
    if (idle.length) ctx.try({ kind: 'attackMove', units: idle.map((u) => u.id), to: c });
    return;
  }

  const ready = army.length >= armyTarget(ctx) && mine >= theirs * ctx.cfg.attackRatio;
  if (!ready) return;
  const target = nearestEnemyCity(ctx, centroid(army));
  if (!target) return;
  st.attacking = true;
  st.target = target.id;
  const wagons = ctx.support.filter((u) => u.kind === 'supply').map((u) => u.id);
  ctx.try({ kind: 'attackMove', units: [...army.map((u) => u.id), ...wagons], to: buildingCenter(target) });
}

// ── Entry point ─────────────────────────────────────────────────────────────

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
  if (ctx.cities.length === 0 && ctx.citizens.length === 0) return true;
  // Priority order: earlier steps spend (or reserve) first.
  manageWorkers(ctx);
  trainCitizens(ctx, AI_CORE_CITIZENS); // a working core before anything else
  research(ctx); // then the next tech or age, which may reserve what it is saving for
  trainCitizens(ctx);
  expand(ctx);
  constructBuildings(ctx);
  trainArmy(ctx);
  commandArmy(ctx);
  return true;
}
