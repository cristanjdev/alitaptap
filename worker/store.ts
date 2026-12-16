import type { PetDraft } from '../shared/memorial-form.ts';
import type {
  DateKind,
  DatesTodayItem,
  EditedMemorial,
  ExportedPet,
  Grove,
  LightResult,
  MadeMemorial,
  Memorial,
  MemorialMessage,
  OfferingKind,
  OfferingResult,
  FamilyMember,
  OwnPet,
  ParkList,
  ParkSummary,
  ReportReason,
  ReportTarget,
  SearchResult,
  Species,
} from '../shared/types.ts';
import { isMock, type CoreEnv } from './env.ts';
import { MockStore } from './mock-store.ts';
import { SupabaseStore } from './supabase-store.ts';

export type PrivateMemorial = { private: true };

export interface NewMessage {
  name: string | null;
  text: string;
  status: 'visible' | 'held';
  holdReason: string | null;
}

export interface StoredMessage extends MemorialMessage {
  status: 'visible' | 'held';
}

/** A new memorial's photo: storage keys, the owner's sensitive box, and screening's verdict. */
export interface NewPhoto {
  small: string;
  large: string;
  card: string | null;
  sensitive: boolean;
  status: 'approved' | 'pending';
}

/**
 * What an edit does to the photo. keep: the same photo, maybe newly (un)marked sensitive;
 * `card` is a new share card's key, null to drop the old card, absent to keep it.
 */
export type PhotoChange =
  | { action: 'keep'; sensitive: boolean; card?: string | null }
  | ({ action: 'replace' } & NewPhoto)
  | { action: 'remove' };

/** Storage keys the database let go of: the Worker deletes the files. */
export interface Purge {
  purge: string[];
}

/**
 * Everything the Worker needs from the database. Photos come back as storage keys; the API
 * turns them into URLs. Write methods take the visitor's hashed session id, never an IP.
 */
export interface Store {
  /** `viewer` is the signed-in owner's id: their own pending and family-only pets open for them. */
  getMemorial(slug: string, viewer?: string | null): Promise<Memorial | PrivateMemorial | null>;
  /** A park of the active layout; an old province code answers with its island park. */
  getPark(place: string): Promise<ParkSummary | null>;
  /** The active layout and its parks. The admin app switches layouts and closes parks. */
  parkList(): Promise<ParkList>;
  getGrove(place: string, grove: number): Promise<Grove>;
  datesToday(place: string | null, limit: number): Promise<DatesTodayItem[]>;
  search(query: string, limit: number): Promise<SearchResult[]>;
  addLight(slug: string, visitor: string, user?: string | null): Promise<LightResult | null>;
  addOffering(slug: string, kind: OfferingKind, visitor: string, user?: string | null): Promise<OfferingResult | null>;
  addMessage(slug: string, message: NewMessage, visitor: string, user?: string | null): Promise<StoredMessage | null>;
  addReport(
    slug: string,
    target: ReportTarget,
    targetId: string | null,
    reason: ReportReason,
    details: string | null,
    reporter: string,
    user?: string | null,
  ): Promise<boolean>;
  logEvent(name: string, slug: string | null, session: string | null): Promise<void>;
  /** `hold` keeps it for a moderator. 'daily_limit' when the owner made too many today. */
  createMemorial(owner: string, pet: PetDraft, hold: boolean, photo: NewPhoto | null): Promise<MadeMemorial | 'daily_limit'>;
  listPets(owner: string): Promise<OwnPet[]>;
  /** The owner's changes, checked like a new memorial. 'not_found' unless it is theirs. */
  updateMemorial(
    owner: string,
    slug: string,
    pet: PetDraft,
    hold: boolean,
    photo: PhotoChange | null,
  ): Promise<(EditedMemorial & Purge) | 'not_found'>;
  /** Deletes the memorial and everything on it, for good. */
  deleteMemorial(owner: string, slug: string): Promise<Purge | 'not_found'>;
  /** The owner or accepted family hides a message on their pet's page. False if not allowed. */
  hideMessage(user: string, message: string): Promise<boolean>;
  /** Everything the user made, with storage keys for photos. */
  exportFor(owner: string): Promise<ExportedPet[]>;
  /** A superadmin blocked the account: it cannot make, change or share memorials. */
  isBlocked(user: string): Promise<boolean>;

  /** The owner's family list; null unless they own the memorial. */
  familyFor(owner: string, slug: string): Promise<FamilyMember[] | null>;
  /** A new invitation, or a fresh link for a waiting one. tokenHash: SHA-256 of the link's token. */
  inviteFamily(owner: string, slug: string, email: string, tokenHash: string, expiresAt: string): Promise<{ id: string } | { error: InviteError }>;
  removeFamily(owner: string, member: string): Promise<boolean>;
  leaveFamily(user: string, slug: string): Promise<boolean>;
  inviteInfo(tokenHash: string): Promise<StoredInvite | null>;
  acceptInvite(tokenHash: string, user: string, email: string): Promise<{ slug: string } | { error: AcceptError }>;

  /** The caller's own email reminders for a memorial; null unless they are its owner or family. */
  reminderFor(user: string, slug: string): Promise<{ on: boolean } | null>;
  /** On records consent (its words and time); off deletes. Null unless owner or family. */
  setReminder(user: { id: string; email: string }, slug: string, on: boolean, lang: 'en' | 'fil', consent: string): Promise<{ on: boolean } | null>;
  /** Reminders with a marked date on this Manila day, not yet sent that day. */
  dueReminders(day: string, limit: number): Promise<DueReminder[]>;
  markRemindersSent(ids: string[], day: string): Promise<number>;
  reminderInfo(id: string): Promise<{ slug: string; name: string } | null>;
  stopReminder(id: string): Promise<boolean>;
  remindersOf(user: string): Promise<ExportedReminder[]>;
}

export interface DueReminder {
  id: string;
  email: string;
  lang: 'en' | 'fil';
  slug: string;
  name: string;
  kinds: DateKind[];
}

export interface ExportedReminder {
  memorial: string;
  name: string;
  channel: 'email';
  language: 'en' | 'fil';
  consentedAt: string;
  consentText: string;
  lastSentOn: string | null;
}

export type InviteError = 'not_found' | 'self' | 'already_family' | 'limit';
export type AcceptError = 'not_found' | 'expired' | 'wrong_email';

export interface StoredInvite {
  slug: string;
  name: string;
  species: Species;
  /** The address the invitation is for. */
  email: string;
  joined: boolean;
  expired: boolean;
}

let mock: MockStore | undefined;
let makeMock: () => MockStore = () => new MockStore();

/**
 * Sample-data mode keeps one store per Worker. The admin app's Worker swaps in its own sample
 * store (with the staff methods) before the first request, so both see the same data in tests.
 */
export function useMockStore(make: () => MockStore): void {
  makeMock = make;
  mock = undefined;
}

export function getStore(env: CoreEnv): Store {
  if (isMock(env)) return (mock ??= makeMock());
  return new SupabaseStore(env);
}

/** The sample store itself, for the admin app's Worker. Null outside sample-data mode. */
export function getMockStore(env: CoreEnv): MockStore | null {
  return isMock(env) ? (mock ??= makeMock()) : null;
}
