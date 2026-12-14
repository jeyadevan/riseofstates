import { describe, expect, it } from 'vitest';
import { BUILDING_DEFS } from '../src/sim/config';
import { BUILD_MENU } from '../src/sim/buildings/kinds';
import { placingHint } from '../src/ui/placingHint';

describe('the placing hint', () => {
  it("names the building as the player knows it, not by the game's internal name", () => {
    expect(placingHint('oilWell')).toBe('Placing an Oil Well. Click to place, Shift-click to place several, right-click or Esc to cancel.');
    expect(placingHint('siegeWorks')).toContain('Placing a Siege Works.');
    for (const k of BUILD_MENU) expect(placingHint(k)).toContain(BUILDING_DEFS[k].name);
  });
});
