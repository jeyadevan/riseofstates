import type { GameController } from '../game/controller';
import type { HudResearch } from '../game/snapshot';
import { CostLine } from './SelectionPanel';

function Pips({ level, maxForAge }: { level: number; maxForAge: number }) {
  return (
    <span className="pips" aria-label={`Level ${level} of 4`}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`pip${i <= level ? ' on' : ''}${i > maxForAge ? ' locked' : ''}`} />
      ))}
    </span>
  );
}

export function ResearchPanel({ r, game }: { r: HudResearch; game: GameController }) {
  return (
    <aside className="research" aria-label="Library">
      <div className="research-head">
        <h2>Library</h2>
        <button className="link" onClick={() => game.toggleResearch()}>
          Close <kbd>Tab</kbd>
        </button>
      </div>
      <p className="hint">Each track lifts a different limit. Advancing an age needs all four.</p>
      <ul className="tracks">
        {r.tracks.map((t) => (
          <li key={t.key} className="track">
            <div className="track-top">
              <span className="track-name">{t.name}</span>
              <Pips level={t.level} maxForAge={t.maxForAge} />
            </div>
            <div className="track-effect">{t.effect}</div>
            {t.level < 4 && (
              <button className="action research-btn" disabled={!t.ok} onClick={() => game.research(t.key)} title={t.reason || undefined}>
                <span className="action-top">
                  <span className="action-label">Research level {t.level + 1}</span>
                </span>
                {t.cost && <CostLine cost={t.cost} />}
                {!t.ok && <span className="action-reason">{t.reason}</span>}
              </button>
            )}
          </li>
        ))}
      </ul>
      {r.nextAge ? (
        <div className="advance">
          <h3>Advance to the {r.nextAge} Age</h3>
          <p className="advance-rule">
            Technologies {r.techs} of {r.techsNeeded}. Every track at level {r.age} or more, two at level {r.age + 1}.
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
            {r.advanceCost && <CostLine cost={r.advanceCost} />}
            {!r.advanceOk && <span className="action-reason">{r.advanceReason}</span>}
          </button>
        </div>
      ) : (
        <p className="hint">You have reached the final age.</p>
      )}
    </aside>
  );
}
