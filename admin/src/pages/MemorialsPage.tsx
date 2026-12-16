import { useEffect, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PLACES } from '../../../shared/places.ts';
import { SelectPicker } from '../../../src/components/SelectPicker.tsx';
import { api } from '../api.ts';
import { ErrorNote, formatDate, formatNumber, place, SPECIES_LABEL, StatusBadge, useMore, useTitle, VISIBILITY_LABEL } from '../lib.tsx';

/** Every memorial, newest first, searchable by name or link name, filtered by state, who sees it and place. */
export default function MemorialsPage() {
  useTitle('Memorials');
  const [params, setParams] = useSearchParams();
  const filter = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    visibility: params.get('visibility') ?? '',
    place: params.get('place') ?? '',
  };
  const [typed, setTyped] = useState(filter.q);
  const list = useMore((cursor) => api.memorials({ ...filter, cursor }), params.toString());
  const ids = { q: useId(), status: useId(), visibility: useId(), place: useId() };

  // Search as you type, after a short pause.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typed.trim() !== filter.q) set('q', typed.trim());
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

  const hasFilters = Boolean(filter.q || filter.status || filter.visibility || filter.place);
  const clearFilters = () => {
    setTyped('');
    setParams({}, { replace: true });
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Memorials</h1>
          <p className="muted">Newest first. Search by name or link name, or filter by state, visibility and place.</p>
        </div>
        {hasFilters && (
          <button type="button" className="btn btn-small" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </header>
      <div className="filter-bar">
        <div className="filters filters-4">
          <div className="field">
            <label className="label" htmlFor={ids.q}>Search</label>
            <input id={ids.q} type="search" placeholder="Pet name or link name" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={80} />
          </div>
          <div className="field">
            <label className="label" htmlFor={ids.status}>State</label>
            <SelectPicker
              id={ids.status}
              value={filter.status}
              onChange={(v) => set('status', v)}
              ariaLabel="State"
              options={[
                { value: '', label: 'Any' },
                { value: 'published', label: 'Published' },
                { value: 'pending', label: 'Waiting for review' },
                { value: 'hidden', label: 'Taken down' },
              ]}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor={ids.visibility}>Who can see it</label>
            <SelectPicker
              id={ids.visibility}
              value={filter.visibility}
              onChange={(v) => set('visibility', v)}
              ariaLabel="Who can see it"
              options={[
                { value: '', label: 'Anyone' },
                ...Object.entries(VISIBILITY_LABEL).map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor={ids.place}>Place</label>
            <SelectPicker
              id={ids.place}
              value={filter.place}
              onChange={(v) => set('place', v)}
              ariaLabel="Place"
              searchable
              searchPlaceholder="Search place…"
              options={[
                { value: '', label: 'Anywhere' },
                ...PLACES.map((p) => ({ value: p.code, label: p.name })),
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
              <th scope="col">Memorial</th>
              <th scope="col">State</th>
              <th scope="col">Who can see it</th>
              <th scope="col">Owner</th>
              <th scope="col" className="num">Lights</th>
              <th scope="col" className="num">Reports</th>
              <th scope="col">Made</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((m) => (
              <tr key={m.id}>
                <td data-primary="true">
                  <Link to={`/memorials/${m.id}`} className="row-link">
                    {m.photo ? <img src={m.photo} alt="" width={36} height={36} loading="lazy" /> : <span className="thumb-empty" aria-hidden="true" />}
                    <span>
                      <strong>{m.name}</strong>
                      <span className="muted">{SPECIES_LABEL[m.species]} · {place(m.place)}</span>
                    </span>
                  </Link>
                </td>
                <td data-label="State"><StatusBadge status={m.status} /></td>
                <td data-label="Visibility">{VISIBILITY_LABEL[m.visibility]}</td>
                <td data-label="Owner">
                  {m.owner.id ? <Link to={`/accounts/${m.owner.id}`}>{m.owner.email ?? 'Account'}</Link> : <span className="muted">Sample</span>}
                  {m.owner.blocked && <span className="badge badge-hidden">Blocked</span>}
                </td>
                <td data-label="Lights" className="num">{formatNumber(m.lights)}</td>
                <td data-label="Reports" className="num">{m.openReports ? <span className="badge badge-pending">{m.openReports}</span> : '—'}</td>
                <td data-label="Made" className="nowrap">{formatDate(m.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.loading && list.items.length === 0 && <p className="empty">No memorials match.</p>}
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
