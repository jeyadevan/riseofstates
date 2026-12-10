/**
 * The command console along the bottom of the screen: the minimap on the
 * left, what is selected in the middle, and the command card on the right.
 * Hovering a command shows its name, cost and any reason it is unavailable
 * in the help strip above the card.
 */
import { useState } from 'react';
import type { GameController } from '../game/controller';
import type { HudAction, HudSelection, Snapshot } from '../game/snapshot';
import { buildingIcon, commandIcon, unitIcon, type CommandGlyph } from '../render/icons';
import type { BuildingKind, Cost, UnitKind } from '../sim/types';
import { HudTab } from './HudTab';
import { Minimap } from './Minimap';

const RES_ORDER = ['food', 'timber', 'metal', 'knowledge', 'oil'] as const;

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

interface Help {
  title: string;
  hotkey?: string;
  cost?: Cost;
  reason?: string;
  note?: string;
}

interface Cell {
  key: string;
  icon: string;
  help: Help;
  ok: boolean;
  onClick: () => void;
}

function actionCell(a: HudAction, icon: string, onClick: () => void, note?: string): Cell {
  return { key: a.key, icon, ok: a.ok, onClick, help: { title: a.label, hotkey: a.hotkey, cost: a.cost, reason: a.ok ? undefined : a.reason, note } };
}

function glyphCell(key: string, glyph: CommandGlyph, title: string, hotkey: string | undefined, note: string, onClick: () => void): Cell {
  return { key, icon: commandIcon(glyph), ok: true, onClick, help: { title, hotkey, note } };
}

type Ability = 'explore' | 'forcedMarch' | 'sabotage' | 'bribe';

/** What each special order does, and how it is given. */
const ABILITIES: Record<Ability, { note: string; run: (game: GameController) => void }> = {
  explore: { note: 'Ride out on its own to the nearest land not yet seen, until there is none it can reach.', run: (g) => g.exploreSelected() },
  forcedMarch: {
    note: 'Soldiers within 8 tiles move 40% faster for 20 s; then 90 s to rest. A general always cuts the harm done to soldiers near it by a fifth.',
    run: (g) => g.forcedMarchSelected(),
  },
  sabotage: { note: 'Then click an enemy building: it stops training, working and shooting for 30 s.', run: (g) => g.armSpy('sabotage') },
  bribe: { note: 'Then click an enemy soldier: it joins you, for its price in metal.', run: (g) => g.armSpy('bribe') },
};

function commandCells(sel: HudSelection, game: GameController): Cell[] {
  if (sel.type === 'building') {
    if (!sel.own || sel.progress < 1) return [];
    const cells = sel.trains.map((a) => actionCell(a, unitIcon(a.key as UnitKind, sel.owner, sel.ownerAge), () => game.train(sel.id, a.key as UnitKind), a.note));
    if (sel.queue.length > 0)
      cells.push(glyphCell('cancel', 'stop', 'Cancel the last unit in the queue', undefined, 'Its cost is refunded.', () => game.cancelTrain(sel.id)));
    if (sel.kind === 'city' && sel.garrison > 0)
      cells.push(glyphCell('release', 'release', 'Release the garrison', undefined, 'Units inside step out beside the city.', () => game.ungarrison(sel.id)));
    return cells;
  }
  if (sel.type === 'units' && sel.own) {
    const cells = sel.builds.map((a) =>
      actionCell(
        a,
        buildingIcon(a.key as BuildingKind, sel.owner, sel.ownerAge),
        () => game.beginPlacement(a.key as BuildingKind),
        a.note ? `${a.note}. Click the map to place it.` : 'Click the map to place it.',
      ),
    );
    // with citizens in the selection, the card is their build menu (and the letters theirs)
    if (sel.builds.length === 0)
      for (const a of sel.abilities) {
        const ab = ABILITIES[a.key as Ability];
        const cell = actionCell(a, commandIcon(a.key as Ability), () => ab.run(game), a.note ?? ab.note);
        delete cell.help.cost; // orders, not purchases (a bribe's price depends on whom)
        cells.push(cell);
      }
    if (sel.canFight)
      cells.push(glyphCell('attackMove', 'attackMove', 'Attack-move', 'A', 'Move to a point, fighting anything met on the way.', () => game.armAttackMove()));
    cells.push(glyphCell('stop', 'stop', 'Stop', 'X', 'Drop the current order.', () => game.stopSelected()));
    if (sel.canUnload)
      cells.push(
        glyphCell('unload', 'release', 'Unload', 'U', 'Put the troops aboard ashore on the nearest coast. Or right-click land to land them there.', () =>
          game.unloadSelected(),
        ),
      );
    if (sel.builds.length === 0 && sel.canGarrison)
      cells.push(
        glyphCell('garrison', 'garrison', 'Garrison', 'G', 'Shelter inside the nearest own city; garrisoned units add arrows.', () => game.garrisonSelected()),
      );
    return cells;
  }
  return [];
}

