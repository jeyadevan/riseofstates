import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GameController } from '../game/controller';
import { spawnUnit } from '../sim/world';

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<GameController | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = new GameController(canvas, {
      seed: 42,
      players: [
        { name: 'You', nation: 'traders' },
        { name: 'Rival', nation: 'legion' },
      ],
    });
    // Phase 2 sandbox: a test army to drive around.
    const s = g.session.world.starts[0];
    if (s) for (let i = 0; i < 60; i++) spawnUnit(g.session.world, 0, i % 3 === 0 ? 'heavy' : 'light', s.tx + 4 + (i % 10), s.ty + 6 + Math.floor(i / 10));
    g.start();
    setGame(g);
    return () => g.dispose();
  }, []);

  return (
    <div className="game-root">
      <canvas ref={canvasRef} className="game-canvas" />
      {game && <Perf game={game} />}
    </div>
  );
}

function Perf({ game }: { game: GameController }) {
  const snap = useSyncExternalStore(game.subscribe, game.getSnapshot);
  return (
    <div className="perf">
      {snap.fps} FPS · {snap.tps} TPS · {snap.selection.length} selected
    </div>
  );
}
