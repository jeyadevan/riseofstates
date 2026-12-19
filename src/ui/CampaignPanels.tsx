import { useState } from 'react';
import { reliefNeed, rescueSide } from '../campaign/battle';
import { CONVOY_TROOPS, CONVOY_WAGONS, DISTRUST_TURNS, MAX_CARDS, RESCUE_SHARE, SCORE_ELEVATOR, SCORE_PER_AGE, SCORE_PER_BUILT, SCORE_PER_REGION, SCORE_PER_WONDER, SCORE_PROVINCE, WONDER_TURNS } from '../campaign/config';
import type { BattleReport } from '../campaign/flow';
import { CAMPAIGN_UNITS, type Army, type Campaign, type CampaignEvent, type CampaignUnit, type CardKind, type CardOffer, type Deal, type DealKind, type Help, type PeaceTerm, type PendingBattle } from '../campaign/types';
import { armySize } from '../campaign/army';
import { CARDS } from '../campaign/cards';
import { dealOf } from '../campaign/deals';
import { humanPower, treatyWith } from '../campaign/diplomacy';
import { acceptWhy, validateCampaignCommand } from '../campaign/rules';
import type { Standing } from '../campaign/score';
import type { CardView, ProvinceView, ReadyFrom, RegionView, TopBar, WonderRow } from '../campaign/view';
import { powerColor } from '../render/colors';
import { AGE_NAMES, SPY_MISSION_SIGHT, SPY_MISSION_SPIES, SPY_RAID_SPIES, UNIT_DEFS } from '../sim/config';
import type { Age } from '../sim/types';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "1st", "2nd", "3rd", "4th": a place in the standings (at most seven powers). */
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
/** The colour of `power`, or of free land when it is the militia. */
const colourIn = (c: Campaign, power: number) => powerColor(c.powers[power]?.free ? -1 : power).fill;
/** The spy side's count, spelled out for the prompt (a figure past the list reads as one). */
const SPY_COUNT_WORDS: Record<number, string> = { 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten' };

/** "3 Spearmen", "2 Archers", "5 Light Infantry": a count of a unit kind by its age's name. */
export function unitCount(n: number, name: string): string {
  if (n === 1 || /(Infantry|Artillery)$/.test(name)) return `${n} ${name}`;
  return `${n} ${name.endsWith('man') ? `${name.slice(0, -3)}men` : `${name}s`}`;
}

/** `onStep` gets the change (-1 or +1): the owner applies it to its latest state, so quick clicks add up. */
function Stepper({ value, min, max, label, onStep }: { value: number; min: number; max: number; label: string; onStep: (delta: number) => void }) {
  return (
    <span className="stepper">
      <button type="button" className="cmd" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onStep(-1)}>
        −
      </button>
      <span className="stepper-value">{value}</span>
      <button type="button" className="cmd" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onStep(1)}>
        +
      </button>
    </span>
  );
}

