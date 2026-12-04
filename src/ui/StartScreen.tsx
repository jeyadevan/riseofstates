import { useEffect, useMemo, useRef, useState } from 'react';
import { generateMap } from '../sim/map/generate';
import { loadGame } from '../sim/save';
import type { Session } from '../sim/session';
import type { AiDifficulty, NationKind } from '../sim/types';
import type { WorldSetup } from '../sim/world';
import { drawMapPreview } from '../render/minimap';
import { describeSave, readSave, readSaveMeta } from './storage';

const NATIONS: { kind: NationKind; name: string; power: string }[] = [
  { kind: 'traders', name: 'Traders', power: 'Large stockpiles raise your gather rates, up to 50 a minute past the commerce limit.' },
  { kind: 'builders', name: 'Builders', power: 'Borders reach 4 tiles further, and a city grows Large with four kinds of building nearby instead of five.' },
  { kind: 'legion', name: 'Legion', power: 'Military research costs a quarter less, and cities you capture keep their full strength.' },
];

const DIFFICULTIES: { kind: AiDifficulty; name: string; note: string }[] = [
  { kind: 'easy', name: 'Easy', note: 'Slow to act, and attacks only with a clear advantage.' },
  { kind: 'normal', name: 'Normal', note: 'A steady opponent that expands and pushes through the ages.' },
  { kind: 'hard', name: 'Hard', note: 'Acts quickly, runs a bigger economy and attacks sooner.' },
];

const PREVIEW = 420;

/** The rival plays one of the other two nations, chosen by the map seed. */
export function matchSetup(nation: NationKind, difficulty: AiDifficulty, seed: number): WorldSetup {
  const others = NATIONS.map((n) => n.kind).filter((k) => k !== nation);
  return {
    seed,
    players: [
      { name: 'You', nation },
      { name: 'Rival', nation: others[seed % others.length] ?? 'legion', ai: difficulty },
    ],
  };
}

export function StartScreen({ onStart, onContinue }: { onStart: (setup: WorldSetup) => void; onContinue: (s: Session) => void }) {
  const [nation, setNation] = useState<NationKind>('traders');
  const [difficulty, setDifficulty] = useState<AiDifficulty>('normal');
  const [seedText, setSeedText] = useState('42');
  const [error, setError] = useState<string | null>(null);
  const meta = useMemo(readSaveMeta, []);
  const seed = Math.abs(Math.floor(Number(seedText))) >>> 0;
  const seedOk = seedText.trim() !== '' && Number.isFinite(Number(seedText));
  const map = useMemo(() => (seedOk ? generateMap(seed) : null), [seed, seedOk]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || !map) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = PREVIEW * dpr;
    c.height = PREVIEW * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMapPreview(ctx, PREVIEW, map, map.starts, 0);
  }, [map]);

  const rival = matchSetup(nation, difficulty, seed).players[1]?.nation;
  const rivalName = NATIONS.find((n) => n.kind === rival)?.name ?? 'Rival';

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
        <p className="start-lede">Found cities, push your borders and out-research a rival. Conquer them, or hold seventy percent of the land for three minutes.</p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (seedOk) onStart(matchSetup(nation, difficulty, seed));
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
            <legend>Opponent</legend>
            <div className="segmented" role="radiogroup">
              {DIFFICULTIES.map((d) => (
                <label key={d.kind} className={`segment${difficulty === d.kind ? ' on' : ''}`}>
                  <input type="radio" name="difficulty" value={d.kind} checked={difficulty === d.kind} onChange={() => setDifficulty(d.kind)} />
                  {d.name}
                </label>
              ))}
            </div>
            <p className="choice-note">
              {DIFFICULTIES.find((d) => d.kind === difficulty)?.note} The rival plays the {rivalName}.
            </p>
          </fieldset>

          <fieldset className="start-field">
            <legend>Map</legend>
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
        <canvas ref={canvasRef} style={{ width: PREVIEW, height: PREVIEW }} aria-label={`Map for seed ${seed}`} />
        <figcaption>
          You start at the <span className="you-mark">blue</span> city, the rival at the <span className="rival-mark">red</span>. Forests give timber, hills give metal.
        </figcaption>
      </figure>
    </main>
  );
}
