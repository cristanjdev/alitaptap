import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { BarList, ColumnChart } from '../charts.tsx';
import { compact, ErrorNote, formatNumber, Loading, PageHeader, useLoad, useTitle } from '../lib.tsx';

const RANGES = [7, 30, 90] as const;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** The numbers: the main totals, what waits for review, then each daily series in its own chart. */
export default function OverviewPage() {
  useTitle('Overview');
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const stats = useLoad(() => api.stats(days), String(days));
  const data = stats.data;

  return (
    <div className="page">
      <PageHeader title="Overview" note="Totals now and daily activity, in Manila time.">
        <div className="segmented" role="group" aria-label="Date range">
          {RANGES.map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
              {n} days
            </button>
          ))}
        </div>
      </PageHeader>

      {stats.error !== null && <ErrorNote error={stats.error} onRetry={stats.reload} />}
      {!data && stats.loading && <Loading />}

      {data && (
        <div className={stats.loading ? 'stack refreshing' : 'stack'} aria-busy={stats.loading}>
          <section className="stats" aria-label="Totals">
            <Stat label="Memorials" value={data.totals.memorials} added={sum(data.series.memorials)} days={data.days.length} to="/memorials" />
            <Stat label="Accounts" value={data.totals.accounts} added={sum(data.series.accounts)} days={data.days.length} to="/accounts" />
            <Stat label="Lights" value={data.totals.lights} added={sum(data.series.lights)} days={data.days.length} />
            <Stat label="Messages" value={data.totals.messages} added={sum(data.series.messages)} days={data.days.length} />
          </section>

          <div className="split">
            <ColumnChart title="New memorials" unit="memorials" days={data.days} values={data.series.memorials} />
            <section className="panel">
              <div className="panel-head">
                <h2>Needs review</h2>
                <Link to="/review">Open queue</Link>
              </div>
              <dl className="figures">
                <Figure label="Open reports" value={data.totals.openReports} alert />
                <Figure label="Memorials waiting" value={data.totals.pending} alert />
                <Figure label="Photos held" value={data.totals.heldPhotos} alert />
                <Figure label="Messages held" value={data.totals.heldMessages} alert />
              </dl>
            </section>
          </div>

          <section className="grid-2" aria-label="Daily activity">
            <ColumnChart title="New accounts" unit="accounts" days={data.days} values={data.series.accounts} />
            <ColumnChart title="Lights" unit="lights" days={data.days} values={data.series.lights} />
            <ColumnChart title="Messages" unit="messages" days={data.days} values={data.series.messages} />
            <ColumnChart title="Shares" unit="shares" days={data.days} values={data.series.shares} />
          </section>

          <div className="grid-3">
            <BarList
              title="Memorials by status"
              rows={[
                { label: 'Published', value: data.totals.published },
                { label: 'Waiting', value: data.totals.pending },
                { label: 'Taken down', value: data.totals.hidden },
              ]}
            />
            <BarList
              title="Published by visibility"
              rows={[
                { label: 'Public', value: data.totals.public },
                { label: 'Unlisted', value: data.totals.unlisted },
                { label: 'Family only', value: data.totals.familyOnly },
              ]}
            />
            <section className="panel">
              <div className="panel-head">
                <h2>Other totals</h2>
                <Link to="/parks">{data.totals.parkLayout === 'island' ? 'Island parks' : 'Province parks'}</Link>
              </div>
              <dl className="figures">
                <Figure label="Sampaguita" value={data.totals.sampaguita} />
                <Figure label="Favourite offerings" value={data.totals.favourite} />
                <Figure label="Shares" value={data.totals.shares} />
                <Figure label="Date reminders on" value={data.totals.reminders} />
                <Figure label="Blocked accounts" value={data.totals.blocked} />
                <Figure label="Closed parks" value={data.totals.closedParks} />
              </dl>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, added, days, to }: { label: string; value: number; added: number; days: number; to?: string }) {
  const body = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value" title={formatNumber(value)}>{compact(value)}</span>
      <span className={added > 0 ? 'stat-note up' : 'stat-note'}>
        {added > 0 ? `+${formatNumber(added)}` : 'None new'} in {days} days
      </span>
    </>
  );
  return to ? <Link to={to} className="panel stat">{body}</Link> : <div className="panel stat">{body}</div>;
}

function Figure({ label, value, alert }: { label: string; value: number; alert?: boolean }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={alert && value > 0 ? 'alert' : undefined}>{formatNumber(value)}</dd>
    </div>
  );
}
