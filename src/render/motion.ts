/**
 * How a ground unit moves on screen: foot soldiers step, riders stride, and
 * wheeled or tracked engines (guns, wagons, anti-aircraft) roll, with no
 * rise and fall but a rumble and dust behind them.
 */
import type { UnitKind } from '../sim/types';

export type Gait = 'foot' | 'ride' | 'roll';

export function gaitOf(kind: UnitKind): Gait {
  if (kind === 'cavalry' || kind === 'general' || kind === 'scout') return 'ride';
  if (kind === 'siege' || kind === 'supply' || kind === 'antiAir') return 'roll';
  return 'foot';
}

/** Riders and engines are drawn wide: their shadows and icons are sized for it. */
export function wideFigure(kind: UnitKind): boolean {
  return gaitOf(kind) !== 'foot';
}
