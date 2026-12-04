import type { HudPlayer, HudResource } from '../game/snapshot';

const LABEL: Record<string, string> = { food: 'Food', timber: 'Timber', metal: 'Metal', knowledge: 'Knowledge' };

/**
 * The cap gauge: income fills toward a hard brass line (the commerce limit).
 * Raw gathering beyond the line is drawn hatched — that part is wasted.
 */
function CapGauge({ r }: { r: HudResource }) {
  const scale = Math.max(r.cap, r.raw, 1) * 1.15;
  const effPct = (Math.min(r.effective, r.cap) / scale) * 100;
  const capPct = (r.cap / scale) * 100;
  const wastePct = (Math.max(0, r.raw - r.cap) / scale) * 100;
  const bonusPct = (Math.max(0, r.effective - r.cap) / scale) * 100;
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
  const title = `${LABEL[r.key]}: gathering ${Math.round(r.raw)}/min, banking ${Math.round(r.effective)}/min, limit ${r.cap}/min${
    wasted > 0 ? ` — ${Math.round(wasted)}/min wasted over the limit` : ''
  }`;
  return (
    <div className={`res res-${r.key}`} title={title}>
      <div className="res-head">
        <span className="res-name">{LABEL[r.key]}</span>
        <span className="res-stored">{Math.floor(r.stored)}</span>
      </div>
      <CapGauge r={r} />
      <div className={`res-rate${wasted > 0 ? ' over' : ''}`}>
        <span className="rate-now">{Math.round(r.effective)}</span>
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
}: {
  player: HudPlayer;
  onLibrary?: () => void;
  researchReady?: boolean;
  onMenu?: () => void;
}) {
  const popFull = player.pop >= player.popLimit;
  return (
    <header className="resource-bar">
      <div className="age-plate">
        <span className="age-name">{player.ageName} Age</span>
        <span className="nation">{nationName(player.nation)}</span>
      </div>
      <div className="res-row">
        {player.resources.map((r) => (
          <ResourceCell key={r.key} r={r} />
        ))}
      </div>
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
    </header>
  );
}

export function nationName(n: string): string {
  return n === 'traders' ? 'Traders' : n === 'builders' ? 'Builders' : n === 'legion' ? 'Legion' : n;
}
