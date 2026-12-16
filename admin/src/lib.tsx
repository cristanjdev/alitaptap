import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Staff } from '../../shared/admin.ts';
import { placeName } from '../../shared/places.ts';
import type { Species, Visibility } from '../../shared/types.ts';
import { errorText } from './api.ts';

/** The signed-in staff member and the public site's address, for every page. */
export interface SessionValue {
  staff: Staff;
  siteUrl: string;
  signOut: () => void;
}

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside the signed-in app');
  return value;
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Alitaptap admin`;
  }, [title]);
}

/** Loads once per `key`; `reload` fetches again and keeps showing the old data meanwhile. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data: T | null; error: unknown; loading: boolean }>({ data: null, error: null, loading: true });
  const [round, setRound] = useState(0);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    loader.current().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (error: unknown) => live && setState((s) => ({ data: s.data, error, loading: false })),
    );
    return () => {
      live = false;
    };
  }, [key, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const set = useCallback((data: T) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, set };
}

const number = new Intl.NumberFormat('en-PH');
export const formatNumber = (n: number): string => number.format(n);

/** 1,284 · 12.9K · 4.2M */
export function compact(n: number): string {
  if (n < 10_000) return number.format(n);
  return new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

const dateTime = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const dateOnly = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' });
export const formatDateTime = (iso: string | null | undefined): string => (iso ? dateTime.format(new Date(iso)) : '—');
export const formatDate = (iso: string | null | undefined): string => (iso ? dateOnly.format(new Date(iso.length === 10 ? `${iso}T00:00:00+08:00` : iso)) : '—');

export const SPECIES_LABEL: Record<Species, string> = {
  aspin: 'Aspin',
  puspin: 'Puspin',
  dog: 'Dog',
  cat: 'Cat',
  chicken: 'Chicken',
  bird: 'Bird',
  fish: 'Fish',
  rabbit: 'Rabbit',
  hamster: 'Hamster',
  duck: 'Duck',
  other: 'Other',
};

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  public: 'Public',
  unlisted: 'Unlisted (link only)',
  family: 'Family only',
};

export const STATUS_LABEL: Record<string, string> = {
  published: 'Published',
  pending: 'Waiting for review',
  hidden: 'Taken down',
};

export const REPORT_REASON_LABEL: Record<string, string> = {
  upsetting: 'Upsetting or graphic',
  spam: 'Spam or a scam',
  hurtful: 'Hurtful or disrespectful',
  false_info: 'Not true, or not their pet',
  other: 'Something else',
};

export const HOLD_REASON_LABEL: Record<string, string> = {
  word_list: 'Words on the hold list',
  moderation: 'The automatic check flagged it',
  flagged: 'The automatic check flagged it',
  moderation_unavailable: 'The automatic check was down',
  reports: 'Visitors reported it',
};

export const place = (code: string | null): string => placeName(code) ?? (code ? code : 'No place');

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="error-note" role="alert">
      <p>{errorText(error)}</p>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/**
 * Asks before a change that matters, with a reason that goes in the activity log. Deleting
 * also asks for the name typed out, so a slip of the hand deletes nothing.
 */
export function ConfirmDialog({
  title,
  body,
  action,
  danger,
  needReason,
  typeToConfirm,
  onConfirm,
  onClose,
}: {
  title: string;
  body: ReactNode;
  action: string;
  danger?: boolean;
  needReason: boolean;
  typeToConfirm?: string;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const reasonId = useId();
  const typeId = useId();

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const ready = (!needReason || reason.trim().length >= 3) && (!typeToConfirm || typed.trim() === typeToConfirm);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (cause) {
      setError(cause);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="dialog" onClose={onClose} aria-labelledby={`${reasonId}-title`}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id={`${reasonId}-title`}>{title}</h2>
        <div className="dialog-body">{body}</div>
        {needReason && (
          <>
            <label htmlFor={reasonId} className="label">
              Reason <span className="muted">(saved in the activity log)</span>
            </label>
            <textarea id={reasonId} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} required autoFocus />
          </>
        )}
        {typeToConfirm && (
          <>
            <label htmlFor={typeId} className="label">
              Type <strong>{typeToConfirm}</strong> to confirm
            </label>
            <input id={typeId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </>
        )}
        {error !== null && <ErrorNote error={error} />}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={danger ? 'btn btn-danger' : 'btn btn-primary'} disabled={!ready || busy}>
            {busy ? 'Working…' : action}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** "Load more" for keyset-paged lists. */
export function useMore<T>(load: (cursor: string | null) => Promise<{ items: T[]; next: string | null }>, key: string) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const loader = useRef(load);
  loader.current = load;

  const fetchPage = useCallback(async (cursor: string | null, replace: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const page = await loader.current(cursor);
      setItems((old) => (replace ? page.items : [...old, ...page.items]));
      setNext(page.next);
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPage(null, true);
  }, [key, fetchPage]);

  return {
    items,
    loading,
    error,
    hasMore: next !== null,
    more: () => void fetchPage(next, false),
    reload: () => void fetchPage(null, true),
  };
}
