import { useState } from 'react';
import type { HudBattle, HudVictory } from '../game/snapshot';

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

/** A campaign battle's clock and goal, while it lasts. */
export function BattleClock({ b }: { b: HudBattle | null }) {
  if (!b || b.over) return null;
  return (
    <div className={`countdown${b.youAttack ? ' theirs' : ' ours'}`} role="status">
      <span className="countdown-clock">{clock(b.timeLeft)}</span>
      <span className="countdown-text">
        {b.goal}
        {b.progress && <span className="countdown-progress">{b.progress}</span>}
      </span>
    </div>
  );
}

/** How a campaign battle ended, from the local player's side. */
function battleEnd(v: HudVictory): string {
  const p = v.place;
  // a spy mission: the spy side wins by taking the city; the defender, by catching the spies or holding out
  if (v.spy) {
    if (v.reason === 'taken') return v.youWon ? `You overthrew ${v.defenderName}'s rule in ${p}.` : `${p} was overthrown.`;
    if (v.reason === 'exposed') return v.youWon ? 'Every spy is caught.' : 'Every spy is lost.';
    if (v.reason === 'held') return v.youWon ? `${p} still stands. The spies ran out of time.` : `${p} still stands. Time ran out.`;
  }
  switch (v.reason) {
    // the attacker takes the city, or the defender takes the attacker's camp
    case 'taken':
      if (v.youWon) return v.youAttack ? `You took ${p}.` : "You took the enemy's camp.";
      return v.youAttack ? 'Your camp has fallen.' : `${p} has fallen.`;
    case 'held':
      return v.youWon ? `You held ${p} until the clock ran out.` : `Time ran out before ${p} fell.`;
    case 'routed':
      return v.youWon ? 'The attacking army is beaten.' : 'Your army is beaten.';
    case 'retreat':
      return v.youWon ? 'The enemy has retreated.' : 'You retreated. It counts as a loss.';
    // a rescue, read from the convoy's side
    case 'rescued':
      return v.rescue === 'relief' ? `The relief column reached ${p}.` : `The convoy reached ${p}.`;
    case 'ambushed':
      if (v.rescue === 'relief') return v.youWon ? 'The relief column is beaten.' : `Too few soldiers are left to reach ${p}.`;
      if (v.youWon) return 'The convoy is destroyed.';
      return v.rescue === 'troops' ? 'The general has fallen.' : `Too few wagons are left to reach ${p}.`;
    case 'late':
      if (v.rescue === 'relief') return v.youWon ? 'The relief column never arrived.' : `The relief column did not reach ${p} in time.`;
      return v.youWon ? 'The convoy never arrived.' : `The convoy did not reach ${p} in time.`;
    default:
      return '';
  }
}

/** The end of a match or battle. `label` names the way on (a campaign battle goes back to its campaign). */
export function GameOver({ v, onRestart, label }: { v: HudVictory; onRestart: () => void; label?: string }) {
  const [watching, setWatching] = useState(false);
  if (v.winner < 0 && (!v.youOut || watching)) return null;
  const battle = v.place !== '';
  const how = battle
    ? battleEnd(v)
    : v.youOut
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
          {label ?? (battle ? 'Back to the start' : 'New game')}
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
