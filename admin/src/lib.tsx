import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router';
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

/** Asks again how many items wait for review, after a decision anywhere in the app. */
export const RefreshWaiting = createContext<() => void>(() => undefined);

/** The part of the top header over the page, where each page puts its own heading and buttons. */
export const HeaderSlot = createContext<HTMLElement | null>(null);

/** A page's title, one short sentence and its buttons, shown in the header over the sidebar and the page. */
export function PageHeader({ title, note, back, children }: { title: string; note?: ReactNode; back?: { to: string; label: string }; children?: ReactNode }) {
  const slot = useContext(HeaderSlot);
  if (!slot) return null;
  return createPortal(
    <>
      {back && (
        <Link to={back.to} className="btn topbar-back" aria-label={`Back to ${back.label.toLowerCase()}`} title={`Back to ${back.label.toLowerCase()}`}>
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
      )}
      <div className="topbar-text">
        <h1 title={title}>{title}</h1>
        {note && <p>{note}</p>}
      </div>
      {children && <div className="topbar-actions">{children}</div>}
    </>,
    slot,
  );
}

/** Loads once per `key`; `reload` fetches again and keeps showing the old data meanwhile. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data: T | null; error: unknown; loading: boolean }>({ data: null, error: null, loading: true });
  const [round, setRound] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  // Only the newest answer counts, so a refresh that was on its way never undoes a change just made.
  const latest = useRef(0);

  useEffect(() => {
    const mine = ++latest.current;
    setState((s) => ({ ...s, loading: true }));
    loader.current().then(
      (data) => mine === latest.current && setState({ data, error: null, loading: false }),
      (error: unknown) => mine === latest.current && setState((s) => ({ data: s.data, error, loading: false })),
    );
    return () => {
      latest.current++;
    };
  }, [key, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const set = useCallback((data: T) => {
    latest.current++;
    setState({ data, error: null, loading: false });
  }, []);
  return { ...state, reload, set };
}

const FRESH_EVERY = 60_000;

/** Keeps a page's numbers up to date while it is open: every minute, and on coming back to the tab. */
export function useKeepFresh(refresh: () => void, paused = false) {
  useEffect(() => {
    if (paused) return;
    const run = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(run, FRESH_EVERY);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [refresh, paused]);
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

/** The same in one or two words, for tables. */
export const VISIBILITY_SHORT: Record<Visibility, string> = { ...VISIBILITY_LABEL, unlisted: 'Unlisted' };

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
  // Only the newest request may answer, so a slow reply to an old filter never replaces a newer one.
  const latest = useRef(0);

  const fetchPage = useCallback(async (cursor: string | null, replace: boolean) => {
    const round = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const page = await loader.current(cursor);
      if (round !== latest.current) return;
      setItems((old) => (replace ? page.items : [...old, ...page.items]));
      setNext(page.next);
    } catch (cause) {
      if (round === latest.current) setError(cause);
    } finally {
      if (round === latest.current) setLoading(false);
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

/** A list's filters, kept in the address so a filtered list can be bookmarked and come back to. */
export function useFilters<K extends string>(names: readonly K[]) {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(names.map((name) => [name, params.get(name) ?? ''])) as Record<K, string>;
  return {
    values,
    key: params.toString(),
    active: names.some((name) => values[name] !== ''),
    set: (name: K, value: string) => {
      const next = new URLSearchParams(params);
      if (value) next.set(name, value);
      else next.delete(name);
      setParams(next, { replace: true });
    },
    clear: () => setParams({}, { replace: true }),
  };
}

/** Search as you type, after a short pause. */
export function SearchBox({ value, onChange, label, placeholder, maxLength, wait = 350 }: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  maxLength: number;
  wait?: number;
}) {
  const [typed, setTyped] = useState(value);
  const sent = useRef(value);
  const send = useRef(onChange);
  send.current = onChange;

  useEffect(() => {
    if (typed.trim() === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = typed.trim();
      send.current(sent.current);
    }, wait);
    return () => clearTimeout(timer);
  }, [typed, wait]);

  // Changed from outside, such as by "Clear filters".
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setTyped(value);
  }, [value]);

  return (
    <div className="search">
      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.8-3.8" />
      </svg>
      <input type="search" aria-label={label} placeholder={placeholder} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={maxLength} />
    </div>
  );
}

/** Grey shapes in place of a page that is still loading. */
export function Loading() {
  return (
    <div role="status">
      <span className="sr-only">Loading…</span>
      <div className="loading-page" aria-hidden="true">
        <span className="skeleton" />
        <span className="skeleton" />
        <span className="skeleton" />
      </div>
    </div>
  );
}

export interface Column {
  label: string;
  num?: boolean;
}

/** One list page's card: its filters, the table and how many rows are shown. */
export function ListCard<T>({ list, columns, noun, empty, tools, children }: {
  list: ReturnType<typeof useMore<T>>;
  columns: readonly Column[];
  noun: readonly [one: string, many: string];
  empty: string;
  tools: ReactNode;
  /** Draws one row. */
  children: (item: T) => ReactNode;
}) {
  const first = list.loading && list.items.length === 0;
  const count = list.items.length;
  return (
    <section className="list-card" aria-busy={list.loading}>
      <div className="toolbar">{tools}</div>
      {list.error !== null && <ErrorNote error={list.error} onRetry={list.reload} />}
      {(count > 0 || first) && (
        <div className="table-wrap">
          <table className={list.loading && count > 0 ? 'data refreshing' : 'data'}>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.label} scope="col" className={column.num ? 'num' : undefined}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {first
                ? Array.from({ length: 8 }, (_, row) => (
                    <tr key={row} aria-hidden="true">
                      {columns.map((column) => (
                        <td key={column.label}><span className="skeleton skeleton-line" /></td>
                      ))}
                    </tr>
                  ))
                : list.items.map(children)}
            </tbody>
          </table>
        </div>
      )}
      {!list.loading && list.error === null && count === 0 && <p className="empty">{empty}</p>}
      <div className="list-foot">
        <p className="muted" role="status">
          {list.loading ? 'Loading…' : count > 0 ? `${list.hasMore ? 'First ' : ''}${formatNumber(count)} ${count === 1 ? noun[0] : noun[1]}` : ''}
        </p>
        {list.hasMore && (
          <button type="button" className="btn" onClick={list.more} disabled={list.loading}>
            Show more
          </button>
        )}
      </div>
    </section>
  );
}
