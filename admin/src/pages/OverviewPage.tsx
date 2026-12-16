import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { BarList, ColumnChart } from '../charts.tsx';
import { compact, ErrorNote, formatNumber, useLoad, useTitle } from '../lib.tsx';

const RANGES = [7, 30, 90] as const;

/** The numbers: one headline, a row of tiles, then each daily series in its own chart. */
export default function OverviewPage() {
  useTitle('Overview');
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const stats = useLoad(() => api.stats(days), String(days));
  const data = stats.data;

  return (
    <div className="page">
      <header className="page-head">
        <h1>Overview</h1>
        <div className="segmented" role="group" aria-label="Date range">
          {RANGES.map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
              Last {n} days
            </button>
          ))}
        </div>
      </header>

      {stats.error !== null && !data && <ErrorNote error={stats.error} onRetry={stats.reload} />}
      {!data && stats.loading && <p className="muted" role="status">Loading…</p>}

      {data && (
        <div className={stats.loading ? 'refreshing' : undefined}>
          <section className="hero-card" aria-label="Memorials">
            <div className="hero-main">
              <p className="hero-label">Total memorials</p>
              <p className="hero-value">{formatNumber(data.totals.memorials)}</p>
            </div>
            <dl className="hero-breakdown">
              <div className="hero-stat">
                <dt>In the parks</dt>
                <dd>{formatNumber(data.totals.public)}</dd>
              </div>
              <div className="hero-stat">
                <dt>Unlisted</dt>
                <dd>{formatNumber(data.totals.unlisted)}</dd>
              </div>
              <div className="hero-stat">
                <dt>Family only</dt>
                <dd>{formatNumber(data.totals.familyOnly)}</dd>
              </div>
            </dl>
          </section>

          <section className="tiles" aria-label="Totals">
            <Tile label="Accounts" value={data.totals.accounts} note={data.totals.blocked ? `${formatNumber(data.totals.blocked)} blocked` : undefined} />
            <Tile label="Lights" value={data.totals.lights} />
            <Tile label="Messages" value={data.totals.messages} note={data.totals.heldMessages ? `${formatNumber(data.totals.heldMessages)} held` : undefined} />
            <Tile label="Offerings" value={data.totals.sampaguita + data.totals.favourite} note={`${formatNumber(data.totals.sampaguita)} sampaguita`} />
            <Tile label="Shares" value={data.totals.shares} />
            <Tile label="Reminders on" value={data.totals.reminders} />
            <Link to="/review" className="tile tile-link">
              <span className="tile-head">
                <span className="tile-label">To review</span>
                <span className="tile-arrow" aria-hidden="true">→</span>
              </span>
              <span className="tile-value">{formatNumber(data.totals.openReports + data.totals.pending + data.totals.heldPhotos + data.totals.heldMessages)}</span>
              <span className="muted">{formatNumber(data.totals.openReports)} reports · open queue</span>
            </Link>
            <Link to="/parks" className="tile tile-link">
              <span className="tile-head">
                <span className="tile-label">Parks</span>
                <span className="tile-arrow" aria-hidden="true">→</span>
              </span>
              <span className="tile-value tile-word">{data.totals.parkLayout === 'island' ? 'Island parks' : 'Province parks'}</span>
              <span className="muted">{data.totals.closedParks ? `${formatNumber(data.totals.closedParks)} closed` : 'All open'}</span>
            </Link>
          </section>

          <h2 className="section-title">Each day, Manila time</h2>
          <section className="chart-grid">
            <ColumnChart title="New memorials" unit="memorials" days={data.days} values={data.series.memorials} />
            <ColumnChart title="New accounts" unit="accounts" days={data.days} values={data.series.accounts} />
            <ColumnChart title="Lights" unit="lights" days={data.days} values={data.series.lights} />
            <ColumnChart title="Messages" unit="messages" days={data.days} values={data.series.messages} />
            <ColumnChart title="Shares" unit="shares" days={data.days} values={data.series.shares} />
          </section>

          <h2 className="section-title">Memorials now</h2>
          <section className="chart-grid">
            <BarList
              title="By state"
              rows={[
                { label: 'Published', value: data.totals.published },
                { label: 'Waiting for review', value: data.totals.pending },
                { label: 'Taken down', value: data.totals.hidden },
              ]}
            />
            <BarList
              title="Published, by who can see them"
              rows={[
                { label: 'Public', value: data.totals.public },
                { label: 'Unlisted', value: data.totals.unlisted },
                { label: 'Family only', value: data.totals.familyOnly },
              ]}
            />
          </section>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: number; note?: string | undefined }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value" title={formatNumber(value)}>{compact(value)}</span>
      {note && <span className="muted">{note}</span>}
    </div>
  );
}
