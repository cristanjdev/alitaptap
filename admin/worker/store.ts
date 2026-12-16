import type {
  AdminAccount,
  AdminAccountRow,
  AdminMemorial,
  AdminMemorialRow,
  AdminStats,
  AuditEntry,
  MemorialStatus,
} from '../../shared/admin.ts';
import { addDays, manilaDay } from '../../shared/dates.ts';
import type { ParkLayout, ParkList, ReportTarget, ReviewDecision, ReviewQueue, Visibility } from '../../shared/types.ts';
import { mockAccounts } from '../../worker/auth.ts';
import type { CoreEnv } from '../../worker/env.ts';
import { MockStore, photoKeys, type MockPet } from '../../worker/mock-store.ts';
import { getMockStore, useMockStore, type Purge } from '../../worker/store.ts';
import { SupabaseError, SupabaseStore } from '../../worker/supabase-store.ts';
import type { Actor } from './staff.ts';

/**
 * The staff side of the data: the admin_* functions in supabase/migrations/20261212000100_staff.sql,
 * or the same over the sample data. Every change takes the acting staff member and is written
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

// ---------------------------------------------------------------------------------------
// Sample data
// ---------------------------------------------------------------------------------------

const mask = (email: string | null | undefined): string | null =>
  email && email.includes('@') ? `${email.slice(0, 1)}•••${email.slice(email.lastIndexOf('@'))}` : null;

const manila = (iso: string): string => manilaDay(new Date(iso));

/** The sample store with the staff side added. Same data as the public Worker sees in tests and `npm run dev`. */
export class MockStaffStore extends MockStore implements StaffStore {
  private readonly audit: AuditEntry[] = [];
  private readonly usedSteps = new Set<string>();

  private log(actor: Actor, action: string, targetType: string | null, targetId: string | null, details: Record<string, unknown> = {}) {
    this.audit.push({
      id: this.audit.length + 1,
      at: new Date().toISOString(),
      actor: actor.email,
      role: actor.role,
      action,
      targetType,
      targetId,
      details,
    });
  }

  private requireSuper(actor: Actor) {
    if (actor.role !== 'superadmin') throw new Error('superadmins only');
  }

  private ownerRef(owner: string | null) {
    return { id: owner, email: mask(owner ? mockAccounts.get(owner)?.email : null), blocked: owner ? this.blocked.has(owner) : false };
  }

  private history(type: string, id: string): AuditEntry[] {
    return this.audit
      .filter((a) => a.targetType === type && a.targetId === id)
      .toReversed()
      .slice(0, 20)
      .map(({ id: n, at, actor, action, details }) => ({ id: n, at, actor, action, details }));
  }

  async stats(days: number): Promise<AdminStats> {
    const span = Math.min(Math.max(days, 7), 90);
    const today = manilaDay();
    const list = Array.from({ length: span }, (_, i) => addDays(today, i - span + 1));
    const pets = [...this.pets.values()];
    const count = (pick: (day: string) => number) => list.map(pick);
    const messages = pets.flatMap((p) => p.messages);
    const shares = this.events.filter((e) => ['share_messenger', 'share_native', 'copy_link', 'qr_download'].includes(e.name));
    const published = pets.filter((p) => p.status === 'published');
    return {
      days: list,
      series: {
        memorials: count((d) => pets.filter((p) => manila(p.createdAt) === d).length),
        accounts: count((d) => [...mockAccounts.values()].filter((a) => manila(a.createdAt) === d).length),
        lights: count((d) => pets.reduce((sum, p) => sum + (p.lightsByDay.get(d) ?? 0), 0)),
        messages: count((d) => messages.filter((m) => manila(m.createdAt) === d).length),
        shares: count((d) => shares.filter((e) => manilaDay(new Date(e.at)) === d).length),
      },
      totals: {
        memorials: pets.length,
        published: published.length,
        pending: pets.filter((p) => p.status === 'pending').length,
        hidden: pets.filter((p) => p.status === 'hidden').length,
        public: published.filter((p) => p.pet.visibility === 'public').length,
        unlisted: published.filter((p) => p.pet.visibility === 'unlisted').length,
        familyOnly: published.filter((p) => p.pet.visibility === 'family').length,
        accounts: mockAccounts.size,
        blocked: this.blocked.size,
        lights: pets.reduce((sum, p) => sum + p.lights, 0),
        sampaguita: pets.reduce((sum, p) => sum + p.sampaguita, 0),
        favourite: pets.reduce((sum, p) => sum + p.favourite, 0),
        messages: messages.filter((m) => m.status === 'visible').length,
        heldMessages: messages.filter((m) => m.status === 'held').length,
        shares: shares.length,
        reminders: this.reminders.size,
        openReports: this.reports.filter((r) => r.status === 'open').length,
        heldPhotos: pets.filter((p) => p.photo?.status === 'pending').length,
        parkLayout: this.layout,
        closedParks: this.parkCodes().filter((code) => this.closed.has(code)).length,
      },
    };
  }

