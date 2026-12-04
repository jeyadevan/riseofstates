import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GameController } from '../game/controller';
import { ResearchPanel } from './ResearchPanel';
import { ResourceBar } from './ResourceBar';
import { SelectionPanel } from './SelectionPanel';
import { GameOver, TerritoryCountdown } from './VictoryUi';

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<GameController | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const demo = new URLSearchParams(window.location.search).get('demo');
    const g = new GameController(canvas, {
      seed: 42,
      players: [
        { name: 'You', nation: 'traders' },
        // Dev scenarios script the rival's units, so the AI sits those out.
        { name: 'Rival', nation: 'legion', ai: demo ? null : 'normal' },
      ],
    }, demo);
    g.start();
    setGame(g);
    return () => g.dispose();
  }, []);

  return (
    <div className="game-root">
      <canvas ref={canvasRef} className="game-canvas" />
      {game && <Hud game={game} />}
    </div>
  );
}

function Hud({ game }: { game: GameController }) {
  const snap = useSyncExternalStore(game.subscribe, game.getSnapshot);
  return (
    <>
      <ResourceBar player={snap.player} onLibrary={() => game.toggleResearch()} researchReady={snap.research.advanceOk} />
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
      <GameOver v={snap.victory} onRestart={() => window.location.reload()} />
      <div className="perf">
        {snap.fps} fps, {snap.tps} tps
      </div>
    </>
  );
}
