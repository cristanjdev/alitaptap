import { useEffect, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SelectPicker } from '../../../src/components/SelectPicker.tsx';
import { api } from '../api.ts';
import { ErrorNote, formatDate, formatDateTime, formatNumber, useMore, useTitle } from '../lib.tsx';

/**
 * Accounts, newest first. Addresses show masked; the search takes a whole address or an
 * account id, so a masked address can't be guessed letter by letter.
 */
export default function AccountsPage() {
  useTitle('Accounts');
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const blocked = params.get('blocked') ?? '';
  const [typed, setTyped] = useState(q);
  const list = useMore((cursor) => api.accounts({ q, blocked, cursor }), params.toString());
  const ids = { q: useId(), blocked: useId() };

  useEffect(() => {
    const timer = setTimeout(() => {
      if (typed.trim() !== q) set('q', typed.trim());
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

  function set(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  const hasFilters = Boolean(q || blocked);
  const clearFilters = () => {
    setTyped('');
    setParams({}, { replace: true });
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Accounts</h1>
          <p className="muted">Addresses stay masked until revealed with a reason.</p>
        </div>
        {hasFilters && (
          <button type="button" className="btn btn-small" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </header>
      <div className="filter-bar">
        <div className="filters filters-2">
          <div className="field">
            <label className="label" htmlFor={ids.q}>Search</label>
            <input id={ids.q} type="search" placeholder="Full email address or account id" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={120} />
          </div>
          <div className="field">
            <label className="label" htmlFor={ids.blocked}>Show</label>
            <SelectPicker
              id={ids.blocked}
              value={blocked}
              onChange={(v) => set('blocked', v)}
              ariaLabel="Show"
              options={[
                { value: '', label: 'All accounts' },
                { value: 'yes', label: 'Blocked only' },
                { value: 'no', label: 'Not blocked' },
              ]}
            />
          </div>
        </div>
      </div>

      {list.error !== null && <ErrorNote error={list.error} onRetry={list.reload} />}
      <div className={list.loading && list.items.length ? 'table-wrap refreshing' : 'table-wrap'}>
        <table className="data responsive-table">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col" className="num">Memorials</th>
              <th scope="col" className="num">Family of</th>
              <th scope="col">Joined</th>
              <th scope="col">Last signed in</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((a) => (
              <tr key={a.id}>
                <td data-primary="true">
                  <Link to={`/accounts/${a.id}`} className="primary-link">{a.email}</Link>
                  {a.blocked && <span className="badge badge-hidden">Blocked</span>}
                </td>
                <td data-label="Memorials" className="num">{formatNumber(a.memorials)}</td>
                <td data-label="Family of" className="num">{formatNumber(a.familyOf)}</td>
                <td data-label="Joined" className="nowrap">{formatDate(a.createdAt)}</td>
                <td data-label="Last signed in" className="nowrap">{formatDateTime(a.lastSignInAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.loading && list.items.length === 0 && <p className="empty">
            {q ? 'No account has exactly this email address or id.' : 'No accounts match.'}
          </p>}
      </div>
      <div className="list-foot">
        {list.loading && <p className="muted" role="status">Loading…</p>}
        {list.hasMore && !list.loading && (
          <button type="button" className="btn" onClick={list.more}>
            Show more
          </button>
        )}
      </div>
    </div>
  );
}
