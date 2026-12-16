import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { AdminMemorial } from '../../../shared/admin.ts';
import type { Visibility } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { History } from '../history.tsx';
import {
  ConfirmDialog,
  ErrorNote,
  formatDate,
  formatDateTime,
  formatNumber,
  HOLD_REASON_LABEL,
  place,
  REPORT_REASON_LABEL,
  SPECIES_LABEL,
  StatusBadge,
  useLoad,
  useSession,
  useTitle,
  VISIBILITY_LABEL,
} from '../lib.tsx';

type Pending =
  | { kind: 'hide' }
  | { kind: 'restore' }
  | { kind: 'visibility'; to: Visibility }
  | { kind: 'delete' };

export default function MemorialPage() {
  const { id = '' } = useParams();
  const { siteUrl } = useSession();
  const navigate = useNavigate();
  const memorial = useLoad(() => api.memorial(id), id);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState('');
  const m = memorial.data;
  useTitle(m ? m.name : 'Memorial');

  if (memorial.error !== null && !m) {
    return (
      <div className="page">
        <p><Link to="/memorials" className="back-link">← Memorials</Link></p>
        <ErrorNote error={memorial.error} onRetry={memorial.reload} />
      </div>
    );
  }
  if (!m) return <div className="page"><p className="muted" role="status">Loading…</p></div>;

  const done = (text: string) => {
    setNotice(text);
    memorial.reload();
  };

  return (
    <div className="page">
      <p><Link to="/memorials" className="back-link">← Memorials</Link></p>
      <header className="page-head">
        <div className="title-row">
          {m.photo && <img className="portrait" src={m.photo.small} alt="" width={72} height={72} />}
          <div>
            <h1>{m.name}</h1>
            <p className="muted">
              {[m.breed ?? SPECIES_LABEL[m.species], place(m.place), m.passed ? `passed ${formatDate(m.passed)}` : null].filter(Boolean).join(' · ')}
            </p>
            <div className="title-badges">
              <StatusBadge status={m.status} />
              <span className="badge">{VISIBILITY_LABEL[m.visibility]}</span>
            </div>
          </div>
        </div>
        {m.status !== 'hidden' && m.visibility !== 'family' && (
          <a className="btn" href={`${siteUrl}/m/${m.slug}`} target="_blank" rel="noreferrer noopener">
            Open on the site ↗
          </a>
        )}
      </header>

      <p className="notice" role="status" aria-live="polite">{notice}</p>

      <section className="panel">
        <h2>Actions</h2>
        <div className="actions">
          {m.status === 'hidden' ? (
            <button type="button" className="btn btn-primary" onClick={() => setPending({ kind: 'restore' })}>Publish again</button>
          ) : (
            <button type="button" className="btn btn-warn" onClick={() => setPending({ kind: 'hide' })}>Take down</button>
          )}
          {(['public', 'unlisted', 'family'] as const)
            .filter((v) => v !== m.visibility)
            .map((v) => (
              <button key={v} type="button" className="btn" onClick={() => setPending({ kind: 'visibility', to: v })}>
                Make {VISIBILITY_LABEL[v].toLowerCase()}
              </button>
            ))}
          <button type="button" className="btn btn-danger" onClick={() => setPending({ kind: 'delete' })}>Delete</button>
        </div>
        <p className="muted small">Taking down hides it from everyone but its owner and family, who see why. Deleting removes it, its photo files and everything left on it, for good.</p>
      </section>

      <div className="columns">
        <section className="panel">
          <h2>Details</h2>
          <dl className="facts">
            <dt>Owner</dt>
            <dd>
              {m.owner.id ? <Link to={`/accounts/${m.owner.id}`}>{m.owner.email ?? 'Account'}</Link> : 'Sample memorial'}
              {m.owner.blocked && <span className="badge badge-hidden">Blocked</span>}
            </dd>
            <dt>Link name</dt>
            <dd><code>{m.slug}</code></dd>
            <dt>Lantern</dt>
            <dd>{m.lantern ? `${place(m.lantern.place)} park, grove ${m.lantern.grove + 1}, slot ${m.lantern.slot + 1}` : 'None (not public, or its park is closed)'}</dd>
            <dt>Made</dt>
            <dd>{formatDateTime(m.createdAt)}</dd>
            <dt>Last changed</dt>
            <dd>{formatDateTime(m.updatedAt)}</dd>
            <dt>Born · adopted</dt>
            <dd>{formatDate(m.born)} · {formatDate(m.adopted)}</dd>
            <dt>Photo</dt>
            <dd>{m.photo ? [m.photo.status === 'pending' ? 'waiting for review' : 'approved', m.photo.sensitive && 'blurred', m.photo.reported && 'reported'].filter(Boolean).join(', ') : 'None'}</dd>
          </dl>
          {m.story && (
            <>
              <h3>Story</h3>
              <p className="story">{m.story}</p>
            </>
          )}
        </section>
        <section className="panel">
          <h2>On it</h2>
          <dl className="facts">
            <dt>Lights</dt><dd>{formatNumber(m.counts.lights)}</dd>
            <dt>Sampaguita · favourites</dt><dd>{formatNumber(m.counts.sampaguita)} · {formatNumber(m.counts.favourite)}</dd>
            <dt>Messages shown</dt><dd>{formatNumber(m.counts.messages)}</dd>
            <dt>Family members</dt><dd>{formatNumber(m.counts.family)}</dd>
            <dt>Date reminders</dt><dd>{formatNumber(m.counts.reminders)}</dd>
          </dl>
          {m.photo && (
            <a href={m.photo.large} target="_blank" rel="noreferrer">
              <img className="photo-large" src={m.photo.large} alt={`Photo of ${m.name}`} loading="lazy" />
            </a>
          )}
        </section>
      </div>

      <Reports memorial={m} />
      <Messages memorial={m} />

      <section className="panel">
        <h2>Staff changes</h2>
        <History entries={m.history} empty="No staff changes yet." />
      </section>

      {pending && (
        <ConfirmDialog
          {...dialogFor(pending, m)}
          onClose={() => setPending(null)}
          onConfirm={async (reason) => {
            if (pending.kind === 'delete') {
              await api.deleteMemorial(m.id, reason);
              navigate('/memorials', { replace: true });
              return;
            }
            if (pending.kind === 'hide') await api.changeMemorial(m.id, { status: 'hidden', reason });
            else if (pending.kind === 'restore') await api.changeMemorial(m.id, { status: 'published', reason });
            else await api.changeMemorial(m.id, { visibility: pending.to, reason });
            done(pending.kind === 'hide' ? 'Taken down.' : pending.kind === 'restore' ? 'Published again.' : 'Changed who can see it.');
          }}
        />
      )}
    </div>
  );
}

