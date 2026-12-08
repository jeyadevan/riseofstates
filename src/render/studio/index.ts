/**
 * The 3D studio, loaded on its own: three.js and the model builders are a
 * large download, so they are fetched in the background while the start
 * screen shows. The game waits on `studioReady` before it draws, since the
 * sprite caches would otherwise keep the painted stand-ins. Until the studio
 * is loaded (or if it fails to load) every call answers null and the painted
 * 2D art is used.
 */
import type { RareGood, UnitKind } from '../../sim/types';
import type { Sprite } from '../art/paint';
import type { Pose } from '../art/units';
import type { BuildingLook } from '../art/buildings';
import type { SceneryKind } from '../art/scenery';

export { airborne, FIGURE_SCALE, headingsOf, ROTOR_PX } from './figures';

type Studio3d = typeof import('./sprites');
let mod: Studio3d | null = null;

/** Resolves once the studio is loaded, or has failed to load. */
export const studioReady: Promise<void> =
  typeof document === 'undefined'
    ? Promise.resolve()
    : import('./sprites').then(
        (m) => {
          mod = m;
        },
        () => undefined,
      );

export function resetUnitBudget(n?: number): void {
  mod?.resetUnitBudget(n);
}

export function unitSprite3d(kind: UnitKind, owner: number, pose: Pose, age: number, dir: number, force = false): Sprite | null {
  return mod ? mod.unitSprite3d(kind, owner, pose, age, dir, force) : null;
}

export function buildingSprite3d(look: BuildingLook): Sprite | null {
  return mod ? mod.buildingSprite3d(look) : null;
}

export function scenerySprite3d(kind: SceneryKind, v: number): Sprite | null {
  return mod ? mod.scenerySprite3d(kind, v) : null;
}

export function depositSprite3d(good: RareGood): Sprite | null {
  return mod ? mod.depositSprite3d(good) : null;
}
