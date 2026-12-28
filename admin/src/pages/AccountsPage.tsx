import { Link } from 'react-router';
import { SelectPicker } from '../../../src/components/SelectPicker.tsx';
import { api } from '../api.ts';
import { formatDate, formatDateTime, formatNumber, ListCard, PageHeader, SearchBox, useFilters, useMore, useTitle } from '../lib.tsx';

const COLUMNS = [
  { label: 'Account' },
  { label: 'Status' },
  { label: 'Memorials', num: true },
  { label: 'Family of', num: true },
  { label: 'Joined' },
  { label: 'Last sign-in' },
];

/**
 * Accounts, newest first. Addresses show masked; the search takes a whole address or an
 * account id, so a masked address can't be guessed letter by letter.
 */
export default function AccountsPage() {
  useTitle('Accounts');
  const filters = useFilters(['q', 'blocked']);
  const { values, set } = filters;
  const list = useMore((cursor) => api.accounts({ ...values, cursor }), filters.key);

  return (
    <div className="page">
      <PageHeader title="Accounts" note="Addresses stay masked until revealed with a reason.">
        {filters.active && (
          <button type="button" className="btn" onClick={filters.clear}>
            Clear filters
          </button>
        )}
      </PageHeader>
      <ListCard
        list={list}
        columns={COLUMNS}
        noun={['account', 'accounts']}
        empty={values.q ? 'No account has exactly this email address or id.' : 'No accounts match.'}
        tools={
          <>
            <SearchBox value={values.q} onChange={(v) => set('q', v)} label="Search accounts" placeholder="Full email address or account id" maxLength={120} />
            <SelectPicker
              value={values.blocked}
              onChange={(v) => set('blocked', v)}
              ariaLabel="Status"
              options={[
                { value: '', label: 'All statuses' },
                { value: 'no', label: 'Active' },
                { value: 'yes', label: 'Blocked' },
              ]}
            />
          </>
        }
      >
        {(a) => (
          <tr key={a.id}>
            <td data-primary="true">
              <Link to={`/accounts/${a.id}`} className="primary-link">{a.email}</Link>
            </td>
            <td data-label="Status">
              <span className={a.blocked ? 'badge badge-hidden' : 'badge badge-published'}>{a.blocked ? 'Blocked' : 'Active'}</span>
            </td>
            <td data-label="Memorials" className="num">{formatNumber(a.memorials)}</td>
            <td data-label="Family of" className="num">{formatNumber(a.familyOf)}</td>
            <td data-label="Joined" className="nowrap">{formatDate(a.createdAt)}</td>
            <td data-label="Last sign-in" className="nowrap">{formatDateTime(a.lastSignInAt)}</td>
          </tr>
        )}
      </ListCard>
    </div>
  );
}
