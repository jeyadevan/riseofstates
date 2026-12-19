import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CampaignStart, campaignSetupFrom } from '../src/ui/CampaignStart';
import { GameOver } from '../src/ui/VictoryUi';
import type { HudVictory } from '../src/game/snapshot';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replaceAll('&#x27;', "'");
const none = () => {};
const props = { onStart: none, onContinue: none, onOpen: none };

describe('starting a World Campaign', () => {
  it("the campaign form offers the spec's choices and defaults", () => {
    const out = html(createElement(CampaignStart, { ...props, meta: null }));
    for (const t of ['Traders', 'Builders', 'Legion', '+15% Treasury income.', 'Forts and province levels cost a third less.', '+10% strength in auto-resolve, and units cost a tenth less.'])
      expect(out).toContain(t);
    for (const n of [4, 5, 6]) expect(out).toMatch(new RegExp(`value="${n}"`));
    expect(out).toMatch(/name="rivals" checked="" value="5"/);
    for (const t of ['Easy', 'Normal', 'Hard', 'Ancient', 'Medieval', 'Industrial']) expect(out).toContain(t);
    expect(out).toMatch(/name="startAge" checked="" value="0"/);
    expect(out).toContain('id="campaign-seed"');
    expect(out).toContain('Start the campaign');
    expect(out).not.toContain('Continue the campaign');
  });

  it('a saved campaign can be continued, with its line', () => {
    const out = html(createElement(CampaignStart, { ...props, meta: { line: 'Turn 12, Medieval Age, 8 provinces', savedAt: '2026-12-08T10:00:00Z' } }));
    expect(out).toContain('Continue the campaign');
    expect(out).toContain('Turn 12, Medieval Age, 8 provinces');
  });

  it('the campaign setup comes from the form', () => {
    expect(campaignSetupFrom('legion', 6, 'hard', 2, 77)).toEqual({ seed: 77, nation: 'legion', rivals: 6, difficulty: 'hard', startAge: 2 });
    expect(campaignSetupFrom('legion', 6, 'easy', 2, 77)).toEqual({ seed: 77, nation: 'legion', rivals: 6, difficulty: 'easy', startAge: 2, realm: 3, growth: true, regions: true, wonders: true, cards: true, trade: true, pacts: true, nations: true, warnings: true, deals: true, turns: 40 });
    expect(campaignSetupFrom('legion', 6, 'normal', 2, 77, false)).toEqual({ seed: 77, nation: 'legion', rivals: 6, difficulty: 'normal', startAge: 2, realm: 3, growth: true, regions: true, wonders: true, cards: true, trade: true, pacts: true, nations: true, warnings: true, deals: true });
  });

  it('the length is chosen on the form, and free land explained', () => {
    const out = html(createElement(CampaignStart, { ...props, meta: null }));
    expect(out).toContain('40 turns');
    expect(out).toContain('No limit');
    expect(out).toContain('free land');
  });

  it("a campaign battle's end card returns to the campaign", () => {
    const v: HudVictory = {
      winner: 1, winnerName: 'Them', youWon: false, youOut: false, reason: 'retreat', holder: -1, holderName: '', holderIsYou: false, holderPct: 0, timeLeft: 0, place: 'Ostrava', youAttack: true,
    } as HudVictory;
    const out = html(createElement(GameOver, { v, onRestart: none, label: 'Back to the campaign' }));
    expect(out).toContain('>Back to the campaign<');
  });
});
