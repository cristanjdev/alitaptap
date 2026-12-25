import type {
  DatesTodayItem,
  EditedMemorial,
  FamilyInvite,
  FamilyMember,
  Grove,
  InviteInfo,
  ReminderLink,
  ReminderState,
  LightResult,
  MadeMemorial,
  Me,
  Memorial,
  MessageResult,
  OfferingKind,
  OfferingResult,
  OwnPet,
  ParkList,
  ParkSummary,
  ReportReason,
  ReportTarget,
  SearchResult,
} from '../shared/types.ts';
import { getTurnstileToken } from './turnstile.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly reason: string | undefined;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, details: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.reason = typeof details.reason === 'string' ? details.reason : undefined;
    this.details = details;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      // JSON bodies are strings; form data sets its own type, with the boundary.
      headers: { Accept: 'application/json', ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(response.status, typeof body.error === 'string' ? body.error : 'server_error', body);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

let starting: Promise<void> | null = null;

/** One visitor session per tab: Turnstile once, then a 12-hour cookie. */
function startSession(withTurnstile: boolean): Promise<void> {
  starting ??= (async () => {
    const token = withTurnstile ? await getTurnstileToken() : '';
    await request<void>('/api/session', { method: 'POST', body: JSON.stringify({ token }) });
  })().finally(() => {
    starting = null;
  });
  return starting;
}

async function write<T>(path: string, body: unknown): Promise<T> {
  const init: RequestInit = { method: 'POST', body: JSON.stringify(body) };
  try {
    return await request<T>(path, init);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && error.code === 'session_required') {
      try {
        await startSession(error.details.turnstile === true);
      } catch (cause) {
        throw cause instanceof ApiError ? cause : new ApiError(403, 'challenge_failed');
      }
      return request<T>(path, init);
    }
    throw error;
  }
}

const enc = encodeURIComponent;

export const api = {
  memorial: (slug: string) => request<Memorial>(`/api/memorials/${enc(slug)}`),
  parks: () => request<ParkList>('/api/parks'),
  park: (place: string) => request<ParkSummary>(`/api/parks/${enc(place)}`),
  grove: (place: string, grove: number) => request<Grove>(`/api/parks/${enc(place)}/groves/${grove}`),
  datesToday: (place?: string) => request<DatesTodayItem[]>(`/api/dates-today${place ? `?place=${enc(place)}` : ''}`),
  search: (query: string) => request<SearchResult[]>(`/api/search?q=${enc(query)}`),

  light: (slug: string) => write<LightResult>(`/api/memorials/${enc(slug)}/lights`, {}),
  offer: (slug: string, kind: OfferingKind) => write<OfferingResult>(`/api/memorials/${enc(slug)}/offerings`, { kind }),
  message: (slug: string, text: string, name: string) =>
    write<MessageResult>(`/api/memorials/${enc(slug)}/messages`, { text, name }),
  report: (slug: string, target: ReportTarget, targetId: string | null, reason: ReportReason, details: string) =>
    write<{ ok: true }>(`/api/memorials/${enc(slug)}/reports`, { target, targetId, reason, details }),

  me: () => request<Me>('/api/me'),
  myMemorials: () => request<OwnPet[]>('/api/me/memorials'),
  signIn: (email: string, password: string) => write<{ user: { email: string } }>('/api/auth/sign-in', { email, password }),
  /** Emails a code, for registering or for a forgotten password (devCode comes back only in the Worker tests). */
  startSignIn: (email: string) => write<{ sent: true; devCode?: string }>('/api/auth/start', { email }),
  /** The code from the email, and the password to set. */
  verifySignIn: (email: string, code: string, password: string) =>
    request<{ user: { email: string } }>('/api/auth/verify', { method: 'POST', body: JSON.stringify({ email, code, password }) }),
  signOut: () => request<void>('/api/auth/sign-out', { method: 'POST' }),
  makeMemorial: (form: FormData) => request<MadeMemorial>('/api/memorials', { method: 'POST', body: form }),
  editMemorial: (slug: string, form: FormData) =>
    request<EditedMemorial>(`/api/memorials/${enc(slug)}/edit`, { method: 'POST', body: form }),
  deleteMemorial: (slug: string) => request<{ ok: true }>(`/api/memorials/${enc(slug)}/delete`, { method: 'POST' }),
  deleteAccount: (password: string) =>
    request<{ ok: true }>('/api/me/delete', { method: 'POST', body: JSON.stringify({ password }) }),
  hideMessage: (id: string) => request<{ ok: true }>(`/api/messages/${enc(id)}/hide`, { method: 'POST' }),

  family: (slug: string) => request<{ members: FamilyMember[] }>(`/api/memorials/${enc(slug)}/family`),
  inviteFamily: (slug: string, email: string, lang: string) =>
    request<FamilyInvite>(`/api/memorials/${enc(slug)}/family`, { method: 'POST', body: JSON.stringify({ email, lang }) }),
  removeFamily: (id: string) => request<{ ok: true }>(`/api/family/${enc(id)}/remove`, { method: 'POST' }),
  leaveFamily: (slug: string) => request<{ ok: true }>(`/api/memorials/${enc(slug)}/leave`, { method: 'POST' }),
  invite: (token: string) => request<InviteInfo>(`/api/invites/${enc(token)}`),
  acceptInvite: (token: string) => request<{ slug: string }>(`/api/invites/${enc(token)}/accept`, { method: 'POST' }),

  reminder: (slug: string) => request<ReminderState>(`/api/memorials/${enc(slug)}/reminder`),
  setReminder: (slug: string, on: boolean, lang: string) =>
    request<ReminderState>(`/api/memorials/${enc(slug)}/reminder`, { method: 'POST', body: JSON.stringify({ on, lang }) }),
  reminderExampleUrl: (slug: string, lang: string) => `/api/memorials/${enc(slug)}/reminder/example?lang=${lang}`,
  reminderLink: (id: string, sig: string) => request<ReminderLink>(`/api/reminders/${enc(id)}?s=${enc(sig)}`),
  stopReminder: (id: string, sig: string) => request<{ ok: true }>(`/api/reminders/${enc(id)}/stop?s=${enc(sig)}`, { method: 'POST' }),

  /** Admins: 403 second_factor until the authenticator code is given (devCode only in the Worker tests). */

  /** Fire and forget: product analytics must never get in the visitor's way. */
  event: (name: 'share_messenger' | 'share_native' | 'copy_link' | 'qr_download', slug?: string) => {
    void request<void>('/api/events', { method: 'POST', body: JSON.stringify({ name, slug }) }).catch(() => undefined);
  },
};

/** Maps an API failure to a message key under `errors.`. */
export function errorKey(error: unknown): 'network' | 'slowDown' | 'challenge' | 'blocked' | 'generic' {
  if (!(error instanceof ApiError)) return 'generic';
  if (error.status === 0) return 'network';
  if (error.status === 429) return 'slowDown';
  if (error.code === 'challenge_failed') return 'challenge';
  if (error.code === 'blocked') return 'blocked';
  return 'generic';
}
