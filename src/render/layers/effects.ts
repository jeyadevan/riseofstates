/**
 * Short-lived combat effects built from sim events: arrows and stones arcing
 * from shooter to target, sparks for melee, a fallen figure that fades where
 * a unit died; from the Gunpowder Age tracers and shells that burst, bombs
 * falling from aircraft, planes trailing smoke as they go down, and the
 * nuclear blast with its fireball, shock ring, mushroom cloud and scorched
 * earth. Visual only. Drawn in iso space.
 */
import { NUKE_RADIUS } from '../../sim/config';
import { AIR_UNITS, NAVAL_UNITS } from '../../sim/types';
import type { SimEvent, World } from '../../sim/world';
import { AIR_ALT } from '../art/units';
import { palette } from '../colors';
import { ISO_HH, ISO_HW, tileToIso } from '../iso';

type FxKind = 'shot' | 'stone' | 'hit' | 'death' | 'tracer' | 'shell' | 'bomb' | 'boom' | 'crash' | 'nuke' | 'scorch' | 'torpedo' | 'sink' | 'coin' | 'flak' | 'rocket';

interface Fx {
  kind: FxKind;
  /** Ships: hull size (1 warship) and whether it is steel. */
  size?: number;
  steel?: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  owner: number;
  born: number;
  seed: number;
  /** Trade: what was paid. */
  amount?: number;
  /** Air defence: how high the target flies (iso pixels). */
  rise?: number;
}

const LIFE: Record<FxKind, number> = {
  shot: 360, stone: 700, hit: 200, death: 2600, tracer: 160, shell: 520, bomb: 700, boom: 900, crash: 1600, nuke: 9000, scorch: 60000, torpedo: 1100, sink: 3600, coin: 1800, flak: 700, rocket: 1000,
};

/** Iso-pixel height a shot leaves from: aircraft fire from their altitude. */
function muzzleHeight(world: World, id: number): number {
  const e = world.entities.get(id);
  if (!e || e.type !== 'unit') return 14;
  if (e.kind === 'battleship') return 20;
  if (e.kind === 'submarine') return 2;
  return AIR_UNITS.has(e.kind) ? (AIR_ALT[e.kind as keyof typeof AIR_ALT] ?? 60) : 14;
}

export class EffectsLayer {
  private fx: Fx[] = [];
  private seq = 0;

