/**
 * The one function that advances the world by one fixed step (DT seconds).
 * Order of systems is fixed; every system iterates entities by ascending id.
 */
import { applyCommand, type PlayerCommand } from './commands';
import { updateBehaviors } from './units/behavior';
import { integrateMovement } from './units/movement';
import type { World } from './world';

export function rebuildSpatial(world: World): void {
  const grid = world.cache.spatial;
  grid.begin();
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'unit' && !e.garrisonedIn) grid.add(id, e.x, e.y);
  }
  grid.finish();
}

export function tick(world: World, commands: readonly PlayerCommand[]): void {
  world.events.length = 0;
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'unit') {
      e.px = e.x;
      e.py = e.y;
    }
  }
  for (const c of commands) applyCommand(world, c.player, c.cmd);

  rebuildSpatial(world);
  updateBehaviors(world);
  integrateMovement(world);

  world.tick++;
}
