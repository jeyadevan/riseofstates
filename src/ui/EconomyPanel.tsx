import type { HudEconomy, HudLedgerRow } from '../game/snapshot';

const LABEL: Record<string, string> = { food: 'Food', timber: 'Timber', metal: 'Metal', knowledge: 'Knowledge', oil: 'Oil' };
/** Oil stays out of the ledger until the Industrial Age, as it does in the bar. */
const OIL_AGE = 5;

function Rate({ row }: { row: HudLedgerRow }) {
  const lost = Math.max(0, row.raw - Math.max(row.cap, row.effective));
  return (
    <td
      className={`ledger-rate${lost > 0 ? ' over' : ''}`}
      title={
        [row.camps > 0 ? `${Math.round(row.camps)} a minute from trading camps, outside the limit` : '', lost > 0 ? `${Math.round(lost)} a minute gathered over the limit is lost` : '']
          .filter(Boolean)
          .join('; ') || undefined
      }
    >
      +{Math.round(row.effective + row.camps)}
      <span className="ledger-cap">/{row.cap}</span>
    </td>
  );
}

/**
 * The economy at a glance: what is banked, what comes in each minute against
 * its limit, and who is working where (working / places at each kind of site).
 */
export function EconomyPanel({ e, age, onClose }: { e: HudEconomy; age: number; onClose: () => void }) {
  const rows = e.rows.filter((r) => r.key !== 'oil' || age >= OIL_AGE || r.stored > 0);
  return (
    <aside className="ledger" aria-label="Economy">
      <div className="research-head">
        <h2>Economy</h2>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <table className="ledger-table">
        <thead>
          <tr>
            <th scope="col">Resource</th>
            <th scope="col" className="num">
              Stock
            </th>
            <th scope="col" className="num" title="Banked each minute, of the limit">
              Per min
            </th>
            <th scope="col">Workers</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={`ledger-row res-${row.key}`}>
              <th scope="row">{LABEL[row.key]}</th>
              <td className="num">{Math.floor(row.stored)}</td>
              <Rate row={row} />
              <td className="ledger-sources">
                {row.sources.map((s) => (
                  <span key={s.name} className={`ledger-source${s.sites === 0 ? ' none' : s.working < s.slots ? ' room' : ''}`} title={`${s.name}: ${s.sites}, ${s.working} at work of ${s.slots} places`}>
                    <span className="ledger-source-name">{s.name}</span>
                    {s.sites === 0 ? (
                      <span className="ledger-count">none</span>
                    ) : (
                      <span className="ledger-count">
                        {s.working}
                        <span className="ledger-of">/{s.slots}</span>
                      </span>
                    )}
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ledger-foot">
        <span className={e.idle > 0 ? 'ledger-idle' : undefined}>
          {e.idle} of {e.citizens} citizens idle
        </span>
        {e.idle > 0 && (
          <>
            {' '}
            (<kbd>.</kbd> finds one)
          </>
        )}
        {e.traders > 0 && (
          <span>
            ; {e.trading} of {e.traders} traders on a route
          </span>
        )}
      </p>
    </aside>
  );
}
