/**
 * Dev-only staged situations, selected with `?demo=<name>`, for checking
 * features by eye (and for screenshots). Never used in a normal match.
 */
import { Borders } from '../sim/territory/borders';
import { placeBuilding, spawnUnit, type World } from '../sim/world';

export type DemoName = 'attrition' | 'capture' | 'battle';

/** Mutates a freshly created world; returns the tile to centre the camera on. */
export function applyDemo(world: World, name: string): { x: number; y: number } | null {
  const enemyStart = world.starts[1];
  if (!enemyStart) return null;
  const ex = enemyStart.tx;
  const ey = enemyStart.ty;
  for (const p of world.players) {
    p.age = 1;
    p.stored = { food: 2000, timber: 2000, metal: 2000, knowledge: 2000 };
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
    for (let i = 0; i < 12; i++) spawnUnit(world, 0, (['heavy', 'ranged', 'cavalry'] as const)[i % 3], ex - 16.5 + (i % 4), ey - 16.5 + Math.floor(i / 4), 1);
    for (let i = 0; i < 12; i++) spawnUnit(world, 1, (['heavy', 'ranged', 'cavalry'] as const)[i % 3], ex - 10.5 + (i % 4), ey - 16.5 + Math.floor(i / 4), 1);
    return { x: ex - 12, y: ey - 15 };
  }
  return null;
}
