import { useState } from 'react';
import type { ReportTarget, ReviewDecision, ReviewMemorial, ReviewMessage, ReviewPhoto, ReviewQueue, ReviewReport } from '../../../shared/types.ts';
import { api, ApiError, errorText } from '../api.ts';
import { formatDateTime, HOLD_REASON_LABEL, place, REPORT_REASON_LABEL, SPECIES_LABEL, useLoad, useSession, useTitle, VISIBILITY_LABEL } from '../lib.tsx';

/**
 * The review queue (plan: "reports reach a review queue with a 24-hour target"): what the
 * automatic check held and what visitors reported, oldest first. Moderators and superadmins.
 */

const TARGET_HOURS = 24;

type Item = { target: ReportTarget; id: string };

export default function ReviewPage() {
  useTitle('Review queue');
  const queue = useLoad(() => api.queue(), 'queue');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const q = queue.data;
  const total = q ? q.memorials.length + q.photos.length + q.messages.length : 0;

  const without = (current: ReviewQueue, { target, id }: Item): ReviewQueue => ({
    memorials: target === 'pet' ? current.memorials.filter((m) => m.id !== id) : current.memorials,
    photos: target === 'photo' ? current.photos.filter((p) => p.id !== id) : current.photos,
    messages: target === 'message' ? current.messages.filter((m) => m.id !== id) : current.messages,
  });

  const decide = async (item: Item, decision: ReviewDecision, done: string) => {
    if (!q) return;
    setBusy(item.id);
    setNotice('');
    try {
      await api.review(item.target, item.id, decision);
      queue.set(without(q, item));
      setNotice(done);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'not_found') {
        queue.set(without(q, item));
        setNotice('Someone already decided that one.');
      } else {
        setNotice(errorText(cause));
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div>
          <h1>Review queue {q && <span className="count">{total}</span>}</h1>
          <p className="muted">Oldest first. The aim is a decision within {TARGET_HOURS} hours.</p>
        </div>
        <button type="button" className="btn" onClick={queue.reload} disabled={queue.loading}>
          Refresh
        </button>
      </header>
      <p className="notice" role="status" aria-live="polite">{notice}</p>
      {queue.error !== null && <p className="error-note" role="alert">{errorText(queue.error)}</p>}
      {!q && queue.loading && <p className="muted" role="status">Loading…</p>}
      {q && total === 0 && (
        <div className="empty-card">
          <strong>Nothing to review</strong>
          <p className="muted">All reports and held items are clear.</p>
        </div>
      )}
      {q && total > 0 && (
        <nav className="queue-summary" aria-label="Queue sections">
          {q.memorials.length > 0 && <a className="summary-pill" href="#queue-memorials">Memorials <strong>{q.memorials.length}</strong></a>}
          {q.photos.length > 0 && <a className="summary-pill" href="#queue-photos">Photos <strong>{q.photos.length}</strong></a>}
          {q.messages.length > 0 && <a className="summary-pill" href="#queue-messages">Messages <strong>{q.messages.length}</strong></a>}
        </nav>
      )}

      {q && q.memorials.length > 0 && (
        <section aria-labelledby="queue-memorials">
          <h2 id="queue-memorials" className="section-title">Memorials ({q.memorials.length})</h2>
          <ul className="queue">
            {q.memorials.map((item) => (
              <MemorialItem
                key={item.id}
                item={item}
                busy={busy === item.id}
                onDecide={(d) => void decide({ target: 'pet', id: item.id }, d, d === 'keep' ? `${item.held ? 'Published' : 'Kept'}: ${item.name}.` : `Taken down: ${item.name}.`)}
              />
            ))}
          </ul>
        </section>
      )}

      {q && q.photos.length > 0 && (
        <section aria-labelledby="queue-photos">
          <h2 id="queue-photos" className="section-title">Photos ({q.photos.length})</h2>
          <ul className="queue">
            {q.photos.map((item) => (
              <PhotoItem
                key={item.id}
                item={item}
                busy={busy === item.id}
                onDecide={(d) =>
                  void decide({ target: 'photo', id: item.id }, d, d === 'keep' ? `Kept: photo of ${item.name}.` : d === 'sensitive' ? `Kept, blurred: photo of ${item.name}.` : `Removed: photo of ${item.name}.`)
                }
              />
            ))}
          </ul>
        </section>
      )}

      {q && q.messages.length > 0 && (
        <section aria-labelledby="queue-messages">
          <h2 id="queue-messages" className="section-title">Messages ({q.messages.length})</h2>
          <ul className="queue">
            {q.messages.map((item) => (
              <MessageItem
                key={item.id}
                item={item}
                busy={busy === item.id}
                onDecide={(d) =>
                  void decide({ target: 'message', id: item.id }, d, d === 'keep' ? `${item.held ? 'Shown' : 'Kept'}: message on ${item.petName}.` : `Removed: message on ${item.petName}.`)
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Why({ held, holdReason, reports, since }: { held: boolean; holdReason?: string | null; reports: ReviewReport[]; since: string }) {
  const hours = Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 3_600_000));
  const late = hours >= TARGET_HOURS;
  return (
    <div className="why">
      <p className={late ? 'wait late' : 'wait'}>
        {hours < 1 ? 'Waiting less than an hour' : hours < 48 ? `Waiting ${hours} ${hours === 1 ? 'hour' : 'hours'}` : `Waiting ${Math.floor(hours / 24)} days`}
        {late && ` · past the ${TARGET_HOURS}-hour aim`}
      </p>
      {held && (
        <p>
          <strong>Held by the automatic check</strong>
          {holdReason && holdReason !== 'reports' ? ` · ${HOLD_REASON_LABEL[holdReason] ?? holdReason}` : ''}
        </p>
      )}
      {reports.length > 0 && (
        <ul className="reports">
          {reports.map((report, index) => (
            <li key={index}>
              <strong>{REPORT_REASON_LABEL[report.reason] ?? report.reason}</strong>
              {report.details && <> · “{report.details}”</>}
              <span className="muted"> · {formatDateTime(report.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Decisions({ busy, onDecide, options }: {
  busy: boolean;
  onDecide: (decision: ReviewDecision) => void;
  options: { decision: ReviewDecision; label: string; tone: 'keep' | 'remove' | 'middle' }[];
}) {
  return (
    <div className="actions">
      {options.map(({ decision, label, tone }) => (
        <button
          key={decision}
          type="button"
          className={tone === 'remove' ? 'btn btn-danger' : tone === 'keep' ? 'btn btn-primary' : 'btn'}
          onClick={() => onDecide(decision)}
          disabled={busy}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function SiteLink({ slug, children }: { slug: string; children: string }) {
  const { siteUrl } = useSession();
  return (
    <a href={`${siteUrl}/m/${slug}`} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}

function MemorialItem({ item, busy, onDecide }: { item: ReviewMemorial; busy: boolean; onDecide: (d: ReviewDecision) => void }) {
  return (
    <li className="queue-item">
      <div className="queue-media">
        {item.photo ? <img src={item.photo.small} alt="" width={96} height={96} /> : <span className="thumb-empty large" aria-hidden="true" />}
      </div>
      <div className="queue-body">
        <h3>{item.name}</h3>
        <p className="muted">{[item.breed ?? SPECIES_LABEL[item.species], place(item.place), VISIBILITY_LABEL[item.visibility]].join(' · ')}</p>
        {item.story && <p className="story">{item.story}</p>}
        {item.favouriteLabel && <p className="muted">Favourite: {item.favouriteLabel}</p>}
        <Why held={item.held} reports={item.reports} since={item.since} />
        <Decisions
          busy={busy}
          onDecide={onDecide}
          options={[
            { decision: 'keep', label: item.held ? 'Publish' : 'Keep', tone: 'keep' },
            { decision: 'remove', label: 'Take down', tone: 'remove' },
          ]}
        />
      </div>
    </li>
  );
}

function PhotoItem({ item, busy, onDecide }: { item: ReviewPhoto; busy: boolean; onDecide: (d: ReviewDecision) => void }) {
  return (
    <li className="queue-item">
      <div className="queue-media large">
        <img src={item.large} alt={`Photo of ${item.name}`} width={240} height={240} />
      </div>
      <div className="queue-body">
        <h3>
          Photo of <SiteLink slug={item.slug}>{item.name}</SiteLink>
        </h3>
        {item.sensitive && <p className="muted">The owner marked it sensitive (shown blurred).</p>}
        <Why held={item.held} reports={item.reports} since={item.since} />
        <Decisions
          busy={busy}
          onDecide={onDecide}
          options={[
            { decision: 'keep', label: 'Keep', tone: 'keep' },
            { decision: 'sensitive', label: 'Keep, blurred', tone: 'middle' },
            { decision: 'remove', label: 'Remove', tone: 'remove' },
          ]}
        />
      </div>
    </li>
  );
}

function MessageItem({ item, busy, onDecide }: { item: ReviewMessage; busy: boolean; onDecide: (d: ReviewDecision) => void }) {
  return (
    <li className="queue-item">
      <div className="queue-body">
        <h3>
          Message on <SiteLink slug={item.slug}>{item.petName}</SiteLink>
        </h3>
        <blockquote className="quote">
          <p>{item.text}</p>
          <footer className="muted">{item.author ?? 'Anonymous'}</footer>
        </blockquote>
        <Why held={item.held} holdReason={item.holdReason} reports={item.reports} since={item.since} />
        <Decisions
          busy={busy}
          onDecide={onDecide}
          options={[
            { decision: 'keep', label: item.held ? 'Show' : 'Keep', tone: 'keep' },
            { decision: 'remove', label: 'Remove', tone: 'remove' },
          ]}
        />
      </div>
    </li>
  );
}
