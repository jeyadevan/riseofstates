import { useState } from 'react';
import { newCampaign } from '../campaign/generate';
import type { Stage } from '../campaign/flow';
import type { Campaign } from '../campaign/types';
import { devBattle } from '../game/scenarios';
import type { Session } from '../sim/session';
import type { WorldSetup } from '../sim/world';
import { beginCampaign } from './campaignSession';
import { CampaignScreen } from './CampaignScreen';
import { campaignSetupFrom } from './CampaignStart';
import { GameView } from './GameView';
import { clearResume, resumeOpening } from './resume';
import { matchSetup, StartScreen, type StartTab } from './StartScreen';

type Screen =
  | { kind: 'start'; tab: StartTab }
  | { kind: 'game'; start: WorldSetup | Session; demo: string | null; id: number }
  | { kind: 'campaign'; c: Campaign; battle: Session | null; stage: Stage; warning: string | null; id: number };

export function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    // Dev scenarios (?demo=…) skip the start screen; they script the rival, so it has no AI.
    const params = new URLSearchParams(window.location.search);
    // a refresh: the game this tab was in
    const resumed = resumeOpening(window.location.search);
    if (resumed?.kind === 'match') return { kind: 'game', start: resumed.session, demo: null, id: 0 };
    if (resumed?.kind === 'campaign') return { kind: 'campaign', c: resumed.c, battle: resumed.battle, ...beginCampaign(resumed.c, resumed.battle !== null), id: 0 };
    // ?battle=<seed> (and &defend, or &rescue / &rescue=troops, or &spy): a campaign battle on its own
    const battle = params.get('battle');
    if (battle !== null) return { kind: 'game', start: devBattle(Number(battle) || 1, params.has('defend'), params.get('rescue') === 'troops' ? 'troops' : params.has('rescue') ? 'supplies' : undefined, params.has('spy')), demo: null, id: 0 };
    // ?campaign=<seed>: a new World Campaign at once
    const campaign = params.get('campaign');
    if (campaign !== null) {
      const c = newCampaign(campaignSetupFrom('traders', 5, 'normal', 0, Number(campaign) || 1));
      return { kind: 'campaign', c, battle: null, ...beginCampaign(c, false), id: 0 };
    }
    const demo = params.get('demo');
    if (!demo) return { kind: 'start', tab: 'match' };
    const setup = matchSetup('traders', 'normal', 42);
    const rival = setup.players[1];
    if (rival) rival.ai = null;
    return { kind: 'game', start: setup, demo, id: 0 };
  });
  const next = (s: Screen) => ('id' in s ? s.id : 0) + 1;
  const play = (start: WorldSetup | Session) => setScreen((s) => ({ kind: 'game', start, demo: null, id: next(s) }));
  // every campaign opens here, from a click: where the player can act, and saved there
  const campaign = (c: Campaign, battle: Session | null) => {
    const opened = beginCampaign(c, battle !== null);
    setScreen((s) => ({ kind: 'campaign', c, battle, ...opened, id: next(s) }));
  };

  // back to the start screen on purpose: a refresh opens it too
  const quit = (tab: StartTab) => {
    clearResume();
    setScreen({ kind: 'start', tab });
  };

  if (screen.kind === 'start') return <StartScreen tab={screen.tab} onStart={play} onContinue={play} onCampaign={campaign} />;
  if (screen.kind === 'campaign')
    return (
      <CampaignScreen
        key={screen.id}
        start={screen.c}
        battle={screen.battle}
        opening={screen.stage}
        warning={screen.warning}
        onQuit={() => quit('campaign')}
        onNew={() => quit('campaign')}
      />
    );
  return <GameView key={screen.id} start={screen.start} demo={screen.demo} onLoad={play} onQuit={() => quit('match')} />;
}
