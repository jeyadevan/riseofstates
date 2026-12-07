import type { HudScore } from '../game/snapshot';
import { palette } from '../render/colors';
import { nationName } from './ResourceBar';

const NUMERAL = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

/** Every nation at a glance: age, share of the land, cities. */
export function Scoreboard({ scores, aside = false }: { scores: HudScore[]; aside?: boolean }) {
  const rows = [...scores].sort((a, b) => b.territoryPct - a.territoryPct);
  return (
    <table className={`scoreboard${aside ? ' aside' : ''}`} aria-label="Nations">
      <tbody>
        {rows.map((s) => (
          <tr key={s.id} className={`${s.you ? 'you' : ''}${s.eliminated ? ' out' : ''}`}>
            <td>
              <span className="score-chip" style={{ background: palette(s.id).fill }} />
            </td>
            <td className="score-name">
              {s.you ? 'You' : s.name}
              <span className="score-nation">{nationName(s.nation)}</span>
            </td>
            <td className="score-age" title={`Age ${s.age + 1} of ${NUMERAL.length}`}>
              {NUMERAL[s.age]}
            </td>
            <td className="score-land" title="Share of all land">
              {s.territoryPct.toFixed(0)}%
            </td>
            <td className="score-cities" title="Cities">
              {s.eliminated ? 'fallen' : `${s.cities} ${s.cities === 1 ? 'city' : 'cities'}`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
