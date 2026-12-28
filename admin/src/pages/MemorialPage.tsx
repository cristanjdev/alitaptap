import { useContext, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { AdminMemorial } from '../../../shared/admin.ts';
import { parkName } from '../../../shared/places.ts';
import { LANTERN_TREES, type Visibility } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { History } from '../history.tsx';
import {
  ConfirmDialog,
  ErrorNote,
  formatDate,
  formatDateTime,
  formatNumber,
  HOLD_REASON_LABEL,
  Loading,
  PageHeader,
  place,
  RefreshWaiting,
  REPORT_REASON_LABEL,
  SPECIES_LABEL,
  StatusBadge,
  useLoad,
  useSession,
  useTitle,
  VISIBILITY_LABEL,
} from '../lib.tsx';

type Message = AdminMemorial['messages'][number];

type Pending =
  | { kind: 'hide' }
  | { kind: 'restore' }
  | { kind: 'visibility'; to: Visibility }
  | { kind: 'delete' }
  | { kind: 'photo'; decision: 'sensitive' | 'remove' }
  | { kind: 'message'; decision: 'keep' | 'remove'; message: Message };

export default function MemorialPage() {
  const { id = '' } = useParams();
  const { siteUrl } = useSession();
  const navigate = useNavigate();
  const refreshWaiting = useContext(RefreshWaiting);
  const memorial = useLoad(() => api.memorial(id), id);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState('');
  const m = memorial.data;
  useTitle(m ? m.name : 'Memorial');

  if (memorial.error !== null && !m) {
    return (
      <div className="page">
        <PageHeader title="Memorial" back={{ to: '/memorials', label: 'Memorials' }} />
        <ErrorNote error={memorial.error} onRetry={memorial.reload} />
      </div>
    );
  }
  if (!m) {
    return (
      <div className="page">
        <PageHeader title="Memorial" back={{ to: '/memorials', label: 'Memorials' }} />
        <Loading />
      </div>
    );
  }

  const done = (text: string) => {
    setNotice(text);
    memorial.reload();
    refreshWaiting();
  };

  return (
    <div className="page">
      <PageHeader
        title={m.name}
        note={[m.breed ?? SPECIES_LABEL[m.species], place(m.place), m.passed ? `passed ${formatDate(m.passed)}` : null].filter(Boolean).join(' · ')}
        back={{ to: '/memorials', label: 'Memorials' }}
      >
        {m.status !== 'hidden' && m.visibility !== 'family' && (
          <a className="btn" href={`${siteUrl}/m/${m.slug}`} target="_blank" rel="noreferrer noopener">
            Open on site ↗
          </a>
        )}
      </PageHeader>
      <p className="notice" role="status" aria-live="polite">{notice}</p>

      <div className="detail">
        <div className="detail-side">
          <section className="panel">
            {m.photo && (
              <a href={m.photo.large} target="_blank" rel="noreferrer" title="Open the full photo">
                <img className="portrait" src={m.photo.large} alt={`Photo of ${m.name}`} />
              </a>
            )}
            <h2 className="sr-only">Summary</h2>
            <dl className="figures">
              <div><dt>Status</dt><dd><StatusBadge status={m.status} /></dd></div>
              <div><dt>Visibility</dt><dd>{VISIBILITY_LABEL[m.visibility]}</dd></div>
              <div><dt>Lights</dt><dd>{formatNumber(m.counts.lights)}</dd></div>
              <div><dt>Sampaguita</dt><dd>{formatNumber(m.counts.sampaguita)}</dd></div>
              <div><dt>Favourite offerings</dt><dd>{formatNumber(m.counts.favourite)}</dd></div>
              <div><dt>Messages shown</dt><dd>{formatNumber(m.counts.messages)}</dd></div>
              <div><dt>Family members</dt><dd>{formatNumber(m.counts.family)}</dd></div>
              <div><dt>Date reminders</dt><dd>{formatNumber(m.counts.reminders)}</dd></div>
            </dl>
          </section>

          <section className="panel">
            <h2>Actions</h2>
            <div className="actions-stack">
              {m.status === 'hidden' ? (
                <button type="button" className="btn btn-primary" onClick={() => setPending({ kind: 'restore' })}>Publish again</button>
              ) : (
                <button type="button" className="btn" onClick={() => setPending({ kind: 'hide' })}>Take down</button>
              )}
              {(['public', 'unlisted', 'family'] as const)
                .filter((v) => v !== m.visibility)
                .map((v) => (
                  <button key={v} type="button" className="btn" onClick={() => setPending({ kind: 'visibility', to: v })}>
                    Make {VISIBILITY_LABEL[v].toLowerCase()}
                  </button>
                ))}
              {m.photo && !m.photo.sensitive && m.photo.status === 'approved' && (
                <button type="button" className="btn" onClick={() => setPending({ kind: 'photo', decision: 'sensitive' })}>Blur photo</button>
              )}
              {m.photo && (
                <button type="button" className="btn btn-danger-quiet" onClick={() => setPending({ kind: 'photo', decision: 'remove' })}>Remove photo</button>
              )}
              <button type="button" className="btn btn-danger-quiet" onClick={() => setPending({ kind: 'delete' })}>Delete memorial</button>
            </div>
          </section>
        </div>

        <div className="detail-main">
          <section className="panel">
            <h2>Details</h2>
            <dl className="facts">
              <div>
                <dt>Owner</dt>
                <dd>
                  <span className="cell">
                    {m.owner.id ? <Link to={`/accounts/${m.owner.id}`}>{m.owner.email ?? 'Account'}</Link> : 'Sample memorial'}
                    {m.owner.blocked && <span className="badge badge-hidden">Blocked</span>}
                  </span>
                </dd>
              </div>
              <div><dt>Link name</dt><dd><code>{m.slug}</code></dd></div>
              <div><dt>Born</dt><dd>{formatDate(m.born)}</dd></div>
              <div><dt>Adopted</dt><dd>{formatDate(m.adopted)}</dd></div>
              <div><dt>Created</dt><dd>{formatDateTime(m.createdAt)}</dd></div>
              <div><dt>Last changed</dt><dd>{formatDateTime(m.updatedAt)}</dd></div>
              <div>
                <dt>Lantern</dt>
                <dd>{m.lantern ? `${parkName(m.lantern.place) ?? m.lantern.place}, grove ${m.lantern.grove + 1}, tree ${(m.lantern.slot % LANTERN_TREES) + 1}` : 'None (not public, or its park is closed)'}</dd>
              </div>
              <div>
                <dt>Photo</dt>
                <dd>{m.photo ? [m.photo.status === 'pending' ? 'Waiting for review' : 'Approved', m.photo.sensitive && 'blurred', m.photo.reported && 'reported'].filter(Boolean).join(', ') : 'None'}</dd>
              </div>
            </dl>
          </section>

          {m.story && (
            <section className="panel">
              <h2>Story</h2>
              <p className="story">{m.story}</p>
            </section>
          )}

          <Reports memorial={m} />
          <Messages memorial={m} onDecide={(message, decision) => setPending({ kind: 'message', decision, message })} />

          <section className="panel">
            <h2>Staff changes</h2>
            <History entries={m.history} empty="No staff changes yet." />
          </section>
        </div>
      </div>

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
            if (pending.kind === 'photo') {
              if (m.photo) await api.review('photo', m.photo.id, pending.decision);
              done(pending.decision === 'remove' ? 'Photo removed.' : 'Photo blurred.');
              return;
            }
            if (pending.kind === 'message') {
              await api.review('message', pending.message.id, pending.decision);
              done(pending.decision === 'remove' ? 'Message removed.' : 'Message shown.');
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
    case 'photo':
      return pending.decision === 'remove'
        ? { title: 'Remove this photo?', body: <p>This deletes the photo and its files. It cannot be undone, but the owner can add another.</p>, action: 'Remove photo', danger: true, needReason: false }
        : { title: 'Blur this photo?', body: <p>Visitors see it blurred until they tap it, and it leaves the 3D park.</p>, action: 'Blur photo', needReason: false };
    case 'message':
      return pending.decision === 'remove'
        ? { title: 'Remove this message?', body: <MessageQuote message={pending.message} />, action: 'Remove message', danger: true, needReason: false }
        : { title: 'Show this message?', body: <MessageQuote message={pending.message} />, action: 'Show message', needReason: false };
  }
}

function Reports({ memorial }: { memorial: AdminMemorial }) {
  if (memorial.reports.length === 0) return null;
  return (
    <section className="panel">
      <h2>Reports</h2>
      <div className="table-wrap">
        <table className="data">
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

function MessageQuote({ message }: { message: Message }) {
  return (
    <blockquote className="quote">
      <p>{message.text}</p>
      <footer>{message.name ?? 'Anonymous'}</footer>
    </blockquote>
  );
}

/** What waits for a check or shows now can be decided here; hidden (by the family) and removed ones are settled. */
function Messages({ memorial, onDecide }: { memorial: AdminMemorial; onDecide: (message: Message, decision: 'keep' | 'remove') => void }) {
  if (memorial.messages.length === 0) return null;
  return (
    <section className="panel">
      <h2>Messages <span className="muted small">newest 50</span></h2>
      <ul className="messages">
        {memorial.messages.map((msg) => (
          <li key={msg.id} className={msg.status === 'visible' || msg.status === 'held' ? undefined : 'dim'}>
            <div className="message-text">
              <p>{msg.text}</p>
              <p className="muted small">
              {msg.name ?? 'Anonymous'} · {formatDateTime(msg.createdAt)}
              {msg.status !== 'visible' && ` · ${msg.status === 'held' ? `held: ${HOLD_REASON_LABEL[msg.holdReason ?? ''] ?? msg.holdReason ?? ''}` : msg.status}`}
              </p>
            </div>
            {(msg.status === 'visible' || msg.status === 'held') && (
              <div className="message-actions">
                {msg.status === 'held' && (
                  <button type="button" className="btn btn-small" onClick={() => onDecide(msg, 'keep')}>Show</button>
                )}
                <button type="button" className="btn btn-small btn-danger-quiet" onClick={() => onDecide(msg, 'remove')}>Remove</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