export function Console({ snap, game, open = true, onToggle }: { snap: Snapshot; game: GameController; open?: boolean; onToggle?: () => void }) {
  const [help, setHelp] = useState<Help | null>(null);
  const tab = onToggle && <HudTab edge="bottom" open={open} what="the map and command console" onToggle={onToggle} />;
  // tucked away: only its brass edge stays, with the tab to bring it back (hotkeys still work)
  if (!open) return <footer className="console hidden">{tab}</footer>;
  const cells = commandCells(snap.selection, game);
  return (
    <footer className="console">
      {tab}
      <section className="console-map" aria-label="Minimap">
        <Minimap game={game} clock={snap.clock} fps={snap.fps} />
      </section>
      <section className="console-info">
        <SelectionInfo sel={snap.selection} />
      </section>
      <section className="console-commands" onMouseLeave={() => setHelp(null)}>
        <div className="help-strip" aria-live="polite">
          {help ? (
            <>
              <span className="help-title">
                {help.title}
                {help.hotkey && <kbd>{help.hotkey}</kbd>}
              </span>
              {help.cost && <CostLine cost={help.cost} />}
              {help.reason ? <span className="help-reason">{help.reason}</span> : help.note && <span className="help-note">{help.note}</span>}
            </>
          ) : (
            <span className="help-note">
              {cells.length ? 'Point at a command to see what it costs.' : 'Select citizens to build, or a building to train units.'}
            </span>
          )}
        </div>
        {/* a new card starts scrolled to its top row */}
        <div className="card-grid" key={cells.map((c) => c.key).join()}>
          {cells.map((c) => (
            <button
              key={c.key}
              className={`card-cell${c.ok ? '' : ' off'}`}
              aria-disabled={!c.ok}
              aria-label={c.help.title}
              onClick={() => c.ok && c.onClick()}
              onMouseEnter={() => setHelp(c.help)}
              onFocus={() => setHelp(c.help)}
            >
              <img src={c.icon} alt="" draggable={false} />
              {c.help.hotkey && <span className="card-key">{c.help.hotkey}</span>}
            </button>
          ))}
          {Array.from({ length: Math.max(0, 12 - cells.length) }, (_, i) => (
            <span key={`empty${i}`} className="card-cell empty" aria-hidden="true" />
          ))}
        </div>
      </section>
    </footer>
  );
}

function Bar({ frac, tone }: { frac: number; tone: 'hp' | 'progress' }) {
  return (
    <div className={`bar bar-${tone}`}>
      <div style={{ width: `${Math.max(0, Math.min(1, frac)) * 100}%` }} />
    </div>
  );
}

