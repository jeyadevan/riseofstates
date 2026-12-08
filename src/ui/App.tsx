import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GameController } from '../game/controller';
import { studioReady } from '../render/studio';
import type { Session } from '../sim/session';
import type { WorldSetup } from '../sim/world';
import { GameMenu } from './GameMenu';
import { loadHudLayout, saveHudLayout, type HudLayout } from './HudTab';
import { Console } from './Console';
import { EconomyPanel } from './EconomyPanel';
import { ResearchPanel } from './ResearchPanel';
import { ResourceBar } from './ResourceBar';
import { Scoreboard } from './Scoreboard';
import { matchSetup, StartScreen } from './StartScreen';
import { BattleClock, GameOver, TerritoryCountdown } from './VictoryUi';
import { devBattle } from '../game/scenarios';

type Screen = { kind: 'start' } | { kind: 'game'; start: WorldSetup | Session; demo: string | null; id: number };

export function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    // Dev scenarios (?demo=…) skip the start screen; they script the rival, so it has no AI.
    const params = new URLSearchParams(window.location.search);
    // ?battle=<seed> (and &defend): a campaign battle, to play one before the campaign screens exist
    const battle = params.get('battle');
    if (battle !== null) return { kind: 'game', start: devBattle(Number(battle) || 1, params.has('defend')), demo: null, id: 0 };
    const demo = params.get('demo');
    if (!demo) return { kind: 'start' };
    const setup = matchSetup('traders', 'normal', 42);
    const rival = setup.players[1];
    if (rival) rival.ai = null;
    return { kind: 'game', start: setup, demo, id: 0 };
  });
  const play = (start: WorldSetup | Session) => setScreen((s) => ({ kind: 'game', start, demo: null, id: (s.kind === 'game' ? s.id : 0) + 1 }));

  if (screen.kind === 'start') return <StartScreen onStart={play} onContinue={play} />;
  return <GameView key={screen.id} start={screen.start} demo={screen.demo} onLoad={play} onQuit={() => setScreen({ kind: 'start' })} />;
}

function GameView({
  start,
  demo,
  onLoad,
  onQuit,
}: {
  start: WorldSetup | Session;
  demo: string | null;
  onLoad: (s: Session) => void;
  onQuit: () => void;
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

  return (
    <div className={`game-root${hud.top ? '' : ' top-slim'}${hud.bottom ? '' : ' console-hidden'}`}>
      <canvas ref={canvasRef} className="game-canvas" />
      {game && <Hud game={game} hud={hud} setHud={setHud} onLoad={onLoad} onQuit={onQuit} />}
    </div>
  );
}

function Hud({
  game,
  hud,
  setHud,
  onLoad,
  onQuit,
}: {
  game: GameController;
  hud: HudLayout;
  setHud: (f: (h: HudLayout) => HudLayout) => void;
  onLoad: (s: Session) => void;
  onQuit: () => void;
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
        <div className="placing-hint">
          Placing {snap.placing}. Click to place, Shift-click to place several, right-click or Esc to cancel.
        </div>
      )}
      {/* steps aside, left of the Library, while it is open */}
      <Scoreboard scores={snap.scores} aside={snap.researchOpen} />
      <Console snap={snap} game={game} open={hud.bottom} onToggle={() => setHud((h) => ({ ...h, bottom: !h.bottom }))} />
      <GameOver v={snap.victory} onRestart={onQuit} />
      {snap.menuOpen && <GameMenu game={game} snap={snap} onLoad={onLoad} onQuit={onQuit} />}
    </>
  );
}
