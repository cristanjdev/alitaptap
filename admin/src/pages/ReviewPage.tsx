import { useContext, useState, type ReactNode } from 'react';
import type { ReportTarget, ReviewDecision, ReviewMemorial, ReviewMessage, ReviewPhoto, ReviewQueue, ReviewReport } from '../../../shared/types.ts';
import { api, ApiError, errorText } from '../api.ts';
import { ErrorNote, formatDateTime, formatNumber, HOLD_REASON_LABEL, Loading, PageHeader, place, RefreshWaiting, REPORT_REASON_LABEL, SPECIES_LABEL, useLoad, useSession, useTitle, VISIBILITY_LABEL } from '../lib.tsx';

/**
 * The review queue (plan: "reports reach a review queue with a 24-hour target"): what the
 * automatic check held and what visitors reported, oldest first. Moderators and superadmins.
 */

const TARGET_HOURS = 24;

type Item = { target: ReportTarget; id: string };

const TABS = [
  { value: 'all', label: 'All' },
  { value: 'pet', label: 'Memorials' },
  { value: 'photo', label: 'Photos' },
  { value: 'message', label: 'Messages' },
] as const;

export default function ReviewPage() {
  useTitle('Review queue');
  const queue = useLoad(() => api.queue(), 'queue');
  const refreshWaiting = useContext(RefreshWaiting);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('all');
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
      refreshWaiting();
    }
  };

  const count = { all: total, pet: q?.memorials.length ?? 0, photo: q?.photos.length ?? 0, message: q?.messages.length ?? 0 };

  // One list, longest wait first, whatever kind each item is.
  const rows: { since: string; target: ReportTarget; row: ReactNode }[] = q
    ? [
        ...q.memorials.map((item) => ({
          since: item.since,
          target: 'pet' as const,
          row: (
            <MemorialItem
              key={`pet-${item.id}`}
              item={item}
              busy={busy === item.id}
              onDecide={(d) => void decide({ target: 'pet', id: item.id }, d, d === 'keep' ? `${item.held ? 'Published' : 'Kept'}: ${item.name}.` : `Taken down: ${item.name}.`)}
            />
          ),
        })),
        ...q.photos.map((item) => ({
          since: item.since,
          target: 'photo' as const,
          row: (
            <PhotoItem
              key={`photo-${item.id}`}
              item={item}
              busy={busy === item.id}
              onDecide={(d) =>
                void decide({ target: 'photo', id: item.id }, d, d === 'keep' ? `Kept: photo of ${item.name}.` : d === 'sensitive' ? `Kept, blurred: photo of ${item.name}.` : `Removed: photo of ${item.name}.`)
              }
            />
          ),
        })),
        ...q.messages.map((item) => ({
          since: item.since,
          target: 'message' as const,
          row: (
            <MessageItem
              key={`message-${item.id}`}
              item={item}
              busy={busy === item.id}
              onDecide={(d) =>
                void decide({ target: 'message', id: item.id }, d, d === 'keep' ? `${item.held ? 'Shown' : 'Kept'}: message on ${item.petName}.` : `Removed: message on ${item.petName}.`)
              }
            />
          ),
        })),
      ]
        .filter((r) => tab === 'all' || r.target === tab)
        .toSorted((a, b) => Date.parse(a.since) - Date.parse(b.since))
    : [];

  return (
    <div className="page">
      <PageHeader title="Review queue" note={`The aim is a decision within ${TARGET_HOURS} hours.`}>
        <button type="button" className="btn" onClick={queue.reload} disabled={queue.loading}>
          Refresh
        </button>
      </PageHeader>
      <p className="notice" role="status" aria-live="polite">{notice}</p>
      {queue.error !== null && <ErrorNote error={queue.error} onRetry={queue.reload} />}
      {!q && queue.loading && <Loading />}
      {q && (
        <>
          <div className="segmented tabs" role="group" aria-label="Kind of item">
            {TABS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>
                {label} <span className="count">{formatNumber(count[value])}</span>
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <div className="panel empty">
              <strong>Nothing to review</strong>
              <p>{total === 0 ? 'All reports and held items are clear.' : 'Other kinds are still waiting.'}</p>
            </div>
          ) : (
            <ul className="queue">{rows.map((r) => r.row)}</ul>
          )}
        </>
      )}
    </div>
  );
}

