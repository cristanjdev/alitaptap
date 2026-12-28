import { Link } from 'react-router';
import { SelectPicker } from '../../../src/components/SelectPicker.tsx';
import { api } from '../api.ts';
import { describe } from '../history.tsx';
import { formatDateTime, ListCard, PageHeader, useFilters, useMore, useTitle } from '../lib.tsx';

const KINDS = [
  { value: '', label: 'All activity' },
  { value: 'review.', label: 'Review decisions' },
  { value: 'memorial.', label: 'Memorial changes' },
  { value: 'account.', label: 'Account changes' },
  { value: 'account.reveal_email', label: 'Email addresses shown' },
  { value: 'parks.', label: 'Park changes' },
  { value: 'staff.', label: 'Sign-ins and passwords' },
];

const COLUMNS = [{ label: 'Date' }, { label: 'Staff' }, { label: 'Role' }, { label: 'Action' }, { label: 'Details' }];

/** Everything staff did, newest first. The log cannot be edited or emptied, by anyone. */
export default function ActivityPage() {
  useTitle('Activity log');
  const filters = useFilters(['action']);
  const { action } = filters.values;
  const list = useMore((cursor) => api.activity({ action, cursor }), action);

  return (
    <div className="page">
      <PageHeader title="Activity log" note="Every staff change, with who made it and why.">
        {filters.active && (
          <button type="button" className="btn" onClick={filters.clear}>
            Clear filters
          </button>
        )}
      </PageHeader>
      <ListCard
        list={list}
        columns={COLUMNS}
        noun={['entry', 'entries']}
        empty="No activity yet."
        tools={<SelectPicker value={action} onChange={(v) => filters.set('action', v)} ariaLabel="Kind of activity" options={KINDS} />}
      >
        {(entry) => {
          const line = describe(entry);
          return (
            <tr key={entry.id}>
              <td data-label="Date" className="nowrap">{formatDateTime(entry.at)}</td>
              <td data-label="Staff" className="email">{entry.actor}</td>
              <td data-label="Role">
                <span className="badge">{entry.role === 'moderator' ? 'Moderator' : 'Superadmin'}</span>
              </td>
              <td data-primary="true">
                <strong>{line.what}</strong> {line.target && <Link to={line.target.to}>{line.target.label}</Link>}
              </td>
              <td data-label="Details" className="muted">{line.detail ?? '—'}</td>
            </tr>
          );
        }}
      </ListCard>
    </div>
  );
}
