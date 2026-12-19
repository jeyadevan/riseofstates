import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CAMPAIGN_TURNS, REALM_PROVINCES } from '../campaign/config';
import { newCampaign } from '../campaign/generate';
import { nationsFor } from '../campaign/nations';
import type { CampaignSetup } from '../campaign/types';
import { drawCampaignMap } from '../render/campaignMap';
import type { AiDifficulty, NationKind } from '../sim/types';
import { fitLand } from './campaignMapView';
import type { CampaignMeta } from './storage';

const RIVALS = [4, 5, 6] as const;
const DIFFICULTIES: { kind: AiDifficulty; name: string }[] = [
  { kind: 'easy', name: 'Easy' },
  { kind: 'normal', name: 'Normal' },
  { kind: 'hard', name: 'Hard' },
];
const AGES: { age: 0 | 2 | 5; name: string }[] = [
  { age: 0, name: 'Ancient' },
  { age: 2, name: 'Medieval' },
  { age: 5, name: 'Industrial' },
];

const PREVIEW_W = 480;
const PREVIEW_H = 300;

/**
 * A new campaign's setup. Easy and normal have free land to grow into,
 * provinces to build up, regions to hold, wonders to raise, cards to earn, trade
 * with rivals, pacts between them, rivals of all six nations and, with `limit`, a last turn; hard has none of them.
 */
export function campaignSetupFrom(nation: NationKind, rivals: 4 | 5 | 6, difficulty: AiDifficulty, startAge: 0 | 2 | 5, seed: number, limit = true): CampaignSetup {
  const setup: CampaignSetup = { seed, nation, rivals, difficulty, startAge };
  if (difficulty === 'hard') return setup;
  setup.realm = REALM_PROVINCES;
  setup.growth = true;
  setup.regions = true;
  setup.wonders = true;
  setup.cards = true;
  setup.trade = true;
  setup.pacts = true;
  setup.nations = true;
  setup.warnings = true;
  setup.deals = true;
  if (limit) setup.turns = CAMPAIGN_TURNS;
  return setup;
}

