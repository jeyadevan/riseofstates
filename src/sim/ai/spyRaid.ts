/**
 * The battle AI as a spy mission's attacker: a hideout and spies, no city.
 * Its spies keep the hideout's numbers up, bomb the buildings that make the
 * defender's soldiers before the city itself, turn units that stand where no
 * other soldier would see the spy, and slip away when they are seen. The
 * soldiers they turn gather at the hideout, walk into the city once the bombs
 * have brought it down, and storm it standing only once they are a real force.
 *
 * Every command goes through `validateCommand` first, as the rest of the AI's.
 */
import { validateCommand, type Command } from '../commands';
import { CAPTURE_RADIUS, SPY_MISSION_REACH, SPY_MISSION_SIGHT, SPY_MISSION_SPIES, TRAIN_QUEUE_MAX, UNIT_DEFS } from '../config';
import type { BuildingKind, EntityId, PlayerId } from '../types';
import { bribeBlocker, restLeft } from '../units/agents';
import { isAir, isNaval } from '../units/kinds';
import { buildingCenter, type Building, type Unit, type World } from '../world';
import type { Issue } from './brain';

/** What putting a foe building out of action is worth to the AI (in a spy mission, unlisted: forts and the city below, the rest a little). */
export const SABOTAGE_WORTH: Partial<Record<BuildingKind, number>> = {
  barracks: 3,
  stable: 3,
  siegeWorks: 3,
  airfield: 3,
  dock: 2,
  university: 2.5,
  library: 2,
  mine: 1.5,
  oilWell: 1.5,
  woodcutter: 1,
  market: 1,
};
/** A spy mission's bombs: forts and the city come after the buildings that make soldiers. */
const RAID_WORTH: Partial<Record<BuildingKind, number>> = { fort: 1.2, city: 1 };
/** Turned soldiers storm a city still standing once they are this many (a down one they walk into, to take it). */
const STORM_AT = 12;
/** How far a spy that is seen runs from the soldier that sees it (tiles). */
const SLIP = 6;

