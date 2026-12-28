import { Link } from 'react-router';
import { ACTION_LABELS, type AuditEntry } from '../../shared/admin.ts';
import { formatDateTime, place } from './lib.tsx';

/** One line of the activity log in words: who did what, to what, and why. */
export function describe(entry: AuditEntry): { what: string; target: { to: string; label: string } | null; detail: string | null } {
  const d = entry.details as Record<string, unknown>;
  const text = (key: string) => (typeof d[key] === 'string' ? (d[key] as string) : null);
  let target: { to: string; label: string } | null = null;
  if (entry.targetType === 'pet' && entry.targetId) {
    target = entry.action === 'memorial.delete' ? null : { to: `/memorials/${entry.targetId}`, label: text('name') ?? 'the memorial' };
  } else if (entry.targetType === 'account' && entry.targetId && entry.action !== 'account.delete') {
    target = { to: `/accounts/${entry.targetId}`, label: 'the account' };
  } else if ((entry.targetType === 'photo' || entry.targetType === 'message') && typeof d.pet === 'string') {
    target = { to: `/memorials/${d.pet}`, label: `a ${entry.targetType}` };
  } else if (entry.targetType === 'pet' && typeof d.pet === 'string') {
    target = { to: `/memorials/${d.pet}`, label: 'the memorial' };
  }

  const parts: string[] = [];
  if (entry.action === 'memorial.update') {
    const before = d.before as Record<string, string> | undefined;
    const after = d.after as Record<string, string> | undefined;
    if (before && after) {
      if (before.status !== after.status) parts.push(`${before.status} → ${after.status}`);
      if (before.visibility !== after.visibility) parts.push(`${before.visibility} → ${after.visibility}`);
    }
  }
  if (entry.action === 'memorial.delete' && text('name')) parts.push(`${text('name')}`);
  if (entry.action === 'account.delete') {
    parts.push(`${text('email') ?? 'account'}, ${String(d.memorials ?? 0)} memorials`);
  }
  if (entry.action === 'parks.layout') parts.push(`${text('before')} → ${text('after')}`);
  if ((entry.action === 'parks.open' || entry.action === 'parks.close') && entry.targetId) parts.push(place(entry.targetId));
  if (text('reason')) parts.push(`“${text('reason')}”`);

  return { what: ACTION_LABELS[entry.action] ?? entry.action, target, detail: parts.join(' · ') || null };
}

export function History({ entries, empty }: { entries: AuditEntry[]; empty: string }) {
  if (entries.length === 0) return <p className="muted">{empty}</p>;
  return (
    <ol className="history">
      {entries.map((entry) => {
        const line = describe(entry);
        return (
          <li key={entry.id}>
            <span className="muted">{formatDateTime(entry.at)}</span>
            <span className="history-what">
              <strong>{line.what}</strong> {line.target && <Link to={line.target.to}>{line.target.label}</Link>}
              {line.detail && <span className="muted"> · {line.detail}</span>}
            </span>
            <span className="muted history-who">{entry.actor}</span>
          </li>
        );
      })}
    </ol>
  );
}
