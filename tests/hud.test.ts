import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { hudEconomy, hudPlayer, hudResearch } from '../src/game/snapshot';
import { Session } from '../src/sim/session';
import { placeBuilding, spawnUnit } from '../src/sim/world';
import { EconomyPanel } from '../src/ui/EconomyPanel';
import { ResearchPanel } from '../src/ui/ResearchPanel';
import { ResourceBar } from '../src/ui/ResourceBar';
import { emptyWorld, flatMap } from './helpers';

describe('resource bar', () => {
  it('shows both the rate and the cap for every resource, and flags waste over the cap', () => {
    const world = emptyWorld(flatMap(), ['builders', 'legion']);
    placeBuilding(world, 0, 'city', 20, 20, true);
    const s = new Session({ seed: 1, players: [] }, world);
    for (let f = 0; f < 2; f++) {
      const farm = placeBuilding(world, 0, 'farm', 26 + f * 3, 22, true);
      for (let k = 0; k < 3; k++) spawnUnit(world, 0, 'citizen', farm.tx + 2.6, farm.ty + 0.4 + k * 0.5).order = { type: 'gather', site: farm.id };
    }
    s.run(80);
    const hud = hudPlayer(world, 0);
    const food = hud.resources.find((r) => r.key === 'food');
    expect(food?.raw).toBe(150);
    expect(food?.effective).toBe(100);
    expect(food?.cap).toBe(100);
    const html = renderToStaticMarkup(createElement(ResourceBar, { player: hud }));
    // rate / cap pair rendered for food: 100 banked of a 100 limit, 50 wasted
    expect(html).toMatch(/<span class="rate-now">100<\/span><span class="rate-sep">\/<\/span><span class="rate-cap">100<\/span>/);
    expect(html).toContain('−50 lost');
    // and a 0 / 100 pair for an ungathered resource
    expect(html).toMatch(/<span class="rate-now">0<\/span><span class="rate-sep">\/<\/span><span class="rate-cap">100<\/span>/);
    expect((html.match(/class="rate-cap"/g) ?? []).length).toBe(4);
  });
});

describe('territorial countdown', () => {
  it('is shown to every player while someone holds 70%, and the game-over screen names the result', async () => {
    const { hudVictory } = await import('../src/game/snapshot');
    const { GameOver, TerritoryCountdown } = await import('../src/ui/VictoryUi');
    const world = emptyWorld(flatMap(24, 24), undefined, false);
    placeBuilding(world, 0, 'city', 10, 10, true);
    spawnUnit(world, 1, 'citizen', 1.5, 22.5);
    const s = new Session({ seed: 1, players: [] }, world);
    s.run(20 * 30);
    const mine = renderToStaticMarkup(createElement(TerritoryCountdown, { v: hudVictory(world, 0) }));
    const theirs = renderToStaticMarkup(createElement(TerritoryCountdown, { v: hudVictory(world, 1) }));
    expect(mine).toContain('2:30');
    expect(mine).toContain('You hold');
    expect(theirs).toContain('2:30');
    expect(theirs).toContain('P0 holds');
    s.run(20 * 151);
    const over = renderToStaticMarkup(createElement(GameOver, { v: hudVictory(world, 1), onRestart: () => {} }));
    expect(over).toContain('Defeat');
    expect(over).toContain('seventy percent');
  });
});

describe('economy ledger and library', () => {
  it('counts who works where, of how many places, and who stands idle', () => {
    const world = emptyWorld(flatMap(), ['builders', 'legion']);
    placeBuilding(world, 0, 'city', 20, 20, true);
    const s = new Session({ seed: 1, players: [] }, world);
    const farm = placeBuilding(world, 0, 'farm', 26, 22, true);
    for (let k = 0; k < 3; k++) spawnUnit(world, 0, 'citizen', farm.tx + 2.6, farm.ty + 0.4 + k * 0.5).order = { type: 'gather', site: farm.id };
    placeBuilding(world, 0, 'farm', 30, 22, true);
    spawnUnit(world, 0, 'citizen', 24.5, 28.5);
    s.run(80);
    const e = hudEconomy(world, 0);
    const food = e.rows.find((r) => r.key === 'food');
    expect(food?.sources[0]).toMatchObject({ name: 'Farms', sites: 2, working: 3, slots: 8 });
    expect(food?.sources[1]).toMatchObject({ name: 'Fishing boats', sites: 0 });
    expect(e.citizens).toBe(4);
    expect(e.idle).toBe(1);
    const html = renderToStaticMarkup(createElement(EconomyPanel, { e, age: 0, onClose: () => {} }));
    expect(html).toContain('Farms');
    expect(html).toContain('1 of 4 citizens idle');
  });

  it('lays research out as eight ages for each track, with the next level of each to click', () => {
    const world = emptyWorld(flatMap(), ['builders', 'legion']);
    const p = world.players[0]!;
    p.age = 3;
    p.research = { military: 2, commerce: 4, civics: 0, science: 1 };
    const r = hudResearch(world, 0);
    const html = renderToStaticMarkup(createElement(ResearchPanel, { r, game: {} as never }));
    expect(html.match(/tech-cell done/g)).toHaveLength(7);
    // the next level of every track not yet at the age's limit (commerce is)
    expect(html.match(/tech-cell next/g)).toHaveLength(3);
    // ages beyond the fourth stay shut
    expect(html.match(/tech-cell locked/g)).toHaveLength(16);
    expect(html).toContain('VIII');
  });
});
