import { BUILDING_DEFS } from '../sim/config';
import type { BuildingKind } from '../sim/types';

/** The hint while a building is being placed, naming it as the build menu does. */
export function placingHint(kind: BuildingKind): string {
  const name = BUILDING_DEFS[kind].name;
  // "an" before a vowel sound: an Oil Well, an Airfield; but a University
  const article = /^[AEIO]/.test(name) ? 'an' : 'a';
  return `Placing ${article} ${name}. Click to place, Shift-click to place several, right-click or Esc to cancel.`;
}
