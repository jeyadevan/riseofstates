import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GameController } from '../game/controller';
import type { Session } from '../sim/session';
import type { WorldSetup } from '../sim/world';
import { GameMenu } from './GameMenu';
import { Minimap } from './Minimap';
import { ResearchPanel } from './ResearchPanel';
import { ResourceBar } from './ResourceBar';
import { SelectionPanel } from './SelectionPanel';
import { matchSetup, StartScreen } from './StartScreen';
import { GameOver, TerritoryCountdown } from './VictoryUi';

type Screen = { kind: 'start' } | { kind: 'game'; start: WorldSetup | Session; demo: string | null; id: number };

export function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    // Dev scenarios (?demo=…) skip the start screen; they script the rival, so it has no AI.
    const demo = new URLSearchParams(window.location.search).get('demo');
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = new GameController(canvas, start, demo);
    g.start();
    setGame(g);
    return () => g.dispose();
  }, [start, demo]);

  return (
    <div className="game-root">
      <canvas ref={canvasRef} className="game-canvas" />
      {game && <Hud game={game} onLoad={onLoad} onQuit={onQuit} />}
    </div>
  );
}

function Hud({ game, onLoad, onQuit }: { game: GameController; onLoad: (s: Session) => void; onQuit: () => void }) {
  const snap = useSyncExternalStore(game.subscribe, game.getSnapshot);
  return (
    <>
      <ResourceBar
        player={snap.player}
        onLibrary={() => game.toggleResearch()}
        researchReady={snap.research.advanceOk}
        onMenu={() => game.setMenuOpen(true)}
      />
      {snap.researchOpen && <ResearchPanel r={snap.research} game={game} />}
      <TerritoryCountdown v={snap.victory} />
      <div className="bottom-left">
        <SelectionPanel sel={snap.selection} game={game} />
      </div>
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
      {snap.placing && (
        <div className="placing-hint">
          Placing {snap.placing}. Click to place, Shift-click to place several, right-click or Esc to cancel.
        </div>
      )}
      <Minimap game={game} clock={snap.clock} fps={snap.fps} />
      <GameOver v={snap.victory} onRestart={onQuit} />
      {snap.menuOpen && <GameMenu game={game} snap={snap} onLoad={onLoad} onQuit={onQuit} />}
    </>
  );
}
