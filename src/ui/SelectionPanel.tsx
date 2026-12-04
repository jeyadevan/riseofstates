import type { GameController } from '../game/controller';
import type { HudAction, HudSelection } from '../game/snapshot';
import type { BuildingKind, Cost, UnitKind } from '../sim/types';

const RES_ORDER = ['food', 'timber', 'metal', 'knowledge'] as const;

export function CostLine({ cost }: { cost: Cost }) {
  const parts = RES_ORDER.filter((r) => (cost[r] ?? 0) > 0);
  if (parts.length === 0) return <span className="cost">free</span>;
  return (
    <span className="cost">
      {parts.map((r) => (
        <span key={r} className={`cost-${r}`}>
          {Math.round(cost[r] ?? 0)} {r}
        </span>
      ))}
    </span>
  );
}

function ActionButton({ a, onClick }: { a: HudAction; onClick: () => void }) {
  return (
    <button className="action" disabled={!a.ok} onClick={onClick} title={a.ok ? undefined : a.reason}>
      <span className="action-top">
        <span className="action-label">{a.label}</span>
        <kbd>{a.hotkey}</kbd>
      </span>
      <CostLine cost={a.cost} />
      {!a.ok && <span className="action-reason">{a.reason}</span>}
    </button>
  );
}

function Bar({ frac, tone }: { frac: number; tone: 'hp' | 'progress' }) {
  return (
    <div className={`bar bar-${tone}`}>
      <div style={{ width: `${Math.max(0, Math.min(1, frac)) * 100}%` }} />
    </div>
  );
}

export function SelectionPanel({ sel, game }: { sel: HudSelection; game: GameController }) {
  if (sel.type === 'none') {
    return (
      <section className="selection empty">
        <p>Drag to select units. Right-click to give orders.</p>
        <p className="hint">
          Press <kbd>.</kbd> for an idle citizen, <kbd>H</kbd> to return home.
        </p>
      </section>
    );
  }
  if (sel.type === 'building') {
    return (
      <section className="selection">
        <div className="sel-title">
          <h2>{sel.name}</h2>
          {!sel.own && <span className="enemy-tag">Enemy</span>}
        </div>
        <div className="sel-meta">
          <span>
            {Math.ceil(sel.hp)} / {Math.round(sel.maxHp)} hp
          </span>
          {sel.reduced && <span className="warn-text">Reduced: can be captured</span>}
        </div>
        <Bar frac={sel.hp / sel.maxHp} tone="hp" />
        {sel.progress < 1 && (
          <div className="sel-block">
            <span>Under construction: {Math.floor(sel.progress * 100)}%</span>
            <Bar frac={sel.progress} tone="progress" />
          </div>
        )}
        {sel.resource && sel.progress >= 1 && (
          <div className="sel-block">
            Workers {sel.workers} of {sel.slots}
            {sel.workers === 0 && sel.own && <div className="hint">Select citizens and right-click here to put them to work.</div>}
          </div>
        )}
        {sel.kind === 'city' && sel.own && (
          <div className="sel-block">
            Garrison {sel.garrison} of {sel.garrisonCap}
            {sel.garrison > 0 && (
              <button className="link" onClick={() => game.ungarrison(sel.id)}>
                Release
              </button>
            )}
          </div>
        )}
        {sel.capture && (
          <div className="sel-block warn-text">
            Being occupied: {Math.floor(sel.capture.frac * 100)}%
            <Bar frac={sel.capture.frac} tone="progress" />
          </div>
        )}
        {sel.queue.length > 0 && (
          <div className="sel-block queue">
            <span>Training {sel.queue[0]?.name}</span>
            <Bar frac={sel.trainFrac} tone="progress" />
            <div className="queue-row">
              {sel.queue.map((q, i) => (
                <span key={i} className="queue-item">
                  {q.name}
                </span>
              ))}
              <button className="link" onClick={() => game.cancelTrain(sel.id)}>
                Cancel last
              </button>
            </div>
          </div>
        )}
        {sel.trains.length > 0 && sel.progress >= 1 && (
          <div className="actions">
            {sel.trains.map((a) => (
              <ActionButton key={a.key} a={a} onClick={() => game.train(sel.id, a.key as UnitKind)} />
            ))}
          </div>
        )}
        {sel.own && sel.trains.length > 0 && <p className="hint">Right-click the map to set a rally point.</p>}
      </section>
    );
  }
  return (
    <section className="selection">
      <div className="sel-title">
        <h2>{sel.single ? sel.single.name : `${sel.count} units`}</h2>
        {!sel.own && <span className="enemy-tag">Enemy</span>}
      </div>
      {sel.single ? (
        <>
          <div className="sel-meta">
            <span>
              {Math.ceil(sel.single.hp)} / {Math.round(sel.single.maxHp)} hp
            </span>
            <span>{sel.single.order}</span>
          </div>
          <Bar frac={sel.single.hp / sel.single.maxHp} tone="hp" />
        </>
      ) : (
        <div className="groups">
          {sel.groups.map((g) => (
            <span key={g.kind} className="group-chip">
              {g.count} {g.name}
            </span>
          ))}
        </div>
      )}
      {sel.own && (
        <div className="unit-commands">
          {sel.canFight && (
            <button className="cmd" onClick={() => game.armAttackMove()}>
              Attack-move <kbd>A</kbd>
            </button>
          )}
          <button className="cmd" onClick={() => game.stopSelected()}>
            Stop <kbd>X</kbd>
          </button>
          {sel.builds.length === 0 && (
            <button className="cmd" onClick={() => game.garrisonSelected()}>
              Garrison <kbd>G</kbd>
            </button>
          )}
        </div>
      )}
      {sel.builds.length > 0 && (
        <>
          <h3>Build</h3>
          <div className="actions build">
            {sel.builds.map((a) => (
              <ActionButton key={a.key} a={a} onClick={() => game.beginPlacement(a.key as BuildingKind)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
