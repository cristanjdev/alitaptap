import type { PetDraft } from '../shared/memorial-form.ts';
import type {
  DatesTodayItem,
  EditedMemorial,
  ExportedPet,
  FamilyMember,
  Grove,
  LightResult,
  MadeMemorial,
  Memorial,
  OfferingKind,
  OfferingResult,
  OwnPet,
  ParkList,
  ParkSummary,
  ReportReason,
  ReportTarget,
  SearchResult,
} from '../shared/types.ts';
import type { CoreEnv } from './env.ts';
import type {
  AcceptError,
  DueReminder,
  ExportedReminder,
  InviteError,
  NewMessage,
  NewPhoto,
  PhotoChange,
  PrivateMemorial,
  Purge,
  Store,
  StoredInvite,
  StoredMessage,
} from './store.ts';

/** A database function answered with an error status. */
export class SupabaseError extends Error {
  readonly status: number;

  constructor(fn: string, status: number, body: string) {
    super(`Supabase ${fn} failed with ${status}: ${body.slice(0, 200)}`);
    this.status = status;
  }
}

type NotFound = { error: 'not_found' };

/**
 * How long to wait for the database. Longer than the 8 seconds Supabase gives a statement, so
 * a slow write has normally been cancelled there before we say it failed.
 */
const TIMEOUT_MS = 10_000;

/**
 * Calls the database functions in supabase/migrations/*.sql through
 * Supabase's REST API. Reads use the anon key, writes the service-role key. The SQL itself is
 * tested in tests/db.test.ts.
 */
export class SupabaseStore implements Store {
  protected readonly env: CoreEnv;

  constructor(env: CoreEnv) {
    this.env = env;
  }

