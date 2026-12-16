/**
 * The nations of the World Campaign: what each is called and what it does on
 * the map (its power in battle is the sim's). Hard campaigns, and those saved
 * before the last three came, have only the first three.
 */
import type { NationKind } from '../sim/types';

export interface Nation {
  kind: NationKind;
  name: string;
  /** On the map. */
  power: string;
  /** In battle. */
  battle: string;
}

export const OLD_NATIONS: readonly NationKind[] = ['traders', 'builders', 'legion'];

export const NATIONS: readonly Nation[] = [
  { kind: 'traders', name: 'Traders', power: '+15% Treasury income.', battle: 'large stockpiles raise gather rates.' },
  { kind: 'builders', name: 'Builders', power: 'Forts and province levels cost a third less.', battle: 'wider borders, and cities grow Large sooner.' },
  { kind: 'legion', name: 'Legion', power: '+10% strength in auto-resolve, and units cost a tenth less.', battle: 'Military research costs a quarter less, and captured cities keep their strength.' },
  { kind: 'sages', name: 'Sages', power: 'The next age costs 15% less.', battle: 'Library research costs a tenth less.' },
  { kind: 'riders', name: 'Riders', power: 'Cavalry costs a quarter less.', battle: 'cavalry trains a fifth faster.' },
  { kind: 'wardens', name: 'Wardens', power: 'Provinces defend 15% better.', battle: 'cities and forts have 15% more health.' },
];

export const nationOf = (kind: NationKind): Nation => NATIONS.find((n) => n.kind === kind)!;

/** The nations to choose from in a campaign with, or without, the last three. */
export function nationsFor(all: boolean): readonly Nation[] {
  if (all) return NATIONS;
  // without the others there are no province levels either
  return NATIONS.filter((n) => OLD_NATIONS.includes(n.kind)).map((n) => (n.kind === 'builders' ? { ...n, power: 'Forts cost a third less.' } : n));
}
