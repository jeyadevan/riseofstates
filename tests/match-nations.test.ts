/** One-off matches offer every nation, and the rivals play nations other than yours. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { NationKind } from '../src/sim/types';
import { matchSetup, StartScreen } from '../src/ui/StartScreen';

const ALL: NationKind[] = ['traders', 'builders', 'legion', 'sages', 'riders', 'wardens'];
const none = () => {};

describe('nations in a one-off match', () => {
  it('the start screen offers all six, each with its power', () => {
    const out = renderToStaticMarkup(createElement(StartScreen, { onStart: none, onContinue: none, onCampaign: none, tab: 'match' }));
    for (const k of ALL) expect(out).toMatch(new RegExp(`name="nation"[^>]*value="${k}"`));
    for (const t of ['Sages', 'Riders', 'Wardens', 'Library research costs a tenth less.', 'Cavalry trains a fifth faster.', 'Cities and forts have 15% more health.']) expect(out).toContain(t);
  });

  it('you play the nation you chose; up to three rivals play three different others', () => {
    for (const nation of ALL)
      for (let seed = 0; seed < 12; seed++) {
        const s = matchSetup(nation, 'normal', seed, 'continent', 3);
        expect(s.players[0]!.nation).toBe(nation);
        const rivals = s.players.slice(1).map((p) => p.nation);
        expect(rivals).toHaveLength(3);
        expect(new Set(rivals).size).toBe(3);
        expect(rivals).not.toContain(nation);
      }
  });

  it('with one or two rivals, a match for the first three nations is the same as before', () => {
    expect(matchSetup('traders', 'normal', 42).players.map((p) => p.nation)).toEqual(['traders', 'builders']);
    expect(matchSetup('builders', 'hard', 7, 'islands', 2).players.map((p) => p.nation)).toEqual(['builders', 'legion', 'traders']);
  });
});