  protected async rpc<T>(fn: string, args: Record<string, unknown>, write = false): Promise<T> {
    const url = this.env.SUPABASE_URL?.replace(/\/+$/, '');
    const key = write ? this.env.SUPABASE_SERVICE_ROLE_KEY : this.env.SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('Supabase is not configured: set SUPABASE_URL and the keys');
    const headers: Record<string, string> = {
      apikey: key,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    // Legacy keys are JWTs and go in Authorization too; the newer sb_ keys go in apikey only.
    if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
    const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new SupabaseError(fn, response.status, await response.text());
    // A function that returns nothing (admin_record, log_event) answers 204 with an empty body.
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  getMemorial(slug: string, viewer: string | null = null) {
    // A signed-in owner is asked about as themselves, which needs the service-role key.
    return viewer
      ? this.rpc<Memorial | PrivateMemorial | null>('get_memorial_for', { p_user: viewer, p_slug: slug }, true)
      : this.rpc<Memorial | PrivateMemorial | null>('get_memorial', { p_slug: slug });
  }

  getPark(place: string) {
    return this.rpc<ParkSummary | null>('get_park', { p_place: place });
  }

  parkList() {
    return this.rpc<ParkList>('park_list', {});
  }

  getGrove(place: string, grove: number) {
    return this.rpc<Grove>('get_grove', { p_place: place, p_grove: grove });
  }

  datesToday(place: string | null, limit: number) {
    return this.rpc<DatesTodayItem[]>('dates_today', { p_place: place, p_limit: limit });
  }

  search(query: string, limit: number) {
    return this.rpc<SearchResult[]>('search_pets', { p_query: query, p_limit: limit });
  }

  addLight(slug: string, visitor: string, user: string | null = null) {
    return this.rpc<LightResult | null>('add_light', { p_slug: slug, p_visitor: visitor, p_user: user }, true);
  }

  addOffering(slug: string, kind: OfferingKind, visitor: string, user: string | null = null) {
    return this.rpc<OfferingResult | null>('add_offering', { p_slug: slug, p_kind: kind, p_visitor: visitor, p_user: user }, true);
  }

  addMessage(slug: string, message: NewMessage, visitor: string, user: string | null = null) {
    return this.rpc<StoredMessage | null>('add_message', {
      p_slug: slug,
      p_name: message.name,
      p_body: message.text,
      p_status: message.status,
      p_hold_reason: message.holdReason,
      p_visitor: visitor,
      p_user: user,
    }, true);
  }

  async addReport(
    slug: string,
    target: ReportTarget,
    targetId: string | null,
    reason: ReportReason,
    details: string | null,
    reporter: string,
    user: string | null = null,
  ) {
    const result = await this.rpc<{ ok: boolean } | null>('add_report', {
      p_slug: slug,
      p_target: target,
      p_target_id: targetId,
      p_reason: reason,
      p_details: details,
      p_reporter: reporter,
      p_user: user,
    }, true);
    return result?.ok === true;
  }

  async logEvent(name: string, slug: string | null, session: string | null) {
    await this.rpc<null>('log_event', { p_name: name, p_slug: slug, p_session: session, p_details: null }, true);
  }

  async createMemorial(owner: string, pet: PetDraft, hold: boolean, photo: NewPhoto | null) {
    const made = await this.rpc<MadeMemorial | { error: 'daily_limit' }>('create_memorial', {
      p_owner: owner,
      p_pet: pet,
      p_hold: hold,
      p_photo: photo,
    }, true);
    return 'error' in made ? made.error : made;
  }

  listPets(owner: string) {
    return this.rpc<OwnPet[]>('list_pets_for', { p_user: owner }, true);
  }

  async updateMemorial(owner: string, slug: string, pet: PetDraft, hold: boolean, photo: PhotoChange | null) {
    const result = await this.rpc<(EditedMemorial & Purge) | NotFound>('update_memorial', {
      p_owner: owner,
      p_slug: slug,
      p_pet: pet,
      p_hold: hold,
      p_photo: photo,
    }, true);
    return 'error' in result ? 'not_found' : result;
  }

  async deleteMemorial(owner: string, slug: string) {
    const result = await this.rpc<Purge | NotFound>('delete_memorial', { p_owner: owner, p_slug: slug }, true);
    return 'error' in result ? 'not_found' : result;
  }

  deleteAccount(user: string) {
    return this.rpc<Purge & { slugs: string[] }>('delete_account', { p_user: user }, true);
  }

  async hideMessage(user: string, message: string) {
    try {
      return await this.rpc<boolean>('hide_message', { p_user: user, p_message: message }, true);
    } catch (error) {
      // hide_message raises "not allowed" (42501), which PostgREST answers with 403.
      if (error instanceof SupabaseError && error.status === 403) return false;
      throw error;
    }
  }

  exportFor(owner: string) {
    return this.rpc<ExportedPet[]>('export_for', { p_user: owner }, true);
  }

  isBlocked(user: string) {
    return this.rpc<boolean>('account_blocked', { p_user: user }, true);
  }

  familyFor(owner: string, slug: string) {
    return this.rpc<FamilyMember[] | null>('family_for', { p_owner: owner, p_slug: slug }, true);
  }

  inviteFamily(owner: string, slug: string, email: string, tokenHash: string, expiresAt: string) {
    return this.rpc<{ id: string } | { error: InviteError }>('invite_family', {
      p_owner: owner,
      p_slug: slug,
      p_email: email,
      p_token_hash: tokenHash,
      p_expires: expiresAt,
    }, true);
  }

  removeFamily(owner: string, member: string) {
    return this.rpc<boolean>('remove_family', { p_owner: owner, p_member: member }, true);
  }

  leaveFamily(user: string, slug: string) {
    return this.rpc<boolean>('leave_family', { p_user: user, p_slug: slug }, true);
  }

  inviteInfo(tokenHash: string) {
    return this.rpc<StoredInvite | null>('invite_info', { p_token_hash: tokenHash }, true);
  }

  acceptInvite(tokenHash: string, user: string, email: string) {
    return this.rpc<{ slug: string } | { error: AcceptError }>('accept_invite', {
      p_token_hash: tokenHash,
      p_user: user,
      p_email: email,
    }, true);
  }

  reminderFor(user: string, slug: string) {
    return this.rpc<{ on: boolean } | null>('reminder_for', { p_user: user, p_slug: slug }, true);
  }

  setReminder(user: { id: string }, slug: string, on: boolean, lang: 'en' | 'fil', consent: string) {
    return this.rpc<{ on: boolean } | null>('set_reminder', {
      p_user: user.id,
      p_slug: slug,
      p_on: on,
      p_lang: lang,
      p_consent: consent,
    }, true);
  }

  dueReminders(day: string, limit: number) {
    return this.rpc<DueReminder[]>('due_reminders', { p_day: day, p_limit: limit }, true);
  }

  markRemindersSent(ids: string[], day: string) {
    return this.rpc<number>('mark_reminders_sent', { p_ids: ids, p_day: day }, true);
  }

  reminderInfo(id: string) {
    return this.rpc<{ slug: string; name: string } | null>('reminder_info', { p_id: id }, true);
  }

  stopReminder(id: string) {
    return this.rpc<boolean>('stop_reminder', { p_id: id }, true);
  }

  remindersOf(user: string) {
    return this.rpc<ExportedReminder[]>('reminders_of', { p_user: user }, true);
  }
}
