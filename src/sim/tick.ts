/**
 * The one function that advances the world by one fixed step (DT seconds).
 * Order of systems is fixed; every system iterates entities by ascending id.
 */
import { updateCamps } from './economy/rare';
import { applyCommand, type PlayerCommand } from './commands';
import { updateCapture, updateCityTiers } from './buildings/cities';
import { countPop, updateConstruction, updateTraining } from './buildings/production';
import { updateEconomy } from './economy/gather';
import { updateBorders } from './territory/borders';
import { updateBehaviors } from './units/behavior';
import { integrateMovement } from './units/movement';
import { carryCargo } from './units/transport';
import { resolveDeaths, updateCombat } from './units/combat';
import { updateAttrition, updateHealing } from './territory/attrition';
import { updateAgents, updateCharges } from './units/agents';
import { updateVictory } from './victory';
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
  if (world.victory.winner >= 0) {
    // The match is over: the world is frozen.
    world.tick++;
    return;
  }
  updateBorders(world); // only does work if something marked them dirty
  for (const id of world.ids) {
    const e = world.entities.get(id);
    if (e && e.type === 'unit') {
      e.px = e.x;
      e.py = e.y;
    }
  }
  countPop(world);
  for (const c of commands) applyCommand(world, c.player, c.cmd);

  rebuildSpatial(world);
  updateAgents(world);
  updateCharges(world);
  updateBehaviors(world);
  updateCamps(world);
  integrateMovement(world);
  carryCargo(world);
  updateCombat(world);
  updateAttrition(world);
  updateHealing(world);
  resolveDeaths(world);
  updateCapture(world);
  updateConstruction(world);
  countPop(world);
  updateTraining(world);
  updateEconomy(world);
  updateCityTiers(world);
  updateBorders(world);
  updateVictory(world);

  world.tick++;
}
