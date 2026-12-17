import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { newCampaign } from '../campaign/generate';
import { loadCampaignFile } from '../campaign/save';
import type { Campaign } from '../campaign/types';
import { matchMap, type MapKind } from '../sim/map/generate';
import { loadGame } from '../sim/save';
import type { Session } from '../sim/session';
import type { AiDifficulty, NationKind } from '../sim/types';
import type { WorldSetup } from '../sim/world';
import { palette } from '../render/colors';
import { drawMapPreview } from '../render/minimap';
import { CampaignStart } from './CampaignStart';
import { describeSave, readCampaignMeta, readCampaignSave, readSave, readSaveMeta } from './storage';

const NATIONS: { kind: NationKind; name: string; power: string }[] = [
  { kind: 'traders', name: 'Traders', power: 'Large stockpiles raise your gather rates, up to 50 a minute past the commerce limit.' },
  { kind: 'builders', name: 'Builders', power: 'Borders reach 4 tiles further, and a city grows Large with four kinds of building nearby instead of five.' },
  { kind: 'legion', name: 'Legion', power: 'Military research costs a quarter less, and cities you capture keep their full strength.' },
  { kind: 'sages', name: 'Sages', power: 'Library research costs a tenth less.' },
  { kind: 'riders', name: 'Riders', power: 'Cavalry trains a fifth faster.' },
  { kind: 'wardens', name: 'Wardens', power: 'Cities and forts have 15% more health.' },
];

/** The first three nations: rivals play these first, so matches for them stay as they were. */
const FIRST: readonly NationKind[] = ['traders', 'builders', 'legion'];

const DIFFICULTIES: { kind: AiDifficulty; name: string; note: string }[] = [
  { kind: 'easy', name: 'Easy', note: 'Slow to act, and attacks only with a clear advantage.' },
  { kind: 'normal', name: 'Normal', note: 'A steady opponent that expands and pushes through the ages.' },
  { kind: 'hard', name: 'Hard', note: 'Acts quickly, runs a bigger economy and attacks sooner.' },
];

const MAPS: { kind: MapKind; name: string; note: string }[] = [
  { kind: 'continent', name: 'Continent', note: 'One land with a sea in the middle: armies march to war, fleets fight for the water.' },
  { kind: 'islands', name: 'Islands', note: 'Each side on its own island, with more to claim between. Armies cross only by transport.' },
];

const RIVALS: { count: number; name: string; note: string }[] = [
  { count: 1, name: 'One', note: 'One against one, from opposite corners.' },
  { count: 2, name: 'Two', note: 'Three nations, each for itself, on a larger map with a corner left free to settle.' },
  { count: 3, name: 'Three', note: 'Four nations, each for itself, one in every corner of a larger map.' },
];

/** With several rivals, each is called by its colour (see PLAYER_COLORS). */
const RIVAL_NAMES = ['Red', 'Gold', 'Green'];

const PREVIEW_W = 480;
const PREVIEW_H = 270;

/**
 * The rivals play other nations than yours, in an order chosen by the map
 * seed: first those of the first three, then the newer ones. Rivals take the
 * corners clockwise from yours.
 */
export function matchSetup(nation: NationKind, difficulty: AiDifficulty, seed: number, mapKind: MapKind = 'continent', rivals = 1): WorldSetup {
  const turned = (ks: NationKind[]) => ks.map((_, i) => ks[(seed + i) % ks.length]!);
  const others = NATIONS.map((n) => n.kind).filter((k) => k !== nation);
  const order = [...turned(others.filter((k) => FIRST.includes(k))), ...turned(others.filter((k) => !FIRST.includes(k)))];
  return {
    seed,
    mapKind,
    players: [
      { name: 'You', nation },
      ...order.slice(0, rivals).map((k, i) => ({ name: rivals === 1 ? 'Rival' : (RIVAL_NAMES[i] ?? 'Rival'), nation: k!, ai: difficulty })),
    ],
  };
}