/** Why it is here: the automatic check, visitors' reports, or both. */
function Why({ held, holdReason, reports }: { held: boolean; holdReason?: string | null; reports: ReviewReport[] }) {
  return (
    <ul className="why">
      {held && (
        <li>
          <strong>Held by the automatic check</strong>
          {holdReason && holdReason !== 'reports' ? ` · ${HOLD_REASON_LABEL[holdReason] ?? holdReason}` : ''}
        </li>
      )}
      {reports.map((report, index) => (
        <li key={index}>
          <strong>Reported: {REPORT_REASON_LABEL[report.reason] ?? report.reason}</strong>
          {report.details && <> · “{report.details}”</>}
          <span className="muted"> · {formatDateTime(report.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}

function Wait({ since }: { since: string }) {
  const hours = Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 3_600_000));
  const late = hours >= TARGET_HOURS;
  return (
    <p className={late ? 'wait late' : 'wait'}>
      {hours < 1 ? 'Waiting under an hour' : hours < 48 ? `Waiting ${hours} ${hours === 1 ? 'hour' : 'hours'}` : `Waiting ${Math.floor(hours / 24)} days`}
      {late && <span>Past the {TARGET_HOURS}-hour aim</span>}
    </p>
  );
}

function Decisions({ busy, onDecide, options }: {
  busy: boolean;
  onDecide: (decision: ReviewDecision) => void;
  options: { decision: ReviewDecision; label: string; tone: 'keep' | 'remove' | 'middle' }[];
}) {
  return (
    <div className="actions-stack">
      {options.map(({ decision, label, tone }) => (
        <button
          key={decision}
          type="button"
          className={tone === 'remove' ? 'btn btn-danger-quiet' : tone === 'keep' ? 'btn btn-primary' : 'btn'}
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
        {item.photo ? <img src={item.photo.large} alt={`Photo of ${item.name}`} width={160} height={160} /> : <span className="thumb-empty">No photo</span>}
      </div>
      <div className="queue-body">
        <span className="badge">Memorial</span>
        <h2>{item.name}</h2>
        <p className="muted">{[item.breed ?? SPECIES_LABEL[item.species], place(item.place), VISIBILITY_LABEL[item.visibility]].join(' · ')}</p>
        {item.story && <p className="story">{item.story}</p>}
        {item.favouriteLabel && <p className="muted">Favourite: {item.favouriteLabel}</p>}
        <Why held={item.held} reports={item.reports} />
      </div>
      <div className="queue-side">
        <Wait since={item.since} />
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
      <div className="queue-media">
        <img src={item.large} alt={`Photo of ${item.name}`} width={160} height={160} />
      </div>
      <div className="queue-body">
        <span className="badge">Photo</span>
        <h2>
          Photo of <SiteLink slug={item.slug}>{item.name}</SiteLink>
        </h2>
        {item.sensitive && <p className="muted">The owner marked it sensitive (shown blurred).</p>}
        <Why held={item.held} reports={item.reports} />
      </div>
      <div className="queue-side">
        <Wait since={item.since} />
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
    <li className="queue-item no-media">
      <div className="queue-body">
        <span className="badge">Message</span>
        <h2>
          Message on <SiteLink slug={item.slug}>{item.petName}</SiteLink>
        </h2>
        <blockquote className="quote">
          <p>{item.text}</p>
          <footer className="muted">{item.author ?? 'Anonymous'}</footer>
        </blockquote>
        <Why held={item.held} holdReason={item.holdReason} reports={item.reports} />
      </div>
      <div className="queue-side">
        <Wait since={item.since} />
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
