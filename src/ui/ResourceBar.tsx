import type { HudPlayer, HudResource } from '../game/snapshot';
import { GOOD_COLOR } from '../render/goods';
import { HudTab } from './HudTab';

const LABEL: Record<string, string> = { food: 'Food', timber: 'Timber', metal: 'Metal', knowledge: 'Knowledge', oil: 'Oil' };
/** Oil only matters from the Industrial Age; until then its cell stays hidden. */
const OIL_AGE = 5;

/**
 * The cap gauge: income fills toward a hard brass line (the commerce limit).
 * Raw gathering beyond the line is drawn hatched — that part is wasted.
 */
function CapGauge({ r }: { r: HudResource }) {
  const scale = Math.max(r.cap, r.raw, Math.max(r.cap, r.effective) + r.camps, 1) * 1.15;
  const effPct = (Math.min(r.effective, r.cap) / scale) * 100;
  const capPct = (r.cap / scale) * 100;
  const wastePct = (Math.max(0, r.raw - r.cap) / scale) * 100;
  // trading camps pay outside the limit, so they show past the line, like other above-limit income
  const bonusPct = ((Math.max(0, r.effective - r.cap) + r.camps) / scale) * 100;
  return (
    <div className="gauge" aria-hidden="true">
      <div className="gauge-fill" style={{ width: `${effPct}%` }} />
      {bonusPct > 0 && <div className="gauge-bonus" style={{ left: `${capPct}%`, width: `${bonusPct}%` }} />}
      {wastePct > 0 && <div className="gauge-waste" style={{ left: `${capPct + bonusPct}%`, width: `${wastePct}%` }} />}
      <div className="gauge-cap" style={{ left: `${capPct}%` }} />
    </div>
  );
}

function ResourceCell({ r }: { r: HudResource }) {
  const wasted = Math.max(0, r.raw - Math.max(r.cap, r.effective));
  const title = `${LABEL[r.key]}: gathering ${Math.round(r.raw)}/min, banking ${Math.round(r.effective + r.camps)}/min, limit ${r.cap}/min${
    r.camps > 0 ? ` (plus ${Math.round(r.camps)}/min from trading camps, outside the limit)` : ''
  }${wasted > 0 ? ` — ${Math.round(wasted)}/min wasted over the limit` : ''}`;
  return (
    <div className={`res res-${r.key}`} title={title}>
      <div className="res-head">
        <span className="res-name">{LABEL[r.key]}</span>
        <span className="res-stored">{Math.floor(r.stored)}</span>
      </div>
      <CapGauge r={r} />
      <div className={`res-rate${wasted > 0 ? ' over' : ''}`}>
        <span className="rate-now">{Math.round(r.effective + r.camps)}</span>
        <span className="rate-sep">/</span>
        <span className="rate-cap">{r.cap}</span>
        <span className="rate-unit"> per min</span>
        {wasted > 0 && <span className="rate-waste"> −{Math.round(wasted)} lost</span>}
      </div>
    </div>
  );
}

export function ResourceBar({
  player,
  onLibrary,
  researchReady,
  onMenu,
  onEconomy,
  economyOpen,
  open = true,
  onToggle,
}: {
  player: HudPlayer;
  onLibrary?: () => void;
  researchReady?: boolean;
  onMenu?: () => void;
  /** Opens the economy ledger: the resource meters are its button. */
  onEconomy?: () => void;
  economyOpen?: boolean;
  /** In full (else a slim strip of the stores alone). */
  open?: boolean;
  /** Tucks the bar away or brings it back (no tab without it). */
  onToggle?: () => void;
}) {
  const popFull = player.pop >= player.popLimit;
  const shown = player.resources.filter((r) => r.key !== 'oil' || player.age >= OIL_AGE || r.stored > 0);
  const tab = onToggle && <HudTab edge="top" open={open} what="the resource bar" onToggle={onToggle} />;
  if (!open)
    return (
      <header className="resource-bar slim">
        <span className="slim-age">{player.ageName} Age</span>
        {shown.map((r) => (
          <span key={r.key} className={`slim-res res-${r.key}`} title={`${LABEL[r.key]}: ${Math.round(r.effective)} per min`}>
            <span className="slim-name">{LABEL[r.key]}</span> {Math.floor(r.stored)}
          </span>
        ))}
        <span className={`slim-res${popFull ? ' full' : ''}`}>
          <span className="slim-name">Population</span> {player.pop}/{player.popLimit}
        </span>
        {onMenu && (
          <button className="slim-btn" onClick={onMenu} title="Pause, save or load (F10)">
            Menu
          </button>
        )}
        {tab}
      </header>
    );
  return (
    <header className="resource-bar">
      <div className="age-plate">
        <span className="age-name">{player.ageName} Age</span>
        <span className="nation">{nationName(player.nation)}</span>
      </div>
      <button
        type="button"
        className={`res-row${economyOpen ? ' open' : ''}`}
        onClick={onEconomy}
        disabled={!onEconomy}
        aria-expanded={onEconomy ? economyOpen : undefined}
        aria-label="Resources: open the economy ledger"
      >
        {shown.map((r) => (
          <ResourceCell key={r.key} r={r} />
        ))}
      </button>
      {player.goods.length > 0 && (
        <div className="goods-row" aria-label="Rare goods held">
          {player.goods.map((g) => (
            <span key={g.key} className="good-chip" title={`${g.name}: ${g.bonus}`}>
              <span className="good-dot" style={{ background: GOOD_COLOR[g.key] }} />
              {g.name}
            </span>
          ))}
        </div>
      )}
      <div className="civic-stats">
        {onLibrary && (
          <button className={`library-btn${researchReady ? ' ready' : ''}`} onClick={onLibrary} title="Open the Library (Tab)">
            Library <kbd>Tab</kbd>
          </button>
        )}
        <div className={`stat${popFull ? ' full' : ''}`} title="Population / limit (raise with Military research)">
          <span className="stat-label">Population</span>
          <span className="stat-value">
            {player.pop}/{player.popLimit}
          </span>
        </div>
        <div className="stat" title="Cities / city limit (raise with Civics research)">
          <span className="stat-label">Cities</span>
          <span className="stat-value">
            {player.cities}/{player.cityLimit}
          </span>
        </div>
        <div className="stat" title="Share of all land inside your borders. Hold 70% for 3 minutes to win.">
          <span className="stat-label">Territory</span>
          <span className="stat-value">{player.territoryPct.toFixed(1)}%</span>
        </div>
        {onMenu && (
          <button className="library-btn" onClick={onMenu} title="Pause, save or load (F10)">
            Menu <kbd>F10</kbd>
          </button>
        )}
      </div>
      {tab}
    </header>
  );
}

const NATION_NAMES: Record<string, string> = { traders: 'Traders', builders: 'Builders', legion: 'Legion', sages: 'Sages', riders: 'Riders', wardens: 'Wardens' };

export function nationName(n: string): string {
  return NATION_NAMES[n] ?? n;
}