  private row(entry: MockPet): MemorialRow {
    return {
      id: entry.id,
      slug: entry.pet.slug,
      name: entry.pet.name,
      species: entry.pet.species,
      place: entry.pet.place,
      status: entry.status,
      visibility: entry.pet.visibility,
      createdAt: entry.createdAt,
      owner: this.ownerRef(entry.owner),
      photo: entry.photo?.small ?? null,
      lights: entry.lights,
      messages: entry.messages.filter((m) => m.status === 'visible').length,
      openReports: this.reports.filter((r) => r.petId === entry.id && r.status === 'open').length,
    };
  }

  async memorials(f: MemorialFilter) {
    const term = f.query?.trim().toLowerCase() || null;
    const all = [...this.pets.values()]
      .filter((e) => !f.status || e.status === f.status)
      .filter((e) => !f.visibility || e.pet.visibility === f.visibility)
      .filter((e) => !f.place || e.pet.place === f.place)
      .filter((e) => !term || e.pet.name.toLowerCase().includes(term) || e.pet.slug === term)
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .filter((e) => !f.before || e.createdAt < f.before.at || (e.createdAt === f.before.at && e.id < f.before.id));
    const items = all.slice(0, f.limit);
    const last = items.at(-1);
    return { items: items.map((e) => this.row(e)), next: all.length > f.limit && last ? { at: last.createdAt, id: last.id } : null };
  }

