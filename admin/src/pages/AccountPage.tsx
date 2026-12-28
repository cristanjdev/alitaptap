import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api.ts';
import { History } from '../history.tsx';
import {
  ConfirmDialog,
  ErrorNote,
  formatDate,
  formatDateTime,
  formatNumber,
  Loading,
  PageHeader,
  SPECIES_LABEL,
  StatusBadge,
  useLoad,
  useTitle,
  VISIBILITY_SHORT,
} from '../lib.tsx';

type Pending = 'reveal' | 'block' | 'unblock' | 'delete';

export default function AccountPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const account = useLoad(() => api.account(id), id);
  const [pending, setPending] = useState<Pending | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const a = account.data;
  useTitle(a ? a.email : 'Account');

  if (account.error !== null && !a) {
    return (
      <div className="page">
        <PageHeader title="Account" back={{ to: '/accounts', label: 'Accounts' }} />
        <ErrorNote error={account.error} onRetry={account.reload} />
      </div>
    );
  }
  if (!a) {
    return (
      <div className="page">
        <PageHeader title="Account" back={{ to: '/accounts', label: 'Accounts' }} />
        <Loading />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title={email ?? a.email}
        note={`Joined ${formatDate(a.createdAt)} · last signed in ${formatDateTime(a.lastSignInAt)}`}
        back={{ to: '/accounts', label: 'Accounts' }}
      />
      <p className="notice" role="status" aria-live="polite">{notice}</p>
      {a.blocked && (
        <p className="error-note">
          <strong>Blocked</strong> since {formatDateTime(a.blocked.at)}
          {a.blocked.reason && ` · “${a.blocked.reason}”`}
        </p>
      )}

      <div className="detail">
        <div className="detail-side">
          <section className="panel">
            <h2>Summary</h2>
            <dl className="figures">
              <div>
                <dt>Status</dt>
                <dd><span className={a.blocked ? 'badge badge-hidden' : 'badge badge-published'}>{a.blocked ? 'Blocked' : 'Active'}</span></dd>
              </div>
              <div><dt>Memorials</dt><dd>{formatNumber(a.memorials.length)}</dd></div>
              <div><dt>Family of</dt><dd>{formatNumber(a.familyOf.length)}</dd></div>
              <div><dt>Date reminders on</dt><dd>{formatNumber(a.reminders)}</dd></div>
            </dl>
          </section>

          <section className="panel">
            <h2>Actions</h2>
            <div className="actions-stack">
              {!email && (
                <button type="button" className="btn" onClick={() => setPending('reveal')}>Show full email</button>
              )}
              {a.blocked ? (
                <button type="button" className="btn btn-primary" onClick={() => setPending('unblock')}>Unblock</button>
              ) : (
                <button type="button" className="btn" onClick={() => setPending('block')}>Block</button>
              )}
              <button type="button" className="btn btn-danger-quiet" onClick={() => setPending('delete')}>Delete account</button>
            </div>
          </section>
        </div>

        <div className="detail-main">
          <section className="panel">
            <h2>Memorials</h2>
            {a.memorials.length === 0 ? (
              <p className="muted">None yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Visibility</th><th scope="col">Created</th></tr>
                  </thead>
                  <tbody>
                    {a.memorials.map((m) => (
                      <tr key={m.id}>
                        <td data-primary="true">
                          <Link to={`/memorials/${m.id}`} className="primary-link">{m.name}</Link> <span className="muted">{SPECIES_LABEL[m.species]}</span>
                        </td>
                        <td data-label="Status"><StatusBadge status={m.status} /></td>
                        <td data-label="Visibility">{VISIBILITY_SHORT[m.visibility]}</td>
                        <td data-label="Created" className="nowrap">{formatDate(m.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Family of</h2>
            {a.familyOf.length === 0 ? (
              <p className="muted">None yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th scope="col">Name</th><th scope="col">Joined</th></tr>
                  </thead>
                  <tbody>
                    {a.familyOf.map((m) => (
                      <tr key={m.id}>
                        <td data-primary="true"><Link to={`/memorials/${m.id}`} className="primary-link">{m.name}</Link></td>
                        <td data-label="Joined" className="nowrap">{formatDate(m.joinedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Staff changes</h2>
            <History entries={a.history} empty="No staff changes yet." />
          </section>
        </div>
      </div>

      {pending && (
        <ConfirmDialog
          {...dialogFor(pending, a.email, a.memorials.length)}
          onClose={() => setPending(null)}
          onConfirm={async (reason) => {
            if (pending === 'reveal') {
              setEmail((await api.revealEmail(a.id, reason)).email);
              account.reload();
            } else if (pending === 'block' || pending === 'unblock') {
              await api.setBlocked(a.id, pending === 'block', reason);
              setNotice(pending === 'block' ? 'Blocked.' : 'Unblocked.');
              account.reload();
            } else {
              await api.deleteAccount(a.id, reason);
              navigate('/accounts', { replace: true });
            }
          }}
        />
      )}
    </div>
  );
}

function dialogFor(pending: Pending, email: string, memorials: number) {
  switch (pending) {
    case 'reveal':
      return { title: 'Show the full email address?', body: <p>Only to contact this person. Your reason is saved in the activity log.</p>, action: 'Show', needReason: true };
    case 'block':
      return { title: `Block ${email}?`, body: <p>They keep their memorials and can still download or delete them, but cannot make, change or share any.</p>, action: 'Block', danger: true, needReason: true };
    case 'unblock':
      return { title: `Unblock ${email}?`, body: <p>They can make, change and share memorials again.</p>, action: 'Unblock', needReason: true };
    case 'delete':
      return {
        title: 'Delete this account for good?',
        body: (
          <p>
            This deletes the sign-in and {memorials === 1 ? 'the 1 memorial' : `all ${memorials} memorials`} it made, with their photos, messages and lights. Family links and reminders go too. It cannot be undone.
          </p>
        ),
        action: 'Delete for good',
        danger: true,
        needReason: true,
        typeToConfirm: 'DELETE',
      };
  }
}