/** "a", "a and b", "a, b and c". */
function listed(items: string[]): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export type StartTab = 'match' | 'campaign';

function Tabs({ tab, setTab }: { tab: StartTab; setTab: (t: StartTab) => void }) {
  const tabs: { kind: StartTab; name: string }[] = [
    { kind: 'match', name: 'Match' },
    { kind: 'campaign', name: 'World Campaign' },
  ];
  return (
    <div className="start-tabs" role="tablist" aria-label="Game mode">
      {tabs.map((t) => (
        <button key={t.kind} type="button" role="tab" aria-selected={tab === t.kind} className={`start-tab${tab === t.kind ? ' on' : ''}`} onClick={() => setTab(t.kind)}>
          {t.name}
        </button>
      ))}
    </div>
  );
}

export function StartScreen({
  tab: firstTab = 'match',
  onStart,
  onContinue,
  onCampaign,
}: {
  tab?: StartTab;
  onStart: (setup: WorldSetup) => void;
  onContinue: (s: Session) => void;
  onCampaign: (c: Campaign, battle: Session | null) => void;
}) {
  const [tab, setTab] = useState<StartTab>(firstTab);
  const [campaignError, setCampaignError] = useState<string | null>(null);
  if (tab === 'campaign') {
    const open = (text: string | null) => {
      if (!text) return;
      try {
        const { campaign, battle } = loadCampaignFile(text);
        onCampaign(campaign, battle === null ? null : loadGame(battle));
      } catch (e) {
        setCampaignError((e as Error).message);
      }
    };
    return (
      <CampaignStart
        meta={readCampaignMeta()}
        error={campaignError}
        tabs={<Tabs tab={tab} setTab={setTab} />}
        onStart={(setup) => onCampaign(newCampaign(setup), null)}
        onContinue={() => open(readCampaignSave())}
        onOpen={open}
      />
    );
  }
  return <MatchStart tabs={<Tabs tab={tab} setTab={setTab} />} onStart={onStart} onContinue={onContinue} />;
}

