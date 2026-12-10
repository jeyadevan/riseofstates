import { describe, expect, it } from 'vitest';
import { attackSound, Sound } from '../src/audio/sound';
import { emptyWorld } from './helpers';

describe('sound', () => {
  it('fits the weapon to the age: steel and bows, then muskets, rifles and guns', () => {
    expect(attackSound('heavy', false, 1)).toBe('steel');
    expect(attackSound('ranged', true, 0)).toBe('bow');
    expect(attackSound('ranged', true, 3)).toBe('musket');
    expect(attackSound('ranged', true, 4)).toBe('rifle');
    expect(attackSound('ranged', true, 6)).toBe('mg');
    expect(attackSound('siege', true, 1)).toBe('stone');
    expect(attackSound('siege', true, 3)).toBe('cannon');
    expect(attackSound('building', true, 0)).toBe('bow');
  });

  it('air defence: flak guns crack, missiles launch', () => {
    expect(attackSound('antiAir', true, 5)).toBe('flak');
    expect(attackSound('antiAir', true, 6)).toBe('flak');
    expect(attackSound('antiAir', true, 7)).toBe('launch');
    expect(attackSound('samSite', true, 6)).toBe('launch');
    expect(attackSound('building', true, 6)).toBe('cannon');
  });

  it('does nothing, and does not throw, before the player has unlocked audio', () => {
    const s = new Sound();
    const world = emptyWorld();
    expect(() => {
      s.cue('click');
      s.setAge(3);
      s.ambience(0.5, 1);
      s.events(world, [{ kind: 'nuke', x: 10, y: 10, owner: 0 }], () => ({ vol: 1, pan: 0 }));
      s.set({ music: 0.2 });
    }).not.toThrow();
    expect(s.settings.music).toBe(0.2);
  });
});