/** Every living power's score, best first. */
function Standings({ rows }: { rows: Standing[] }) {
  return (
    <ol className="standings">
      {rows.map((r) => (
        <li key={r.id} className={r.you ? 'you' : undefined}>
          <span className="power-dot" style={{ background: powerColor(r.id).fill }} />
          <span className="standings-name">
            {r.name}
            {r.you && ' (you)'}
          </span>
          <span className="standings-land">{plural(r.provinces, 'province')}</span>
          <span className="standings-score">{r.score}</span>
        </li>
      ))}
    </ol>
  );
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Amber Vale: you hold 3 of 4.", or who holds it all. */
function regionLine(r: RegionView): string {
  if (!r.holder) return `${r.name}: you hold ${r.held} of ${r.of}.`;
  return `${r.name}: ${r.holder.you ? 'you hold' : `${r.holder.name} holds`} all ${r.of}.`;
}

/** What the list says of a wonder: whose it is, the work left, or what it needs. */
function wonderStatus(w: WonderRow): string {
  if (!w.holder) return w.needs ? `Needs the ${w.needs} Age` : `Unclaimed, costs ${w.cost}`;
  const who = w.holder.you ? 'You' : w.holder.name;
  return w.left > 0 ? `${who}, ${plural(w.left, 'turn')} left` : w.holder.you ? `You, in ${w.place}` : who;
}

export function CampaignTopBar({
  bar,
  inert = false,
  onResearch,
  onEndTurn,
  onMenu,
  onCard,
}: {
  bar: TopBar;
  /** Out of reach while a dialog is open. */
  inert?: boolean;
  onResearch: () => void;
  onEndTurn: () => void;
  onMenu: () => void;
  /** Plays a card from your hand, or (one for a province) starts choosing where. */
  onCard: (card: CardView) => void;
}) {
  return (
    <header className="campaign-bar" inert={inert}>
      <div className="campaign-bar-info">
        <div className="campaign-turn">{bar.limit ? `Turn ${bar.turn} of ${bar.limit.turns}` : `Turn ${bar.turn}`}</div>
        {bar.limit && (
          <details className="campaign-score">
            <summary>{`Score ${bar.limit.score}, ${ordinal(bar.limit.place)} of ${bar.limit.standings.length}`}</summary>
            <div className="campaign-score-card">
              <Standings rows={bar.limit.standings} />
              <p className="province-hint">
                The highest score after turn {bar.limit.turns} wins. A province scores {SCORE_PROVINCE[1]}, one with a rare good {SCORE_PROVINCE[2]}, a capital {SCORE_PROVINCE[3]}, and each age
                you reach {SCORE_PER_AGE}. Each level a province is built up adds {SCORE_PER_BUILT}
                {bar.regions.length > 0 && `, and holding a whole region ${SCORE_PER_REGION}`}.
                {bar.wonders.length > 0 && ` Finished wonders score too: each wonder ${SCORE_PER_WONDER}, the Orbital Elevator ${SCORE_ELEVATOR}.`}
              </p>
            </div>
          </details>
        )}
        {bar.regions.length > 0 && (
          <details className="campaign-score">
            <summary>{`Regions ${bar.regions.filter((r) => r.holder?.you).length} of ${bar.regions.length}`}</summary>
            <div className="campaign-score-card">
              <ul className="regions">
                {bar.regions.map((r) => (
                  <li key={r.name} className={r.holder?.you ? 'you' : undefined}>
                    <span className="region-name">{r.name}</span>
                    <span className="region-held">{r.holder && !r.holder.you ? `${r.holder.name} holds it` : `${r.held} of ${r.of}`}</span>
                    <span className="region-bonus">{sentence(r.bonus)}</span>
                  </li>
                ))}
              </ul>
              <p className="province-hint">Hold every province of a region for its bonus. Select a province to see its region on the map.</p>
            </div>
          </details>
        )}
        {bar.wonders.length > 0 && (
          <details className="campaign-score">
            <summary>{`Wonders ${bar.wonders.filter((w) => w.holder?.you && w.left === 0).length} of ${bar.wonders.length}`}</summary>
            <div className="campaign-score-card">
              <ul className="regions">
                {bar.wonders.map((w) => (
                  <li key={w.name} className={w.holder?.you ? 'you' : undefined}>
                    <span className="region-name">{w.name}</span>
                    <span className="region-held">{wonderStatus(w)}</span>
                    <span className="region-bonus">{sentence(w.effect)}</span>
                  </li>
                ))}
              </ul>
              <p className="province-hint">There is one of each, for whoever starts it first. Select a province of yours, not a capital, to raise one. Taking a province takes its wonder.</p>
            </div>
          </details>
        )}
        {bar.cards && (
          <details className="campaign-score">
            <summary>{`Cards ${bar.cards.hand.length} of ${bar.cards.most}`}</summary>
            <div className="campaign-score-card">
              <ul className="cards">
                {bar.cards.hand.map((h, i) => (
                  <li key={i}>
                    <span className="region-name">{h.name}</span>
                    <button
                      type="button"
                      className="cmd"
                      aria-label={`Play ${h.name}`}
                      disabled={h.why !== null}
                      onClick={(e) => {
                        e.currentTarget.closest('details')?.removeAttribute('open');
                        onCard(h);
                      }}
                    >
                      Play
                    </button>
                    <span className="region-bonus">{h.text}</span>
                    {h.why && <span className="recruit-why">{h.why}</span>}
                  </li>
                ))}
              </ul>
              <p className="province-hint">
                {bar.cards.hand.length === 0 && 'You have no cards yet. '}
                The first time you take a province with a rare good, a capital, or the last of a whole region, you choose a card. Play one a turn.
              </p>
            </div>
          </details>
        )}
        <div className="campaign-treasury" title="Treasury, and what your provinces pay at the start of each turn">
          <span className="campaign-treasury-sum">{bar.treasury}</span> Treasury <span className="campaign-income">+{bar.income}</span>
        </div>
        <div className="campaign-age">{bar.ageName} Age</div>
        {bar.nextAge ? (
          <button className="cmd" onClick={onResearch} disabled={!bar.nextAge.ok} title={bar.nextAge.ok ? undefined : 'Not enough Treasury'}>
            Research the {bar.nextAge.name} Age ({bar.nextAge.cost})
          </button>
        ) : (
          <span className="campaign-note">The last age</span>
        )}
        {bar.nextAge && !bar.nextAge.ok && bar.nextAge.rounds !== null && (
          <span className="campaign-note">
            Next age in {bar.nextAge.rounds} {bar.nextAge.rounds === 1 ? 'round' : 'rounds'}
          </span>
        )}
        <span className="campaign-attack">{bar.attackUsed ? "This turn's attack is used" : 'One attack this turn'}</span>
        {bar.skipBonus > 0 && (
          <span className="campaign-note" title="Paid if you end the turn without attacking. It grows for up to three turns in a row.">
            {`No attack: +${bar.skipBonus}`}
          </span>
        )}
        {bar.trade && (
          <span className="campaign-note" title="What your trade route pays each turn, part of your income.">
            {`Trade with ${bar.trade.with}: +${bar.trade.pays}`}
          </span>
        )}
        {bar.allies.length > 0 && (
          <span className="campaign-allies">
            Allies:
            {bar.allies.map((a) => (
              <span key={a.id} className="campaign-ally">
                <span className="power-dot" style={{ background: powerColor(a.id).fill }} /> {a.name}
              </span>
            ))}
          </span>
        )}
      </div>
      <div className="campaign-bar-actions">
        <button className="primary" onClick={onEndTurn}>
          End Turn
        </button>
        <button className="cmd" onClick={onMenu}>
          Menu
        </button>
      </div>
    </header>
  );
}

function RecruitLine({ row, onRecruit }: { row: ProvinceView['recruit'][number]; onRecruit: (k: CampaignUnit, n: number) => void }) {
  const [n, setN] = useState(1);
  const count = Math.max(1, Math.min(n, Math.max(1, row.most)));
  return (
    <li className="recruit-row">
      <span className="recruit-name">{row.name}</span>
      <span className="recruit-cost">{row.cost} each</span>
      <Stepper value={count} min={1} max={Math.max(1, row.most)} label={row.name} onStep={(d) => setN((v) => Math.max(1, Math.min(Math.max(1, row.most), v + d)))} />
      <button type="button" className="cmd" disabled={row.most < 1} onClick={() => onRecruit(row.kind, count)}>
        Recruit
      </button>
      {row.why && <span className="recruit-why">{row.why}</span>}
    </li>
  );
}

/**
 * Choose one of your provinces next to this one and its ready units, then
 * send them: to attack another power's province (with the province's stored
 * wagons), or as a relief column to a province warned of attack.
 */
function MarchSection({
  title,
  action,
  note,
  stores,
  attack,
  pick,
  setPick,
  attackFrom,
  setAttackFrom,
  onAttack,
}: {
  title: string;
  /** The button's words. */
  action: string;
  /** A line above the button, if any. */
  note: string | null;
  /** Whether the chosen province's stored wagons go along (an attack). */
  stores: boolean;
  attack: { from: ReadyFrom[]; why: string | null };
  pick: Army;
  setPick: (a: Army | ((a: Army) => Army)) => void;
  attackFrom: number;
  setAttackFrom: (id: number) => void;
  onAttack: (from: number) => void;
}) {
  // the chosen province, or the first when the choice is not (or no longer) among them
  const from = attack.from.find((f) => f.id === attackFrom) ?? attack.from[0];
  return (
    <div className="province-attack">
      <h3 className="province-head">{title}</h3>
      {attack.why !== null || !from ? (
        <p className="recruit-why">{attack.why}</p>
      ) : (
        <>
          {attack.from.length > 1 ? (
            <div className="attack-from">
              <span className="province-line">From</span>
              {attack.from.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="cmd"
                  aria-pressed={f.id === from.id}
                  onClick={() => {
                    if (f.id === from.id) return;
                    setAttackFrom(f.id);
                    setPick({});
                  }}
                >
                  {f.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="province-line">From {from.name}</p>
          )}
          {stores && from.stores > 0 && <p className="province-hint">{from.stores === 1 ? `The supply wagon stored in ${from.name} goes with this attack.` : `The ${from.stores} supply wagons stored in ${from.name} go with this attack.`}</p>}
          <ul className="garrison">
            {from.units.map((u) => (
              <li key={u.kind} className="garrison-row">
                <span className="garrison-name">{u.name}</span>
                <Stepper
                  value={pick[u.kind] ?? 0}
                  min={0}
                  max={u.ready}
                  label={u.name}
                  onStep={(d) => setPick((p) => ({ ...p, [u.kind]: Math.max(0, Math.min(u.ready, (p[u.kind] ?? 0) + d)) }))}
                />
                <span className="garrison-ready">of {u.ready}</span>
              </li>
            ))}
          </ul>
          {note && <p className="province-hint">{note}</p>}
          <button type="button" className="primary" disabled={armySize(pick) === 0} onClick={() => onAttack(from.id)}>
            {action}
          </button>
        </>
      )}
    </div>
  );
}

/** A province warned of attack (yours or an ally's): send a relief column from a neighbour of yours, and fight the rescue yourself. Its picks are its own. */
function RescueSection({ view, relief, onRelief }: { view: ProvinceView; relief: NonNullable<ProvinceView['relief']>; onRelief: (from: number, army: Army) => void }) {
  const [pick, setPick] = useState<Army>({});
  const [from, setFrom] = useState(-1);
  const need = armySize(pick) > 0 ? String(reliefNeed(pick)) : 'half';
  return (
    <MarchSection
      title="Rescue"
      action="Start the rescue"
      note={`Fight it yourself: bring ${need} of the soldiers you send into ${view.name} within 20:00. Win, and ${relief.attacker}'s attack is broken.`}
      stores={false}
      attack={relief}
      pick={pick}
      setPick={setPick}
      attackFrom={from}
      setAttackFrom={setFrom}
      onAttack={(id) => onRelief(id, pick)}
    />
  );
}

export function ProvincePanel({
  view,
  pick,
  setPick,
  onRecruit,
  onFortify,
  onBuild,
  onWonder,
  onPropose,
  onBreak,
  onAskHelp,
  onSpy,
  onLook,
  onPeace,
  onBreakPeace,
  onTrade,
  onAnswer,
  attackFrom,
  setAttackFrom,
  onAttack,
  onRelief,
  onDeal,
}: {
  view: ProvinceView;
  pick: Army;
  setPick: (a: Army | ((a: Army) => Army)) => void;
  onRecruit: (k: CampaignUnit, n: number) => void;
  onFortify: () => void;
  /** Raises this province of yours a level. */
  onBuild: () => void;
  /** Starts the wonder of this age here. */
  onWonder: (age: Age) => void;
  onPropose: () => void;
  onBreak: () => void;
  /** Asks the chosen ally for help; the escort is the units chosen in the garrison (`pick`). */
  onAskHelp: (ally: number, help: Help) => void;
  /** Sends a spy into this province (another power's). */
  onSpy: () => void;
  /** Spies on this province (another power's): its garrison now, as a report. */
  onLook: () => void;
  /** Proposes peace to this province's owner on `term`. */
  onPeace: (term: PeaceTerm) => void;
  onBreakPeace: () => void;
  /** Opens (or closes) a trade route with this province's owner. */
  onTrade: (open: boolean) => void;
  /** Accepts or declines the owner's standing offer of peace. */
  onAnswer: (accept: boolean) => void;
  /** Accepts (pays) or turns down the owner's standing deal. */
  onDeal: (accept: boolean) => void;
  /** The province of yours chosen to attack this one from (another power's). */
  attackFrom: number;
  setAttackFrom: (id: number) => void;
  /** Attacks this province from `from` with the units chosen (`pick`). */
  onAttack: (from: number) => void;
  /** Sends a relief column of `army` from `from` to this province, warned of attack. */
  onRelief: (from: number, army: Army) => void;
}) {
  const colour = powerColor(view.ownerId);
  return (
    <aside className="province-panel" aria-label={`${view.name}, ${view.owner}`}>
      <h2 className="province-name">{view.name}</h2>
      <p className="province-owner">
        <span className="power-dot" style={{ background: colour.fill }} /> {view.owner}, {view.level === 'Province' ? 'a province' : view.level === 'Capital' ? 'the capital' : 'a rare site'}
        {view.relation === 'ally' && ', your ally'}
        {view.relation === 'peace' && ', at peace with you'}
      </p>
      {view.threat && <p className="province-threat">{view.threat}</p>}
      {view.ownerId < 0 && <p className="province-line">No power rules it. A local militia guards it, and never attacks.</p>}
      {view.nation && <p className="province-line">{`${view.nation.name}: ${view.nation.power.charAt(0).toLowerCase()}${view.nation.power.slice(1)}`}</p>}
      {view.growth && <p className="province-line">{`Level ${view.growth.level} of ${view.growth.most}${view.growth.earns === null ? '' : `, earns ${view.growth.earns} a turn`}`}</p>}
      {view.region && (
        <p className="province-line">
          <span className="region-line">{regionLine(view.region)}</span> {sentence(view.region.bonus)}
          {view.region.holder?.you ? '.' : ' for whoever holds it all.'}
        </p>
      )}
      {view.wonder && (
        <p className="province-line">
          <span className="region-line">{view.wonder.name}</span>
          {view.wonder.left > 0 ? `, being built: done in ${plural(view.wonder.left, 'turn')}. ` : '. '}
          {sentence(view.wonder.effect)}
          {view.wonder.left > 0 ? ' once it stands.' : '.'}
        </p>
      )}
      {view.good && <p className="province-line">Rare good: {view.good}</p>}
      <p className="province-line">{view.forts === null ? 'Forts unknown' : view.forts === 0 ? 'No forts' : plural(view.forts, 'fort')}{view.mine && ', at most 3'}</p>
      {view.stores > 0 && <p className="province-line">Stores: {plural(view.stores, 'supply wagon')}, for the next attack from here</p>}
      {view.truce > 0 && <p className="province-line">{`Truce: it makes no move against you for ${plural(view.truce, 'turn')}. Attacking it ends the truce.`}</p>}
      {view.pact && <p className="province-line">{`In a pact with ${view.pact.partner} against ${view.pact.against}. Peace or an alliance with ${view.owner} ends it.`}</p>}
      {view.diplomacy && (
        <div className="province-diplomacy">
          <button type="button" className="cmd" disabled={view.diplomacy.why !== null} onClick={view.diplomacy.action === 'propose' ? onPropose : onBreak}>
            {view.diplomacy.action === 'propose' ? 'Propose an alliance' : 'Break the alliance'}
          </button>
          {view.diplomacy.why && <span className="recruit-why">{view.diplomacy.why}</span>}
          {view.diplomacy.action === 'break' && <span className="province-hint">If you break it, no power will make peace or ally with you for {DISTRUST_TURNS} turns.</span>}
        </div>
      )}
      {view.offer && (
        <div className="province-diplomacy">
          <p className="province-line">{view.offer.text}</p>
          <button type="button" className="cmd" disabled={view.offer.why !== null} onClick={() => onAnswer(true)}>
            Accept
          </button>
          <button type="button" className="cmd" onClick={() => onAnswer(false)}>
            Decline
          </button>
          {view.offer.why && <span className="recruit-why">{view.offer.why}</span>}
        </div>
      )}
      {view.deal && (
        <div className="province-diplomacy">
          <p className="province-line">{view.deal.text}</p>
          <DealButtons kind={view.deal.kind} why={view.deal.why} onAnswer={onDeal} />
        </div>
      )}
      {view.peace?.state === 'war' && (
        <div className="province-diplomacy">
          {view.peace.terms.map((t) => (
            <button key={t.term} type="button" className="cmd" disabled={t.why !== null} onClick={() => onPeace(t.term)}>
              {t.label}
            </button>
          ))}
          {[...new Set(view.peace.terms.map((t) => t.why).filter((w) => w !== null))].map((w) => (
            <span key={w} className="recruit-why">
              {w}
            </span>
          ))}
          {view.trade && <span className="province-hint">At peace, you can open a trade route with {view.owner}.</span>}
        </div>
      )}
      {view.trade && view.trade.state !== 'war' && (
        <div className="province-diplomacy">
          <p className="province-line">
            {view.trade.state === 'open' ? `You trade with ${view.owner}: ` : 'A trade route would pay: '}
            {`you ${view.trade.pays} a turn, ${view.owner} ${view.trade.theirs}.`}
            {view.trade.goods.length > 0 && ` It has ${view.trade.goods.join(', ')}, which you lack.`}
          </p>
          <button type="button" className="cmd" disabled={view.trade.why !== null} onClick={() => onTrade(view.trade?.state !== 'open')}>
            {view.trade.state === 'open' ? 'Close the trade route' : 'Open a trade route'}
          </button>
          {view.trade.why && <span className="recruit-why">{view.trade.why}</span>}
        </div>
      )}
      {view.peace?.state === 'peace' && (
        <div className="province-diplomacy">
          <p className="province-line">{view.peace.line}</p>
          {view.peace.ending ? (
            <p className="province-line">{view.peace.ending}</p>
          ) : (
            <>
              <button type="button" className="cmd" disabled={view.peace.why !== null} onClick={onBreakPeace}>
                Break the peace
              </button>
              {view.peace.why && <span className="recruit-why">{view.peace.why}</span>}
              <span className="province-hint">If you break it, no power will make peace or ally with you for {DISTRUST_TURNS} turns.</span>
            </>
          )}
        </div>
      )}

      <h3 className="province-head">Garrison</h3>
      {view.sight === 'border' && <p className="province-line">{view.band === 'No troops' ? 'No troops' : `${view.band} (kinds unknown)`}</p>}
      {view.sight === 'far' && <p className="province-line">Troops unknown: too far to see</p>}
      {view.sight === 'full' && view.garrison.length === 0 && <p className="province-line">No troops.</p>}
      <ul className="garrison">
        {view.garrison.map((u) => (
          <li key={u.kind} className="garrison-row">
            <span className="garrison-name">{u.name}</span>
            {view.mine ? (
              <>
                <Stepper
                  value={pick[u.kind] ?? 0}
                  min={0}
                  max={u.ready}
                  label={u.name}
                  onStep={(d) => setPick((p) => ({ ...p, [u.kind]: Math.max(0, Math.min(u.ready, (p[u.kind] ?? 0) + d)) }))}
                />
                <span className="garrison-ready">of {u.ready}</span>
                {u.ready + u.duty < u.count && <span className="garrison-fresh">({u.count - u.ready - u.duty} moved or new)</span>}
                {u.duty > 0 && <span className="garrison-fresh">({u.duty} on convoy duty)</span>}
              </>
            ) : (
              <span className="garrison-count">{u.count}</span>
            )}
          </li>
        ))}
      </ul>
      {view.report && <ReportBlock report={view.report} />}
      {view.mine && view.garrison.length > 0 && <p className="province-hint">Choose units, then click a neighbour: one of yours to move there, a marked one to attack, or select an enemy province to attack it from its panel.</p>}

      {view.mine && (
        <>
          <h3 className="province-head">Recruit</h3>
          <ul className="recruits">
            {view.recruit.map((r) => (
              <RecruitLine key={r.kind} row={r} onRecruit={onRecruit} />
            ))}
          </ul>
        </>
      )}
      {view.attack && (
        <MarchSection
          title="Attack"
          action={`Attack ${view.name}`}
          note={null}
          stores
          attack={view.attack}
          pick={pick}
          setPick={setPick}
          attackFrom={attackFrom}
          setAttackFrom={setAttackFrom}
          onAttack={onAttack}
        />
      )}
      {view.relief && <RescueSection key={view.id} view={view} relief={view.relief} onRelief={onRelief} />}
      {view.help && <HelpForm help={view.help} escort={armySize(pick)} onAskHelp={onAskHelp} />}
      {view.look && (
        <div className="province-spy">
          <button type="button" className="cmd" disabled={!view.look.ok} onClick={onLook}>
            Spy on it ({view.look.price})
          </button>
          {!view.look.ok && <span className="recruit-why">{view.look.reason}</span>}
          <span className="province-hint">Shows its garrison now. Does not use your attack.</span>
        </div>
      )}
      {view.spy && (
        <div className="province-spy">
          <button type="button" className="cmd" disabled={!view.spy.ok} onClick={onSpy}>
            Send a spy to overthrow ({view.spy.price})
          </button>
          {!view.spy.ok && <span className="recruit-why">{view.spy.reason}</span>}
          <span className="province-hint">Your one attack this turn. A won mission makes {view.name} yours.</span>
        </div>
      )}
      {view.growth?.next && (
        <div className="province-fortify">
          <button type="button" className="cmd" disabled={view.growth.next.why !== null} onClick={onBuild}>
            {`Build up (${view.growth.next.cost})`}
          </button>
          <span className="province-gain">{`+${view.growth.next.income} a turn, +${view.growth.next.defence}% defence, +${view.growth.next.score} score`}</span>
          {view.growth.next.why && <span className="recruit-why">{view.growth.next.why}</span>}
        </div>
      )}
      {view.fortify && (
        <div className="province-fortify">
          <button type="button" className="cmd" disabled={view.fortify.why !== null} onClick={onFortify}>
            Fortify ({view.fortify.cost})
          </button>
          {view.fortify.why && <span className="recruit-why">{view.fortify.why}</span>}
        </div>
      )}
      {view.raise.length > 0 && <RaiseWonder rows={view.raise} onWonder={onWonder} />}
    </aside>
  );
}

/** The wonders that can be raised in this province, or why none can now. */
function RaiseWonder({ rows, onWonder }: { rows: ProvinceView['raise']; onWonder: (age: Age) => void }) {
  // one reason for them all is said once
  const all = rows.every((r) => r.why === rows[0]?.why) ? (rows[0]?.why ?? null) : null;
  return (
    <section className="province-wonders" aria-label="Raise a wonder">
      <h3 className="province-head">Raise a wonder</h3>
      <ul className="recruits">
        {rows.map((r) => (
          <li key={r.age} className="recruit-row">
            <span className="recruit-name">{r.name}</span>
            <button type="button" className="cmd" aria-label={`Build the ${r.name} for ${r.cost}`} disabled={r.why !== null} onClick={() => onWonder(r.age)}>
              Build ({r.cost})
            </button>
            <span className="region-bonus province-gain">{`${sentence(r.effect)}, +${r.score} score`}</span>
            {all === null && r.why && <span className="recruit-why">{r.why}</span>}
          </li>
        ))}
      </ul>
      {all && <p className="recruit-why">{all}</p>}
      <p className="province-hint">Takes {WONDER_TURNS} turns. If the province falls first, the work is lost.</p>
    </section>
  );
}

/** Asking an ally for help: which ally, supplies or troops, with the units chosen above as the escort. */
function HelpForm({ help, escort, onAskHelp }: { help: NonNullable<ProvinceView['help']>; escort: number; onAskHelp: (ally: number, help: Help) => void }) {
  const ready = help.allies.filter((a) => a.why === null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [kind, setKind] = useState<Help>('supplies');
  const ally = ready.find((a) => a.id === chosen)?.id ?? ready[0]?.id ?? null;
  return (
    <section className="province-help" aria-label="Ask an ally for help">
      <h3 className="province-head">Ask an ally for help</h3>
      {help.convoy && <p className="province-line">{help.convoy}</p>}
      {help.allies.length === 0 ? (
        <p className="province-hint">
          You have no allies yet. Select a rival's province and propose an alliance. An ally can send supplies or troops, and you fight a rescue battle if they are ambushed on the way.
        </p>
      ) : help.why ? (
        // the convoy bound here already says why no other can come
        !help.convoy && <p className="recruit-why">{help.why}</p>
      ) : (
        <>
          <div role="radiogroup" aria-label="Ally">
            {help.allies.map((a) => (
              <label key={a.id} className={`choice ${a.id === ally ? 'on' : ''}`}>
                <input type="radio" name="helpAlly" value={a.id} checked={a.id === ally} disabled={a.why !== null} onChange={() => setChosen(a.id)} />
                <span className="choice-name">
                  <span className="power-dot" style={{ background: powerColor(a.id).fill }} /> {a.name}
                </span>
                <span className="choice-note">{a.why ?? 'Ready to help'}</span>
              </label>
            ))}
          </div>
          <div role="radiogroup" aria-label="Help">
            {(['supplies', 'troops'] as const).map((k) => (
              <label key={k} className={`choice ${k === kind ? 'on' : ''}`}>
                <input type="radio" name="helpKind" value={k} checked={k === kind} onChange={() => setKind(k)} />
                <span className="choice-name">{k === 'supplies' ? 'Supplies' : 'Troops'}</span>
                <span className="choice-note">{k === 'supplies' ? `${CONVOY_WAGONS} supply wagons` : `A general and up to ${CONVOY_TROOPS} soldiers`}</span>
              </label>
            ))}
          </div>
          <p className="province-hint">
            Escort: the units chosen above ({escort}). The convoy arrives next turn. If an enemy next door ambushes it, you fight a rescue battle to bring it through.
          </p>
          <button type="button" className="cmd" disabled={ally === null} onClick={() => ally !== null && onAskHelp(ally, kind)}>
            Send for help
          </button>
        </>
      )}
    </section>
  );
}

/** What the player last saw in an enemy province, dated. */
function ReportBlock({ report }: { report: NonNullable<ProvinceView['report']> }) {
  const ago = report.ago === 0 ? 'this turn' : report.ago === 1 ? '1 turn ago' : `${report.ago} turns ago`;
  return (
    <div className="province-report">
      <p className="province-line report-date">
        As seen on turn {report.round} ({ago})
      </p>
      {report.units.length === 0 ? (
        <p className="province-line">No troops then</p>
      ) : (
        <ul className="garrison">
          {report.units.map((u) => (
            <li key={u.kind} className="garrison-row">
              <span className="garrison-name">{u.name}</span>
              <span className="garrison-count">{u.count}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="province-line">{report.forts === 0 ? 'No forts then' : `${plural(report.forts, 'fort')} then`}</p>
    </div>
  );
}

function ArmyList({ army, age }: { army: Army; age: Age }) {
  const kinds = CAMPAIGN_UNITS.filter((k) => (army[k] ?? 0) > 0);
  if (kinds.length === 0) return <p className="province-line">No troops</p>;
  return (
    <ul className="army-list">
      {kinds.map((k) => (
        <li key={k}>{unitCount(army[k] ?? 0, UNIT_DEFS[k].names[age])}</li>
      ))}
    </ul>
  );
}

/** Two cards, one to keep; with a full hand, for one in it. */
export function CardChoice({ offer, hand, onTake }: { offer: CardOffer; hand: CardKind[]; onTake: (choice: 0 | 1 | -1, drop?: number) => void }) {
  const full = hand.length >= MAX_CARDS;
  const [drop, setDrop] = useState<number | null>(null);
  return (
    <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="card-title">
      <div className="menu-card campaign-card">
        <h1 id="card-title">Choose a card</h1>
        <p className="menu-sub">{offer.why}</p>
        {full && (
          <fieldset className="start-field">
            <legend>Your hand is full. Choose a card to give up for the new one:</legend>
            {hand.map((k, i) => (
              <label key={i} className={`choice ${i === drop ? 'on' : ''}`}>
                <input type="radio" name="dropCard" value={i} checked={i === drop} onChange={() => setDrop(i)} />
                <span className="choice-name">{CARDS[k].name}</span>
                <span className="choice-note">{CARDS[k].text}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="card-pair">
          {offer.pick.map((k, i) => (
            <button key={k} type="button" className="card-pick" disabled={full && drop === null} autoFocus={!full && i === 0} onClick={() => onTake(i as 0 | 1, drop ?? undefined)}>
              <span className="card-name">{CARDS[k].name}</span>
              <span className="card-text">{CARDS[k].text}</span>
              <span className="card-keep">Keep this card</span>
            </button>
          ))}
        </div>
        <button type="button" className="link" onClick={() => onTake(-1)}>
          Take neither
        </button>
      </div>
    </div>
  );
}

export function BattlePrompt({ c, battle, odds, onFight, onAuto }: { c: Campaign; battle: PendingBattle; odds: number; onFight: () => void; onAuto: () => void }) {
  const att = c.powers[battle.attacker]!;
  const def = c.powers[battle.defender]!;
  const to = c.provinces[battle.to]!;
  const youAttack = att.ai === null;
  const yours = youAttack ? odds : 1 - odds;
  if (battle.kind === 'spy') {
    return (
      <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="prompt-title">
        <div className="menu-card campaign-card">
          {youAttack ? (
            <>
              <h1 id="prompt-title">Spy mission in {to.name}</h1>
              <p className="menu-sub">Sabotage {to.name} and capture it within 20:00.</p>
            </>
          ) : (
            <>
              <h1 id="prompt-title">Enemy spies in {to.name}</h1>
              <p className="menu-sub">
                {att.name}'s spies are hiding in {to.name}. Only your soldiers within {SPY_MISSION_SIGHT} tiles can see them; your city and forts cannot. Hold out for 20:00, or
                catch every spy.
              </p>
            </>
          )}
          <div className="prompt-sides">
            <section>
              <h2>
                <span className="power-dot" style={{ background: powerColor(att.id).fill }} /> {att.name}
              </h2>
              <p className="province-line">{SPY_COUNT_WORDS[youAttack ? SPY_MISSION_SPIES : SPY_RAID_SPIES]} spies and a hideout</p>
              <p className="province-line">{youAttack ? 'Turned soldiers become yours' : 'Soldiers they turn become theirs'}</p>
            </section>
            <section>
              <h2>
                <span className="power-dot" style={{ background: colourIn(c, def.id) }} /> {def.name}
              </h2>
              <p className="province-line">
                Defending, {AGE_NAMES[def.age]} Age, {to.forts === 0 ? 'no forts' : plural(to.forts, 'fort')}
              </p>
              <ArmyList army={to.garrison} age={def.age} />
            </section>
          </div>
          <p className="prompt-odds">Your chance by auto-resolve: {Math.round(100 * yours)}%</p>
          <div className="prompt-actions">
            <button className="primary" onClick={onFight} autoFocus>
              Fight
            </button>
            <button className="cmd" onClick={onAuto}>
              Auto-resolve
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (battle.kind === 'rescue' && battle.rescue!.help === 'relief') {
    // the player's own tactic: fought, never auto-resolved
    const column = battle.rescue!.troops;
    return (
      <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="prompt-title">
        <div className="menu-card campaign-card">
          <h1 id="prompt-title">Relief of {to.name}</h1>
          <p className="menu-sub">
            Bring {reliefNeed(column)} of {armySize(column)} soldiers into {to.name} within 20:00.
          </p>
          <div className="prompt-sides">
            <section>
              <h2>
                <span className="power-dot" style={{ background: powerColor(att.id).fill }} /> {att.name}
              </h2>
              <p className="province-line">Its vanguard, {AGE_NAMES[att.age]} Age</p>
              <ArmyList army={battle.army} age={att.age} />
            </section>
            <section>
              <h2>
                <span className="power-dot" style={{ background: colourIn(c, def.id) }} /> {def.name}
              </h2>
              <p className="province-line">Your relief column, {AGE_NAMES[def.age]} Age</p>
              <ArmyList army={column} age={def.age} />
            </section>
          </div>
          <div className="prompt-actions">
            <button className="primary" onClick={onFight} autoFocus>
              Fight
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (battle.kind === 'rescue') {
    const cargo = battle.rescue!;
    const goal =
      cargo.help === 'supplies'
        ? `Bring ${Math.ceil(RESCUE_SHARE * cargo.wagons)} of ${cargo.wagons} wagons to ${to.name} within 20:00.`
        : `Bring the general to ${to.name} within 20:00.`;
    return (
      <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="prompt-title">
        <div className="menu-card campaign-card">
          <h1 id="prompt-title">Ambush near {to.name}</h1>
          <p className="menu-sub">{goal}</p>
          <div className="prompt-sides">
            <section>
              <h2>
                <span className="power-dot" style={{ background: powerColor(att.id).fill }} /> {att.name}
              </h2>
              <p className="province-line">Ambushing, {AGE_NAMES[att.age]} Age</p>
              <ArmyList army={battle.army} age={att.age} />
            </section>
            <section>
              <h2>
                <span className="power-dot" style={{ background: colourIn(c, def.id) }} /> {def.name}
              </h2>
              <p className="province-line">
                Escorting {c.powers[cargo.ally]!.name}'s convoy{cargo.help === 'supplies' ? ` of ${plural(cargo.wagons, 'wagon')}` : ''}, {AGE_NAMES[def.age]} Age
              </p>
              <ArmyList army={rescueSide(battle)} age={def.age} />
            </section>
          </div>
          <p className="prompt-odds">Your chance by auto-resolve: {Math.round(100 * yours)}%</p>
          <div className="prompt-actions">
            <button className="primary" onClick={onFight} autoFocus>
              Fight
            </button>
            <button className="cmd" onClick={onAuto}>
              Auto-resolve
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="prompt-title">
      <div className="menu-card campaign-card">
        <h1 id="prompt-title">{youAttack ? `Attack on ${to.name}` : `${att.name} attacks ${to.name}`}</h1>
        <p className="menu-sub">{youAttack ? 'Take the city within 40:00.' : 'Hold the city for 30:00.'}</p>
        <div className="prompt-sides">
          <section>
            <h2>
              <span className="power-dot" style={{ background: powerColor(att.id).fill }} /> {att.name}
            </h2>
            <p className="province-line">Attacking, {AGE_NAMES[att.age]} Age</p>
            <ArmyList army={battle.army} age={att.age} />
          </section>
          <section>
            <h2>
              <span className="power-dot" style={{ background: colourIn(c, def.id) }} /> {def.name}
            </h2>
            <p className="province-line">
              Defending, {AGE_NAMES[def.age]} Age, {to.forts === 0 ? 'no forts' : plural(to.forts, 'fort')}
            </p>
            <ArmyList army={to.garrison} age={def.age} />
          </section>
        </div>
        <p className="prompt-odds">Your chance by auto-resolve: {Math.round(100 * yours)}%</p>
        <div className="prompt-actions">
          <button className="primary" onClick={onFight} autoFocus>
            Fight
          </button>
          <button className="cmd" onClick={onAuto}>
            Auto-resolve
          </button>
        </div>
      </div>
    </div>
  );
}

export function BattleResultCard({ report, onContinue }: { report: BattleReport; onContinue: () => void }) {
  return (
    <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="result-title">
      <div className="menu-card campaign-card">
        <h1 id="result-title">{report.youWon ? 'Victory' : 'Defeat'}</h1>
        <p className="menu-sub">{report.fought ? 'Fought' : 'Auto-resolved'}</p>
        <p className="result-headline">{report.headline}</p>
        <div className="prompt-sides">
          {report.sides.map((s, i) => {
            const kinds = CAMPAIGN_UNITS.filter((k) => (s.before[k] ?? 0) > 0);
            return (
              <section key={i}>
                <h2>
                  <span className="power-dot" style={{ background: powerColor(s.power).fill }} /> {i === 0 ? report.attacker : report.defender}
                </h2>
                {kinds.length === 0 ? (
                  <p className="province-line">No troops</p>
                ) : (
                  <table className="result-table">
                    <thead>
                      <tr>
                        <th scope="col">Unit</th>
                        <th scope="col">{i === 0 || report.rescue ? 'Sent' : 'Held'}</th>
                        <th scope="col">Lost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {kinds.map((k) => (
                        <tr key={k}>
                          <td>{UNIT_DEFS[k].names[s.age]}</td>
                          <td className="num">{s.before[k]}</td>
                          <td className="num">{(s.before[k] ?? 0) - (s.after[k] ?? 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            );
          })}
        </div>
        {report.spy && (
          <p className="province-line">
            Turned soldiers now holding {report.province}:{' '}
            {CAMPAIGN_UNITS.filter((k) => (report.spy!.turned[k] ?? 0) > 0)
              .map((k) => unitCount(report.spy!.turned[k] ?? 0, UNIT_DEFS[k].names[report.sides[0]!.age]))
              .join(', ')}
            .
          </p>
        )}
        {report.rescue?.help === 'supplies' && (
          <p className="province-line">
            Stores in {report.province}: {plural(report.rescue.stores, 'supply wagon')}.
          </p>
        )}
        {report.changes.length > 0 && (
          <ul className="result-changes">
            {report.changes.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        )}
        <button className="primary menu-wide" onClick={onContinue} autoFocus>
          Continue
        </button>
      </div>
    </div>
  );
}

/** Accept and Decline under a rival's deal (Pay and Refuse for a demand); Accept is disabled, with the reason, when it would be refused. */
function DealButtons({ kind, why, onAnswer }: { kind: DealKind; why: string | null; onAnswer: (accept: boolean) => void }) {
  return (
    <span className="report-answer">
      <button type="button" className="cmd" disabled={why !== null} onClick={() => onAnswer(true)}>
        {kind === 'demand' ? 'Pay' : 'Accept'}
      </button>
      <button type="button" className="cmd" onClick={() => onAnswer(false)}>
        {kind === 'demand' ? 'Refuse' : 'Decline'}
      </button>
      {why && <span className="recruit-why">{why}</span>}
    </span>
  );
}

/** What came of a rival's deal the player answered (or let lapse). */
function dealOutcome(c: Campaign, e: CampaignEvent): string {
  if (e.deal === 'trade') return c.routes.includes(e.power) ? 'Trade route opened.' : 'Declined.';
  if (e.deal === 'alliance') return c.allies.includes(e.power) ? 'Alliance made.' : 'Declined.';
  return c.powers[e.power]!.quietUntil > e.round ? 'Paid.' : 'Refused.';
}

/** Accept and Decline under an offer of peace in the turn report; Accept is disabled, with the reason, when it would be refused. */
function OfferAnswer({ c, power, onAnswer }: { c: Campaign; power: number; onAnswer: (power: number, accept: boolean) => void }) {
  const check = validateCampaignCommand(c, humanPower(c), { kind: 'answerOffer', power, accept: true });
  return (
    <span className="report-answer">
      <button type="button" className="cmd" disabled={!check.ok} onClick={() => onAnswer(power, true)}>
        Accept
      </button>
      <button type="button" className="cmd" onClick={() => onAnswer(power, false)}>
        Decline
      </button>
      {!check.ok && <span className="recruit-why">{check.reason}</span>}
    </span>
  );
}

/** Under a rival's deal in the turn report: its buttons while it stands, what came of it once answered (nothing for a power fallen since). */
function DealLine({ c, e, onDeal }: { c: Campaign; e: CampaignEvent; onDeal: (power: number, accept: boolean) => void }) {
  const d: Deal | undefined = dealOf(c, e.power);
  if (d && d.kind === e.deal) return <DealButtons kind={d.kind} why={acceptWhy(c, d)} onAnswer={(accept) => onDeal(e.power, accept)} />;
  return c.powers[e.power]?.alive ? <span className="report-answer">{dealOutcome(c, e)}</span> : null;
}

export function TurnReport({
  c,
  events,
  onClose,
  onAnswer,
  onDeal,
}: {
  c: Campaign;
  events: CampaignEvent[];
  onClose: () => void;
  /** Accepts or declines a standing offer of peace. */
  onAnswer: (power: number, accept: boolean) => void;
  /** Accepts (pays) or turns down a rival's standing deal. */
  onDeal: (power: number, accept: boolean) => void;
}) {
  return (
    <div className="menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <div className="menu-card campaign-card">
        <h1 id="report-title">Turn {c.round}</h1>
        <p className="menu-sub">What the other powers did</p>
        <ul className="report-list">
          {events.map((e, i) => (
            <li key={i}>
              <span className="power-dot" style={{ background: colourIn(c, e.power) }} /> {e.text}
              {e.kind === 'peaceOffer' &&
                (c.peaceOffers.includes(e.power) ? (
                  <OfferAnswer c={c} power={e.power} onAnswer={onAnswer} />
                ) : (
                  // answered: what came of it (nothing to say of a power that has fallen since)
                  c.powers[e.power]?.alive && <span className="report-answer">{treatyWith(c, e.power) ? 'Peace made.' : 'Declined.'}</span>
                ))}
              {e.kind === 'deal' && <DealLine c={c} e={e} onDeal={onDeal} />}
            </li>
          ))}
        </ul>
        <button className="primary menu-wide" onClick={onClose} autoFocus>
          Your turn
        </button>
      </div>
    </div>
  );
}

/** `standings`: given when the score after the last turn decided it. */
export function CampaignOver({ outcome, standings = null, onNew, onQuit }: { outcome: 'won' | 'lost'; standings?: Standing[] | null; onNew: () => void; onQuit: () => void }) {
  return (
    <div className="gameover" role="dialog" aria-modal="true" aria-labelledby="over-title">
      <div className="gameover-card">
        <h1 id="over-title">{outcome === 'won' ? 'Victory' : 'Defeat'}</h1>
        {standings ? (
          <>
            <p>The last turn is over. {outcome === 'won' ? 'You have the highest score.' : `${standings[0]?.name} has the highest score.`}</p>
            <Standings rows={standings} />
          </>
        ) : (
          <p>{outcome === 'won' ? 'Every rival power has fallen. The world is yours.' : 'Your capital has fallen. The campaign is lost.'}</p>
        )}
        <button className="primary" onClick={onNew} autoFocus>
          New campaign
        </button>
        <button className="cmd" onClick={onQuit}>
          Back to the start
        </button>
      </div>
    </div>
  );
}