function SelectionInfo({ sel }: { sel: HudSelection }) {
  if (sel.type === 'none') {
    return (
      <div className="info-empty">
        <p>Click a unit or building to select it; Shift-drag a box to select a group.</p>
        <p className="hint">
          Drag to move the map. Right-click to move, gather or attack. <kbd>.</kbd> finds an idle citizen, <kbd>H</kbd> returns home, <kbd>Tab</kbd> opens the
          Library.
        </p>
      </div>
    );
  }
  if (sel.type === 'building') {
    return (
      <div className="info">
        <img className="portrait" src={buildingIcon(sel.kind, sel.owner, sel.lookAge, sel.look)} alt="" />
        <div className="info-body">
          <div className="info-title">
            <h2>{sel.place ?? sel.name}</h2>
            {sel.place && <span className="info-sub">{sel.name}</span>}
            {!sel.own && <span className="enemy-tag">Enemy</span>}
          </div>
          <div className="info-hp">
            <Bar frac={sel.hp / sel.maxHp} tone="hp" />
            <span>
              {Math.ceil(sel.hp)} / {Math.round(sel.maxHp)}
            </span>
          </div>
          {sel.note && <p className="info-row">{sel.note}</p>}
          {sel.reduced && <p className="warn-text">Reduced: infantry can capture it.</p>}
          {sel.sabotaged > 0 && <p className="warn-text">Sabotaged: idle for {Math.ceil(sel.sabotaged)} s more.</p>}
          {sel.own && sel.progress >= 1 && sel.hp < sel.maxHp && <p className="info-row hint">Damaged: select citizens and right-click it to repair.</p>}
          {sel.progress < 1 && (
            <div className="info-row">
              <span>Under construction, {Math.floor(sel.progress * 100)}%</span>
              <Bar frac={sel.progress} tone="progress" />
            </div>
          )}
          {sel.resource && sel.progress >= 1 && (
            <>
              <p className="info-row">
                Workers {sel.workers} of {sel.slots}
              </p>
              {sel.workers === 0 && sel.own && <p className="info-row hint">Select citizens and right-click here to put them to work.</p>}
            </>
          )}
          {sel.kind === 'city' && sel.own && (
            <p className="info-row">
              Garrison {sel.garrison} of {sel.garrisonCap}
            </p>
          )}
          {sel.capture && (
            <div className="info-row warn-text">
              Being occupied, {Math.floor(sel.capture.frac * 100)}%
              <Bar frac={sel.capture.frac} tone="progress" />
            </div>
          )}
          {sel.queue.length > 0 && (
            <div className="queue">
              {sel.queue.map((q, i) => (
                <span key={i} className={`queue-slot${i === 0 ? ' head' : ''}`} title={q.name}>
                  <img src={unitIcon(q.kind, sel.owner, sel.ownerAge)} alt={q.name} />
                  {i === 0 && <span className="queue-fill" style={{ width: `${sel.trainFrac * 100}%` }} />}
                </span>
              ))}
            </div>
          )}
          {sel.own && sel.trains.length > 0 && sel.queue.length === 0 && <p className="hint">Right-click the map to set a rally point.</p>}
        </div>
      </div>
    );
  }
  const first = sel.groups[0];
  const fishing = sel.own && sel.groups.some((g) => g.kind === 'fishingBoat') && (
    <p className="info-row hint">Fishing grounds are ringed on the water: right-click one to fish it.</p>
  );
  if (sel.single && first) {
    return (
      <div className="info">
        <img className="portrait" src={unitIcon(first.kind, sel.owner, sel.ownerAge)} alt="" />
        <div className="info-body">
          <div className="info-title">
            <h2>{sel.single.name}</h2>
            {!sel.own && <span className="enemy-tag">Enemy</span>}
          </div>
          <div className="info-hp">
            <Bar frac={sel.single.hp / sel.single.maxHp} tone="hp" />
            <span>
              {Math.ceil(sel.single.hp)} / {Math.round(sel.single.maxHp)}
            </span>
          </div>
          <p className="info-row">{sel.single.order}</p>
          {sel.single.note && <p className="info-row">{sel.single.note}</p>}
          {sel.cargo && (
            <p className="info-row">
              Troops aboard {sel.cargo.count} of {sel.cargo.cap}
            </p>
          )}
          {sel.cargo && sel.own && sel.cargo.count === 0 && <p className="info-row hint">Select troops and right-click this ship to board it.</p>}
          {fishing}
        </div>
      </div>
    );
  }
  return (
    <div className="info info-group">
      <div className="info-title">
        <h2>{sel.count} units</h2>
        {!sel.own && <span className="enemy-tag">Enemy</span>}
      </div>
      <div className="group-grid">
        {sel.groups.map((g) => (
          <span key={g.kind} className="group-tile" title={g.name}>
            <img src={unitIcon(g.kind, sel.owner, sel.ownerAge)} alt={g.name} />
            <span className="group-count">{g.count}</span>
          </span>
        ))}
      </div>
      {fishing}
    </div>
  );
}
