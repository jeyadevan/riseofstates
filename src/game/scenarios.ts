/**
 * Dev-only staged situations, selected with `?demo=<name>`, for checking
 * features by eye (and for screenshots). Never used in a normal match.
 */
import { Borders } from '../sim/territory/borders';
import { LAST_AGE, RARE_GOODS_LIST, type Age, type BuildingKind, type RareGood, type UnitKind } from '../sim/types';
import { DOCK_MIN_WATER } from '../sim/config';
import { shoreWater } from '../sim/buildings/placement';
import { applyCommand } from '../sim/commands';
import { deriveWater, nearestPassableTile, placeBuilding, spawnUnit, type World } from '../sim/world';
import { T_GRASS, T_OIL } from '../sim/map/tiles';
import type { WorldSetup } from '../sim/world';
import { battleSetup } from '../campaign/fought';
import { newCampaign } from '../campaign/generate';
import { trimArmy } from '../campaign/army';
import { AMBUSH_SHARE, CONVOY_TROOPS, CONVOY_WAGONS } from '../campaign/config';
import { CAMPAIGN_UNITS, type Army, type PendingBattle } from '../campaign/types';

/** `town0` … `town7` show every building and unit of one age. */
export type DemoName = 'attrition' | 'capture' | 'battle' | 'air' | 'nuke' | `town${number}` | `naval${number}` | `march${number}` | `fish${number}` | `ferry${number}` | `trade${number}` | 'wonders' | 'horde' | 'crossing';

/** Centre of the nearest water tile to (x, y). */
function seaSpot(world: World, x: number, y: number): { x: number; y: number } {
  const i = nearestPassableTile(world, Math.floor(x), Math.floor(y), 20, world.navigable);
  const w = world.map.width;
  return i < 0 ? { x, y } : { x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 };
}

/** A free land footprint on the shore of open sea, nearest (x, y). */
function shoreSpot(world: World, x: number, y: number, size: number): { tx: number; ty: number } | null {
  const w = world.map.width;
  for (let r = 0; r < 16; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = Math.floor(x) + dx;
        const ty = Math.floor(y) + dy;
        let ok = tx > 0 && ty > 0 && tx + size < w && ty + size < world.map.height;
        for (let yy = ty; ok && yy < ty + size; yy++) for (let xx = tx; xx < tx + size; xx++) if (!world.passable[yy * w + xx] || world.buildingAt[yy * w + xx]) ok = false;
        if (ok && shoreWater(world, tx, ty, size) >= DOCK_MIN_WATER) return { tx, ty };
      }
  return null;
}

/** A free, open land footprint nearest (x, y). */
function landSpot(world: World, x: number, y: number, size: number): { tx: number; ty: number } | null {
  const w = world.map.width;
  for (let r = 0; r < 20; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = Math.floor(x) + dx;
        const ty = Math.floor(y) + dy;
        let ok = tx > 0 && ty > 0 && tx + size < w && ty + size < world.map.height;
        for (let yy = ty - 1; ok && yy <= ty + size; yy++)
          for (let xx = tx - 1; xx <= tx + size; xx++) if (!world.passable[yy * w + xx] || world.buildingAt[yy * w + xx]) ok = false;
        if (ok) return { tx, ty };
      }
  return null;
}

