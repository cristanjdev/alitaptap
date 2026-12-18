import type {
  AdminAccount,
  AdminAccountRow,
  AdminMemorial,
  AdminMemorialRow,
  AdminStats,
  AuditEntry,
  MemorialStatus,
} from '../../shared/admin.ts';
import type { ParkLayout, ParkList, ReportTarget, ReviewDecision, ReviewQueue, Visibility } from '../../shared/types.ts';
import type { CoreEnv } from '../../worker/env.ts';
import type { Purge } from '../../worker/store.ts';
import { SupabaseError, SupabaseStore } from '../../worker/supabase-store.ts';
import type { Actor } from './staff.ts';

/**
 * The staff side of the data: the admin_* functions in supabase/migrations/20261212000100_staff.sql,
 * or the tests' in-memory copy. Every change takes the acting staff member and is written
 * to the activity log together with the change itself.
 */

export interface Cursor {
  at: string;
  id: string;
}

export interface Raw<T, C> {
  items: T[];
  next: C | null;
}

export interface MemorialFilter {
  query: string | null;
  status: MemorialStatus | null;
  visibility: Visibility | null;
  place: string | null;
  before: Cursor | null;
  limit: number;
}

export interface AccountFilter {
  query: string | null;
  blocked: boolean | null;
  before: Cursor | null;
  limit: number;
}

export interface AuditFilter {
  action: string | null;
  targetType: string | null;
  targetId: string | null;
  before: number | null;
  limit: number;
}

/** Rows as the database gives them: photo fields are storage keys, which the Worker turns into addresses. */
export type MemorialRow = AdminMemorialRow;

export interface MemorialChange {
  status?: 'published' | 'hidden';
  visibility?: Visibility;
}

export interface StaffStore {
  stats(days: number): Promise<AdminStats>;
  memorials(filter: MemorialFilter): Promise<Raw<MemorialRow, Cursor>>;
  memorial(id: string): Promise<AdminMemorial | null>;
  changeMemorial(actor: Actor, id: string, change: MemorialChange, reason: string | null): Promise<{ status: string; visibility: Visibility } | null>;
  removeMemorial(actor: Actor, id: string, reason: string): Promise<Purge | null>;
  accounts(filter: AccountFilter): Promise<Raw<AdminAccountRow, Cursor>>;
  account(id: string): Promise<AdminAccount | null>;
  revealEmail(actor: Actor, id: string, reason: string): Promise<string | null>;
  setBlocked(actor: Actor, id: string, blocked: boolean, reason: string | null): Promise<boolean>;
  /** Deletes everything the account made; then deleteSignIn removes the account itself. */
  removeAccount(actor: Actor, id: string, reason: string): Promise<(Purge & { memorials: number }) | null>;
  deleteSignIn(id: string): Promise<void>;
  queue(): Promise<ReviewQueue>;
  decide(actor: Actor, target: ReportTarget, id: string, decision: ReviewDecision): Promise<Purge | 'not_found'>;
  parks(): Promise<ParkList>;
  switchLayout(actor: Actor, layout: ParkLayout): Promise<void>;
  openPark(actor: Actor, park: string, open: boolean): Promise<boolean>;
  record(actor: Actor, action: `staff.${string}`, details?: Record<string, unknown>): Promise<void>;
  activity(filter: AuditFilter): Promise<Raw<AuditEntry, number>>;
  /** False when this authenticator code was already used. */
  claimTotp(email: string, step: number): Promise<boolean>;
}

const actorJson = (actor: Actor) => ({ id: actor.id, email: actor.email, role: actor.role });

// ---------------------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------------------

class SupabaseStaffStore extends SupabaseStore implements StaffStore {
  stats(days: number) {
    return this.rpc<AdminStats>('admin_stats', { p_days: days }, true);
  }

  memorials(f: MemorialFilter) {
    return this.rpc<Raw<MemorialRow, Cursor>>('admin_memorials', {
      p_query: f.query,
      p_status: f.status,
      p_visibility: f.visibility,
      p_place: f.place,
      p_before_at: f.before?.at ?? null,
      p_before_id: f.before?.id ?? null,
      p_limit: f.limit,
    }, true);
  }

  memorial(id: string) {
    return this.rpc<AdminMemorial | null>('admin_memorial', { p_id: id }, true);
  }