  add(world: World, events: readonly SimEvent[], now: number): void {
    for (const ev of events) {
      if (ev.kind === 'attack') {
        const a = world.entities.get(ev.from);
        const t = world.entities.get(ev.to);
        if (!a || !t) continue;
        const ax = a.type === 'unit' ? a.x : a.tx + a.size / 2;
        const ay = a.type === 'unit' ? a.y : a.ty + a.size / 2;
        const tx = t.type === 'unit' ? t.x : t.tx + t.size / 2;
        const ty = t.type === 'unit' ? t.y : t.ty + t.size / 2;
        const age = world.players[a.owner]?.age ?? 0;
        const heavy = a.type === 'unit' && a.kind === 'siege';
        const uk = a.type === 'unit' ? a.kind : null;
        let kind: FxKind = ev.ranged ? (heavy ? 'stone' : 'shot') : 'hit';
        // air defence: flak bursts at the aircraft; the missile truck and the SAM site send up missiles
        if (uk === 'antiAir' || (a.type === 'building' && a.kind === 'samSite')) {
          const rise = t.type === 'unit' ? muzzleHeight(world, t.id) : 14;
          const missile = uk !== 'antiAir' || age >= 7;
          this.fx.push({ kind: missile ? 'rocket' : 'flak', x0: ax, y0: ay, x1: tx, y1: ty, owner: a.owner, born: now, seed: this.seq++ + muzzleHeight(world, ev.from) * 1000, rise });
          continue;
        }
        if (uk === 'submarine') kind = 'torpedo';
        else if (uk === 'battleship' || (uk === 'warship' && age >= 3)) kind = 'shell'; // ships' guns
        else if (uk === 'bomber') kind = 'bomb';
        else if (uk === 'fighter' || uk === 'helicopter') kind = 'tracer';
        else if (uk === 'cavalry' && age >= 5) kind = 'shell'; // tanks fire their guns
        else if (ev.ranged && age >= 3) kind = heavy ? 'shell' : 'tracer';
        else if (!ev.ranged && age >= 4 && (uk === 'light' || uk === 'heavy')) kind = 'tracer'; // riflemen fire at close range
        const lift = muzzleHeight(world, ev.from);
        this.fx.push({ kind, x0: ax, y0: ay, x1: tx, y1: ty, owner: a.owner, born: now, seed: this.seq++ + lift * 1000 });
      } else if (ev.kind === 'death') {
        if (ev.unit === 'missile' || ev.aboard) continue;
        const naval = ev.unit !== undefined && NAVAL_UNITS.has(ev.unit);
        const kind: FxKind = naval ? 'sink' : ev.unit && AIR_UNITS.has(ev.unit) ? 'crash' : 'death';
        const age = world.players[ev.owner]?.age ?? 0;
        const size = ev.unit === 'battleship' ? 1.4 : ev.unit === 'submarine' ? 0.8 : ev.unit === 'fishingBoat' ? 0.65 : ev.unit === 'transport' || ev.unit === 'merchant' ? 1.1 : 1;
        this.fx.push({ kind, x0: ev.x, y0: ev.y, x1: ev.x, y1: ev.y, owner: ev.owner, born: now, seed: this.seq++, size, steel: age >= 5 || ev.unit === 'submarine' });
      } else if (ev.kind === 'trade') {
        this.fx.push({ kind: 'coin', x0: ev.x, y0: ev.y, x1: ev.x, y1: ev.y, owner: ev.owner, born: now, seed: this.seq++, amount: ev.amount });
      } else if (ev.kind === 'nuke') {
        this.fx.push({ kind: 'nuke', x0: ev.x, y0: ev.y, x1: ev.x, y1: ev.y, owner: ev.owner, born: now, seed: this.seq++ });
        this.fx.push({ kind: 'scorch', x0: ev.x, y0: ev.y, x1: ev.x, y1: ev.y, owner: ev.owner, born: now, seed: this.seq++ });
      }
    }
    if (this.fx.length > 700) this.fx.splice(0, this.fx.length - 700);
  }

