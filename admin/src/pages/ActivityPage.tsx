import { useId } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SelectPicker } from '../../../src/components/SelectPicker.tsx';
import { api } from '../api.ts';
import { describe } from '../history.tsx';
import { ErrorNote, formatDateTime, useMore, useTitle } from '../lib.tsx';

const KINDS = [
  { value: '', label: 'Everything' },
  { value: 'review.', label: 'Review decisions' },
  { value: 'memorial.', label: 'Memorial changes' },
  { value: 'account.', label: 'Account changes' },
  { value: 'account.reveal_email', label: 'Email addresses shown' },
  { value: 'parks.', label: 'Park changes' },
  { value: 'staff.', label: 'Sign-ins and passwords' },
];

/** Everything staff did, newest first. The log cannot be edited or emptied, by anyone. */
export default function ActivityPage() {
  useTitle('Activity log');
  const [params, setParams] = useSearchParams();
  const action = params.get('action') ?? '';
  const log = useMore((cursor) => api.activity({ action, cursor }), action);
  const kindId = useId();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Activity log</h1>
          <p className="muted">Every staff change, with who made it and why. Nobody can edit or delete these entries.</p>
        </div>
        {action && (
          <button type="button" className="btn btn-small" onClick={() => setParams({}, { replace: true })}>
            Show everything
          </button>
        )}
      </header>
      <div className="filter-bar">
        <div className="filters filters-1">
          <div className="field">
            <label className="label" htmlFor={kindId}>Show</label>
            <SelectPicker
              id={kindId}
              value={action}
              onChange={(v) => setParams(v ? { action: v } : {}, { replace: true })}
              ariaLabel="Show"
              options={KINDS}
            />
          </div>
        </div>
      </div>

      {log.error !== null && <ErrorNote error={log.error} onRetry={log.reload} />}
      <div className={log.loading && log.items.length ? 'table-wrap refreshing' : 'table-wrap'}>
        <table className="data responsive-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Who</th>
              <th scope="col">What</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {log.items.map((entry) => {
              const line = describe(entry);
              return (
                <tr key={entry.id}>
                  <td data-label="When" className="nowrap">{formatDateTime(entry.at)}</td>
                  <td data-label="Who">
                    <span>{entry.actor}</span>
                    <span className="badge">{entry.role === 'moderator' ? 'Moderator' : 'Superadmin'}</span>
                  </td>
                  <td data-primary="true">
                    <strong>{line.what}</strong> {line.target && <Link to={line.target.to}>{line.target.label}</Link>}
                  </td>
                  <td data-label="Details" className="muted">{line.detail ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!log.loading && log.items.length === 0 && <p className="empty">Nothing yet.</p>}
      </div>
      <div className="list-foot">
        {log.loading && <p className="muted" role="status">Loading…</p>}
        {log.hasMore && !log.loading && (
          <button type="button" className="btn" onClick={log.more}>
            Show more
          </button>
        )}
      </div>
    </div>
  );
}
