import type {
  AdminAccount,
  AdminAccountRow,
  AdminMemorial,
  AdminMemorialRow,
  AdminStats,
  AuditEntry,
  Page,
  Staff,
  StaffSession,
} from '../../shared/admin.ts';
import type { ParkLayout, ParkList, ReportTarget, ReviewDecision, ReviewQueue, Visibility } from '../../shared/types.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** More about the error, such as which password rule was missed. */
  readonly detail: string | null;

  constructor(status: number, code: string, detail: string | null = null) {
    super(code);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/** Called when a request finds the session gone: the app goes back to the sign-in page. */
let onSignedOut: () => void = () => undefined;
export const whenSignedOut = (fn: () => void) => {
  onSignedOut = fn;
};

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const code = typeof data.error === 'string' ? data.error : 'server_error';
    if (response.status === 401 && code === 'sign_in_required') onSignedOut();
    throw new ApiError(response.status, code, typeof data.problem === 'string' ? data.problem : null);
  }
  return data as T;
}

const query = (params: Record<string, string | null | undefined>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
  const text = search.toString();
  return text ? `?${text}` : '';
};

export const api = {
  session: () => request<StaffSession>('/api/session'),
  checkPassword: (email: string, password: string) => request<{ ok: true }>('/api/auth/password', { email, password }),
  signIn: (email: string, password: string, totp: string) => request<{ staff: Staff }>('/api/auth/sign-in', { email, password, totp }),
  startReset: (email: string) => request<{ sent: true }>('/api/auth/reset/start', { email }),
  reset: (email: string, code: string, totp: string, password: string) =>
    request<{ staff: Staff }>('/api/auth/reset', { email, code, totp, password }),
  signOut: () => request<void>('/api/auth/sign-out', {}),

  stats: (days: number) => request<AdminStats>(`/api/stats?days=${days}`),

  memorials: (filter: { q?: string; status?: string; visibility?: string; place?: string; cursor?: string | null }) =>
    request<Page<AdminMemorialRow>>(`/api/memorials${query(filter)}`),
  memorial: (id: string) => request<AdminMemorial>(`/api/memorials/${id}`),
  changeMemorial: (id: string, change: { status?: 'published' | 'hidden'; visibility?: Visibility; reason?: string }) =>
    request<{ status: string; visibility: Visibility }>(`/api/memorials/${id}`, change),
  deleteMemorial: (id: string, reason: string) => request<{ ok: true }>(`/api/memorials/${id}/delete`, { reason }),

  accounts: (filter: { q?: string; blocked?: string; cursor?: string | null }) =>
    request<Page<AdminAccountRow>>(`/api/accounts${query(filter)}`),
  account: (id: string) => request<AdminAccount>(`/api/accounts/${id}`),
  revealEmail: (id: string, reason: string) => request<{ email: string }>(`/api/accounts/${id}/reveal`, { reason }),
  setBlocked: (id: string, blocked: boolean, reason: string) => request<{ blocked: boolean }>(`/api/accounts/${id}/block`, { blocked, reason }),
  deleteAccount: (id: string, reason: string) => request<{ ok: true; memorials: number }>(`/api/accounts/${id}/delete`, { reason }),

  queue: () => request<ReviewQueue>('/api/review'),
  waiting: () => request<{ waiting: number }>('/api/review/count'),
  review: (target: ReportTarget, id: string, decision: ReviewDecision) => request<{ ok: true }>('/api/review', { target, id, decision }),

  parks: () => request<ParkList>('/api/parks'),
  setLayout: (layout: ParkLayout) => request<ParkList>('/api/parks/layout', { layout }),
  setParkOpen: (park: string, open: boolean) => request<ParkList>('/api/parks/open', { park, open }),

  activity: (filter: { action?: string; targetType?: string; targetId?: string; cursor?: string | null }) =>
    request<Page<AuditEntry>>(`/api/activity${query(filter)}`),
};

/** Words for an error, for the person using the app. */
export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  switch (error.code) {
    case 'network':
      return 'No connection. Check the network and try again.';
    case 'slow_down':
      return 'Too many tries at once. Wait a minute and try again.';
    case 'not_allowed':
      return 'Your role does not include this.';
    case 'not_found':
      return 'Not found. It may have been deleted already.';
    case 'reason_required':
      return 'Please give a reason. It goes in the activity log.';
    case 'not_yourself':
      return 'You cannot do this to your own account.';
    case 'sign_in_left':
      return 'Everything they made is deleted, but the sign-in itself is not. Try again to finish.';
    case 'bad_sign_in':
      return 'The email, password or authenticator code is wrong.';
    case 'bad_password':
      return 'The email or password is wrong.';
    case 'bad_totp':
      return 'That code is wrong or already used.';
    case 'bad_code':
      return 'One of the codes is wrong or has expired.';
    case 'weak_password':
      switch (error.detail) {
        case 'too_short':
          return 'Use at least 12 characters.';
        case 'too_long':
          return 'That password is too long. Use at most 72 characters.';
        case 'is_email':
          return 'Do not use your email address in the password.';
        default:
          return 'Supabase did not accept that password. Try a longer one that is not used anywhere else.';
      }
    case 'auth_unavailable':
      return 'Sign-in is not working right now. Try again in a few minutes.';
    default:
      return 'Something went wrong. Please try again.';
  }
}
