/**
 * Rare sites: each known deposit drawn on the ground (faded while the local
 * player's age has not yet opened its good), and a label over the one under
 * the pointer: its good and bonus, then whether it is held, free, or needs a
 * later age. Drawn in the iso transform, before the depth-sorted world, so
 * camps and units stand on top of the deposits.
 */
import { AGE_NAMES, RARE_GOODS } from '../../sim/config';
import { siteKnown } from '../../sim/commands';
import { siteAt, siteCamp, type Entity, type World } from '../../sim/world';
import { blit } from '../art/paint';
import { depositSprite } from '../art/deposits';
import { tileToIso } from '../iso';
import type { Fog } from '../fog';

/**
 * Whether site `i` shows on the local player's map: when the rules count it
 * found (`siteKnown`), so the map never offers a site a Merchant is refused
 * — or always, with the fog off.
 */
export function siteSeen(world: World, fog: Fog, i: number): boolean {
  const s = world.sites[i];
  if (!s) return false;
  return !fog.enabled || siteKnown(world, fog.player, s);
}

/**
 * The site a right-click at (x, y) sends selected Merchants to set up camp on,
 * or -1: a site that shows, with no camp or rival unit picked there (those are
 * attacked, repaired or walked to like anywhere else).
 */
export function deploySite(world: World, fog: Fog, localPlayer: number, x: number, y: number, target: Entity | undefined): number {
  if (target && (target.type === 'building' || target.owner !== localPlayer)) return -1;
  const i = siteAt(world, Math.floor(x), Math.floor(y));
  return i >= 0 && siteSeen(world, fog, i) ? i : -1;
}

/** The second line of a site's label: who holds it, or what it waits on. */
export function siteStatus(world: World, fog: Fog, localPlayer: number, i: number): string {
  const s = world.sites[i];
  if (!s) return '';
  const camp = siteCamp(world, i);
  if (camp && fog.shows(camp)) return camp.owner === localPlayer ? 'Your trading camp' : `Held by ${world.players[camp.owner]?.name ?? 'a rival'}`;
  if (!siteKnown(world, localPlayer, s)) return 'Not found yet: explore it first';
  const good = RARE_GOODS[s.good];
  if ((world.players[localPlayer]?.age ?? 0) < good.age) return `Needs the ${AGE_NAMES[good.age]} Age`;
  return 'Free: send a Merchant';
}

export function drawSites(ctx: CanvasRenderingContext2D, world: World, fog: Fog, localPlayer: number, hover: number, zoom: number): void {
  const age = world.players[localPlayer]?.age ?? 0;
  world.sites.forEach((s, i) => {
    if (!siteSeen(world, fog, i)) return;
    const p = tileToIso(s.tx, s.ty);
    ctx.globalAlpha = age < RARE_GOODS[s.good].age ? 0.55 : 1;
    blit(ctx, depositSprite(s.good), p.x, p.y);
    ctx.globalAlpha = 1;
    if (i === hover) {
      const a = tileToIso(s.tx, s.ty);
      const b = tileToIso(s.tx + 2, s.ty);
      const c = tileToIso(s.tx + 2, s.ty + 2);
      const d = tileToIso(s.tx, s.ty + 2);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.lineWidth = Math.max(1.5, 2 / zoom);
      ctx.strokeStyle = 'rgba(255,236,170,0.9)';
      ctx.stroke();
    }
  });
}

/** The label over the hovered site (drawn after the fog, so it reads on top). */
export function drawSiteLabel(ctx: CanvasRenderingContext2D, world: World, fog: Fog, localPlayer: number, hover: number, zoom: number): void {
  const s = world.sites[hover];
  if (!s || !siteSeen(world, fog, hover)) return;
  const good = RARE_GOODS[s.good];
  const status = siteStatus(world, fog, localPlayer, hover);
  const lines = [`${good.name}: ${good.bonus}`, status];
  const top = tileToIso(s.tx + 1, s.ty + 1);
  const f = 1 / zoom;
  ctx.font = `600 ${12 * f}px "Segoe UI", system-ui, sans-serif`;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14 * f;
  const h = 34 * f;
  const x = top.x - w / 2;
  const y = top.y - 58 * f - h;
  ctx.fillStyle = 'rgba(20,16,10,0.82)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,236,170,0.55)';
  ctx.lineWidth = f;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#f3e7c4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(lines[0] as string, top.x, y + 10 * f);
  ctx.fillStyle = status === 'Free: send a Merchant' ? '#a9d98a' : status.startsWith('Needs') || status.startsWith('Not found') ? '#c9a48a' : '#d9c08a';
  ctx.font = `500 ${11 * f}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillText(lines[1] as string, top.x, y + 24 * f);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}