/** Mutates a freshly created world; returns the tile to centre the camera on. */
export function applyDemo(world: World, name: string): { x: number; y: number } | null {
  const enemyStart = world.starts[1];
  if (!enemyStart) return null;
  const ex = enemyStart.tx;
  const ey = enemyStart.ty;
  for (const p of world.players) {
    p.age = 1;
    p.stored = { food: 2000, timber: 2000, metal: 2000, knowledge: 2000, oil: 2000 };
  }
  if (name === 'attrition') {
    // An army inside the enemy border: half within a supply wagon's reach, half not.
    world.players[0]!.age = 2; // two-player world
    for (let i = 0; i < 8; i++) spawnUnit(world, 0, i % 2 ? 'heavy' : 'ranged', ex - 9.5 + (i % 4), ey - 4.5 + Math.floor(i / 4), 1);
    spawnUnit(world, 0, 'supply', ex - 11.5, ey - 3.5);
    for (let i = 0; i < 6; i++) spawnUnit(world, 0, 'light', ex - 2.5 + (i % 3), ey - 10.5 + Math.floor(i / 3), 1);
    return { x: ex - 6, y: ey - 5 };
  }
  if (name === 'capture') {
    const city = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city' && e.owner === 1);
    if (city && city.type === 'building') {
      city.hp = 0;
      city.reduced = true;
      city.captureBy = 0;
      city.captureTime = 6;
    }
    placeBuilding(world, 1, 'farm', ex + 3, ey - 4, true);
    placeBuilding(world, 1, 'library', ex - 5, ey + 3, true);
    for (let i = 0; i < 6; i++) spawnUnit(world, 0, 'heavy', ex - 3.5 + i, ey + 3.5, 1);
    spawnUnit(world, 0, 'supply', ex - 4.5, ey + 5.5);
    Borders.recompute(world);
    return { x: ex, y: ey };
  }
  if (name === 'battle') {
    // on dry land: the nearest open tile to each place in the ranks
    const w = world.map.width;
    const land = (owner: number, k: UnitKind, x: number, y: number) => {
      const t = nearestPassableTile(world, Math.floor(x), Math.floor(y), 8);
      spawnUnit(world, owner, k, t < 0 ? x : (t % w) + 0.5, t < 0 ? y : Math.floor(t / w) + 0.5, 1);
    };
    for (let i = 0; i < 12; i++) land(0, (['heavy', 'ranged', 'cavalry'] as const)[i % 3], ex - 16.5 + (i % 4), ey - 16.5 + Math.floor(i / 4));
    for (let i = 0; i < 12; i++) land(1, (['heavy', 'ranged', 'cavalry'] as const)[i % 3], ex - 10.5 + (i % 4), ey - 16.5 + Math.floor(i / 4));
    return { x: ex - 12, y: ey - 15 };
  }
  if (name === 'library') {
    // Mid-game research and economy, to look at the Library and the economy ledger.
    const me = world.players[0];
    const home = world.starts[0];
    if (!me || !home) return null;
    me.age = 3;
    me.research = { military: 3, commerce: 4, civics: 3, science: 2 };
    me.stored = { food: 2400, timber: 900, metal: 650, knowledge: 1500, oil: 0 };
    placeBuilding(world, 0, 'library', home.tx + 4, home.ty - 4, true);
    const farm = placeBuilding(world, 0, 'farm', home.tx - 6, home.ty + 3, true);
    for (const u of [...world.entities.values()])
      if (u.type === 'unit' && u.owner === 0 && u.kind === 'citizen') u.order = { type: 'gather', site: farm.id };
    return { x: home.tx, y: home.ty };
  }
  if (name === 'farms') {
    // One farm of each kind by the city, worked, and one still going up, to look at the farms and their animals.
    const home = world.starts[0];
    if (!home) return null;
    const kinds = ['poultry', 'cattle', 'crops', 'poultry'] as const;
    const citizens = [...world.entities.values()].filter((u) => u.type === 'unit' && u.owner === 0 && u.kind === 'citizen');
    kinds.forEach((kind, i) => {
      const farm = placeBuilding(world, 0, 'farm', home.tx - 7 + i * 3, home.ty + 4, i < 3);
      farm.farm = kind;
      for (let k = 0; k < 2; k++) {
        const u = citizens.pop() ?? spawnUnit(world, 0, 'citizen', farm.tx + 2.5, farm.ty + 1);
        if (u.type === 'unit' && i < 3) u.order = { type: 'gather', site: farm.id };
      }
    });
    return { x: home.tx - 3, y: home.ty + 5 };
  }
  if (/^rare[0-7]?$/.test(name)) {
    // A site of every rare good round the city, camps on three of them, and two Merchants by a market.
    // `rare` is the Enlightenment Age; `rare0` … `rare7` pick the age, to see each age's camp and Merchant.
    const home = world.starts[0];
    if (!home) return null;
    const age = (name.length > 4 ? Number(name.slice(4)) : 4) as Age;
    world.players[0]!.age = age;
    world.explored[0]?.fill(1); // every site found, so each can be tried
    const { width } = world.map;
    const open2 = (tx: number, ty: number) => {
      for (let y = ty - 1; y <= ty + 2; y++)
        for (let x = tx - 1; x <= tx + 2; x++) {
          const i = y * width + x;
          if (!world.passable[i] || world.buildingAt[i] || world.map.terrain[i] === T_OIL) return false;
        }
      return world.sites.every((s) => Math.abs(s.tx - tx) > 3 || Math.abs(s.ty - ty) > 3);
    };
    world.sites = [];
    const goods = RARE_GOODS_LIST;
    let k = 0;
    for (let r = 6; r < 22 && k < goods.length; r += 2)
      for (let a = 0; a < 24 && k < goods.length; a++) {
        const tx = Math.round(home.tx + Math.cos((a / 24) * Math.PI * 2) * r);
        const ty = Math.round(home.ty + Math.sin((a / 24) * Math.PI * 2) * r);
        if (open2(tx, ty)) world.sites.push({ good: goods[k++] as RareGood, tx, ty });
      }
    world.sites.forEach((s) => {
      if (s.good === 'spice' || s.good === 'jade' || s.good === 'gold') placeBuilding(world, 0, 'tradingCamp', s.tx, s.ty, true).good = s.good;
    });
    const t = nearestPassableTile(world, home.tx + 4, home.ty - 5, 10);
    if (t >= 0) placeBuilding(world, 0, 'market', t % width, Math.floor(t / width), true);
    for (let i = 0; i < 2; i++) spawnUnit(world, 0, 'factor', home.tx + 1.5 + i, home.ty + 3.5, age);
    return { x: home.tx, y: home.ty };
  }
  if (name === 'horde') {
    // Two armies of 130 each meet in the middle: a stress test for the renderer and the sim.
    for (const p of world.players) p.age = 3;
    const w = world.map.width;
    const home = world.starts[0];
    if (!home) return null;
    const mx = home.tx + 16;
    const my = home.ty + 14;
    const kinds = ['heavy', 'ranged', 'light', 'cavalry', 'ranged', 'heavy', 'siege', 'light', 'ranged', 'cavalry'] as const;
    for (const owner of [0, 1]) {
      const ids: number[] = [];
      const side = owner === 0 ? -1 : 1;
      for (let i = 0; i < 130; i++) {
        const t = nearestPassableTile(world, mx + side * (7 + Math.floor(i / 13)), my - 6 + (i % 13), 12);
        if (t >= 0) ids.push(spawnUnit(world, owner, kinds[i % kinds.length]!, (t % w) + 0.5, Math.floor(t / w) + 0.5, 3).id);
      }
      applyCommand(world, owner, { kind: 'attackMove', units: ids, to: { x: mx + 0.5 - side * 6, y: my + 0.5 } });
    }
    return { x: mx, y: my };
  }
  if (name === 'crossing') {
    // An island rises in the middle of the sea; troops ordered onto it are ferried over.
    for (const p of world.players) p.age = 3;
    const w = world.map.width;
    const c = (w - 1) / 2;
    for (let y = Math.floor(c - 4); y <= Math.ceil(c + 4); y++)
      for (let x = Math.floor(c - 4); x <= Math.ceil(c + 4); x++)
        if ((x - c) ** 2 + (y - c) ** 2 <= 12) {
          world.map.terrain[y * w + x] = T_GRASS;
          world.passable[y * w + x] = 1;
        }
    world.passVersion++;
    deriveWater(world);
    const home = world.starts[0];
    if (!home) return null;
    const ship = seaSpot(world, c - 9, c - 9);
    spawnUnit(world, 0, 'transport', ship.x, ship.y, 3);
    const ids: number[] = [];
    const kinds: UnitKind[] = ['heavy', 'ranged', 'light', 'cavalry', 'heavy', 'ranged', 'siege', 'light'];
    kinds.forEach((k, i) => {
      const t = nearestPassableTile(world, Math.floor(c - 16 + (i % 4)), Math.floor(c - 14 + Math.floor(i / 4)), 10);
      if (t >= 0) ids.push(spawnUnit(world, 0, k, (t % w) + 0.5, Math.floor(t / w) + 0.5, 3).id);
    });
    applyCommand(world, 0, { kind: 'move', units: ids, to: { x: c + 0.5, y: c + 0.5 } });
    return { x: c - 6, y: c - 6 };
  }
  if (name === 'air') {
    // Industrial-to-Modern air war over the enemy's town
    for (const p of world.players) p.age = 6;
    for (let i = 0; i < 4; i++) spawnUnit(world, 0, 'fighter', ex - 9.5 + i, ey - 5.5, 6);
    for (let i = 0; i < 3; i++) spawnUnit(world, 0, 'bomber', ex - 8.5 + i * 1.2, ey - 3.5, 6);
    for (let i = 0; i < 2; i++) spawnUnit(world, 0, 'helicopter', ex - 9.5 + i * 1.3, ey - 1.5, 6);
    for (let i = 0; i < 3; i++) spawnUnit(world, 1, 'fighter', ex - 4.5 + i, ey - 6.5, 6);
    for (let i = 0; i < 6; i++) spawnUnit(world, 1, i % 2 ? 'ranged' : 'cavalry', ex - 4.5 + (i % 3), ey + 3.5 + Math.floor(i / 3), 6);
    placeBuilding(world, 1, 'barracks', ex + 3, ey - 4, true);
    placeBuilding(world, 1, 'airfield', ex - 6, ey + 3, true);
    // air defence: a SAM site and anti-aircraft of three tiers (drawn, like every unit, in their owner's age)
    placeBuilding(world, 1, 'samSite', ex + 3, ey - 8, true);
    [5, 6, 7].forEach((tier, i) => spawnUnit(world, 1, 'antiAir', ex - 1.5 + i * 1.6, ey - 3, tier));
    Borders.recompute(world);
    return { x: ex - 4, y: ey - 3 };
  }
  if (name === 'nuke') {
    // A missile on its way to the enemy's home city, with an army camped around it
    for (const p of world.players) p.age = 7;
    for (let i = 0; i < 10; i++) spawnUnit(world, 1, (['heavy', 'ranged', 'cavalry', 'light'] as const)[i % 4], ex + 3.5 + (i % 4), ey + 2.5 + Math.floor(i / 4), 7);
    placeBuilding(world, 1, 'library', ex - 5, ey + 3, true);
    placeBuilding(world, 1, 'farm', ex + 3, ey - 5, true);
    const m = spawnUnit(world, 0, 'missile', ex - 10.5, ey - 8.5, 7);
    m.order = { type: 'move', x: ex + 1.5, y: ey + 1.5, group: world.nextGroup++, groupSize: 1 };
    Borders.recompute(world);
    return { x: ex - 3, y: ey - 3 };
  }
  if (name.startsWith('naval')) {
    // Two fleets meet in the central sea, beside the enemy's dock and fort
    const age = Math.max(1, Math.min(LAST_AGE, Number(name.slice(5)) || 6)) as Age;
    for (const p of world.players) p.age = age;
    const c = (world.map.width - 1) / 2;
    const fleet = (owner: number, x: number, y: number, kinds: UnitKind[]) =>
      kinds.map((k, i) => {
        const at = seaSpot(world, x + (i % 3) * 1.8, y + Math.floor(i / 3) * 1.8);
        return spawnUnit(world, owner, k, at.x, at.y, age);
      });
    const mine: UnitKind[] = age >= 5 ? ['warship', 'battleship', 'warship', 'submarine', 'battleship'] : age >= 3 ? ['warship', 'battleship', 'warship', 'battleship'] : ['warship', 'warship', 'warship'];
    const theirs: UnitKind[] = age >= 5 ? ['warship', 'battleship', 'submarine', 'warship'] : age >= 3 ? ['warship', 'battleship', 'warship'] : ['warship', 'warship'];
    const ours = fleet(0, c - 7, c - 6, mine);
    const foe = fleet(1, c + 2, c + 1, theirs);
    const g = world.nextGroup++;
    const to = foe[0] ?? { x: c, y: c };
    for (const u of ours) u.order = { type: 'attackMove', x: to.x, y: to.y, group: g, groupSize: ours.length };
    const dock = shoreSpot(world, c + 9, c + 6, 2);
    if (dock) placeBuilding(world, 1, 'dock', dock.tx, dock.ty, true);
    const fort = age >= 2 ? shoreSpot(world, c + 6, c + 10, 2) : null;
    if (fort) placeBuilding(world, 1, 'fort', fort.tx, fort.ty, true);
    Borders.recompute(world);
    return { x: c - 3, y: c - 3 };
  }
  if (name === 'wonders') {
    // every age's wonder in two rows near home, oldest first
    const home = world.starts[0];
    if (!home) return null;
    world.players[0]!.age = LAST_AGE;
    for (let era = 0; era <= LAST_AGE; era++) {
      const spot = landSpot(world, home.tx + 4 + (era % 4) * 5, home.ty + 4 + Math.floor(era / 4) * 6, 3);
      if (!spot) continue;
      const w = placeBuilding(world, 0, 'wonder', spot.tx, spot.ty, true);
      w.era = era;
    }
    Borders.recompute(world);
    return { x: home.tx + 12, y: home.ty + 9 };
  }
  if (name.startsWith('trade')) {
    // a market and caravans plying to a second city; merchant ships between two docks; the age's wonder
    const age = Math.max(1, Math.min(LAST_AGE, Number(name.slice(5)) || 1)) as Age;
    const home = world.starts[0];
    if (!home) return null;
    const p = world.players[0]!;
    p.age = age;
    const city = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city' && e.owner === 0);
    const far = landSpot(world, home.tx - 4, home.ty + 16, 3);
    const second = far ? placeBuilding(world, 0, 'city', far.tx, far.ty, true) : null;
    const m = landSpot(world, home.tx + 4, home.ty + 4, 2);
    const market = m ? placeBuilding(world, 0, 'market', m.tx, m.ty, true) : null;
    const ws = landSpot(world, home.tx - 6, home.ty + 3, 3);
    if (ws) placeBuilding(world, 0, 'wonder', ws.tx, ws.ty, true);
    if (city && second && market) {
      for (let i = 0; i < 3; i++) {
        const t = nearestPassableTile(world, market.tx + 2 + i, market.ty + 2 + i, 4);
        const u = spawnUnit(world, 0, 'caravan', (t % world.map.width) + 0.5, Math.floor(t / world.map.width) + 0.5, age);
        u.order = { type: 'trade', a: city.id, b: second.id, leg: (i % 2) as 0 | 1 };
      }
    }
    const d1 = shoreSpot(world, home.tx + 8, home.ty + 7, 2);
    const dock1 = d1 ? placeBuilding(world, 0, 'dock', d1.tx, d1.ty, true) : null;
    const d2 = shoreSpot(world, home.tx + 8, home.ty + 30, 2);
    const dock2 = d2 ? placeBuilding(world, 0, 'dock', d2.tx, d2.ty, true) : null;
    if (dock1 && dock2) {
      const at = seaSpot(world, dock1.tx + 2, dock1.ty + 2);
      const u = spawnUnit(world, 0, 'merchant', at.x, at.y, age);
      u.order = { type: 'trade', a: dock1.id, b: dock2.id, leg: 0 };
    }
    Borders.recompute(world);
    return { x: home.tx + 1, y: home.ty + 6 };
  }
  if (name.startsWith('ferry')) {
    // Transports of the age: one loaded and putting its troops ashore below the city, one taking troops aboard
    const age = Math.max(1, Math.min(LAST_AGE, Number(name.slice(5)) || 1)) as Age;
    const home = world.starts[0];
    if (!home) return null;
    world.players[0]!.age = age;
    world.players[0]!.research.military = age;
    const w = world.map.width;
    const dock = shoreSpot(world, home.tx + 8, home.ty + 7, 2);
    if (dock) placeBuilding(world, 0, 'dock', dock.tx, dock.ty, true);
    const near = seaSpot(world, (dock?.tx ?? home.tx) + 3, (dock?.ty ?? home.ty) + 3);
    const out = seaSpot(world, near.x + 7, near.y + 4);
    const loaded = spawnUnit(world, 0, 'transport', out.x, out.y, age);
    const empty = spawnUnit(world, 0, 'transport', near.x, near.y, age);
    const kinds: UnitKind[] = ['heavy', 'light', 'ranged', 'cavalry', 'heavy', 'light', 'ranged', 'light'];
    for (const k of kinds) {
      const u = spawnUnit(world, 0, k, loaded.x, loaded.y, age);
      u.garrisonedIn = loaded.id;
    }
    const ids: number[] = [];
    kinds.slice(0, 6).forEach((k, i) => {
      const t = nearestPassableTile(world, home.tx + 3 + (i % 3), home.ty + 6 + Math.floor(i / 3), 6);
      if (t >= 0) ids.push(spawnUnit(world, 0, k, (t % w) + 0.5, Math.floor(t / w) + 0.5, age).id);
    });
    applyCommand(world, 0, { kind: 'embark', units: ids, ship: empty.id });
    applyCommand(world, 0, { kind: 'unload', ship: loaded.id, to: { x: home.tx + 2, y: home.ty + 9 } });
    Borders.recompute(world);
    return { x: near.x - 1, y: near.y - 1 };
  }
  if (name.startsWith('fish')) {
    // Fishing boats of the age at work on the shoals nearest home, beside a dock
    const age = Math.max(1, Math.min(LAST_AGE, Number(name.slice(4)) || 1)) as Age;
    const home = world.starts[0];
    if (!home) return null;
    world.players[0]!.age = age;
    const dock = shoreSpot(world, home.tx + 8, home.ty + 7, 2);
    if (dock) placeBuilding(world, 0, 'dock', dock.tx, dock.ty, true);
    const sea = seaSpot(world, (dock?.tx ?? home.tx) + 2, (dock?.ty ?? home.ty) + 2);
    const near = world.shoals
      .map((s, i) => ({ i, d: (s.x - sea.x) ** 2 + (s.y - sea.y) ** 2, s }))
      .filter((o) => o.s.body === world.waterBody[Math.floor(sea.y) * world.map.width + Math.floor(sea.x)])
      .sort((a, b) => a.d - b.d);
    near.slice(0, 2).forEach((o, k) => {
      for (let b = 0; b < 3 - k; b++) {
        const at = seaSpot(world, o.s.x + (b - 1) * 0.9, o.s.y + (b % 2) * 0.8);
        const u = spawnUnit(world, 0, 'fishingBoat', at.x, at.y, age);
        u.order = { type: 'fish', shoal: o.i };
      }
    });
    Borders.recompute(world);
    const f = near[0]?.s ?? sea;
    return { x: f.x, y: f.y };
  }
  if (name.startsWith('march')) {
    // A mixed army in a muddle, ordered across open ground: it forms up and marches.
    const age = Math.max(0, Math.min(LAST_AGE, Number(name.slice(5)) || 0)) as Age;
    const home = world.starts[0];
    if (!home) return null;
    world.players[0]!.age = age;
    const w = world.map.width;
    const kinds: UnitKind[] = ['heavy', 'light', 'ranged', 'cavalry', 'heavy', 'ranged', 'light', 'cavalry', 'siege', 'heavy', 'ranged', 'supply', 'light', 'heavy', 'ranged', 'siege'];
    const ids: number[] = [];
    kinds.forEach((k, i) => {
      const t = nearestPassableTile(world, home.tx + 4 + (i % 4), home.ty + 5 + Math.floor(i / 4), 6);
      if (t >= 0) ids.push(spawnUnit(world, 0, k, (t % w) + 0.3 + ((i * 7) % 5) * 0.1, Math.floor(t / w) + 0.4, age).id);
    });
    const goal = nearestPassableTile(world, home.tx + 18, home.ty + 16, 8);
    if (goal >= 0) applyCommand(world, 0, { kind: 'move', units: ids, to: { x: (goal % w) + 0.5, y: Math.floor(goal / w) + 0.5 } });
    return { x: home.tx + 11, y: home.ty + 11 };
  }
  if (name.startsWith('town')) {
    // Every building kind and unit kind around the home city, in the chosen age.
    const age = Math.max(0, Math.min(LAST_AGE, Number(name.slice(4)) || 0)) as Age;
    const home = world.starts[0];
    if (!home) return null;
    world.players[0]!.age = age;
    world.players[1]!.age = age;
    const city = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city' && e.owner === 0);
    if (city && city.type === 'building') city.tier = 1;
    const all: BuildingKind[] = ['farm', 'farm', 'library', 'barracks', 'stable', 'university', 'siegeWorks', 'fort', 'woodcutter', 'mine', 'farm', 'oilWell', 'airfield', 'missileSilo', 'samSite'];
    const kinds = all.filter((k) => (k === 'oilWell' || k === 'airfield' ? age >= 5 : k === 'missileSilo' || k === 'samSite' ? age >= 6 : true));
    const free = (tx: number, ty: number, n: number) => {
      for (let y = ty - 1; y < ty + n + 1; y++)
        for (let x = tx - 1; x < tx + n + 1; x++) {
          const i = y * world.map.width + x;
          if (x < 0 || y < 0 || x >= world.map.width || y >= world.map.height || world.buildingAt[i] || !world.passable[i]) return false;
        }
      return true;
    };
    let k = 0;
    const placed: number[] = [];
    for (let r = 3; r < 12 && k < kinds.length; r++)
      for (let a = 0; a < 24 && k < kinds.length; a++) {
        const ang = (a / 24) * Math.PI * 2 + r;
        const tx = Math.round(home.tx + Math.cos(ang) * r * 1.3);
        const ty = Math.round(home.ty + Math.sin(ang) * r * 1.3);
        const kind = kinds[k] as BuildingKind;
        if (!free(tx, ty, kind === 'airfield' ? 3 : 2)) continue;
        const b = placeBuilding(world, 0, kind, tx, ty, true);
        placed.push(b.id);
        k++;
      }
    const byKind = (i: number) => world.entities.get(placed[i] ?? 0);
    const lib = byKind(2);
    if (lib && lib.type === 'building') lib.progress = 0.45;
    const barracks = byKind(3);
    if (barracks && barracks.type === 'building') barracks.hp = barracks.maxHp * 0.4;
    const kindsU: UnitKind[] = ['citizen', 'light', 'heavy', 'ranged', 'cavalry', 'siege', 'supply', 'general', 'scout', 'spy'];
    if (age >= 5) kindsU.push('fighter', 'antiAir');
    if (age >= 6) kindsU.push('bomber', 'helicopter', 'missile');
    kindsU.forEach((u, i) => {
      const n = u === 'general' || u === 'supply' || u === 'siege' || u === 'antiAir' || u === 'missile' || u === 'bomber' ? 1 : u === 'fighter' || u === 'helicopter' ? 2 : 3;
      for (let j = 0; j < n; j++) spawnUnit(world, 0, u, home.tx + 4.5 + j * (u === 'fighter' || u === 'helicopter' ? 1.3 : 0.8), home.ty - 3.5 + i * 0.9, age);
    });
    for (let i = 0; i < 5; i++) spawnUnit(world, 1, (['heavy', 'ranged', 'cavalry'] as const)[i % 3], home.tx + 10.5 + (i % 3), home.ty - 2.5 + Math.floor(i / 3), age);
    // a dock on the home inlet, with the age's ships moored off it
    const dock = age >= 1 ? shoreSpot(world, home.tx + 8, home.ty + 7, 2) : null;
    if (dock) {
      placeBuilding(world, 0, 'dock', dock.tx, dock.ty, true);
      const ships: UnitKind[] = ['warship'];
      if (age >= 3) ships.push('battleship');
      if (age >= 5) ships.push('submarine');
      ships.forEach((k, i) => {
        const at = seaSpot(world, dock.tx + 3 + i * 2, dock.ty + 3 + i);
        spawnUnit(world, 0, k, at.x, at.y, age);
      });
    }
    Borders.recompute(world);
    return { x: home.tx + 2, y: home.ty + 1 };
  }
  return null;
}

