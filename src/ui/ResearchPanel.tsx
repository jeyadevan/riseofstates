import { useState } from 'react';
import type { GameController } from '../game/controller';
import type { HudResearch, HudTrack } from '../game/snapshot';
import { AGE_NAMES } from '../sim/config';
import type { TrackKind } from '../sim/types';
import { CostLine } from './Console';

const NUMERAL = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

/** A small mark for each track, drawn in its colour. */
function TrackGlyph({ track }: { track: TrackKind }) {
  const common = { width: 18, height: 18, viewBox: '0 0 18 18', 'aria-hidden': true, className: 'track-glyph' } as const;
  switch (track) {
    case 'military':
      // crossed blades
      return (
        <svg {...common}>
          <path d="M3 3l9 9M15 3l-9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M10.5 13.5l3 3M7.5 13.5l-3 3" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'commerce':
      // a balance
      return (
        <svg {...common}>
          <path d="M9 2.5v13M4 15.5h10M3 5.5h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M3 5.5L1.2 10h3.6zM15 5.5L13.2 10h3.6z" fill="currentColor" />
        </svg>
      );
    case 'civics':
      // a portico
      return (
        <svg {...common}>
          <path d="M9 1.8L16.5 6H1.5z" fill="currentColor" />
          <path d="M3.5 7.5v6.5M7 7.5v6.5M11 7.5v6.5M14.5 7.5v6.5" stroke="currentColor" strokeWidth="1.6" />
          <path d="M1.5 15.8h15" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'science':
      // a flask
      return (
        <svg {...common}>
          <path d="M6.5 2h5M7.5 2v5L2.8 14.6c-.5.9.1 1.9 1.1 1.9h10.2c1 0 1.6-1 1.1-1.9L10.5 7V2" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
          <path d="M4.6 12h8.8l1.6 2.7c.2.4-.1.8-.5.8H3.5c-.4 0-.7-.4-.5-.8z" fill="currentColor" />
        </svg>
      );
  }
}

type CellState = 'done' | 'next' | 'open' | 'locked';

function cellState(t: HudTrack, level: number): CellState {
  if (level <= t.level) return 'done';
  if (level === t.level + 1 && level <= t.maxForAge) return 'next';
  if (level <= t.maxForAge) return 'open';
  return 'locked';
}

/**
 * The Library as one ledger: a row for each track, a column for each age.
 * Each track gains one level per age; the next level of each is the cell to
 * click. Hover a row to see what it does and what its next level costs.
 */
export function ResearchPanel({ r, game }: { r: HudResearch; game: GameController }) {
  const firstReady = r.tracks.find((t) => t.ok) ?? r.tracks.find((t) => t.level < 8) ?? r.tracks[0];
  const [focus, setFocus] = useState<TrackKind | null>(null);
  const shown = r.tracks.find((t) => t.key === focus) ?? firstReady;

  return (
    <aside className="research" aria-label="Library">
      <div className="research-head">
        <h2>Library</h2>
        <button className="link" onClick={() => game.toggleResearch()}>
          Close <kbd>Tab</kbd>
        </button>
      </div>

      <table className="tech-grid">
        <thead>
          <tr>
            <th scope="col" className="tech-corner">
              <span className="visually-hidden">Track</span>
            </th>
            {NUMERAL.map((n, i) => (
              <th key={n} scope="col" className={`tech-age${i === r.age ? ' now' : ''}${i > r.age ? ' later' : ''}`} title={`${AGE_NAMES[i]} Age`}>
                {n}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r.tracks.map((t) => (
            <tr key={t.key} className={`tech-row track-${t.key}${shown?.key === t.key ? ' shown' : ''}`} onMouseEnter={() => setFocus(t.key)}>
              <th scope="row" className="tech-name">
                <TrackGlyph track={t.key} />
                {t.name}
              </th>
              {NUMERAL.map((n, i) => {
                const level = i + 1;
                const state = cellState(t, level);
                if (state !== 'next')
                  return (
                    <td key={n} className={`tech-cell ${state}`} title={`${t.name} ${level}: ${state === 'done' ? 'researched' : state === 'locked' ? `opens in the ${AGE_NAMES[i]} Age` : `after level ${level - 1}`}`}>
                      <span className="visually-hidden">{state === 'done' ? 'researched' : 'not yet'}</span>
                    </td>
                  );
                return (
                  <td key={n} className={`tech-cell next${t.ok ? ' ready' : ''}`}>
                    <button
                      className="tech-buy"
                      disabled={!t.ok}
                      onClick={() => game.research(t.key)}
                      onFocus={() => setFocus(t.key)}
                      title={t.ok ? `Research ${t.name} ${level}` : t.reason}
                      aria-label={`Research ${t.name} level ${level}${t.ok ? '' : `: ${t.reason}`}`}
                    >
                      +
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {shown && (
        <div className={`tech-detail track-${shown.key}`}>
          <div className="tech-detail-head">
            <span className="tech-detail-name">
              {shown.name} {shown.level}
              <span className="tech-detail-of"> of 8</span>
            </span>
            {shown.level < 8 && shown.cost && <CostLine cost={shown.cost} />}
          </div>
          <p className="tech-effect">Each level: {shown.effect}.</p>
          {shown.level < 8 ? (
            <button className="action research-btn" disabled={!shown.ok} onClick={() => game.research(shown.key)}>
              <span className="action-top">
                <span className="action-label">Research {shown.name} {shown.level + 1}</span>
              </span>
              {!shown.ok && <span className="action-reason">{shown.reason}</span>}
            </button>
          ) : (
            <p className="hint">Fully researched.</p>
          )}
        </div>
      )}

      {r.nextAge ? (
        <div className="advance">
          <div className="tech-detail-head">
            <h3>Advance to the {r.nextAge} Age</h3>
            {r.advanceCost && <CostLine cost={r.advanceCost} />}
          </div>
          <p className="advance-rule">
            Technologies {r.techs} of {r.techsNeeded}: every track at level {r.age} or more, two at {r.age + 1}.
          </p>
          {r.catchUp > 0 && (
            <p className="catchup">
              A rival is {r.catchUp === 2 ? 'two ages' : 'an age'} ahead: knowledge costs {r.catchUp === 2 ? '40' : '20'}% less,
              other resources {r.catchUp === 2 ? '20' : '10'}% less.
            </p>
          )}
          <button className="action advance-btn" disabled={!r.advanceOk} onClick={() => game.advanceAge()}>
            <span className="action-top">
              <span className="action-label">Advance age</span>
            </span>
            {!r.advanceOk && <span className="action-reason">{r.advanceReason}</span>}
          </button>
        </div>
      ) : (
        <p className="hint">You have reached the final age.</p>
      )}
    </aside>
  );
}
