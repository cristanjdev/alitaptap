import { useState } from 'react';
import { GROVE_SIZE, type ParkList } from '../../../shared/types.ts';
import { getPlace, ISLAND_PARKS, parkName, PLACES, type ParkLayout } from '../../../shared/places.ts';
import { api, errorText } from '../api.ts';
import { ErrorNote, formatNumber, Loading, PageHeader, SearchBox, useKeepFresh, useLoad, useTitle } from '../lib.tsx';

const GROUP_LABEL: Record<string, string> = { luzon: 'Luzon', visayas: 'Visayas', mindanao: 'Mindanao' };

const LAYOUTS: { value: ParkLayout; title: string; hint: string }[] = [
  { value: 'province', title: 'One park per province', hint: '101 parks: every province and Metro Manila city, plus abroad.' },
  { value: 'island', title: 'Three island parks', hint: 'Luzon, Visayas and Mindanao, plus one for abroad and no place.' },
];

const amount = (n: number, one: string, more: string) => `${formatNumber(n)} ${n === 1 ? one : more}`;

/** Its trees, its pets, and the places left in the groves it has. A new grove opens when they are taken. */
function counts({ lanterns, trees, groves }: ParkList['parks'][number]): string[] {
  const pets = amount(lanterns, 'pet', 'pets');
  if (trees === undefined || groves === undefined) return [pets];
  return [amount(trees, 'tree', 'trees'), pets, amount(groves * GROVE_SIZE - lanterns, 'free space', 'free spaces')];
}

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
  const list = parks.data;
  useKeepFresh(parks.reload, busy !== null);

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
      <PageHeader title="Parks" note="Changes reach the public pages within a minute." />
      <p className="notice" role="status" aria-live="polite">{notice}</p>
      {parks.error !== null && !list && <ErrorNote error={parks.error} onRetry={parks.reload} />}
      {!list && parks.loading && <Loading />}
      {list && (
        <>
          <fieldset className="layouts" disabled={busy !== null}>
            <legend>Layout</legend>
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
                  <span className="layout-dot" aria-hidden="true" />
                  <span className="layout-text">
                    <span className="layout-head">
                      <strong>{layout.title}</strong>
                      {active && <span className="badge badge-published">Active</span>}
                    </span>
                    <span className="muted">{layout.hint}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <section className="list-card">
            <div className="panel-head">
              <h2>Open and closed</h2>
              <p className="muted">Closed parks keep their lanterns but take no new ones.</p>
            </div>
            <div className="toolbar">
              {list.layout === 'province' && (
                <SearchBox value={filter} onChange={setFilter} label="Find a park" placeholder="Province or city" maxLength={40} wait={0} />
              )}
              <div className="segmented" role="group" aria-label="Filter parks by status">
                {(
                  [
                    ['all', 'All', list.parks.length],
                    ['open', 'Open', list.parks.length - closed],
                    ['closed', 'Closed', closed],
                  ] as const
                ).map(([status, label, count]) => (
                  <button key={status} type="button" aria-pressed={statusFilter === status} onClick={() => setStatusFilter(status)}>
                    {label} <span className="count">{formatNumber(count)}</span>
                  </button>
                ))}
              </div>
            </div>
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
                        <span className="muted">
                          {[group ? GROUP_LABEL[group] : null, ...counts(park)].filter(Boolean).join(' · ')}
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
