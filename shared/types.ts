/** Types shared by the browser app, the Worker and the tests. */

import type { ParkLayout } from './places.ts';

export type { ParkLayout };

export const LANGS = ['en', 'fil'] as const;
export type Lang = (typeof LANGS)[number];

/** Aspin and Puspin first, then breeds, then other animals (plan: Filipino-first touches). */
export const SPECIES = [
  'aspin', 'puspin', 'dog', 'cat', 'chicken', 'bird', 'fish', 'rabbit', 'hamster', 'duck', 'other',
] as const;
export type Species = (typeof SPECIES)[number];

/** Dates a family can choose to mark. Labelled by day count, never by faith. */
export const DATE_KINDS = [
  'ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'birthday', 'adoption_day', 'undas',
] as const;
export type DateKind = (typeof DATE_KINDS)[number];

export const FAVOURITES = ['biscuit', 'fish', 'ball', 'tsinelas', 'other'] as const;
export type Favourite = (typeof FAVOURITES)[number];

/** The family picks the wording for death and the site echoes it. */
/**
 * How the page says the pet is gone, in the visitor's language: plain ("Passed away", in
 * Filipino "Pumanaw"), gentle ("Crossed the rainbow bridge"), or missing ("Never came home"),
 * for a pet who disappeared; their date is then the day they were last seen.
 */
export const DEATH_WORDINGS = ['passed_away', 'rainbow_bridge', 'missing'] as const;
export type DeathWording = (typeof DEATH_WORDINGS)[number];

/** Boy or girl, if the family says. Only shown as a fact; no wording depends on it. */
export const SEXES = ['male', 'female'] as const;
export type Sex = (typeof SEXES)[number];

