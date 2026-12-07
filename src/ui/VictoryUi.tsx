import { useState } from 'react';
import type { HudVictory } from '../game/snapshot';

function clock(seconds: number): string {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Public territorial countdown, shown to every player while someone holds 70%. */
export function TerritoryCountdown({ v }: { v: HudVictory }) {
  if (v.holder < 0 || v.winner >= 0) return null;
  return (
    <div className={`countdown${v.holderIsYou ? ' ours' : ' theirs'}`} role="status">
      <span className="countdown-clock">{clock(v.timeLeft)}</span>
      <span className="countdown-text">
        {v.holderIsYou
          ? `You hold ${v.holderPct.toFixed(0)}% of the land. Keep it above 70% to win.`
          : `${v.holderName} holds ${v.holderPct.toFixed(0)}% of the land. Take territory back before the clock runs out.`}
      </span>
    </div>
  );
}

export function GameOver({ v, onRestart }: { v: HudVictory; onRestart: () => void }) {
  const [watching, setWatching] = useState(false);
  if (v.winner < 0 && (!v.youOut || watching)) return null;
  const how = v.youOut
    ? 'You have no cities and no citizens left. Your rivals fight on without you.'
    : v.reason === 'territorial'
      ? v.youWon
        ? 'You held seventy percent of the land for three minutes.'
        : `${v.winnerName} held seventy percent of the land for three minutes.`
      : v.youWon
        ? 'Every rival has lost their last city and citizen.'
        : 'You have no cities and no citizens left.';
  return (
    <div className="gameover" role="dialog" aria-modal="true" aria-labelledby="gameover-title">
      <div className="gameover-card">
        <h1 id="gameover-title">{v.youWon ? 'Victory' : 'Defeat'}</h1>
        <p>{how}</p>
        <button className="primary" onClick={onRestart} autoFocus>
          New game
        </button>
        {v.youOut && (
          <button className="cmd" onClick={() => setWatching(true)}>
            Watch the rest
          </button>
        )}
      </div>
    </div>
  );
}
