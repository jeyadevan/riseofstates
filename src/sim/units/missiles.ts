/**
 * Nuclear missiles (Modern Age on). A missile waits beside its silo until it
 * is ordered somewhere; then it flies straight there and detonates on arrival,
 * hurting everything nearby — friend and foe alike. Damage falls from full at
 * ground zero to a third at the edge of the blast.
 */
import { DT, NUKE_BUILDING_DAMAGE, NUKE_RADIUS, NUKE_RANGE, NUKE_UNIT_DAMAGE, UNIT_DEFS } from '../config';
import { LAST_AGE, type PlayerId } from '../types';
import { distToBuilding, type Unit, type World } from '../world';

/** How far this missile may fly from where it is launched (Infinity for an ICBM). */
export function missileRange(u: Unit): number {
  return u.tier >= LAST_AGE ? Infinity : NUKE_RANGE;
}

/** Missiles a player holds, built or queued. */
export function missileCount(world: World, player: PlayerId): number {
  let n = 0;
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.owner !== player) continue;
    if (e.type === 'unit' && e.kind === 'missile') n++;
    else if (e.type === 'building') for (const q of e.queue) if (q === 'missile') n++;
  }
  return n;
}

function falloff(d: number): number {
  return 1 - (2 / 3) * Math.min(1, d / NUKE_RADIUS);
}

export function detonate(world: World, m: Unit): void {
  const x = m.x;
  const y = m.y;
  const r2 = NUKE_RADIUS * NUKE_RADIUS;
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (!e || e.id === m.id) continue;
    if (e.type === 'unit') {
      if (e.garrisonedIn || e.kind === 'missile') continue;
      const d2 = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d2 > r2) continue;
      e.hp -= NUKE_UNIT_DAMAGE * falloff(Math.sqrt(d2));
    } else {
      const d = distToBuilding(e, x, y);
      if (d > NUKE_RADIUS || (e.kind === 'city' && e.reduced)) continue;
      e.hp -= NUKE_BUILDING_DAMAGE * falloff(d);
    }
  }
  m.hp = 0;
  world.events.push({ kind: 'nuke', x, y, owner: m.owner });
  for (const p of world.players)
    world.events.push({ kind: 'notice', player: p.id, text: p.id === m.owner ? 'Your missile struck its target' : 'A nuclear missile has struck!' });
}

/** Fly toward the ordered point and detonate there; sit still otherwise. */
export function stepMissile(world: World, u: Unit): void {
  u.target = 0;
  const o = u.order;
  if (o.type !== 'move' && o.type !== 'attackMove') {
    u.vx = 0;
    u.vy = 0;
    return;
  }
  const dx = o.x - u.x;
  const dy = o.y - u.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const speed = UNIT_DEFS.missile.speed;
  if (d <= speed * DT + 0.05) {
    u.x = o.x;
    u.y = o.y;
    u.vx = 0;
    u.vy = 0;
    detonate(world, u);
    return;
  }
  u.vx = (dx / d) * speed;
  u.vy = (dy / d) * speed;
}