/**
 * Dev: a campaign battle (`?battle=<seed>`, with `&defend` for the other way
 * round). The player's first border province (lowest id) attacks its
 * lowest-id foreign neighbour with its whole garrison, or that neighbour's
 * owner attacks it.
 */
export function devBattle(seed: number, defend: boolean, rescue?: 'supplies' | 'troops', spy?: boolean): WorldSetup {
  const c = newCampaign({ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 });
  for (const p of c.provinces) {
    if (p.owner !== 0) continue;
    const q = [...p.land, ...p.sea]
      .sort((a, b) => a - b)
      .map((j) => c.provinces[j]!)
      .find((r) => r.owner !== 0);
    if (!q) continue;
    if (rescue) {
      // an ally's convoy to p, ambushed by q's owner with part of q's garrison, escorted by part of p's
      const ally = c.powers.find((w) => w.alive && w.ai !== null && w.id !== q.owner)!.id;
      const army: Army = {};
      for (const k of CAMPAIGN_UNITS) if ((q.garrison[k] ?? 0) > 0) army[k] = Math.ceil((q.garrison[k] ?? 0) * AMBUSH_SHARE);
      const cargo = {
        ally,
        help: rescue,
        wagons: rescue === 'supplies' ? CONVOY_WAGONS : 0,
        troops: rescue === 'troops' ? { light: CONVOY_TROOPS, general: 1 } : {},
        escort: trimArmy(p.garrison, 6),
      };
      return battleSetup(c, { from: q.id, to: p.id, attacker: q.owner, defender: 0, army, kind: 'rescue', rescue: cargo });
    }
    // a spy mission into q, its garrison against a hideout and spies; defending, q's spies into p
    if (spy && defend) return battleSetup(c, { from: q.id, to: p.id, attacker: q.owner, defender: 0, army: {}, kind: 'spy' });
    if (spy) return battleSetup(c, { from: p.id, to: q.id, attacker: 0, defender: q.owner, army: {}, kind: 'spy' });
    const b: PendingBattle = defend
      ? { from: q.id, to: p.id, attacker: q.owner, defender: 0, army: { ...q.garrison }, kind: 'defence' }
      : { from: p.id, to: q.id, attacker: 0, defender: q.owner, army: { ...p.garrison }, kind: 'conquest' };
    return battleSetup(c, b);
  }
  throw new Error('No border to fight over');
}
