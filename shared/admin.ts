/**
 * The admin app (admin/): what its Worker answers and its pages show. Two roles: superadmins
 * see and manage everything; moderators work the review queue only.
 */
import type { ParkList, ReviewQueue, Species, Visibility } from './types.ts';

export type StaffRole = 'superadmin' | 'moderator';

/** What each role may open. The Worker checks this on every request; the pages only hide links. */
export const PERMISSIONS = {
  overview: ['superadmin'],
  memorials: ['superadmin'],
  accounts: ['superadmin'],
  review: ['superadmin', 'moderator'],
  parks: ['superadmin'],
  activity: ['superadmin'],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Area = keyof typeof PERMISSIONS;

export const can = (role: StaffRole, area: Area): boolean => (PERMISSIONS[area] as readonly StaffRole[]).includes(role);

export interface Staff {
  email: string;
  role: StaffRole;
  /** When the sign-in ends (ISO). */
  expiresAt: string;
}

export interface StaffSession {
  staff: Staff | null;
  /** The public site, for "open on the site" links. */
  siteUrl: string;
}

export type MemorialStatus = 'pending' | 'published' | 'hidden';

export interface Page<T> {
  items: T[];
  /** Pass back to get the next page; null on the last. */
  next: string | null;
}

export interface AdminStats {
  /** Manila days, oldest first, the same length as each series. */
  days: string[];
  series: Record<'memorials' | 'accounts' | 'lights' | 'messages' | 'shares', number[]>;
  totals: {
    memorials: number;
    published: number;
    pending: number;
    hidden: number;
    public: number;
    unlisted: number;
    familyOnly: number;
    accounts: number;
    blocked: number;
    lights: number;
    sampaguita: number;
    favourite: number;
    messages: number;
    heldMessages: number;
    shares: number;
    reminders: number;
    openReports: number;
    heldPhotos: number;
    parkLayout: ParkList['layout'];
    closedParks: number;
  };
}

export interface OwnerRef {
  id: string | null;
  /** Masked: "a•••@gmail.com". */
  email: string | null;
  blocked: boolean;
}

export interface AdminMemorialRow {
  id: string;
  slug: string;
  name: string;
  species: Species;
  place: string | null;
  status: MemorialStatus;
  visibility: Visibility;
  createdAt: string;
  owner: OwnerRef;
  /** Photo address (the public site's), or null. */
  photo: string | null;
  lights: number;
  messages: number;
  openReports: number;
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  role?: StaffRole;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  details: Record<string, unknown>;
}

export interface AdminMemorial {
  id: string;
  slug: string;
  name: string;
  species: Species;
  breed: string | null;
  place: string | null;
  born: string | null;
  passed: string | null;
  adopted: string | null;
  story: string | null;
  status: MemorialStatus;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
  lantern: { place: string; grove: number; slot: number } | null;
  owner: OwnerRef;
  photo: { id: string; small: string; large: string; status: string; sensitive: boolean; reported: boolean } | null;
  counts: { lights: number; sampaguita: number; favourite: number; messages: number; family: number; reminders: number };
  messages: { id: string; name: string | null; text: string; status: string; holdReason: string | null; createdAt: string }[];
  reports: { id: string; target: string; reason: string; details: string | null; status: string; createdAt: string }[];
  history: AuditEntry[];
}

export interface AdminAccountRow {
  id: string;
  /** Masked. */
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  blocked: boolean;
  memorials: number;
  familyOf: number;
}

export interface AdminAccount {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  blocked: { at: string; reason: string | null } | null;
  memorials: { id: string; slug: string; name: string; species: Species; status: MemorialStatus; visibility: Visibility; createdAt: string }[];
  familyOf: { id: string; slug: string; name: string; joinedAt: string | null }[];
  reminders: number;
  history: AuditEntry[];
}

/** How many items wait for a decision. */
export const waitingIn = (queue: ReviewQueue): number => queue.memorials.length + queue.photos.length + queue.messages.length;

/** Plain words for the activity log. */
export const ACTION_LABELS: Record<string, string> = {
  'staff.sign_in': 'Signed in',
  'staff.sign_out': 'Signed out',
  'staff.password_set': 'Set a new password',
  'staff.authenticator_shown': 'Viewed their authenticator QR code',
  'memorial.update': 'Changed a memorial',
  'memorial.delete': 'Deleted a memorial',
  'account.reveal_email': 'Looked at an email address',
  'account.block': 'Blocked an account',
  'account.unblock': 'Unblocked an account',
  'account.delete': 'Deleted an account',
  'review.keep': 'Kept or published',
  'review.remove': 'Took down',
  'review.sensitive': 'Marked a photo sensitive',
  'parks.layout': 'Switched park layout',
  'parks.open': 'Opened a park',
  'parks.close': 'Closed a park',
};

/** Reasons a staff member gives for a change: required for anything that removes or reveals. */
export const REASON_MAX = 500;
