import { useEffect, useRef } from 'react';
import type { GameController } from '../game/controller';
import { matchClock } from './storage';

const W = 262;
const H = 138;

/** Bottom-right overview. Click or drag to look; right-click to send the selected units (Shift: attack-move). */
export function Minimap({ game, clock, fps }: { game: GameController; clock: number; fps: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    return c ? game.attachMinimap(c, W, H) : undefined;
  }, [game]);
  return (
    <figure className="minimap" aria-label="Minimap">
      <canvas
        ref={ref}
        style={{ width: W, height: H }}
        title="Click or drag to look. Right-click to send selected units there; Shift-right-click to attack-move."
      />
      <figcaption>
        <span className="minimap-clock" title="Match time">
          {matchClock(clock)}
        </span>
        <span className="minimap-fps">{fps} fps</span>
      </figcaption>
    </figure>
  );
}
