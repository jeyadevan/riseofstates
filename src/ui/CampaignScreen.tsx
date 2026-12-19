import { useEffect, useRef, useState } from 'react';
import { armySize } from '../campaign/army';
import { CARDS } from '../campaign/cards';
import { autoBattle, currentStage, foughtBattle, humanPower, proceed, type Stage } from '../campaign/flow';
import { battleSetup } from '../campaign/fought';
import { validateCampaignCommand, type CampaignCommand } from '../campaign/rules';
import { saveCampaign } from '../campaign/save';
import { endedByScore, standings } from '../campaign/score';
import type { Army, Campaign, CardKind } from '../campaign/types';
import { cardMarks, neighbourMarks, orderFor, provinceView, saveLine, topBar, type Mark } from '../campaign/view';
import type { Session } from '../sim/session';
import type { WorldSetup } from '../sim/world';
import { CampaignMap } from './CampaignMap';
import { BattlePrompt, BattleResultCard, CampaignOver, CampaignTopBar, CardChoice, ProvincePanel, TurnReport } from './CampaignPanels';
import { GameView } from './GameView';
import { autosaveCampaign, clearsPick, giveOrder } from './campaignSession';
import { writeResume } from './resume';
import { campaignFileName, downloadText, writeCampaignSave } from './storage';

/**
 * The World Campaign: the map with its panels between battles, and a fought
 * battle when there is one. The campaign object is changed in place by the
 * rules; `version` redraws after each change. The campaign is saved to its
 * slot after each order and wherever it stops for the player (a turn's start,
 * a battle prompt, a battle's result) and cleared when it ends. It opens at `opening`, worked
 * out (and saved) by `beginCampaign` before the screen mounts.
 */