function MatchStart({ tabs, onStart, onContinue }: { tabs: ReactNode; onStart: (setup: WorldSetup) => void; onContinue: (s: Session) => void }) {
  const [nation, setNation] = useState<NationKind>('traders');
  const [difficulty, setDifficulty] = useState<AiDifficulty>('normal');
  const [seedText, setSeedText] = useState('42');
  const [mapKind, setMapKind] = useState<MapKind>('continent');
  const [rivals, setRivals] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const meta = useMemo(readSaveMeta, []);
  const seed = Math.abs(Math.floor(Number(seedText))) >>> 0;
  const seedOk = seedText.trim() !== '' && Number.isFinite(Number(seedText));
  const map = useMemo(() => (seedOk ? matchMap(seed, mapKind, 1 + rivals) : null), [seed, seedOk, mapKind, rivals]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || !map) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = PREVIEW_W * dpr;
    c.height = PREVIEW_H * dpr;
    drawMapPreview(ctx, PREVIEW_W, PREVIEW_H, map, map.starts.slice(0, 1 + rivals), 0);
  }, [map, rivals]);

  const setup = matchSetup(nation, difficulty, seed, mapKind, rivals);
  const nationOf = (k: NationKind) => NATIONS.find((n) => n.kind === k)?.name ?? k;
  const opponents = setup.players.slice(1);

  const continueSaved = () => {
    try {
      const text = readSave();
      if (text) onContinue(loadGame(text));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <main className="start">
      <section className="start-setup">
        <h1 className="start-title">Rise of States</h1>
        {tabs}
        <p className="start-lede">Found cities, push your borders and out-research a rival. Conquer them, or hold seventy percent of the land for three minutes.</p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (seedOk) onStart(setup);
          }}
        >
          <fieldset className="start-field">
            <legend>Your nation</legend>
            {NATIONS.map((n) => (
              <label key={n.kind} className={`choice${nation === n.kind ? ' on' : ''}`}>
                <input type="radio" name="nation" value={n.kind} checked={nation === n.kind} onChange={() => setNation(n.kind)} />
                <span className="choice-name">{n.name}</span>
                <span className="choice-note">{n.power}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className="start-field">
            <legend>Rivals</legend>
            <div className="segmented" role="radiogroup" aria-label="Number of rivals">
              {RIVALS.map((r) => (
                <label key={r.count} className={`segment${rivals === r.count ? ' on' : ''}`}>
                  <input type="radio" name="rivals" value={r.count} checked={rivals === r.count} onChange={() => setRivals(r.count)} />
                  {r.name}
                </label>
              ))}
            </div>
            <p className="choice-note">{RIVALS.find((r) => r.count === rivals)?.note}</p>
            <div className="segmented" role="radiogroup" aria-label="Difficulty">
              {DIFFICULTIES.map((d) => (
                <label key={d.kind} className={`segment${difficulty === d.kind ? ' on' : ''}`}>
                  <input type="radio" name="difficulty" value={d.kind} checked={difficulty === d.kind} onChange={() => setDifficulty(d.kind)} />
                  {d.name}
                </label>
              ))}
            </div>
            <p className="choice-note">
              {DIFFICULTIES.find((d) => d.kind === difficulty)?.note}{' '}
              {opponents.length === 1
                ? `The rival plays the ${nationOf(opponents[0]!.nation)}.`
                : `${listed(opponents.map((p) => `${p.name} plays the ${nationOf(p.nation)}`))}.`}
            </p>
          </fieldset>

          <fieldset className="start-field">
            <legend>Map</legend>
            <div className="segmented" role="radiogroup">
              {MAPS.map((m) => (
                <label key={m.kind} className={`segment${mapKind === m.kind ? ' on' : ''}`}>
                  <input type="radio" name="map" value={m.kind} checked={mapKind === m.kind} onChange={() => setMapKind(m.kind)} />
                  {m.name}
                </label>
              ))}
            </div>
            <p className="choice-note">{MAPS.find((m) => m.kind === mapKind)?.note}</p>
            <div className="seed-row">
              <label className="seed-label" htmlFor="seed">
                Seed
              </label>
              <input id="seed" className="seed-input" inputMode="numeric" value={seedText} onChange={(e) => setSeedText(e.target.value.replace(/[^0-9]/g, '').slice(0, 9))} />
              <button type="button" className="cmd" onClick={() => setSeedText(String(Math.floor(Math.random() * 1_000_000)))}>
                Another map
              </button>
            </div>
            <p className="choice-note">The same seed always makes the same map.</p>
          </fieldset>

          <div className="start-actions">
            <button type="submit" className="primary start-go" disabled={!seedOk}>
              Start the match
            </button>
            {meta && (
              <button type="button" className="cmd start-continue" onClick={continueSaved}>
                Continue saved game
                <span className="choice-note">{describeSave(meta)}</span>
              </button>
            )}
          </div>
          {error && (
            <p className="warn-text" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>

      <figure className="start-map">
        <canvas ref={canvasRef} style={{ width: PREVIEW_W, height: PREVIEW_H }} aria-label={`Map for seed ${seed}`} />
        <figcaption>
          You start at the <span className="you-mark">blue</span> city,{' '}
          {opponents.length === 1 ? 'the rival at the ' : 'your rivals at the '}
          {opponents.map((p, i) => (
            <span key={i}>
              {i > 0 && (i === opponents.length - 1 ? ' and ' : ', ')}
              <span style={{ color: palette(i + 1).line }}>{['red', 'gold', 'green'][i]}</span>
            </span>
          ))}
          . Forests give timber, hills give metal.
        </figcaption>
      </figure>
    </main>
  );
}
