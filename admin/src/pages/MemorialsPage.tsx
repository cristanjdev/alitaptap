import { Link } from 'react-router';
import { PLACES } from '../../../shared/places.ts';
import { SelectPicker } from '../../../src/components/SelectPicker.tsx';
import { api } from '../api.ts';
import {
  formatDate,
  formatNumber,
  ListCard,
  PageHeader,
  place,
  SearchBox,
  SPECIES_LABEL,
  STATUS_LABEL,
  StatusBadge,
  useFilters,
  useMore,
  useTitle,
  VISIBILITY_LABEL,
  VISIBILITY_SHORT,
} from '../lib.tsx';

const COLUMNS = [
  { label: 'Memorial' },
  { label: 'Status' },
  { label: 'Visibility' },
  { label: 'Owner' },
  { label: 'Lights', num: true },
  { label: 'Reports', num: true },
  { label: 'Created' },
];

const options = (all: string, labels: Record<string, string>) => [{ value: '', label: all }, ...Object.entries(labels).map(([value, label]) => ({ value, label }))];

/** Every memorial, newest first, searchable by name or link name, filtered by status, visibility and place. */
export default function MemorialsPage() {
  useTitle('Memorials');
  const filters = useFilters(['q', 'status', 'visibility', 'place']);
  const { values, set } = filters;
  const list = useMore((cursor) => api.memorials({ ...values, cursor }), filters.key);

  return (
    <div className="page">
      <PageHeader title="Memorials" note="Search or filter every memorial, newest first.">
        {filters.active && (
          <button type="button" className="btn" onClick={filters.clear}>
            Clear filters
          </button>
        )}
      </PageHeader>
      <ListCard
        list={list}
        columns={COLUMNS}
        noun={['memorial', 'memorials']}
        empty="No memorials match."
        tools={
          <>
            <SearchBox value={values.q} onChange={(v) => set('q', v)} label="Search memorials" placeholder="Pet name or link name" maxLength={80} />
            <SelectPicker value={values.status} onChange={(v) => set('status', v)} ariaLabel="Status" options={options('All statuses', STATUS_LABEL)} />
            <SelectPicker value={values.visibility} onChange={(v) => set('visibility', v)} ariaLabel="Visibility" options={options('Any visibility', VISIBILITY_LABEL)} />
            <SelectPicker
              value={values.place}
              onChange={(v) => set('place', v)}
              ariaLabel="Place"
              searchable
              searchPlaceholder="Search place…"
              options={[{ value: '', label: 'All places' }, ...PLACES.map((p) => ({ value: p.code, label: p.name }))]}
            />
          </>
        }
      >
        {(m) => (
          <tr key={m.id}>
            <td data-primary="true">
              <Link to={`/memorials/${m.id}`} className="row-link">
                {m.photo ? <img src={m.photo} alt="" width={36} height={36} loading="lazy" /> : <span className="thumb-empty" aria-hidden="true">{m.name.charAt(0)}</span>}
                <span>
                  <strong>{m.name}</strong>
                  <span className="muted">{SPECIES_LABEL[m.species]} · {place(m.place)}</span>
                </span>
              </Link>
            </td>
            <td data-label="Status"><StatusBadge status={m.status} /></td>
            <td data-label="Visibility">{VISIBILITY_SHORT[m.visibility]}</td>
            <td data-label="Owner">
              <span className="cell">
                {m.owner.id ? <Link to={`/accounts/${m.owner.id}`}>{m.owner.email ?? 'Account'}</Link> : <span className="muted">Sample</span>}
                {m.owner.blocked && <span className="badge badge-hidden">Blocked</span>}
              </span>
            </td>
            <td data-label="Lights" className="num">{formatNumber(m.lights)}</td>
            <td data-label="Reports" className="num">{m.openReports ? <span className="badge badge-pending">{m.openReports}</span> : <span className="muted">0</span>}</td>
            <td data-label="Created" className="nowrap">{formatDate(m.createdAt)}</td>
          </tr>
        )}
      </ListCard>
    </div>
  );
}
