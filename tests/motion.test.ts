/** How ground units move on screen: foot soldiers step, riders stride, wheeled and tracked engines roll. */
import { describe, expect, it } from 'vitest';
import { gaitOf, wideFigure } from '../src/render/motion';

describe('gaits', () => {
  it('anti-aircraft rolls like the other guns and wagons', () => {
    for (const k of ['siege', 'supply', 'antiAir'] as const) expect(gaitOf(k)).toBe('roll');
  });

  it('riders stride and soldiers step', () => {
    for (const k of ['cavalry', 'general', 'scout'] as const) expect(gaitOf(k)).toBe('ride');
    for (const k of ['citizen', 'light', 'heavy', 'ranged', 'spy'] as const) expect(gaitOf(k)).toBe('foot');
  });

  it('riders and engines are drawn wide, anti-aircraft too, so its icon is sized as a vehicle', () => {
    for (const k of ['cavalry', 'general', 'scout', 'siege', 'supply', 'antiAir'] as const) expect(wideFigure(k)).toBe(true);
    for (const k of ['citizen', 'light', 'heavy', 'ranged', 'spy'] as const) expect(wideFigure(k)).toBe(false);
  });
});
