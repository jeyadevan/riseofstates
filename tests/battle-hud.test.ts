import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { devBattle } from '../src/game/scenarios';
import { hudBattle, hudSelection, hudVictory } from '../src/game/snapshot';
import { TICK_RATE } from '../src/sim/config';
import { Session } from '../src/sim/session';
import { captureCity } from '../src/sim/buildings/cities';
import { createWorld, getBuilding } from '../src/sim/world';
import { GameOver } from '../src/ui/VictoryUi';
import { battleSetup } from './helpers';
import { TouchBar } from '../src/ui/TouchBar';

describe('the battle HUD', () => {
  it('the battle clock shows the goal and the time left', () => {
    const s = new Session(battleSetup());
    expect(hudBattle(s.world, 0)).toEqual({ goal: 'Take Ostrava within 40:00', progress: null, timeLeft: 2400, youAttack: true, over: false });
    expect(hudBattle(s.world, 1)?.goal).toBe('Hold Ostrava for 40:00');
    s.run(1200);
    expect(hudBattle(s.world, 0)?.timeLeft).toBe(2340);
    expect(hudBattle(new Session({ seed: 3, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'legion' }] }).world, 0)).toBeNull();
  });

  it("the defended city carries the province's name", () => {
    const s = new Session(battleSetup());
    expect(hudSelection(s.world, 1, [s.world.battle!.city])).toMatchObject({ place: 'Ostrava' });
    expect(hudSelection(s.world, 0, [s.world.battle!.camp])).not.toMatchObject({ place: 'Ostrava' });
  });

  it('the game-over card tells how a battle ended', () => {
    const held = new Session(battleSetup());
    held.world.tick = 2400 * TICK_RATE - 1;
    held.step();
    const won = renderToStaticMarkup(createElement(GameOver, { v: hudVictory(held.world, 1), onRestart: () => {} }));
    expect(won).toContain('You held Ostrava until the clock ran out.');
    expect(won).toContain('Back to the start');
    const fled = new Session(battleSetup());
    fled.issue(0, { kind: 'retreat' });
    fled.step();
    expect(renderToStaticMarkup(createElement(GameOver, { v: hudVictory(fled.world, 0), onRestart: () => {} }))).toContain('You retreated.');
  });

  it("the game-over card tells a fallen camp from a fallen city", () => {
    const text = (local: number, taker: 'city' | 'camp') => {
      const s = new Session(battleSetup());
      const b = s.world.battle!;
      captureCity(s.world, getBuilding(s.world, taker === 'city' ? b.city : b.camp)!, taker === 'city' ? b.attacker : b.defender);
      s.step();
      return renderToStaticMarkup(createElement(GameOver, { v: hudVictory(s.world, local), onRestart: () => {} })).replaceAll('&#x27;', "'");
    };
    expect(text(0, 'city')).toContain('You took Ostrava.');
    expect(text(1, 'city')).toContain('Ostrava has fallen.');
    expect(text(1, 'camp')).toContain("You took the enemy's camp.");
    expect(text(0, 'camp')).toContain('Your camp has fallen.');
  });

  it('devBattle builds a playable battle setup', () => {
    const attack = devBattle(3, false);
    const defend = devBattle(3, true);
    expect(attack.battle?.attacker).toBe(0);
    expect(defend.battle?.attacker).toBe(1);
    for (const setup of [attack, defend]) {
      const w = createWorld(setup);
      expect([...w.entities.values()].filter((e) => e.type === 'building' && e.kind === 'city')).toHaveLength(2);
    }
  });
});

describe('touch buttons', () => {
  const none = () => {};
  it('the Library and the menu are always within a finger\'s reach', () => {
    const html = renderToStaticMarkup(
      createElement(TouchBar, { busy: false, onClear: none, onHome: none, onIdle: none, onLibrary: none, onMenu: none, researchReady: false }),
    );
    expect(html).toContain('aria-label="Open the Library: research and the next age"');
    expect(html).toContain('>Library<');
    expect(html).toContain('aria-label="Pause, save or load"');
    expect(html).toContain('>Menu<');
    expect(html).not.toContain('touch-btn ready');
  });

  it('with the Library open, the buttons step aside from it', () => {
    expect(renderToStaticMarkup(createElement(TouchBar, { busy: false, aside: true, onClear: none, onHome: none, onIdle: none }))).toContain('class="touch-bar aside"');
    expect(renderToStaticMarkup(createElement(TouchBar, { busy: false, onClear: none, onHome: none, onIdle: none }))).toContain('class="touch-bar"');
  });

  it('the Library button lights up when research is ready', () => {
    const html = renderToStaticMarkup(
      createElement(TouchBar, { busy: false, onClear: none, onHome: none, onIdle: none, onLibrary: none, onMenu: none, researchReady: true }),
    );
    expect(html).toContain('touch-btn ready');
  });

  it('a touch player gets buttons for the keyboard-only actions', () => {
    const html = renderToStaticMarkup(createElement(TouchBar, { busy: false, onClear: none, onHome: none, onIdle: none }));
    expect(html).toContain('aria-label="Clear the selection"');
    expect(html).toContain('>Clear<');
    expect(html).toContain('aria-label="Look at your city"');
    expect(html).toContain('>Home<');
    expect(html).toContain('aria-label="Select the next idle citizen"');
    expect(html).toContain('>Idle citizen<');
  });

  it('while placing or with an order armed, the first button cancels', () => {
    const html = renderToStaticMarkup(createElement(TouchBar, { busy: true, onClear: none, onHome: none, onIdle: none }));
    expect(html).toContain('>Cancel<');
    expect(html).toContain('aria-label="Cancel placing or the armed order"');
    expect(html).not.toContain('>Clear<');
  });
});