export function CampaignScreen({
  start,
  battle,
  opening,
  warning,
  onQuit,
  onNew,
}: {
  start: Campaign;
  battle: Session | null;
  opening: Stage;
  /** A failed save when the campaign opened. */
  warning: string | null;
  onQuit: () => void;
  onNew: () => void;
}) {
  const [c] = useState(start);
  const me = humanPower(c);
  const [version, setVersion] = useState(0);
  const [stage, setStage] = useState<Stage>(opening);
  const [fight, setFight] = useState<{ start: WorldSetup | Session; id: number } | null>(() => (battle ? { start: battle, id: 1 } : null));
  const [selected, setSelected] = useState(() => c.powers[me]?.capital ?? -1);
  const [pick, setPick] = useState<Army>({});
  const [attackFrom, setAttackFrom] = useState(-1);
  const [notice, setNotice] = useState<string | null>(warning);
  const [menu, setMenu] = useState(false);
  /** A card being played, while its province is chosen on the map. */
  const [aim, setAim] = useState<CardKind | null>(null);
  const fights = useRef(1);

  const changed = () => setVersion((v) => v + 1);
  /** A stage the campaign stopped at for the player: shown and saved (or the slot cleared, once the campaign is over). */
  const reach = (next: Stage) => {
    setStage(next);
    changed();
    const failed = autosaveCampaign(c);
    if (failed) setNotice(failed);
  };
  /** The card goes back to the hand unplayed. */
  const cancelAim = () => {
    setAim(null);
    setNotice(null);
  };
  useEffect(() => {
    if (!aim) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelAim();
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [aim]);

  /** Gives the order; whether it was accepted. */
  const order = (cmd: CampaignCommand): boolean => {
    const out = giveOrder(c, cmd);
    setAim(null);
    changed();
    const accepted = !('refused' in out);
    if (clearsPick(cmd, accepted)) {
      setPick({});
      setAttackFrom(-1);
    }
    if (!accepted) {
      setNotice(out.refused);
      return false;
    }
    setNotice(out.warning ?? (out.stage.kind === 'turn' || out.stage.kind === 'card' ? out.stage.notice : null));
    setStage(out.stage);
    return true;
  };

  /** Answers an offer of peace, or a rival's deal, from the turn report, which stays open for the rest of it. */
  const answerInReport = (power: number, accept: boolean, deal = false) => {
    const out = giveOrder(c, deal ? { kind: 'answerDeal', power, accept } : { kind: 'answerOffer', power, accept });
    changed();
    if ('refused' in out) {
      setNotice(out.refused);
      return;
    }
    setNotice(out.warning ?? (out.stage.kind === 'turn' ? out.stage.notice : null));
  };

  // the campaign changes in place, so these are worked out afresh on every render
  const marks = stage.kind !== 'turn' ? new Map<number, Mark>() : aim ? cardMarks(c, aim) : selected >= 0 ? neighbourMarks(c, me, selected) : new Map<number, Mark>();
  const view = selected >= 0 ? provinceView(c, me, selected) : null;

  if (fight)
    return (
      <GameView
        key={fight.id}
        start={fight.start}
        demo={null}
        onLoad={() => {}}
        onQuit={onQuit}
        campaign={{
          onDone: (world) => {
            const next = foughtBattle(c, world);
            setFight(null);
            reach(next);
          },
          save: (b) => writeCampaignSave(saveCampaign(c, b), saveLine(c)),
          resume: (b) => writeResume({ kind: 'campaign', save: saveCampaign(c, b) }),
          download: (b) => downloadText(campaignFileName(c), saveCampaign(c, b)),
        }}
      />
    );

  // a dialog is open: what lies behind it is out of reach, by keyboard too
  const blocked = stage.kind !== 'turn' || menu;

  const pickProvince = (id: number) => {
    setNotice(null);
    if (id < 0) return;
    if (aim) {
      const cmd: CampaignCommand = { kind: 'playCard', card: aim, province: id };
      const check = validateCampaignCommand(c, me, cmd);
      if (!check.ok) return setNotice(check.reason);
      order(cmd);
      setSelected(id);
      setPick({});
      return;
    }
    const mark = marks.get(id);
    if (mark && armySize(pick) > 0) {
      const cmd = orderFor(c, me, selected, id, pick);
      if (!cmd) setPick({});
      else if (order(cmd) && cmd.kind === 'move') setSelected(id);
      return;
    }
    setSelected(id);
    setPick({});
    setAttackFrom(-1);
  };

  return (
    <div className="campaign">
      <CampaignTopBar
        bar={topBar(c, me)}
        inert={blocked}
        onResearch={() => order({ kind: 'research' })}
        onEndTurn={() => order({ kind: 'endTurn' })}
        onMenu={() => setMenu(true)}
        onCard={(card) => {
          setNotice(null);
          if (card.aim) setAim(card.kind);
          else order({ kind: 'playCard', card: card.kind });
        }}
      />
      <div className="campaign-body" inert={blocked}>
        <div style={{ position: 'relative', minHeight: 0 }}>
          <CampaignMap c={c} version={version} selected={selected} targets={marks} onPick={pickProvince} />
          {aim && !blocked && (
            <div className="campaign-aim" role="status">
              <span>
                {CARDS[aim].name}: click a marked province{aim === 'truce' && ' of the rival to swear it with'}.
              </span>
              <button type="button" className="cmd" onClick={cancelAim}>
                Cancel
              </button>
            </div>
          )}
          {notice && (
            <div className={`campaign-notice${aim ? ' below' : ''}`} role="status">
              {notice}
            </div>
          )}
          <p className="campaign-help">Drag to pan; scroll or pinch to zoom.</p>
        </div>
        {view ? (
          <ProvincePanel
            view={view}
            pick={pick}
            setPick={setPick}
            onRecruit={(unit, count) => order({ kind: 'recruit', province: view.id, unit, count })}
            onFortify={() => order({ kind: 'fortify', province: view.id })}
            onBuild={() => order({ kind: 'build', province: view.id })}
            onWonder={(age) => order({ kind: 'wonder', province: view.id, age })}
            onPropose={() => view.diplomacy && order({ kind: 'propose', power: view.diplomacy.power })}
            onBreak={() => view.diplomacy && order({ kind: 'breakAlliance', power: view.diplomacy.power })}
            onAskHelp={(ally, help) => order({ kind: 'askHelp', province: view.id, ally, help, escort: pick })}
            onSpy={() => order({ kind: 'spy', to: view.id })}
            onLook={() => order({ kind: 'look', to: view.id })}
            onPeace={(term) => order({ kind: 'makePeace', power: view.ownerId, term })}
            onBreakPeace={() => order({ kind: 'breakPeace', power: view.ownerId })}
            onTrade={(open) => order({ kind: open ? 'trade' : 'endTrade', power: view.ownerId })}
            onAnswer={(accept) => order({ kind: 'answerOffer', power: view.ownerId, accept })}
            attackFrom={attackFrom}
            setAttackFrom={setAttackFrom}
            onAttack={(from) => order({ kind: 'attack', from, to: view.id, army: pick })}
            onRelief={(from, army) => order({ kind: 'relief', to: view.id, from, army })}
            onDeal={(accept) => order({ kind: 'answerDeal', power: view.ownerId, accept })}
          />
        ) : (
          <aside className="province-panel empty">Select a province to see its garrison and what you can do there.</aside>
        )}
      </div>

      {stage.kind === 'report' && <TurnReport c={c} events={stage.events} onClose={() => setStage(currentStage(c))} onAnswer={answerInReport} onDeal={(power, accept) => answerInReport(power, accept, true)} />}
      {stage.kind === 'card' && (
        <CardChoice key={`${c.cards!.offers.length} ${stage.hand.join()}`} offer={stage.offer} hand={stage.hand} onTake={(choice, drop) => order({ kind: 'takeCard', choice, drop })} />
      )}
      {stage.kind === 'prompt' && (
        <BattlePrompt
          c={c}
          battle={stage.battle}
          odds={stage.odds}
          onFight={() => {
            fights.current += 1;
            setFight({ start: battleSetup(c, stage.battle), id: fights.current });
          }}
          onAuto={() => reach(autoBattle(c))}
        />
      )}
      {stage.kind === 'result' && <BattleResultCard report={stage.report} onContinue={() => reach(proceed(c))} />}
      {stage.kind === 'over' && <CampaignOver outcome={stage.outcome} standings={endedByScore(c) ? standings(c) : null} onNew={onNew} onQuit={onQuit} />}
      {menu && <CampaignMenu c={c} onClose={() => setMenu(false)} onQuit={onQuit} />}
    </div>
  );
}

function CampaignMenu({ c, onClose, onQuit }: { c: Campaign; onClose: () => void; onQuit: () => void }) {
  const [status, setStatus] = useState<{ text: string; warn: boolean } | null>(null);
  const save = () => {
    try {
      writeCampaignSave(saveCampaign(c), saveLine(c));
      setStatus({ text: `Saved: ${saveLine(c)}.`, warn: false });
    } catch (e) {
      setStatus({ text: (e as Error).message, warn: true });
    }
  };
  return (
    <div
      className="menu-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="campaign-menu-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="menu-card">
        <h1 id="campaign-menu-title">World Campaign</h1>
        <p className="menu-sub">{saveLine(c)}</p>
        <button className="primary menu-wide" onClick={onClose} autoFocus>
          Resume
        </button>
        <div className="menu-group">
          <button className="cmd menu-wide" onClick={save}>
            Save the campaign
          </button>
          <button className="cmd menu-wide" onClick={() => downloadText(campaignFileName(c), saveCampaign(c))}>
            Download save file
          </button>
          <p className="menu-note">The campaign also saves itself after every order you give and every battle.</p>
        </div>
        <button className="link menu-quit" onClick={onQuit}>
          Quit to the start screen
        </button>
        {status && (
          <p className={`menu-status ${status.warn ? 'warn-text' : ''}`} role="status">
            {status.text}
          </p>
        )}
      </div>
    </div>
  );
}