  /** Fallen figures and scorched earth lie on the ground: draw them before the upright pass. */
  drawGround(ctx: CanvasRenderingContext2D, now: number): void {
    for (const f of this.fx) {
      if (f.kind === 'scorch') {
        const t = (now - f.born) / LIFE.scorch;
        if (t >= 1) continue;
        const p = tileToIso(f.x0, f.y0);
        const rx = NUKE_RADIUS * ISO_HW * 1.05;
        const ry = NUKE_RADIUS * ISO_HH * 1.05;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rx);
        const a = Math.min(1, (now - f.born) / 600) * (t < 0.8 ? 1 : 1 - (t - 0.8) / 0.2);
        g.addColorStop(0, `rgba(24,20,16,${0.75 * a})`);
        g.addColorStop(0.55, `rgba(46,38,28,${0.5 * a})`);
        g.addColorStop(1, 'rgba(60,50,36,0)');
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(1, ry / rx);
        ctx.translate(-p.x, -p.y);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      if (f.kind !== 'death') continue;
      const t = (now - f.born) / LIFE.death;
      if (t >= 1) continue;
      const p = tileToIso(f.x0, f.y0);
      const pal = palette(f.owner);
      const fade = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      ctx.globalAlpha = fade;
      const dir = f.seed % 2 ? 1 : -1;
      ctx.fillStyle = 'rgba(90,20,14,0.45)';
      ctx.beginPath();
      ctx.ellipse(p.x + dir * 2, p.y + 1, 6, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.fill;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 1.5, 5.5, 2.2, dir * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d6a47a';
      ctx.beginPath();
      ctx.arc(p.x + dir * 6.5, p.y - 2.5, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawGunfire(ctx: CanvasRenderingContext2D, f: Fx, t: number, a: { x: number; y: number }, b: { x: number; y: number }): void {
    const lift = Math.floor(f.seed / 1000) || 14;
    const ax = a.x;
    const ay = a.y - lift;
    const bx = b.x;
    const by = b.y - 8;
    if (f.kind === 'tracer') {
      // a quick bright streak and a puff at the muzzle
      const p = Math.min(1, t * 1.3);
      const hx = ax + (bx - ax) * p;
      const hy = ay + (by - ay) * p;
      const tx = ax + (bx - ax) * Math.max(0, p - 0.35);
      const ty = ay + (by - ay) * Math.max(0, p - 0.35);
      ctx.strokeStyle = 'rgba(255,226,150,0.9)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      if (t < 0.4) {
        ctx.fillStyle = `rgba(255,240,200,${0.8 * (1 - t / 0.4)})`;
        ctx.beginPath();
        ctx.arc(ax + (bx - ax) * 0.04, ay + (by - ay) * 0.04, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    if (f.kind === 'bomb') {
      // a bomb drops from the aircraft onto its target and bursts
      const p = Math.min(1, t / 0.55);
      if (p < 1) {
        const x = ax + (bx - ax) * p;
        const y = ay + (by + 8 - ay) * p * p;
        ctx.fillStyle = '#2b2c2e';
        ctx.beginPath();
        ctx.ellipse(x, y, 1.4, 3, 0.2, 0, Math.PI * 2);
        ctx.fill();
      } else boom(ctx, bx, by + 8, (t - 0.55) / 0.45, 1.6);
      return;
    }
    // a shell: a short arc, smoke at the gun, a burst where it lands
    const p = Math.min(1, t / 0.45);
    if (t < 0.5) {
      ctx.fillStyle = `rgba(210,206,198,${0.6 * (1 - t / 0.5)})`;
      ctx.beginPath();
      ctx.arc(ax + 6, ay - 2 - t * 10, 4 + t * 12, 0, Math.PI * 2);
      ctx.fill();
    }
    if (p < 1) {
      const dist = Math.hypot(bx - ax, by - ay);
      const arc = Math.min(40, dist * 0.18);
      const x = ax + (bx - ax) * p;
      const y = ay + (by - ay) * p - arc * 4 * p * (1 - p);
      ctx.fillStyle = '#ffd890';
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else boom(ctx, bx, by + 6, (t - 0.45) / 0.55, 1);
  }

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    this.fx = this.fx.filter((f) => now - f.born < LIFE[f.kind]);
    for (const f of this.fx) {
      if (f.kind === 'scorch' || f.kind === 'death') continue;
      const t = (now - f.born) / LIFE[f.kind];
      const a = tileToIso(f.x0, f.y0);
      const b = tileToIso(f.x1, f.y1);
      if (f.kind === 'coin') {
        // a trader paid: the takings rise and fade over its head
        const y = a.y - 34 - t * 26;
        ctx.globalAlpha = Math.min(1, (1 - t) * 2.2);
        ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(20,14,6,0.8)';
        const text = `+${f.amount ?? 0}`;
        ctx.strokeText(text, a.x + 5, y);
        ctx.fillStyle = '#f2d27a';
        ctx.fillText(text, a.x + 5, y);
        ctx.fillStyle = '#d9a92e';
        ctx.strokeStyle = 'rgba(20,14,6,0.8)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(a.x - 9 - ctx.measureText(text).width / 2, y - 4, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }
      if (f.kind === 'shot' || f.kind === 'stone') {
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const arc = Math.min(70, dist * (f.kind === 'stone' ? 0.45 : 0.22));
        const at = (p: number) => ({
          x: a.x + (b.x - a.x) * p,
          y: a.y - 14 + (b.y - 9 - (a.y - 14)) * p - arc * 4 * p * (1 - p),
        });
        const p = Math.min(1, t * 1.15);
        const h = at(p);
        if (f.kind === 'stone') {
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.beginPath();
          ctx.ellipse(a.x + (b.x - a.x) * p, a.y + (b.y - a.y) * p, 3, 1.3, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#4d463d';
          ctx.beginPath();
          ctx.arc(h.x, h.y, 2.6, 0, Math.PI * 2);
          ctx.fill();
          if (p >= 1) {
            ctx.fillStyle = `rgba(150,130,100,${0.6 * (1 - t)})`;
            ctx.beginPath();
            ctx.arc(b.x, b.y - 4, 4 + (t - 0.85) * 60, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (p < 1) {
          const tail = at(Math.max(0, p - 0.12));
          ctx.strokeStyle = '#3b2a1a';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(tail.x, tail.y);
          ctx.lineTo(h.x, h.y);
          ctx.stroke();
          ctx.fillStyle = '#e8e1cf';
          ctx.fillRect(tail.x - 0.8, tail.y - 0.8, 1.6, 1.6);
        }
      } else if (f.kind === 'tracer' || f.kind === 'shell' || f.kind === 'bomb') {
        this.drawGunfire(ctx, f, t, a, b);
      } else if (f.kind === 'flak' || f.kind === 'rocket') {
        drawAirDefence(ctx, f, t, a, b);
      } else if (f.kind === 'boom') {
        boom(ctx, b.x, b.y, t, 1);
      } else if (f.kind === 'crash') {
        // the plane falls trailing smoke, then bursts on the ground
        const p = tileToIso(f.x0, f.y0);
        const fall = Math.min(1, t * 1.6);
        const y = p.y - 62 * (1 - fall * fall);
        const x = p.x + fall * 18;
        for (let k = 0; k < 6; k++) {
          const q = Math.max(0, fall - k * 0.08);
          const sx = p.x + q * 18 - k * 2;
          const sy = p.y - 62 * (1 - q * q);
          ctx.fillStyle = `rgba(40,36,32,${0.45 * (1 - t)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, 3 + k * 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
        if (fall < 1) {
          ctx.fillStyle = '#ffb24a';
          ctx.beginPath();
          ctx.arc(x, y, 2.6, 0, Math.PI * 2);
          ctx.fill();
        } else boom(ctx, p.x + 18, p.y, (t - 0.62) / 0.38, 1.3);
      } else if (f.kind === 'torpedo') {
        // a straight white track through the water, then a column of spray
        const p = Math.min(1, t / 0.6);
        const hx = a.x + (b.x - a.x) * p;
        const hy = a.y + (b.y - a.y) * p;
        const tx = a.x + (b.x - a.x) * Math.max(0, p - 0.4);
        const ty = a.y + (b.y - a.y) * Math.max(0, p - 0.4);
        ctx.strokeStyle = `rgba(240,248,250,${0.75 * (1 - t * 0.6)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        if (p >= 1) splash(ctx, b.x, b.y, (t - 0.6) / 0.4, 1.3);
      } else if (f.kind === 'sink') {
        drawSinking(ctx, tileToIso(f.x0, f.y0), t, f.size ?? 1, f.steel ?? false, f.seed);
      } else if (f.kind === 'nuke') {
        drawNuke(ctx, tileToIso(f.x0, f.y0), now - f.born);
      } else if (f.kind === 'hit') {
        const x = a.x * 0.3 + b.x * 0.7;
        const y = (a.y * 0.3 + b.y * 0.7) - 12;
        ctx.strokeStyle = `rgba(255,236,170,${0.9 * (1 - t)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const ang = k * 1.6 + f.seed;
          const r0 = 1 + t * 3;
          const r1 = 3 + t * 6;
          ctx.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0);
          ctx.lineTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1);
        }
        ctx.stroke();
      }
    }
  }
}

/** A small explosion: a flash of fire, then a dark puff of smoke. t runs 0..1. */
function boom(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, size: number): void {
  if (t < 0 || t > 1) return;
  const r = (5 + t * 12) * size;
  if (t < 0.35) {
    const k = 1 - t / 0.35;
    const g = ctx.createRadialGradient(x, y - r * 0.5, 0, x, y - r * 0.5, r);
    g.addColorStop(0, `rgba(255,246,210,${k})`);
    g.addColorStop(0.45, `rgba(255,160,60,${0.85 * k})`);
    g.addColorStop(1, 'rgba(160,60,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y - r * 0.5, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(60,54,48,${0.55 * (1 - t)})`;
  ctx.beginPath();
  ctx.arc(x + t * 4, y - r * 0.6 - t * 10, r * 0.8, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * The nuclear blast, ms after detonation: a white flash, a fireball that
 * swells and darkens, a shock ring racing across the ground, and a mushroom
 * cloud climbing on its stem before it drifts and fades.
 */
function drawNuke(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, ms: number): void {
  const t = ms / 9000;
  const R = NUKE_RADIUS * ISO_HW;
  // the flash
  if (ms < 700) {
    const k = 1 - ms / 700;
    const g = ctx.createRadialGradient(p.x, p.y - 20, 0, p.x, p.y - 20, R * 2.4);
    g.addColorStop(0, `rgba(255,255,240,${k})`);
    g.addColorStop(0.4, `rgba(255,236,180,${0.7 * k})`);
    g.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 20, R * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // the shock ring on the ground
  if (ms < 1400) {
    const k = ms / 1400;
    ctx.strokeStyle = `rgba(240,230,210,${0.7 * (1 - k)})`;
    ctx.lineWidth = 3 + 6 * (1 - k);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, R * 1.6 * k, R * 0.8 * k, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // dust skirt
  const skirt = Math.min(1, ms / 1500);
  const fade = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
  ctx.fillStyle = `rgba(150,130,104,${0.45 * fade})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y - 6, R * (0.5 + 0.7 * skirt), R * 0.32 * (0.5 + 0.7 * skirt), 0, 0, Math.PI * 2);
  ctx.fill();
  // stem and cap
  const rise = Math.min(1, ms / 3200);
  const capY = p.y - 34 - 190 * (1 - (1 - rise) * (1 - rise));
  const heat = Math.max(0, 1 - ms / 2600);
  const drift = t * 30;
  const stemW = 11 + 9 * rise;
  const sg = ctx.createLinearGradient(p.x - stemW, 0, p.x + stemW, 0);
  sg.addColorStop(0, `rgba(${196 + 50 * heat},${176 + 30 * heat},${150},${0.9 * fade})`);
  sg.addColorStop(1, `rgba(${110 + 80 * heat},${92 + 30 * heat},${80},${0.9 * fade})`);
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.moveTo(p.x - stemW * 1.3, p.y - 4);
  ctx.quadraticCurveTo(p.x - stemW * 0.45, (p.y + capY) / 2, p.x - stemW * 0.6 + drift * 0.6, capY + 10);
  ctx.lineTo(p.x + stemW * 0.6 + drift * 0.6, capY + 10);
  ctx.quadraticCurveTo(p.x + stemW * 0.45, (p.y + capY) / 2, p.x + stemW * 1.3, p.y - 4);
  ctx.closePath();
  ctx.fill();
  const capR = 26 + 58 * rise;
  // a condensation collar part-way up the stem
  if (rise > 0.5) {
    const cy = p.y + (capY - p.y) * 0.55;
    const k = (rise - 0.5) * 2;
    const x = p.x + drift * 0.3;
    const g = ctx.createRadialGradient(x, cy, 0, x, cy, capR * 0.6);
    g.addColorStop(0, `rgba(236,230,218,${0.5 * k * fade})`);
    g.addColorStop(0.6, `rgba(226,220,208,${0.35 * k * fade})`);
    g.addColorStop(1, 'rgba(220,214,200,0)');
    ctx.save();
    ctx.translate(x, cy);
    ctx.scale(1, 0.24);
    ctx.translate(-x, -cy);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, cy, capR * 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // the cap: a dark underside, then billows lit from the upper left
  const cx0 = p.x + drift;
  ctx.fillStyle = `rgba(${96 + 80 * heat},${74 + 30 * heat},${62},${0.85 * fade})`;
  ctx.beginPath();
  ctx.ellipse(cx0, capY + capR * 0.12, capR * 0.95, capR * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  const billows: [number, number, number][] = [
    [-0.62, 0.02, 0.42], [0.62, 0.04, 0.42], [-0.3, -0.1, 0.5], [0.32, -0.08, 0.5], [0, -0.22, 0.55], [-0.15, -0.38, 0.36], [0.2, -0.36, 0.34],
  ];
  for (const [bx, by, br] of billows) {
    const x = cx0 + bx * capR;
    const y = capY + by * capR;
    const r = br * capR;
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(${246},${234 - 10 * heat},${210 - 40 * heat},${0.95 * fade})`);
    g.addColorStop(0.6, `rgba(${176 + 70 * heat},${150 + 30 * heat},${124},${0.9 * fade})`);
    g.addColorStop(1, `rgba(${120 + 60 * heat},${100 + 20 * heat},${88},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // the fireball at the heart while it is still hot
  if (heat > 0) {
    const fr = 10 + 26 * Math.min(1, ms / 500);
    const g = ctx.createRadialGradient(p.x + drift, capY, 0, p.x + drift, capY, fr);
    g.addColorStop(0, `rgba(255,250,220,${heat})`);
    g.addColorStop(0.5, `rgba(255,170,60,${0.9 * heat})`);
    g.addColorStop(1, 'rgba(200,70,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x + drift, capY, fr, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A column of white water thrown up by a torpedo or a shell falling short. t runs 0..1. */
function splash(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, size: number): void {
  if (t < 0 || t > 1) return;
  const h = 26 * size * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (1 - t * 0.4);
  const w = 5 * size * (1 + t);
  const a = 1 - t;
  const g = ctx.createLinearGradient(x, y, x, y - h);
  g.addColorStop(0, `rgba(226,238,242,${0.9 * a})`);
  g.addColorStop(1, `rgba(246,250,252,${0.2 * a})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - w, y);
  ctx.quadraticCurveTo(x - w * 0.4, y - h * 0.6, x - w * 0.8, y - h);
  ctx.quadraticCurveTo(x, y - h * 1.15, x + w * 0.8, y - h);
  ctx.quadraticCurveTo(x + w * 0.4, y - h * 0.6, x + w, y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(240,248,250,${0.6 * a})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(x, y, w * 2 + t * 14 * size, (w * 2 + t * 14 * size) * 0.35, 0, 0, Math.PI * 2);
  ctx.stroke();
}

/**
 * A ship going down: it lists and slides under by the stern, bow rising, while
 * a ring of foam spreads, wreckage floats and — for steel ships — fire and
 * smoke pour from it. Below the waterline the hull is clipped away.
 */
function drawSinking(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, t: number, size: number, steel: boolean, seed: number): void {
  const L = 26 * size;
  ctx.strokeStyle = `rgba(240,248,250,${0.6 * (1 - t)})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, L * (0.8 + t), L * (0.8 + t) * 0.35, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (t < 0.8) {
    const k = t / 0.8;
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x - L * 3, p.y - L * 4, L * 6, L * 4 + 3);
    ctx.clip();
    ctx.translate(p.x, p.y + k * 16 * size);
    ctx.rotate(-k * 0.55);
    ctx.globalAlpha = 1 - k * 0.5;
    ctx.fillStyle = steel ? '#5f666c' : '#5a3e27';
    ctx.beginPath();
    ctx.moveTo(-L, -6 * size);
    ctx.lineTo(L, -9 * size);
    ctx.lineTo(L * 0.7, 2);
    ctx.lineTo(-L * 0.85, 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = steel ? '#40464b' : '#3e2b1c';
    ctx.fillRect(-L * 0.2, -16 * size, 8 * size, 10 * size);
    if (!steel) {
      ctx.strokeStyle = '#3a2a1c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-L * 0.1, -8 * size);
      ctx.lineTo(-L * 0.1 - 4, -34 * size);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // wreckage bobbing on the water
  for (let i = 0; i < 6; i++) {
    const a = ((seed * 7 + i * 53) % 360) * (Math.PI / 180);
    const r = L * (0.3 + t * 0.9) * (0.6 + ((seed + i * 13) % 10) / 25);
    ctx.fillStyle = `rgba(${steel ? '70,72,74' : '92,66,40'},${0.85 * (1 - t)})`;
    ctx.fillRect(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.35, 3, 1.4);
  }
  if (steel && t < 0.5) boom(ctx, p.x + 4, p.y - 4, t / 0.5, 1.4 * size);
  if (t > 0.2) {
    ctx.fillStyle = `rgba(52,48,44,${0.35 * (1 - t)})`;
    ctx.beginPath();
    ctx.arc(p.x + t * 10, p.y - 14 - t * 30, 8 + t * 14, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Air defence fire, from the gun up to the aircraft (`f.rise` above its
 * ground spot): flak is a quick streak and a dark puff that bursts and
 * spreads; a missile climbs on a curve, trailing smoke, and bursts bright.
 */
function drawAirDefence(ctx: CanvasRenderingContext2D, f: Fx, t: number, a: { x: number; y: number }, b: { x: number; y: number }): void {
  const ax = a.x;
  const ay = a.y - (Math.floor(f.seed / 1000) || 14);
  const bx = b.x;
  const by = b.y - (f.rise ?? 14);
  if (f.kind === 'flak') {
    const p = Math.min(1, t / 0.3);
    if (p < 1) {
      const hx = ax + (bx - ax) * p;
      const hy = ay + (by - ay) * p;
      ctx.strokeStyle = 'rgba(255,226,150,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax + (bx - ax) * Math.max(0, p - 0.3), ay + (by - ay) * Math.max(0, p - 0.3));
      ctx.lineTo(hx, hy);
      ctx.stroke();
      return;
    }
    const q = (t - 0.3) / 0.7;
    for (let k = 0; k < 3; k++) {
      const ox = ((f.seed * 13 + k * 29) % 9) - 4;
      const oy = ((f.seed * 7 + k * 17) % 7) - 3;
      ctx.fillStyle = `rgba(48,44,40,${0.7 * (1 - q)})`;
      ctx.beginPath();
      ctx.arc(bx + ox, by + oy, 2.5 + q * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (q < 0.25) {
      ctx.fillStyle = `rgba(255,190,90,${1 - q / 0.25})`;
      ctx.beginPath();
      ctx.arc(bx, by, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  // a missile: up on a curve, its smoke left hanging behind it
  const fly = 0.55;
  const p = Math.min(1, t / fly);
  const at = (s: number) => ({ x: ax + (bx - ax) * s, y: ay + (by - ay) * s - 18 * Math.sin(Math.PI * s) });
  for (let k = 1; k <= 6; k++) {
    const s = p - k * 0.06;
    if (s <= 0) break;
    const c = at(s);
    ctx.fillStyle = `rgba(225,222,214,${0.5 * (1 - t) * (1 - k / 7)})`;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 1.5 + k * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  if (p < 1) {
    const h = at(p);
    ctx.fillStyle = '#f2efe8';
    ctx.beginPath();
    ctx.arc(h.x, h.y, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffb24a';
    ctx.beginPath();
    ctx.arc(h.x - (bx - ax) * 0.01, h.y - (by - ay) * 0.01, 1.1, 0, Math.PI * 2);
    ctx.fill();
  } else boom(ctx, bx, by, (t - fly) / (1 - fly), 0.8);
}