export const VISIBILITIES = ['public', 'unlisted', 'family'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const OFFERINGS = ['sampaguita', 'favourite'] as const;
export type OfferingKind = (typeof OFFERINGS)[number];

export const REPORT_TARGETS = ['pet', 'photo', 'message'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = ['upsetting', 'spam', 'hurtful', 'false_info', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Lanterns per grove. A park opens a new grove when the last one fills. */
export const GROVE_SIZE = 150;
/** Trees per grove, three lanterns to a tree: slot s hangs on tree s % 50. The database counts by it too. */
export const LANTERN_TREES = 50;

/** One lantern in a grove file. Kept small: a grove holds up to GROVE_SIZE of them. */
export interface Lantern {
  slug: string;
  name: string;
  species: Species;
  /** 0-based position within the grove. Kept while the pet stays public; the next pet takes it after that. */
  slot: number;
  /** Small photo URL. Null means draw the illustrated portrait (no photo, or a sensitive one). */
  photo: string | null;
  born: string | null;
  passed: string | null;
  /** Only the year, when the family doesn't know the day. Null when the full date is known. */
  bornYear: number | null;
  passedYear: number | null;
}

export interface Grove {
  place: string;
  grove: number;
  lanterns: Lantern[];
}

export interface ParkSummary {
  /** The park's code. It differs from the one asked for when an old province link lands in an island park. */
  place: string;
  /** Groves opened so far; at least 1. */
  groves: number;
  lanterns: number;
  /** Trees with a lantern, in all its groves. Missing until the database counts them. */
  trees?: number;
  /** False while a moderator has closed it: its lanterns stay, new ones wait until it opens. */
  open: boolean;
}

/** The parks of the active layout (plan change, 11 Dec 2026: moderators pick the layout). */
export interface ParkList {
  layout: ParkLayout;
  /** Trees and groves are missing until the database counts them. */
  parks: { code: string; open: boolean; lanterns: number; trees?: number; groves?: number }[];
}

export interface MemorialPhoto {
  /** Used to report the photo. */
  id: string;
  small: string | null;
  large: string | null;
  /** The 1200 x 630 share card drawn when the memorial was saved; the share image for links. */
  card: string | null;
  /** Owner ticked "sensitive photo", or a visitor's report awaits review: show blurred. */
  sensitive: boolean;
  /** Awaiting a moderator. Only the owner and family are ever sent a pending photo. */
  pending: boolean;
  /** Owner and family only: marked sensitive by its owner (or a moderator). */
  marked?: boolean;
  /** Owner and family only: a visitor reported it, and it shows blurred until a moderator looks. */
  reported?: boolean;
}

export interface MemorialMessage {
  id: string;
  name: string | null;
  text: string;
  createdAt: string;
}

export interface MemorialCounts {
  lights: number;
  sampaguita: number;
  favourite: number;
  messages: number;
}

export interface Memorial {
  slug: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex | null;
  place: string | null;
  born: string | null;
  passed: string | null;
  bornYear: number | null;
  passedYear: number | null;
  adopted: string | null;
  story: string | null;
  favourite: Favourite | null;
  favouriteLabel: string | null;
  deathWording: DeathWording;
  markedDates: DateKind[];
  visibility: Visibility;
  photo: MemorialPhoto | null;
  counts: MemorialCounts;
  messages: MemorialMessage[];
  /** Where the lantern hangs. Null for unlisted and family-only pets, which never enter the parks. */
  lantern: { place: string; grove: number; slot: number } | null;
  /** The signed-in visitor is the owner or family: show Hide on messages. */
  isFamily: boolean;
  /** The signed-in visitor made it: they alone can change or delete it. */
  isOwner: boolean;
  /** Held by screening until a moderator looks. Only the owner and family ever see it. */
  pending: boolean;
  /** Taken down after a review. Only the owner and family still see it. */
  hidden: boolean;
  /** ISO timestamp when this memorial was created in the system. */
  createdAt?: string;
}

/** POST /api/memorials: the new memorial, and whether screening held it or its photo. */
export interface MadeMemorial {
  slug: string;
  status: 'published' | 'pending';
  photo: 'approved' | 'pending' | null;
}

/** POST /api/memorials/:slug/edit: where the memorial stands after the owner's changes. */
export interface EditedMemorial {
  slug: string;
  status: 'published' | 'pending' | 'hidden';
  photo: 'approved' | 'pending' | null;
}

/** One of the signed-in owner's memorials, for "Your memorials". */
export interface OwnPet {
  slug: string;
  name: string;
  species: Species;
  place: string | null;
  visibility: Visibility;
  status: 'published' | 'pending' | 'hidden';
  /** "family": someone else's memorial you were invited to. */
  role: 'owner' | 'family';
  photo: string | null;
  /** The park its lantern hangs in now, null if in none. Missing until the database tells. */
  park?: string | null;
  createdAt: string;
}

/** GET /api/memorials/:slug/reminder: the signed-in owner's or family member's own email reminders. */
export interface ReminderState {
  on: boolean;
}

/** GET /api/reminders/:id?s=: the memorial a stop link in a reminder email is for. */
export interface ReminderLink {
  slug: string;
  name: string;
}

/** Someone the owner invited: joined, or an invitation still waiting (expiresAt). */
export interface FamilyMember {
  id: string;
  email: string;
  joined: boolean;
  invitedAt: string;
  acceptedAt: string | null;
  expiresAt: string | null;
}

/** POST /api/memorials/:slug/family: the link to send, shown once. */
export interface FamilyInvite {
  id: string;
  email: string;
  link: string;
  expiresAt: string;
}

/**
 * GET /api/invites/:token. email is masked unless the signed-in user is the one invited.
 * state: open (sign in with that email and join), joined, expired, or wrong_email (signed in
 * as someone else).
 */
export interface InviteInfo {
  slug: string;
  name: string;
  species: Species;
  email: string;
  state: 'open' | 'joined' | 'expired' | 'wrong_email';
  signedIn: boolean;
}

/** GET /api/me. Null when nobody is signed in. Staff tools are in the admin app. */
export interface Me {
  user: { email: string } | null;
}

/** GET /api/me/export: everything an owner made, as a download. */
export interface ExportedPet {
  slug: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex | null;
  place: string | null;
  born: string | null;
  passed: string | null;
  bornYear: number | null;
  passedYear: number | null;
  adopted: string | null;
  story: string | null;
  favourite: Favourite | null;
  favouriteLabel: string | null;
  deathWording: DeathWording;
  markedDates: DateKind[];
  visibility: Visibility;
  status: 'published' | 'pending' | 'hidden' | 'removed';
  createdAt: string;
  updatedAt: string;
  photos: { small: string; large: string; card: string | null; sensitive: boolean; status: string; createdAt: string }[];
  messages: { name: string | null; text: string; status: string; createdAt: string }[];
  offerings: { sampaguita: number; favourite: number };
  lights: { day: string; count: number }[];
}

// ---------------------------------------------------------------------------------------
// The review queue (admins only)
// ---------------------------------------------------------------------------------------

/** keep: it stays up. remove: it comes down. sensitive: photos only, blurred and out of the parks. */
export const REVIEW_DECISIONS = ['keep', 'remove', 'sensitive'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export interface ReviewReport {
  reason: ReportReason;
  details: string | null;
  createdAt: string;
}

/** held: screening kept it back; otherwise visitors reported it. since: when the wait began. */
interface ReviewItem {
  id: string;
  slug: string;
  held: boolean;
  since: string;
  reports: ReviewReport[];
}

export interface ReviewMemorial extends ReviewItem {
  name: string;
  species: Species;
  breed: string | null;
  place: string | null;
  story: string | null;
  favouriteLabel: string | null;
  visibility: Visibility;
  photo: { small: string; large: string } | null;
}

export interface ReviewPhoto extends ReviewItem {
  name: string;
  small: string;
  large: string;
  sensitive: boolean;
}

export interface ReviewMessage extends ReviewItem {
  petName: string;
  author: string | null;
  text: string;
  holdReason: string | null;
}

export interface ReviewQueue {
  memorials: ReviewMemorial[];
  photos: ReviewPhoto[];
  messages: ReviewMessage[];
}

export interface SearchResult {
  slug: string;
  name: string;
  species: Species;
  place: string | null;
  photo: string | null;
}

export interface DatesTodayItem {
  slug: string;
  name: string;
  species: Species;
  place: string | null;
  kinds: DateKind[];
  photo: string | null;
}

/** POST /api/memorials/:slug/lights. lit=false: this visitor already lit it within the hour. */
export interface LightResult {
  lit: boolean;
  lights: number;
}

export interface OfferingResult {
  offered: boolean;
  count: number;
}

/** POST /api/memorials/:slug/messages. "held" waits for a moderator before it shows. */
export interface MessageResult {
  status: 'visible' | 'held';
  message: MemorialMessage | null;
}

export interface ApiError {
  error: string;
  reason?: string;
}
