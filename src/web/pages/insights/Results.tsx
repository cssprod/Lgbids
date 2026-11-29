import { Link } from 'react-router-dom';
import type { ResultsInsights } from '../../../shared/schemas.js';
import { useFormat, useResource } from '../../hooks.js';
import { ApplicationChip } from '../../components/status.js';
import { Empty, ErrorBox, Loading, Section } from '../../components/ui.js';
import { formatMoney } from '../../format.js';

function pct(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—';
  return `${Math.round(ratio * 100)}%`;
}

function diffLabel(d: number | null): string {
  if (d === null || !Number.isFinite(d)) return '—';
  const sign = d > 0 ? '+' : '';
  return `${sign}${d.toFixed(1)}%`;
}

/** Results / Win-Loss tab (Wave 3): tracks submitted, won, lost bids, win rate, and bid price variance. */
export function ResultsTab() {
  const fmt = useFormat();
  const res = useResource<ResultsInsights>('/api/insights/results');

  if (res.loading && !res.data) return <Loading label="Loading bid results…" />;
  if (res.error && !res.data) return <ErrorBox message={res.error} onRetry={res.reload} />;
  const data = res.data;
  if (!data || data.submitted === 0) {
    return (
      <Empty title="No submitted bid results yet." action={<Link to="/applications" className="btn btn-primary">View applications</Link>}>
        <p>Once you submit bids and record Won or Not awarded outcomes, your win rate, contract value won, and price comparisons appear here.</p>
      </Empty>
    );
  }

  return (
    <div className="stack">
      <ul className="tiles" aria-label="Win and loss summary">
        <li>
          <div className="tile">
            <span className="tile-value">{data.submitted}</span>
            <span className="tile-label">Submitted</span>
          </div>
        </li>
        <li>
          <div className="tile tile-good">
            <span className="tile-value">{data.won}</span>
            <span className="tile-label">Won</span>
          </div>
        </li>
        <li>
          <div className="tile">
            <span className="tile-value">{data.lost}</span>
            <span className="tile-label">Not awarded</span>
          </div>
        </li>
        <li>
          <div className={`tile ${data.awaiting > 0 ? 'tile-warn' : ''}`}>
            <span className="tile-value">{data.awaiting}</span>
            <span className="tile-label">Awaiting result</span>
          </div>
        </li>
        <li>
          <div className="tile tile-info">
            <span className="tile-value">{pct(data.winRate)}</span>
            <span className="tile-label">Win rate ({data.decided} decided)</span>
          </div>
        </li>
        <li>
          <div className="tile">
            <span className="tile-value">{formatMoney(data.valueWon, true)}</span>
            <span className="tile-label">Value won (CAD)</span>
          </div>
        </li>
      </ul>

      <div className="two-col">
        <Section title="By buyer">
          {data.byBuyer.length === 0 ? (
            <p className="muted small">No buyer history yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Buyer</th>
                    <th scope="col" className="num">Submitted</th>
                    <th scope="col" className="num">Won</th>
                    <th scope="col" className="num">Lost</th>
                    <th scope="col" className="num">Win rate</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byBuyer.map((b) => {
                    const decided = b.won + b.lost;
                    return (
                      <tr key={b.key}>
                        <td>{b.label}</td>
                        <td className="num">{b.submitted}</td>
                        <td className="num">{b.won}</td>
                        <td className="num">{b.lost}</td>
                        <td className="num">{decided > 0 ? pct(b.won / decided) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="By notice type">
          {data.byType.length === 0 ? (
            <p className="muted small">No notice type breakdown yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Notice type</th>
                    <th scope="col" className="num">Submitted</th>
                    <th scope="col" className="num">Won</th>
                    <th scope="col" className="num">Lost</th>
                    <th scope="col" className="num">Win rate</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byType.map((t) => {
                    const decided = t.won + t.lost;
                    return (
                      <tr key={t.key}>
                        <td>{t.label}</td>
                        <td className="num">{t.submitted}</td>
                        <td className="num">{t.won}</td>
                        <td className="num">{t.lost}</td>
                        <td className="num">{decided > 0 ? pct(t.won / decided) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>

      <Section title="Submitted & decided bids">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Bid</th>
                <th scope="col">Buyer</th>
                <th scope="col">Result</th>
                <th scope="col">Closed</th>
                <th scope="col" className="num">Your bid</th>
                <th scope="col" className="num">Winning price</th>
                <th scope="col" className="num">Diff</th>
              </tr>
            </thead>
            <tbody>
              {data.recent.map((row) => (
                <tr key={row.applicationId}>
                  <td>
                    <Link to={`/applications/${row.applicationId}`} className="strong">
                      {row.title}
                    </Link>
                  </td>
                  <td>{row.buyer}</td>
                  <td>
                    <ApplicationChip status={row.status} />
                  </td>
                  <td className="muted small">{row.closesAt ? fmt.date(row.closesAt) : '—'}</td>
                  <td className="num">{row.yourPrice !== null ? formatMoney(row.yourPrice, true) : '—'}</td>
                  <td className="num">
                    {row.winningPrice !== null ? formatMoney(row.winningPrice, true) : '—'}
                    {row.winner && row.status === 'lost' ? <div className="muted small">{row.winner}</div> : null}
                  </td>
                  <td className={`num ${row.differencePct !== null && row.differencePct > 0 ? 'text-warn' : ''}`}>{diffLabel(row.differencePct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