  changeMemorial(actor: Actor, id: string, change: MemorialChange, reason: string | null) {
    return this.rpc<{ status: string; visibility: Visibility } | null>('admin_update_memorial', {
      p_actor: actorJson(actor),
      p_id: id,
      p_status: change.status ?? null,
      p_visibility: change.visibility ?? null,
      p_reason: reason,
    }, true);
  }

  removeMemorial(actor: Actor, id: string, reason: string) {
    return this.rpc<Purge | null>('admin_delete_memorial', { p_actor: actorJson(actor), p_id: id, p_reason: reason }, true);
  }

  accounts(f: AccountFilter) {
    return this.rpc<Raw<AdminAccountRow, Cursor>>('admin_accounts', {
      p_query: f.query,
      p_blocked: f.blocked,
      p_before_at: f.before?.at ?? null,
      p_before_id: f.before?.id ?? null,
      p_limit: f.limit,
    }, true);
  }

  account(id: string) {
    return this.rpc<AdminAccount | null>('admin_account', { p_id: id }, true);
  }

  async revealEmail(actor: Actor, id: string, reason: string) {
    const result = await this.rpc<{ email: string } | null>('admin_reveal_email', { p_actor: actorJson(actor), p_id: id, p_reason: reason }, true);
    return result?.email ?? null;
  }

  async setBlocked(actor: Actor, id: string, blocked: boolean, reason: string | null) {
    const result = await this.rpc<{ blocked: boolean } | null>('admin_set_blocked', {
      p_actor: actorJson(actor),
      p_id: id,
      p_blocked: blocked,
      p_reason: reason,
    }, true);
    return result !== null;
  }

  removeAccount(actor: Actor, id: string, reason: string) {
    return this.rpc<(Purge & { memorials: number }) | null>('admin_delete_account', { p_actor: actorJson(actor), p_id: id, p_reason: reason }, true);
  }

  /** Supabase Auth's admin API: removes the sign-in, and with it the profile, family links and reminders. */
  async deleteSignIn(id: string) {
    const url = this.env.SUPABASE_URL?.replace(/\/+$/, '');
    const key = this.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Supabase is not configured');
    const headers: Record<string, string> = { apikey: key };
    if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
    const response = await fetch(`${url}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers, signal: AbortSignal.timeout(8000) });
    // 404: already gone, which is what was wanted.
    if (!response.ok && response.status !== 404) throw new SupabaseError('auth.admin.deleteUser', response.status, await response.text());
  }

  queue() {
    return this.rpc<ReviewQueue>('review_queue', {}, true);
  }

  async decide(actor: Actor, target: ReportTarget, id: string, decision: ReviewDecision) {
    const result = await this.rpc<(Purge & { ok: true }) | { error: 'not_found' }>('admin_review', {
      p_actor: actorJson(actor),
      p_target: target,
      p_id: id,
      p_decision: decision,
    }, true);
    return 'error' in result ? 'not_found' : { purge: result.purge };
  }

  parks() {
    return this.parkList();
  }

  async switchLayout(actor: Actor, layout: ParkLayout) {
    await this.rpc('admin_set_park_layout', { p_actor: actorJson(actor), p_layout: layout }, true);
  }

  async openPark(actor: Actor, park: string, open: boolean) {
    return (await this.rpc<unknown>('admin_set_park_open', { p_actor: actorJson(actor), p_park: park, p_open: open }, true)) !== null;
  }

  async record(actor: Actor, action: `staff.${string}`, details: Record<string, unknown> = {}) {
    await this.rpc('admin_record', { p_actor: actorJson(actor), p_action: action, p_details: details }, true);
  }

  activity(f: AuditFilter) {
    return this.rpc<Raw<AuditEntry, number>>('admin_audit_log', {
      p_action: f.action,
      p_target_type: f.targetType,
      p_target_id: f.targetId,
      p_before_id: f.before,
      p_limit: f.limit,
    }, true);
  }

  claimTotp(email: string, step: number) {
    return this.rpc<boolean>('admin_claim_totp', { p_email: email, p_step: step }, true);
  }
}

let testStaffStore: StaffStore | null = null;

/** The automated tests put their in-memory staff store here (tests/worker/support/mock-staff-store.ts). */
export function useTestStaffStore(store: StaffStore | null): void {
  testStaffStore = store;
}

export function getStaffStore(env: CoreEnv): StaffStore {
  return testStaffStore ?? new SupabaseStaffStore(env);
}
