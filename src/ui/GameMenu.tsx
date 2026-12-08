import { useRef, useState } from 'react';
import type { GameController } from '../game/controller';
import type { Snapshot } from '../game/snapshot';
import { loadGame } from '../sim/save';
import type { Session } from '../sim/session';
import type { CampaignBattleHooks } from './GameView';
import { nationName } from './ResourceBar';
import { describeSave, downloadText, matchClock, readSave, readSaveMeta, writeSave } from './storage';

/** The pause menu: the match stops while it is open. */
export function GameMenu({
  game,
  snap,
  onLoad,
  onQuit,
  campaign,
}: {
  game: GameController;
  snap: Snapshot;
  onLoad: (s: Session) => void;
  onQuit: () => void;
  /** A campaign battle: saves store the campaign with the battle, and match saves are not offered. */
  campaign?: CampaignBattleHooks;
}) {
  const [status, setStatus] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);
  const [meta, setMeta] = useState(readSaveMeta);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fog, setFog] = useState(game.fogEnabled);
  const [sound, setSound] = useState(game.sound.settings);
  const [leaving, setLeaving] = useState(false);
  const tune = (patch: Partial<typeof sound>) => {
    game.sound.set(patch);
    setSound(game.sound.settings);
  };

  const save = () => {
    try {
      if (campaign) {
        campaign.save(game.saveText());
        setStatus({ text: `Campaign saved, with this battle at ${matchClock(snap.clock)}.`, tone: 'info' });
        return;
      }
      const m = { clock: snap.clock, ageName: snap.player.ageName, nation: nationName(snap.player.nation), savedAt: new Date().toISOString() };
      writeSave(game.saveText(), m);
      setMeta(m);
      setStatus({ text: `Saved at ${matchClock(snap.clock)}.`, tone: 'info' });
    } catch (e) {
      setStatus({ text: (e as Error).message, tone: 'warn' });
    }
  };

  const load = (text: string | null) => {
    if (!text) {
      setStatus({ text: 'There is no saved game in this browser yet.', tone: 'warn' });
      return;
    }
    try {
      onLoad(loadGame(text));
    } catch (e) {
      setStatus({ text: (e as Error).message, tone: 'warn' });
    }
  };

  const openFile = async (file: File | undefined) => {
    if (file) load(await file.text());
  };

  return (
    <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="menu-title">
      <div className="menu-card">
        <h1 id="menu-title">Paused</h1>
        <p className="menu-sub">{matchClock(snap.clock)} into the match</p>
        <button className="primary menu-wide" onClick={() => game.setMenuOpen(false)} autoFocus>
          Resume
        </button>
        <div className="menu-group">
          <button className="cmd menu-wide" onClick={save}>
            Save game
          </button>
          {!campaign && (
            <button className="cmd menu-wide" onClick={() => load(readSave())} disabled={!meta}>
              Load saved game
            </button>
          )}
          {!campaign && meta && <p className="menu-note">Saved game: {describeSave(meta)}</p>}
          {campaign && <p className="menu-note">Saves the campaign with this battle. Continue the campaign to come back to it.</p>}
        </div>
        <div className="menu-group">
          <button
            className="cmd menu-wide"
            onClick={() => (campaign ? campaign.download(game.saveText()) : downloadText(`rise-of-states-${matchClock(snap.clock).replace(/:/g, '-')}.json`, game.saveText()))}
          >
            Download save file
          </button>
          {!campaign && (
            <button className="cmd menu-wide" onClick={() => fileRef.current?.click()}>
              Open save file
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              void openFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        <div className="menu-group">
          <label className="menu-toggle">
            <input type="checkbox" checked={!sound.muted} onChange={(e) => tune({ muted: !e.target.checked })} />
            Sound
          </label>
          {(
            [
              ['master', 'Volume'],
              ['effects', 'Effects'],
              ['music', 'Music'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="menu-slider">
              <span>{label}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(sound[key] * 100)}
                disabled={sound.muted}
                onChange={(e) => tune({ [key]: Number(e.target.value) / 100 })}
              />
            </label>
          ))}
        </div>
        <div className="menu-group">
          <label className="menu-toggle">
            <input
              type="checkbox"
              checked={fog}
              onChange={(e) => {
                game.fogEnabled = e.target.checked;
                setFog(e.target.checked);
              }}
            />
            Fog of war
          </label>
          <p className="menu-note">{fog ? 'Enemies show only where your units, buildings and borders can see.' : 'The whole map is shown.'}</p>
        </div>
        {snap.battle && !snap.battle.over && (
          <div className="menu-group">
            {leaving ? (
              <>
                <p className="menu-note">Retreat? It counts as a loss.</p>
                <button
                  className="cmd menu-wide"
                  onClick={() => {
                    game.issue({ kind: 'retreat' });
                    game.setMenuOpen(false);
                  }}
                >
                  Retreat
                </button>
                <button className="cmd menu-wide" onClick={() => setLeaving(false)}>
                  Keep fighting
                </button>
              </>
            ) : (
              <button className="cmd menu-wide" onClick={() => setLeaving(true)}>
                Retreat
              </button>
            )}
          </div>
        )}
        <button className="link menu-quit" onClick={onQuit}>
          Quit to the start screen
        </button>
        {status && (
          <p className={`menu-status ${status.tone === 'warn' ? 'warn-text' : ''}`} role="status">
            {status.text}
          </p>
        )}
      </div>
    </div>
  );
}
