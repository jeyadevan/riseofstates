import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GameController } from '../game/controller';
import { studioReady } from '../render/studio';
import type { Session } from '../sim/session';
import type { World, WorldSetup } from '../sim/world';
import { GameMenu } from './GameMenu';
import { loadHudLayout, saveHudLayout, type HudLayout } from './HudTab';
import { Console } from './Console';
import { EconomyPanel } from './EconomyPanel';
import { ResearchPanel } from './ResearchPanel';
import { placingHint } from './placingHint';
import { ResourceBar } from './ResourceBar';
import { Scoreboard } from './Scoreboard';
import { clearResume, devLink, resumeStep, writeResume } from './resume';
import { BattleClock, GameOver, TerritoryCountdown } from './VictoryUi';
import { TouchBar } from './TouchBar';

/** A fought campaign battle: its end goes back to the campaign, and its saves store the campaign with it. */
export interface CampaignBattleHooks {
  onDone: (world: World) => void;
  save: (battle: string) => void;
  /** The tab's resume record, with this battle in it. */
  resume: (battle: string) => void;
  download: (battle: string) => void;
}

/** How often a game in play is kept for the tab, against a refresh (ms). */
const RESUME_EVERY_MS = 30_000;

export function GameView({
  start,
  demo,
  onLoad,
  onQuit,
  campaign,
}: {
  start: WorldSetup | Session;
  demo: string | null;
  onLoad: (s: Session) => void;
  onQuit: () => void;
  campaign?: CampaignBattleHooks;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<GameController | null>(null);
  const [hud, setHud] = useState<HudLayout>(loadHudLayout);
  useEffect(() => saveHudLayout(hud), [hud]);
  useEffect(() => {
    // F9: both bars away for the widest view of the map, or both back
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F9' || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      setHud((h) => (h.top || h.bottom ? { top: false, bottom: false } : { top: true, bottom: true }));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // the 3D studio loads in the background; draw nothing until it is here
    let g: GameController | null = null;
    let gone = false;
    void studioReady.then(() => {
      if (gone) return;
      g = new GameController(canvas, start, demo);
      g.start();
      setGame(g);
    });
    return () => {
      gone = true;
      g?.dispose();
    };
  }, [start, demo]);

  // resume on refresh: the game is kept for the tab every half minute and as the page goes away (not dev scenarios)
  const hooks = useRef(campaign);
  hooks.current = campaign;
  useEffect(() => {
    if (!game || demo || devLink(window.location.search)) return;
    const keep = () => {
      const campaign = hooks.current;
      if (resumeStep(game.world.victory.winner, !!campaign) === 'clear') {
        clearResume();
        return;
      }
      const text = game.saveText();
      if (campaign) campaign.resume(text);
      else writeResume({ kind: 'match', save: text });
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') keep();
    };
    const timer = window.setInterval(keep, RESUME_EVERY_MS);
    window.addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', keep);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [game, demo]);

  return (
    <div className={`game-root${hud.top ? '' : ' top-slim'}${hud.bottom ? '' : ' console-hidden'}`}>
      <canvas ref={canvasRef} className="game-canvas" />
      {game && <Hud game={game} hud={hud} setHud={setHud} onLoad={onLoad} onQuit={onQuit} campaign={campaign} />}
    </div>
  );
}

function Hud({
  game,
  hud,
  setHud,
  onLoad,
  onQuit,
  campaign,
}: {
  game: GameController;
  hud: HudLayout;
  setHud: (f: (h: HudLayout) => HudLayout) => void;
  onLoad: (s: Session) => void;
  onQuit: () => void;
  campaign?: CampaignBattleHooks;
}) {
  const snap = useSyncExternalStore(game.subscribe, game.getSnapshot);
  return (
    <>
      <ResourceBar
        player={snap.player}
        onLibrary={() => game.toggleResearch()}
        researchReady={snap.research.advanceOk}
        onMenu={() => game.setMenuOpen(true)}
        onEconomy={() => game.toggleEconomy()}
        economyOpen={snap.economy !== null}
        open={hud.top}
        onToggle={() => setHud((h) => ({ ...h, top: !h.top }))}
      />
      {snap.economy && <EconomyPanel e={snap.economy} age={snap.player.age} onClose={() => game.toggleEconomy()} />}
      {snap.researchOpen && <ResearchPanel r={snap.research} game={game} />}
      <TerritoryCountdown v={snap.victory} />
      <BattleClock b={snap.battle} />
      <div className="messages" aria-live="polite">
        {snap.messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.tone}`}>
            {m.text}
          </div>
        ))}
      </div>
      {snap.attackMoveArmed && (
        <div className="placing-hint">Attack-move: click a destination. Units fight anything they meet on the way.</div>
      )}
      {snap.spyArmed && (
        <div className="placing-hint">
          {snap.spyArmed === 'sabotage' ? 'Sabotage: click an enemy building.' : 'Bribe: click an enemy soldier.'} Right-click or Esc to cancel.
        </div>
      )}
      {snap.placing && (
        <div className="placing-hint">{placingHint(snap.placing)}</div>
      )}
      {/* steps aside, left of the Library, while it is open */}
      <Scoreboard scores={snap.scores} aside={snap.researchOpen} />
      <TouchBar
        busy={snap.placing !== null || snap.attackMoveArmed || snap.spyArmed !== null}
        shown={snap.touch}
        aside={snap.researchOpen}
        onClear={() => game.clearOrCancel()}
        onHome={() => game.focusHome()}
        onIdle={() => game.selectIdleCitizen()}
        onLibrary={() => game.toggleResearch()}
        onMenu={() => game.setMenuOpen(true)}
        researchReady={snap.research.advanceOk}
      />
      <Console snap={snap} game={game} open={hud.bottom} onToggle={() => setHud((h) => ({ ...h, bottom: !h.bottom }))} />
      {campaign ? (
        <GameOver v={snap.victory} onRestart={() => campaign.onDone(game.world)} label="Back to the campaign" />
      ) : (
        <GameOver v={snap.victory} onRestart={onQuit} />
      )}
      {snap.menuOpen && <GameMenu game={game} snap={snap} onLoad={onLoad} onQuit={onQuit} campaign={campaign} />}
    </>
  );
}