  async memorial(id: string): Promise<AdminMemorial | null> {
    const entry = this.byId(id);
    if (!entry) return null;
    const { pet } = entry;
    const lantern = entry.status === 'published' ? entry.lanterns[this.layout] : null;
    return {
      id: entry.id,
      slug: pet.slug,
      name: pet.name,
      species: pet.species,
      breed: pet.breed,
      place: pet.place,
      born: pet.born,
      passed: pet.passed,
      adopted: pet.adopted,
      story: pet.story,
      status: entry.status,
      visibility: pet.visibility,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      lantern: lantern && pet.visibility === 'public' ? { place: lantern.park, grove: lantern.grove, slot: lantern.slot } : null,
      owner: this.ownerRef(entry.owner),
      photo: entry.photo && {
        id: entry.photo.id,
        small: entry.photo.small,
        large: entry.photo.large,
        status: entry.photo.status,
        sensitive: entry.photo.sensitive,
        reported: entry.photo.reported,
      },
      counts: {
        lights: entry.lights,
        sampaguita: entry.sampaguita,
        favourite: entry.favourite,
        messages: entry.messages.filter((m) => m.status === 'visible').length,
        family: entry.family.filter((f) => f.user && f.acceptedAt).length,
        reminders: [...this.reminders.values()].filter((r) => r.slug === pet.slug).length,
      },
      messages: entry.messages
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50)
        .map((m) => ({ id: m.id, name: m.name, text: m.text, status: m.status, holdReason: m.holdReason, createdAt: m.createdAt })),
      reports: this.reports
        .filter((r) => r.petId === entry.id)
        .toReversed()
        .slice(0, 50)
        .map((r) => ({ id: r.id, target: r.target, reason: r.reason, details: r.details, status: r.status, createdAt: r.createdAt })),
      history: this.history('pet', entry.id),
    };
  }

  async changeMemorial(actor: Actor, id: string, change: MemorialChange, reason: string | null) {
    this.requireSuper(actor);
    const entry = this.byId(id);
    if (!entry) return null;
    const before = { status: entry.status, visibility: entry.pet.visibility };
    if (change.status) entry.status = change.status;
    if (change.visibility) entry.pet.visibility = change.visibility;
    if (change.status === 'hidden' && before.status !== 'hidden') {
      for (const r of this.reports) {
        if (r.petId === id && r.target === 'pet' && r.status === 'open') Object.assign(r, { status: 'removed', reviewer: actor.id, resolvedAt: new Date().toISOString() });
      }
    }
    this.syncLantern(entry);
    const after = { status: entry.status, visibility: entry.pet.visibility };
    this.log(actor, 'memorial.update', 'pet', id, { slug: entry.pet.slug, name: entry.pet.name, reason, before, after });
    return after;
  }

  async removeMemorial(actor: Actor, id: string, reason: string) {
    this.requireSuper(actor);
    const entry = this.byId(id);
    if (!entry) return null;
    this.pets.delete(entry.pet.slug);
    this.dropReminders(entry.pet.slug, null);
    for (let i = this.reports.length - 1; i >= 0; i--) {
      if (this.reports[i]!.petId === id) this.reports.splice(i, 1);
    }
    const purge = entry.photo ? photoKeys(entry.photo) : [];
    this.log(actor, 'memorial.delete', 'pet', id, { slug: entry.pet.slug, name: entry.pet.name, owner: entry.owner, reason, photoFiles: purge.length });
    return { purge };
  }

  async accounts(f: AccountFilter) {
    const term = f.query?.trim().toLowerCase() || null;
    const pets = [...this.pets.values()];
    const all = [...mockAccounts]
      .map(([id, a]) => ({ id, ...a }))
      .filter((a) => !term || a.email.includes(term) || a.id === term)
      .filter((a) => f.blocked === null || this.blocked.has(a.id) === f.blocked)
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .filter((a) => !f.before || a.createdAt < f.before.at || (a.createdAt === f.before.at && a.id < f.before.id));
    const items = all.slice(0, f.limit);
    const last = items.at(-1);
    return {
      items: items.map((a) => ({
        id: a.id,
        email: mask(a.email)!,
        createdAt: a.createdAt,
        lastSignInAt: a.lastSignInAt,
        blocked: this.blocked.has(a.id),
        memorials: pets.filter((p) => p.owner === a.id).length,
        familyOf: pets.filter((p) => p.owner !== a.id && p.family.some((m) => m.user === a.id && m.acceptedAt)).length,
      })),
      next: all.length > f.limit && last ? { at: last.createdAt, id: last.id } : null,
    };
  }

  async account(id: string): Promise<AdminAccount | null> {
    const a = mockAccounts.get(id);
    if (!a) return null;
    const pets = [...this.pets.values()];
    const blocked = this.blocked.get(id);
    return {
      id,
      email: mask(a.email)!,
      createdAt: a.createdAt,
      lastSignInAt: a.lastSignInAt,
      blocked: blocked ?? null,
      memorials: pets
        .filter((p) => p.owner === id)
        .map((p) => ({ id: p.id, slug: p.pet.slug, name: p.pet.name, species: p.pet.species, status: p.status, visibility: p.pet.visibility, createdAt: p.createdAt })),
      familyOf: pets.flatMap((p) => {
        const member = p.owner !== id ? p.family.find((m) => m.user === id && m.acceptedAt) : undefined;
        return member ? [{ id: p.id, slug: p.pet.slug, name: p.pet.name, joinedAt: member.acceptedAt }] : [];
      }),
      reminders: [...this.reminders.values()].filter((r) => r.user === id).length,
      history: this.history('account', id),
    };
  }

  async revealEmail(actor: Actor, id: string, reason: string) {
    this.requireSuper(actor);
    const a = mockAccounts.get(id);
    if (!a) return null;
    this.log(actor, 'account.reveal_email', 'account', id, { reason });
    return a.email;
  }

  async setBlocked(actor: Actor, id: string, blocked: boolean, reason: string | null) {
    this.requireSuper(actor);
    if (!mockAccounts.has(id)) return false;
    if (blocked) this.blocked.set(id, { at: this.blocked.get(id)?.at ?? new Date().toISOString(), reason });
    else this.blocked.delete(id);
    this.log(actor, blocked ? 'account.block' : 'account.unblock', 'account', id, { reason });
    return true;
  }

  async removeAccount(actor: Actor, id: string, reason: string) {
    this.requireSuper(actor);
    const a = mockAccounts.get(id);
    if (!a) return null;
    const purge: string[] = [];
    let memorials = 0;
    for (const entry of [...this.pets.values()]) {
      if (entry.owner === id) {
        if (entry.photo) purge.push(...photoKeys(entry.photo));
        this.pets.delete(entry.pet.slug);
        this.dropReminders(entry.pet.slug, null);
        memorials += 1;
      } else {
        entry.family = entry.family.filter((m) => m.user !== id);
      }
    }
    for (const [key, r] of this.reminders) if (r.user === id) this.reminders.delete(key);
    this.log(actor, 'account.delete', 'account', id, { email: mask(a.email), memorials, photoFiles: purge.length, reason });
    return { purge, memorials };
  }

  async deleteSignIn(id: string) {
    mockAccounts.delete(id);
    this.blocked.delete(id);
  }

  queue() {
    return this.reviewQueue();
  }

  async decide(actor: Actor, target: ReportTarget, id: string, decision: ReviewDecision) {
    const pet =
      target === 'pet'
        ? id
        : target === 'photo'
          ? [...this.pets.values()].find((e) => e.photo?.id === id)?.id
          : [...this.pets.values()].find((e) => e.messages.some((m) => m.id === id))?.id;
    const result = await this.review(actor.id, target, id, decision);
    if (result !== 'not_found') this.log(actor, `review.${decision}`, target, id, { pet: pet ?? null });
    return result;
  }

  parks() {
    return this.parkList();
  }

  async switchLayout(actor: Actor, layout: ParkLayout) {
    this.requireSuper(actor);
    const before = this.layout;
    await this.setParkLayout(layout);
    this.log(actor, 'parks.layout', 'settings', 'park_layout', { before, after: layout });
  }

  async openPark(actor: Actor, park: string, open: boolean) {
    this.requireSuper(actor);
    const done = await this.setParkOpen(park, open);
    if (done) this.log(actor, open ? 'parks.open' : 'parks.close', 'park', park);
    return done;
  }

  async record(actor: Actor, action: `staff.${string}`, details: Record<string, unknown> = {}) {
    this.log(actor, action, 'staff', actor.id, details);
  }

  async activity(f: AuditFilter) {
    const all = this.audit
      .toReversed()
      .filter((a) => !f.action || a.action.startsWith(f.action))
      .filter((a) => !f.targetType || a.targetType === f.targetType)
      .filter((a) => !f.targetId || a.targetId === f.targetId)
      .filter((a) => f.before === null || a.id < f.before);
    const items = all.slice(0, f.limit);
    return { items, next: all.length > f.limit ? items.at(-1)!.id : null };
  }

  async claimTotp(email: string, step: number) {
    const key = `${email}|${step}`;
    if (this.usedSteps.has(key)) return false;
    this.usedSteps.add(key);
    return true;
  }
}

useMockStore(() => new MockStaffStore());

export function getStaffStore(env: CoreEnv): StaffStore {
  const mock = getMockStore(env);
  if (mock) {
    if (!(mock instanceof MockStaffStore)) throw new Error('The sample store was made before the admin Worker loaded');
    return mock;
  }
  return new SupabaseStaffStore(env);
}