export function spyRaid(world: World, player: PlayerId, issue: Issue): void {
  const b = world.battle;
  if (!b || b.goal !== 'spy' || b.attacker !== player) return;
  const foe = b.defender;
  const send = (cmd: Command): boolean => validateCommand(world, player, cmd).ok && issue(cmd).ok;

  const mine: Unit[] = [];
  const theirs: Unit[] = [];
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.type !== 'unit' || e.hp <= 0 || e.garrisonedIn) continue;
    if (e.owner === player) mine.push(e);
    else if (e.owner === foe && !isAir(e.kind) && !isNaval(e.kind) && e.kind !== 'missile') theirs.push(e);
  }
  const spies = mine.filter((u) => u.kind === 'spy');
  const turned = mine.filter((u) => u.kind !== 'spy' && UNIT_DEFS[u.kind].military);
  const guards = theirs.filter((u) => UNIT_DEFS[u.kind].military);

  // 1. keep the spies up: the hideout trains them free
  const hideout = world.entities.get(b.camp);
  if (hideout && hideout.type === 'building' && hideout.owner === player && hideout.hp > 0) {
    let short = SPY_MISSION_SPIES - spies.length - hideout.queue.length;
    while (short-- > 0 && hideout.queue.length < TRAIN_QUEUE_MAX && send({ kind: 'train', building: hideout.id, unit: 'spy' }));
  }

  // what is already in hand: targets of spies on their way, and buildings with a bomb ticking
  const taken = new Set<EntityId>();
  for (const s of spies) if (s.order.type === 'sabotage' || s.order.type === 'bribe') taken.add(s.order.target);
  for (const c of b.spy?.charges ?? []) taken.add(c.building);

  for (const s of spies) {
    // 2. seen: slip away from the nearest soldier, towards the hideout's side
    if (((s.seenBy ?? 0) & (1 << foe)) !== 0) {
      const near = nearest(guards, s.x, s.y);
      if (near && Math.hypot(near.x - s.x, near.y - s.y) <= SPY_MISSION_SIGHT + 2) {
        const len = Math.hypot(s.x - near.x, s.y - near.y) || 1;
        const to = clampTo(world, s.x + ((s.x - near.x) / len) * SLIP, s.y + ((s.y - near.y) / len) * SLIP);
        if (s.order.type === 'move' && Math.hypot(s.order.x - to.x, s.order.y - to.y) < 1) continue;
        send({ kind: 'move', units: [s.id], to });
        continue;
      }
    }
    if (s.order.type === 'sabotage' || s.order.type === 'bribe') continue;
    // a spy still resting stays where it is (out of sight, unless found)
    if (restLeft(world, s) > 0) continue;

    // 3. turn a unit where no other soldier would see the spy; soldiers first
    let turn: { id: EntityId; score: number } | null = null;
    for (const u of theirs) {
      if (taken.has(u.id) || bribeBlocker(world, player, u)) continue;
      const d = Math.hypot(u.x - s.x, u.y - s.y);
      // where the spy will stand: just inside its reach of the unit, on its own side
      const k = d > 0 ? Math.max(0, d - (SPY_MISSION_REACH - 0.5)) / d : 0;
      const spot = { x: s.x + (u.x - s.x) * k, y: s.y + (u.y - s.y) * k };
      const watched = guards.some((g) => g.id !== u.id && Math.hypot(g.x - spot.x, g.y - spot.y) <= SPY_MISSION_SIGHT + 1);
      const score = ((UNIT_DEFS[u.kind].military ? 2 : 1) * (watched ? 1 : 4)) / (1 + d / 12);
      if (!turn || score > turn.score) turn = { id: u.id, score };
    }
    // 4. or bomb: what makes soldiers first, then forts, then the city
    let bomb: { id: EntityId; score: number } | null = null;
    for (const id of world.ids) {
      const t = world.entities.get(id);
      if (!t || t.type !== 'building' || t.owner !== foe || t.progress < 1 || t.hp <= 0 || taken.has(id)) continue;
      const worth = SABOTAGE_WORTH[t.kind] ?? RAID_WORTH[t.kind] ?? 0.5;
      const c = buildingCenter(t);
      const d = Math.hypot(c.x - s.x, c.y - s.y);
      const score = worth / (1 + d / 15);
      if (!bomb || score > bomb.score) bomb = { id, score };
    }
    // an unwatched soldier beats any bomb; a watched one only a poor bomb
    const pick = turn && (!bomb || turn.score >= bomb.score) ? { kind: 'bribe' as const, id: turn.id } : bomb ? { kind: 'sabotage' as const, id: bomb.id } : null;
    if (pick && send({ kind: pick.kind, units: [s.id], target: pick.id })) taken.add(pick.id);
  }

  // 5. the turned: storm the city once it is down or they are many; until then, gather at the hideout
  const city = world.entities.get(b.city);
  if (!city || city.type !== 'building' || turned.length === 0) return;
  const heart = buildingCenter(city);
  if (city.reduced) {
    // down: stand in it until it is taken
    const out = turned.filter((u) => Math.hypot(u.x - heart.x, u.y - heart.y) > CAPTURE_RADIUS - 2 && !(u.order.type === 'move' && Math.hypot(u.order.x - heart.x, u.order.y - heart.y) < 1));
    if (out.length > 0) send({ kind: 'move', units: out.map((u) => u.id), to: heart });
    return;
  }
  if (turned.length >= STORM_AT) {
    const idle = turned.filter((u) => !(u.order.type === 'attack' && u.order.target === city.id));
    if (idle.length > 0) send({ kind: 'attack', units: idle.map((u) => u.id), target: city.id });
    return;
  }
  if (hideout && hideout.type === 'building') {
    const at = gatherPoint(hideout);
    const away = turned.filter((u) => u.order.type === 'idle' && Math.hypot(u.x - at.x, u.y - at.y) > 8);
    if (away.length > 0) send({ kind: 'move', units: away.map((u) => u.id), to: at });
  }
}

function nearest(list: readonly Unit[], x: number, y: number): Unit | null {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const u of list) {
    const d = (u.x - x) ** 2 + (u.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = u;
    }
  }
  return best;
}

/** A point inside the map. */
function clampTo(world: World, x: number, y: number): { x: number; y: number } {
  return { x: Math.min(world.map.width - 1.5, Math.max(1.5, x)), y: Math.min(world.map.height - 1.5, Math.max(1.5, y)) };
}

/** In front of the hideout. */
function gatherPoint(h: Building): { x: number; y: number } {
  return { x: h.tx + h.size / 2, y: h.ty + h.size + 2 };
}