/** The World Campaign tab of the start screen: a new campaign's choices, Continue, and opening a campaign file. */
export function CampaignStart({
  meta,
  error = null,
  tabs = null,
  onStart,
  onContinue,
  onOpen,
}: {
  meta: CampaignMeta | null;
  error?: string | null;
  tabs?: ReactNode;
  onStart: (setup: CampaignSetup) => void;
  onContinue: () => void;
  onOpen: (text: string) => void;
}) {
  const [chosen, setNation] = useState<NationKind>('traders');
  const [rivals, setRivals] = useState<4 | 5 | 6>(5);
  const [difficulty, setDifficulty] = useState<AiDifficulty>('normal');
  const [startAge, setStartAge] = useState<0 | 2 | 5>(0);
  const [limit, setLimit] = useState(true);
  const [seedText, setSeedText] = useState(() => String(Math.floor(Math.random() * 1_000_000)));
  const seedOk = seedText.trim() !== '' && Number.isFinite(Number(seedText));
  const seed = Math.abs(Math.floor(Number(seedText))) >>> 0;
  // hard has only the first three nations: one of the others gives way to the first there
  const nations = nationsFor(difficulty !== 'hard');
  const nation = nations.some((n) => n.kind === chosen) ? chosen : nations[0]!.kind;
  const setup = campaignSetupFrom(nation, rivals, difficulty, startAge, seed, limit);
  // the preview depends only on what shapes the world
  const hard = difficulty === 'hard';
  const world = useMemo(() => (seedOk ? newCampaign(campaignSetupFrom('traders', rivals, hard ? 'hard' : 'normal', 0, seed)) : null), [seed, seedOk, rivals, hard]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !world) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = PREVIEW_W * dpr;
    canvas.height = PREVIEW_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCampaignMap(ctx, world, fitLand(world.grid, PREVIEW_W, PREVIEW_H), PREVIEW_W, PREVIEW_H, { selected: -1, targets: new Map() });
  }, [world]);

  return (
    <main className="start">
      <section className="start-setup">
        <h1 className="start-title">Rise of States</h1>
        {tabs}
        <p className="start-lede">A long war over a world of provinces. Take turns on the map, fight the battles that matter, and outlast or outgrow your rivals.</p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (seedOk) onStart(setup);
          }}
        >
          <fieldset className="start-field">
            <legend>Your nation</legend>
            {nations.map((n) => (
              <label key={n.kind} className={`choice${nation === n.kind ? ' on' : ''}`}>
                <input type="radio" name="campaignNation" value={n.kind} checked={nation === n.kind} onChange={() => setNation(n.kind)} />
                <span className="choice-name">{n.name}</span>
                <span className="choice-note">{n.power} In battle, {n.battle}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className="start-field">
            <legend>Rivals and difficulty</legend>
            <div className="segmented" role="radiogroup" aria-label="Number of rival powers">
              {RIVALS.map((r) => (
                <label key={r} className={`segment${rivals === r ? ' on' : ''}`}>
                  <input type="radio" name="rivals" value={r} checked={rivals === r} onChange={() => setRivals(r)} />
                  {r}
                </label>
              ))}
            </div>{' '}
            <div className="segmented" role="radiogroup" aria-label="Difficulty">
              {DIFFICULTIES.map((d) => (
                <label key={d.kind} className={`segment${difficulty === d.kind ? ' on' : ''}`}>
                  <input type="radio" name="campaignDifficulty" value={d.kind} checked={difficulty === d.kind} onChange={() => setDifficulty(d.kind)} />
                  {d.name}
                </label>
              ))}
            </div>
            <p className="choice-note">Difficulty sets how boldly the AI powers attack and how much they earn.</p>
            <p className="choice-note">
              {hard
                ? 'On Hard, the powers share out the whole world, about six provinces each.'
                : `Each power starts with ${REALM_PROVINCES} provinces. The rest is free land, held by local militias, for anyone to take. Holding every province of a region earns a bonus, and so does each of eight wonders. Taking rare goods, capitals and whole regions earns you cards. You can trade with rivals at peace with you, and weaker rivals may make a pact against a stronger power${difficulty === 'easy' ? ', but never against you' : ', you included'}.`}
            </p>
          </fieldset>

          <fieldset className="start-field">
            <legend>Length</legend>
            {hard ? (
              <p className="choice-note">No turn limit on Hard: be the last power standing.</p>
            ) : (
              <>
                <div className="segmented" role="radiogroup" aria-label="Length">
                  {[true, false].map((l) => (
                    <label key={String(l)} className={`segment${limit === l ? ' on' : ''}`}>
                      <input type="radio" name="campaignLength" value={l ? 'limit' : 'open'} checked={limit === l} onChange={() => setLimit(l)} />
                      {l ? `${CAMPAIGN_TURNS} turns` : 'No limit'}
                    </label>
                  ))}
                </div>
                <p className="choice-note">{limit ? 'The highest score after the last turn wins. Defeating every rival wins at once.' : 'Play until one power is left standing.'}</p>
              </>
            )}
          </fieldset>

          <fieldset className="start-field">
            <legend>Starting age</legend>
            <div className="segmented" role="radiogroup" aria-label="Starting age">
              {AGES.map((a) => (
                <label key={a.age} className={`segment${startAge === a.age ? ' on' : ''}`}>
                  <input type="radio" name="startAge" value={a.age} checked={startAge === a.age} onChange={() => setStartAge(a.age)} />
                  {a.name}
                </label>
              ))}
            </div>
            <p className="choice-note">Every power starts in this age.</p>
            <div className="seed-row">
              <label className="seed-label" htmlFor="campaign-seed">
                World seed
              </label>
              <input
                id="campaign-seed"
                className="seed-input"
                inputMode="numeric"
                value={seedText}
                onChange={(e) => setSeedText(e.target.value.replace(/[^0-9]/g, '').slice(0, 9))}
              />
              <button type="button" className="cmd" onClick={() => setSeedText(String(Math.floor(Math.random() * 1_000_000)))}>
                Another world
              </button>
            </div>
          </fieldset>

          <div className="start-actions">
            <button type="submit" className="primary start-go" disabled={!seedOk}>
              Start the campaign
            </button>
            {meta && (
              <button type="button" className="cmd start-continue" onClick={onContinue}>
                Continue the campaign
                <span className="choice-note">{meta.line}</span>
              </button>
            )}
          </div>
          <p className="choice-note">
            <button type="button" className="link" onClick={() => fileRef.current?.click()}>
              Open a campaign file
            </button>
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void file.text().then(onOpen);
            }}
          />
          {error && (
            <p className="warn-text" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>

      <figure className="start-map">
        <canvas ref={canvasRef} style={{ width: PREVIEW_W, height: PREVIEW_H }} aria-label={`World for seed ${seed}`} />
        <figcaption>
          Your nation is <span className="you-mark">blue</span>{hard ? '' : ', and free land is grey'}. Stars mark capitals, the numbers are garrisons, and coloured dots are rare goods, which pay
          more Treasury.
        </figcaption>
      </figure>
    </main>
  );
}
