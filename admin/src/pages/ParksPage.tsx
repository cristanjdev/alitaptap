import { useId, useState } from 'react';
import { getPlace, ISLAND_PARKS, parkName, PLACES, type ParkLayout } from '../../../shared/places.ts';
import type { ParkList } from '../../../shared/types.ts';
import { api, errorText } from '../api.ts';
import { ErrorNote, formatNumber, useLoad, useTitle } from '../lib.tsx';

const GROUP_LABEL: Record<string, string> = { luzon: 'Luzon', visayas: 'Visayas', mindanao: 'Mindanao' };

const LAYOUTS: { value: ParkLayout; title: string; hint: string }[] = [
  { value: 'province', title: 'One park per province', hint: '101 parks: every province and Metro Manila city, plus abroad.' },
  { value: 'island', title: 'Three island parks', hint: 'Luzon, Visayas and Mindanao, plus one for abroad and no place.' },
];

/**
 * Superadmins choose the park layout and close parks to new lanterns. Every memorial keeps a
 * lantern in both layouts, so switching moves nobody; a closed park keeps its lanterns, and
 * new ones wait until it opens. Public pages catch up within a minute.
 */
export default function ParksPage() {
  useTitle('Parks');
  const parks = useLoad(() => api.parks(), 'parks');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const filterId = useId();
  const list = parks.data;

  const run = async (key: string, action: () => Promise<ParkList>, done: string) => {
    setBusy(key);
    setNotice('');
    try {
      parks.set(await action());
      setNotice(done);
    } catch (cause) {
      setNotice(errorText(cause));
    } finally {
      setBusy(null);
    }
  };

  const term = filter.trim().toLowerCase();
  const known = list?.layout === 'island' ? ISLAND_PARKS : PLACES;
  const order = (code: string) => known.findIndex((p) => p.code === code);
  const shown = (list?.parks ?? [])
    .toSorted((a, b) => order(a.code) - order(b.code))
    .filter((p) => {
      if (statusFilter === 'open' && !p.open) return false;
      if (statusFilter === 'closed' && p.open) return false;
      return !term || (parkName(p.code) ?? p.code).toLowerCase().includes(term);
    });
  const closed = list?.parks.filter((p) => !p.open).length ?? 0;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Parks</h1>
          <p className="muted">Changes reach the public pages within a minute.</p>
        </div>
      </header>
      <p className="notice" role="status" aria-live="polite">{notice}</p>
      {parks.error !== null && !list && <ErrorNote error={parks.error} onRetry={parks.reload} />}
      {!list && parks.loading && <p className="muted" role="status">Loading…</p>}
      {list && (
        <>
          <fieldset className="layouts" disabled={busy !== null}>
            <legend className="label">Layout</legend>
            {LAYOUTS.map((layout) => {
              const active = list.layout === layout.value;
              return (
                <label key={layout.value} className={active ? 'layout active' : 'layout'}>
                  <input
                    type="radio"
                    name="park-layout"
                    className="sr-only"
                    value={layout.value}
                    checked={active}
                    onChange={() => void run('layout', () => api.setLayout(layout.value), `Switched to ${layout.title.toLowerCase()}.`)}
                  />
                  <span className="layout-text">
                    <span className="layout-head">
                      <strong>{layout.title}</strong>
                      {active && <span className="badge badge-published">Active</span>}
                    </span>
                    <span className="muted small">{layout.hint}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Open and closed</h2>
                <p className="muted">
                  A closed park keeps its lanterns but hangs no new ones; new memorials wait and hang oldest first when it opens.{' '}
                  <strong>{closed === 0 ? 'All parks are open.' : `${closed} ${closed === 1 ? 'park is' : 'parks are'} closed.`}</strong>
                </p>
              </div>
              <div className="segmented" role="group" aria-label="Filter parks by status">
                {(['all', 'open', 'closed'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={statusFilter === status}
                    onClick={() => setStatusFilter(status)}
                  >
                    {status === 'all' ? 'All' : status === 'open' ? 'Open' : `Closed (${closed})`}
                  </button>
                ))}
              </div>
            </div>
            {list.layout === 'province' && (
              <div className="parks-search">
                <label className="sr-only" htmlFor={filterId}>Find a park</label>
                <input
                  id={filterId}
                  type="search"
                  placeholder="Find a province or city park…"
                  value={filter}
                  maxLength={40}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </div>
            )}
            {shown.length === 0 && <p className="empty">No parks match that filter.</p>}
            <ul className="park-list">
              {shown.map((park) => {
                const name = parkName(park.code) ?? park.code;
                const group = list.layout === 'province' ? getPlace(park.code)?.group : null;
                return (
                  <li key={park.code} className={park.open ? 'park' : 'park closed'}>
                    <label className="park-toggle">
                      <input
                        type="checkbox"
                        role="switch"
                        className="sr-only"
                        checked={park.open}
                        disabled={busy !== null}
                        onChange={(event) =>
                          void run(park.code, () => api.setParkOpen(park.code, event.target.checked), `${name} is ${event.target.checked ? 'open' : 'closed'} now.`)
                        }
                      />
                      <span className="park-info">
                        <span className="park-name">{name}</span>
                        <span className="muted small">
                          {[group ? GROUP_LABEL[group] : null, `${formatNumber(park.lanterns)} ${park.lanterns === 1 ? 'lantern' : 'lanterns'}`].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="park-ctrl">
                        <span className="park-state">{park.open ? 'Open' : 'Closed'}</span>
                        <span className="park-switch" aria-hidden="true" />
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
