/**
 * Facts about unit figures the renderer needs without loading the 3D studio
 * (which pulls in three.js and is loaded separately).
 */
import { NAVAL_UNITS, type UnitKind } from '../../sim/types';
import type { Pose } from '../art/units';

/** Figures are modelled at painted-sprite size and shown a quarter larger. */
export const FIGURE_SCALE = 1.25;

/** The gunship's main rotor, in model units: hub height above the model's origin, and blade length. */
export const ROTOR = { y: 0.3, r: 0.42 } as const;
/** The same on screen (iso pixels at the figure scale): hub height and the blades' ellipse. */
export const ROTOR_PX = {
  y: ROTOR.y * 32 * Math.SQRT2 * Math.cos(Math.PI / 6) * FIGURE_SCALE,
  rx: ROTOR.r * 32 * Math.SQRT2 * FIGURE_SCALE,
  ry: ROTOR.r * 16 * Math.SQRT2 * FIGURE_SCALE,
} as const;

/** Is this sprite drawn up in the air (no ground shadow of its own)? */
export function airborne(kind: UnitKind, pose: Pose): boolean {
  return kind === 'fighter' || kind === 'bomber' || kind === 'helicopter' || (kind === 'missile' && pose !== 0);
}

/**
 * How many headings a unit is drawn in, evenly spaced round the screen:
 * ships and aircraft turn slowly and are large, so they get sixteen.
 */
export function headingsOf(kind: UnitKind): number {
  return NAVAL_UNITS.has(kind) || kind === 'fighter' || kind === 'bomber' || kind === 'helicopter' || kind === 'missile' ? 16 : 8;
}
