import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/sim/map/generate';
import { T_FOREST, T_GRASS, T_WATER, terrainPassable } from '../src/sim/map/tiles';
import { checkPlacement } from '../src/sim/buildings/placement';
import { Session } from '../src/sim/session';
import { createWorld, landRegionAt, placeBuilding, spawnUnit, type Unit, type World } from '../src/sim/world';
import { emptyWorld, flatMap, paint } from './helpers';

function rich(world: World): void {
  for (const p of world.players) {
    p.age = 2;
    p.stored = { food: 1e5, timber: 1e5, metal: 1e5, knowledge: 1e5, oil: 1e5 };
  }
}

describe('forest', () => {
  it('stops troops: they march round a wood, never through it', () => {
    const map = flatMap();
    // a wood across the way, open at its south end
    paint(map, 50, 10, 56, 80, T_FOREST);
    const world = emptyWorld(map);
    const s = new Session({ seed: 1, players: [] }, world);
    const u = spawnUnit(world, 0, 'heavy', 40.5, 40.5, 2);
    expect(s.issue(0, { kind: 'move', units: [u.id], to: { x: 66.5, y: 40.5 } }).ok).toBe(true);
    let inWood = 0;
    for (let i = 0; i < 20 * 90; i++) {
      s.step();
      if (map.terrain[Math.floor(u.y) * map.width + Math.floor(u.x)] === T_FOREST) inWood++;
    }
    expect(inWood).toBe(0);
    expect(Math.hypot(u.x - 66.5, u.y - 40.5)).toBeLessThan(1.5);
  });

  it('never shuts the starts, or any stretch of open land, off from each other on a generated map', () => {
    for (let seed = 0; seed < 25; seed++) {
      const m = generateMap(seed);
      const world = createWorld({ seed, map: m, empty: true, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
      const [a, b] = m.starts;
      const home = landRegionAt(world, a!.tx + 0.5, a!.ty + 0.5);
      expect(home).toBeGreaterThan(0);
      expect(landRegionAt(world, b!.tx + 0.5, b!.ty + 0.5)).toBe(home);
      // whatever is cut off is cut off by water or rock, never by trees alone
      const { width, height } = m;
      for (let i = 0; i < m.terrain.length; i++) {
        const r = world.landRegion[i] as number;
        if (!r || r === home) continue;
        const x = i % width;
        const y = (i / width) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const t = m.terrain[ny * width + nx] as number;
          if (terrainPassable(t)) continue;
          if (t === T_FOREST) {
            // a wood may touch it, but not one that also touches the home land
            let reach = false;
            const seen = new Set<number>([ny * width + nx]);
            const queue = [ny * width + nx];
            while (queue.length && !reach) {
              const j = queue.pop() as number;
              const jx = j % width;
              const jy = (j / width) | 0;
              for (const [ex, ey] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
                const k = (jy + ey) * width + jx + ex;
                if (jx + ex < 0 || jy + ey < 0 || jx + ex >= width || jy + ey >= height || seen.has(k)) continue;
                seen.add(k);
                if (world.landRegion[k] === home) reach = true;
                else if (m.terrain[k] === T_FOREST) queue.push(k);
              }
            }
            expect(reach).toBe(false);
          }
        }
      }
    }
  });
});

describe('ferrying', () => {
  /** Two shores with a strait between them, troops on the west shore. */
  function strait(): { world: World; s: Session; troops: Unit[] } {
    const map = flatMap();
    paint(map, 50, 0, 70, 127, T_WATER);
    const world = emptyWorld(map);
    rich(world);
    const troops = [0, 1, 2, 3, 4, 5].map((i) => spawnUnit(world, 0, i % 2 ? 'ranged' : 'heavy', 40.5 + (i % 3), 40.5 + Math.floor(i / 3), 2));
    const s = new Session({ seed: 1, players: [] }, world);
    return { world, s, troops };
  }

  it('troops sent over the water are fetched by a transport, carried over and landed', () => {
    const { world, s, troops } = strait();
    const ship = spawnUnit(world, 0, 'transport', 60.5, 70.5, 2);
    const to = { x: 85.5, y: 45.5 };
    expect(s.issue(0, { kind: 'move', units: troops.map((u) => u.id), to }).ok).toBe(true);
    s.step();
    expect(troops.every((u) => u.order.type === 'embark')).toBe(true);
    expect(ship.order.type).toBe('ferry');
    s.run(20 * 120);
    for (const u of troops) {
      expect(u.garrisonedIn).toBe(0);
      expect(u.x).toBeGreaterThan(70);
      expect(Math.hypot(u.x - to.x, u.y - to.y)).toBeLessThan(5);
    }
    expect(ship.order.type).toBe('idle');
  });

  it('more troops than one ship holds go in as many ships as are free', () => {
    const { world, s, troops } = strait();
    for (let i = 0; i < 6; i++) troops.push(spawnUnit(world, 0, 'light', 38.5 + (i % 3), 44.5 + Math.floor(i / 3), 2));
    const a = spawnUnit(world, 0, 'transport', 60.5, 50.5, 2);
    const b = spawnUnit(world, 0, 'transport', 60.5, 30.5, 2);
    s.issue(0, { kind: 'attackMove', units: troops.map((u) => u.id), to: { x: 85.5, y: 45.5 } });
    s.step();
    expect(a.order.type).toBe('ferry');
    expect(b.order.type).toBe('ferry');
    s.run(20 * 150);
    expect(troops.filter((u) => u.x > 70 && !u.garrisonedIn)).toHaveLength(troops.length);
  });

  it('a transport waiting for troops that never come aboard gives up, and frees them', () => {
    const { world, s, troops } = strait();
    const ship = spawnUnit(world, 0, 'transport', 60.5, 40.5, 2);
    s.issue(0, { kind: 'move', units: troops.map((u) => u.id), to: { x: 85.5, y: 45.5 } });
    s.step();
    // they wait for it inland, out of its reach
    for (const u of troops) if (u.order.type === 'embark') Object.assign(u.order, { x: 30.5, y: 40.5 });
    s.run(20 * 30);
    expect(ship.order.type).toBe('ferry');
    s.run(20 * 60);
    expect(ship.order.type).toBe('idle');
    expect(troops.every((u) => u.order.type === 'idle' && !u.garrisonedIn)).toBe(true);
  });

  it('without a transport the troops stay ashore and the player is told to train one', () => {
    const { world, s, troops } = strait();
    s.issue(0, { kind: 'move', units: troops.map((u) => u.id), to: { x: 85.5, y: 45.5 } });
    let told = false;
    for (let i = 0; i < 20 * 30; i++) {
      s.step();
      told ||= world.events.some((e) => e.kind === 'notice' && /transport/.test(e.text));
    }
    expect(told).toBe(true);
    expect(troops.every((u) => u.x < 50 && !u.garrisonedIn)).toBe(true);
  });

  it('a move on the same land is an ordinary march, transports or no', () => {
    const { world, s, troops } = strait();
    const ship = spawnUnit(world, 0, 'transport', 60.5, 70.5, 2);
    s.issue(0, { kind: 'move', units: troops.map((u) => u.id), to: { x: 30.5, y: 60.5 } });
    s.step();
    expect(troops.every((u) => u.order.type === 'move')).toBe(true);
    expect(ship.order.type).toBe('idle');
  });
});

describe('settling islands', () => {
  /** A home shore on the west with a city, and an empty island over the strait. */
  function islandWorld(): { world: World; s: Session } {
    const map = flatMap();
    paint(map, 50, 0, 127, 127, T_WATER);
    paint(map, 70, 30, 90, 50, T_GRASS);
    const world = emptyWorld(map);
    rich(world);
    placeBuilding(world, 0, 'city', 30, 40, true);
    const s = new Session({ seed: 1, players: [] }, world);
    s.step();
    return { world, s };
  }

  it('a city may be founded on an island no city stands on, but nowhere else outside the borders', () => {
    const { world } = islandWorld();
    expect(checkPlacement(world, 0, 'city', 78, 38).ok).toBe(true);
    // open land on the home shore but outside the border is still refused
    expect(checkPlacement(world, 0, 'city', 6, 100).ok).toBe(false);
    // once the island has a city (even a rival's), the rest of it is no colony site
    placeBuilding(world, 1, 'city', 72, 32, false);
    expect(checkPlacement(world, 0, 'city', 84, 44).ok).toBe(false);
  });

  it('citizens told to build over the water are ferried there and build it', () => {
    const { world, s } = islandWorld();
    const ship = spawnUnit(world, 0, 'transport', 55.5, 40.5, 2);
    const a = spawnUnit(world, 0, 'citizen', 36.5, 44.5, 2);
    const b = spawnUnit(world, 0, 'citizen', 37.5, 44.5, 2);
    expect(s.issue(0, { kind: 'build', workers: [a.id, b.id], building: 'city', at: { tx: 78, ty: 38 } }).ok).toBe(true);
    s.step();
    expect(a.order.type).toBe('embark');
    expect(ship.order.type).toBe('ferry');
    s.run(20 * 150);
    const city = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city' && e.tx === 78);
    expect(city && city.type === 'building' && city.progress >= 1).toBe(true);
    expect(a.x).toBeGreaterThan(70);
  });

  it('an unfinished city brought to nothing is razed (a finished one is reduced, to be taken)', () => {
    const { world, s } = islandWorld();
    const site = placeBuilding(world, 1, 'city', 78, 38, false);
    site.hp = 0;
    s.step();
    expect(world.entities.has(site.id)).toBe(false);
    const done = [...world.entities.values()].find((e) => e.type === 'building' && e.kind === 'city' && e.owner === 0)!;
    if (done.type === 'building') done.hp = 0;
    s.step();
    expect(world.entities.has(done.id)).toBe(true);
    expect(done.type === 'building' && done.reduced).toBe(true);
  });
});
