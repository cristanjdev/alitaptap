import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api.ts';
import { History } from '../history.tsx';
import {
  ConfirmDialog,
  ErrorNote,
  formatDate,
  formatDateTime,
  SPECIES_LABEL,
  StatusBadge,
  useLoad,
  useTitle,
  VISIBILITY_LABEL,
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
        <p><Link to="/accounts" className="back-link">← Accounts</Link></p>
        <ErrorNote error={account.error} onRetry={account.reload} />
      </div>
    );
  }
  if (!a) return <div className="page"><p className="muted" role="status">Loading…</p></div>;

  return (
    <div className="page">
      <p><Link to="/accounts" className="back-link">← Accounts</Link></p>
      <header className="page-head">
        <div>
          <h1 className="break-anywhere">{email ?? a.email}</h1>
          <p className="muted">
            Joined {formatDate(a.createdAt)} · last signed in {formatDateTime(a.lastSignInAt)}
          </p>
          {a.blocked && (
            <p className="blocked-note">
              <span className="badge badge-hidden">Blocked</span> since {formatDateTime(a.blocked.at)}
              {a.blocked.reason && <span className="muted"> · “{a.blocked.reason}”</span>}
            </p>
          )}
        </div>
      </header>

      <p className="notice" role="status" aria-live="polite">{notice}</p>

      <section className="panel">
        <h2>Actions</h2>
        <div className="actions">
          {!email && (
            <button type="button" className="btn" onClick={() => setPending('reveal')}>Show full email</button>
          )}
          {a.blocked ? (
            <button type="button" className="btn btn-primary" onClick={() => setPending('unblock')}>Unblock</button>
          ) : (
            <button type="button" className="btn btn-warn" onClick={() => setPending('block')}>Block</button>
          )}
          <button type="button" className="btn btn-danger" onClick={() => setPending('delete')}>Delete account</button>
        </div>
        <p className="muted small">
          A blocked account can still sign in, download and delete what it made, but cannot make, change or share memorials. Showing the full email is recorded with your reason.
        </p>
      </section>

      <div className="columns">
        <section className="panel">
          <h2>Memorials they made <span className="muted small">({a.memorials.length})</span></h2>
          {a.memorials.length === 0 ? (
            <p className="muted">None.</p>
          ) : (
            <ul className="item-list">
              {a.memorials.map((m) => (
                <li key={m.id}>
                  <Link to={`/memorials/${m.id}`} className="item-row">
                    <span className="item-row-main">
                      <strong>{m.name}</strong>
                      <span className="muted small">{SPECIES_LABEL[m.species]} · {VISIBILITY_LABEL[m.visibility]} · {formatDate(m.createdAt)}</span>
                    </span>
                    <StatusBadge status={m.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel">
          <h2>Family of <span className="muted small">({a.familyOf.length})</span></h2>
          {a.familyOf.length === 0 ? (
            <p className="muted">None.</p>
          ) : (
            <ul className="item-list">
              {a.familyOf.map((m) => (
                <li key={m.id}>
                  <Link to={`/memorials/${m.id}`} className="item-row">
                    <span className="item-row-main">
                      <strong>{m.name}</strong>
                      <span className="muted small">Joined {formatDate(m.joinedAt)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small panel-foot-note">Date reminders on: <strong>{a.reminders}</strong></p>
        </section>
      </div>

      <section className="panel">
        <h2>Staff changes</h2>
        <History entries={a.history} empty="No staff changes yet." />
      </section>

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