function dialogFor(pending: Pending, m: AdminMemorial) {
  switch (pending.kind) {
    case 'hide':
      return { title: `Take down ${m.name}?`, body: <p>Visitors stop seeing it; its owner and family still can, with a note that staff took it down.</p>, action: 'Take down', danger: true, needReason: true };
    case 'restore':
      return { title: `Publish ${m.name} again?`, body: <p>It shows again for whoever its visibility allows.</p>, action: 'Publish', needReason: true };
    case 'visibility':
      return { title: `Make ${m.name} ${VISIBILITY_LABEL[pending.to].toLowerCase()}?`, body: <p>The owner chose {VISIBILITY_LABEL[m.visibility].toLowerCase()}. Change it only for a reason you can explain to them.</p>, action: 'Change', needReason: true };
    case 'delete':
      return {
        title: `Delete ${m.name} for good?`,
        body: <p>This deletes the memorial, its photo files, messages, offerings and lights. It cannot be undone. Its owner keeps their account.</p>,
        action: 'Delete for good',
        danger: true,
        needReason: true,
        typeToConfirm: m.name,
      };
  }
}

function Reports({ memorial }: { memorial: AdminMemorial }) {
  if (memorial.reports.length === 0) return null;
  return (
    <section className="panel">
      <h2>Reports</h2>
      <div className="table-wrap table-wrap-inline">
        <table className="data responsive-table">
          <thead>
            <tr><th scope="col">About</th><th scope="col">Reason</th><th scope="col">Details</th><th scope="col">Outcome</th><th scope="col">When</th></tr>
          </thead>
          <tbody>
            {memorial.reports.map((r) => (
              <tr key={r.id}>
                <td data-primary="true"><strong>{r.target === 'pet' ? 'Memorial' : r.target === 'photo' ? 'Photo' : 'Message'}</strong></td>
                <td data-label="Reason">{REPORT_REASON_LABEL[r.reason] ?? r.reason}</td>
                <td data-label="Details">{r.details ?? '—'}</td>
                <td data-label="Outcome">{r.status === 'open' ? <Link to="/review">Open: in the queue</Link> : r.status === 'removed' ? 'Removed' : 'Kept'}</td>
                <td data-label="When" className="nowrap">{formatDateTime(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Messages({ memorial }: { memorial: AdminMemorial }) {
  if (memorial.messages.length === 0) return null;
  return (
    <section className="panel">
      <h2>Messages <span className="muted">(newest 50)</span></h2>
      <ul className="messages">
        {memorial.messages.map((msg) => (
          <li key={msg.id} className={msg.status === 'visible' ? undefined : 'dim'}>
            <p>{msg.text}</p>
            <p className="muted small">
              {msg.name ?? 'Anonymous'} · {formatDateTime(msg.createdAt)}
              {msg.status !== 'visible' && ` · ${msg.status === 'held' ? `held: ${HOLD_REASON_LABEL[msg.holdReason ?? ''] ?? msg.holdReason ?? ''}` : msg.status}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
