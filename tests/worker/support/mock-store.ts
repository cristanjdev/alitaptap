import { datesOn, manilaDay } from '../../../shared/dates.ts';
import type { PetDraft } from '../../../shared/memorial-form.ts';
import { newSlug } from '../../../shared/paths.ts';
import { getPlace, ISLAND_PARKS, isParkCode, PARK_LAYOUTS, parkFor, parkIn, PLACES, placeName, islandParkFor, type ParkLayout } from '../../../shared/places.ts';
import { materialise, SAMPLE_PETS } from '../../../shared/sample-data.ts';
import {
  DATE_KINDS,
  GROVE_SIZE,
  LANTERN_TREES,
  type DateKind,
  type DatesTodayItem,
  type DeathWording,
  type Sex,
  type EditedMemorial,
  type ExportedPet,
  type FamilyMember,
  type Favourite,
  type Grove,
  type LightResult,
  type MadeMemorial,
  type Memorial,
  type OfferingKind,
  type OfferingResult,
  type OwnPet,
  type ParkList,
  type ParkSummary,
  type ReportReason,
  type ReportTarget,
  type ReviewDecision,
  type ReviewQueue,
  type ReviewReport,
  type SearchResult,
  type Species,
  type Visibility,
} from '../../../shared/types.ts';
import { reminderKinds } from '../../../shared/reminders.ts';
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
} from '../../../worker/store.ts';

type MessageStatus = 'visible' | 'held' | 'hidden' | 'removed';

export interface MockMessage extends Omit<StoredMessage, 'status'> {
  status: MessageStatus;
  holdReason: string | null;
  visitor: string | null;
  reporters: Set<string>;
}

/** What the store keeps about a pet: the sample pets' fields, or a new memorial's. */
interface PetRecord {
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
}

/** Where a lantern hangs in one layout. */
export interface Hung {
  park: string;
  grove: number;
  slot: number;
}

export interface MockPhoto extends NewPhoto {
  id: string;
  /** A visitor reported it and nobody has reviewed it yet: treated as sensitive meanwhile. */
  reported: boolean;
  createdAt: string;
}

export interface MockPet {
  id: string;
  pet: PetRecord;
  /** Null for the sample pets, which nobody can sign in as. */
  owner: string | null;
  /** hidden: taken down after a review; only the owner still sees it. */
  status: 'published' | 'pending' | 'hidden';
  photo: MockPhoto | null;
  /**
   * Its lantern in each layout. Null while it has none: unlisted, family-only, held, or
   * waiting for a closed park to open.
   */
  lanterns: Record<ParkLayout, Hung | null>;
  createdAt: string;
  updatedAt: string;
  lights: number;
  lightsByDay: Map<string, number>;
  sampaguita: number;
  favourite: number;
  messages: MockMessage[];
  family: MockFamily[];
}

/** An invitation, and once accepted, a member of the pet's family. */
export interface MockFamily {
  id: string;
  email: string;
  user: string | null;
  tokenHash: string;
  invitedAt: string;
  acceptedAt: string | null;
  expiresAt: string;
}

const FAMILY_LIMIT = 20;

export interface MockReminder {
  id: string;
  slug: string;
  user: string;
  /** The real store reads the address from the account when sending; here it is kept. */
  email: string;
  lang: 'en' | 'fil';
  consentText: string;
  consentedAt: string;
  createdAt: string;
  lastSentOn: string | null;
}

export interface MockReport {
  id: string;
  target: ReportTarget;
  targetId: string;
  /** Null once the pet was deleted: the decision stays on record. */
  petId: string | null;
  reason: ReportReason;
  details: string | null;
  reporter: string;
  status: 'open' | 'kept' | 'removed';
  reviewer: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

const DAILY_LIMIT = 10;
const QUEUE_LIMIT = 100;

const lanternOf = (hung: Hung | null): Memorial['lantern'] => (hung ? { place: hung.park, grove: hung.grove, slot: hung.slot } : null);

export const photoKeys = (photo: MockPhoto): string[] => [photo.small, photo.large, ...(photo.card ? [photo.card] : [])];

/**
 * The sample pets, kept in memory, plus memorials made while the Worker runs. Everything
 * lasts until the Worker restarts. Follows the same rules as the database functions:
 * unlisted pets open by link only, family-only and held ones only for their owner, one
 * light per visitor per hour, and lanterns hang in groves of 150 with slots never reused.
 * The family is the owner and everyone who accepted an invitation.
 */
export class MockStore implements Store {
  protected readonly pets = new Map<string, MockPet>();
  protected readonly actions = new Map<string, number>();
  protected readonly reports: MockReport[] = [];
  protected readonly reminders = new Map<string, MockReminder>();
  protected readonly events: { name: string; slug: string | null; at: number }[] = [];
  /** Per park, in both layouts: the grove being filled and its next free slot. */
  protected readonly nextSlot = new Map<string, { grove: number; slot: number }>();
  protected layout: ParkLayout = 'province';
  /** Parks a moderator closed: their lanterns stay, new ones wait. */
  protected readonly closed = new Set<string>();
  /** Accounts a superadmin blocked, by user id. */
  protected readonly blocked = new Map<string, { at: string; reason: string | null }>();

  constructor(now: Date = new Date()) {
    for (const spec of SAMPLE_PETS) {
      const pet = materialise(spec, now);
      this.pets.set(pet.slug, {
        id: crypto.randomUUID(),
        pet,
        owner: null,
        status: 'published',
        photo: null,
        lanterns: {
          province: pet.grove !== null && pet.slot !== null ? { park: parkFor(pet.place), grove: pet.grove, slot: pet.slot } : null,
          island: null,
        },
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        lights: pet.lights,
        lightsByDay: new Map(),
        sampaguita: pet.sampaguita,
        favourite: pet.favouriteCount,
        family: [],
        messages: pet.materialisedMessages.map((m) => ({
          ...m,
          status: 'visible',
          holdReason: null,
          visitor: null,
          reporters: new Set(),
        })),
      });
      if (pet.grove !== null && pet.slot !== null) {
        const park = parkFor(pet.place);
        const next = this.nextSlot.get(park);
        const at = pet.grove * GROVE_SIZE + pet.slot + 1;
        if (!next || at > next.grove * GROVE_SIZE + next.slot) {
          this.nextSlot.set(park, { grove: Math.floor(at / GROVE_SIZE), slot: at % GROVE_SIZE });
        }
      }
    }
    // Like the migration that added the island layout: hang everyone there too, in order.
    for (const entry of this.pets.values()) this.syncLantern(entry);
  }

  /** Public and published: shown in search and "dates today", and given lanterns. */
  protected isListed(entry: MockPet): boolean {
    return entry.pet.visibility === 'public' && entry.status === 'published';
  }

  /** The lantern pages show: the active layout's. */
  protected lantern(entry: MockPet): Hung | null {
    return this.isListed(entry) ? entry.lanterns[this.layout] : null;
  }

  /** Pets a caller may light or write to: published, public/unlisted, or family-only for its family. */
  protected open(slug: string, user: string | null = null): MockPet | null {
    const entry = this.pets.get(slug);
    if (!entry || entry.status !== 'published') return null;
    return entry.pet.visibility !== 'family' || this.isFamily(entry, user) ? entry : null;
  }

  /** The photo a lantern or a list may show: approved, not sensitive, not reported. */
  protected lanternPhoto(entry: MockPet): string | null {
    const photo = entry.photo;
    return photo && photo.status === 'approved' && !photo.sensitive && !photo.reported ? photo.small : null;
  }

  /** True the first time this visitor does this action for this pet in the current hour. */
  protected firstThisHour(slug: string, visitor: string, action: string): boolean {
    const hour = Math.floor(Date.now() / 3_600_000);
    if (this.actions.size > 20_000) {
      for (const [key, h] of this.actions) if (h < hour - 1) this.actions.delete(key);
    }
    const key = `${slug}|${visitor}|${action}|${hour}`;
    if (this.actions.has(key)) return false;
    this.actions.set(key, hour);
    return true;
  }

  /** Open reports on something its owner removed are settled: removed, with no reviewer. */
  protected settleReports(target: ReportTarget, id: string): void {
    const now = new Date().toISOString();
    for (const report of this.reports) {
      if (report.status === 'open' && report.target === target && report.targetId === id) {
        Object.assign(report, { status: 'removed', reviewer: null, resolvedAt: now });
      }
    }
  }

  /** The owner, or someone who accepted an invitation. */
  protected isFamily(entry: MockPet, user: string | null): boolean {
    return user !== null && (entry.owner === user || entry.family.some((f) => f.user === user && f.acceptedAt));
  }

  protected byId(id: string): MockPet | undefined {
    for (const entry of this.pets.values()) if (entry.id === id) return entry;
    return undefined;
  }

  async isBlocked(user: string): Promise<boolean> {
    return this.blocked.has(user);
  }

  async getMemorial(slug: string, viewer: string | null = null): Promise<Memorial | PrivateMemorial | null> {
    const entry = this.pets.get(slug);
    if (!entry) return null;
    const { pet } = entry;
    const family = this.isFamily(entry, viewer);
    if (entry.status !== 'published' && !family) return null;
    if (pet.visibility === 'family' && !family) return { private: true };
    const visible = entry.messages.filter((m) => m.status === 'visible');
    const photo = entry.photo && (entry.photo.status === 'approved' || family) ? entry.photo : null;
    return {
      slug: pet.slug,
      name: pet.name,
      species: pet.species,
      breed: pet.breed,
      sex: pet.sex,
      place: pet.place,
      born: pet.born,
      passed: pet.passed,
      bornYear: pet.bornYear,
      passedYear: pet.passedYear,
      adopted: pet.adopted,
      story: pet.story,
      favourite: pet.favourite,
      favouriteLabel: pet.favouriteLabel,
      deathWording: pet.deathWording,
      markedDates: pet.markedDates,
      visibility: pet.visibility,
      photo: photo && {
        id: photo.id,
        small: photo.small,
        large: photo.large,
        card: photo.card,
        sensitive: photo.sensitive || photo.reported,
        pending: photo.status === 'pending',
        ...(family ? { marked: photo.sensitive, reported: photo.reported } : {}),
      },
      counts: {
        lights: entry.lights,
        sampaguita: entry.sampaguita,
        favourite: entry.favourite,
        messages: visible.length,
      },
      messages: visible
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50)
        .map(({ id, name, text, createdAt }) => ({ id, name, text, createdAt })),
      lantern: lanternOf(this.lantern(entry)),
      isFamily: family,
      isOwner: viewer !== null && entry.owner === viewer,
      pending: entry.status === 'pending',
      hidden: entry.status === 'hidden',
      createdAt: entry.createdAt,
    };
  }

  /** Like public.get_park(): an old province code answers with its island park in the island layout. */
  async getPark(place: string): Promise<ParkSummary | null> {
    const code = this.layout === 'island' && getPlace(place) ? islandParkFor(place) : place;
    if (!this.parkCodes().includes(code)) return null;
    return { place: code, ...this.countPark(code), open: !this.closed.has(code) };
  }

  protected countPark(code: string): { groves: number; lanterns: number; trees: number } {
    const hung = [...this.pets.values()].flatMap((entry) => {
      const lantern = this.lantern(entry);
      return lantern?.park === code ? [lantern] : [];
    });
    return {
      groves: (this.nextSlot.get(code)?.grove ?? 0) + 1,
      lanterns: hung.length,
      trees: new Set(hung.map(({ grove, slot }) => `${grove}:${slot % LANTERN_TREES}`)).size,
    };
  }

  protected parkCodes(layout: ParkLayout = this.layout): string[] {
    return layout === 'island' ? ISLAND_PARKS.map((p) => p.code) : PLACES.map((p) => p.code);
  }

  async parkList(): Promise<ParkList> {
    return {
      layout: this.layout,
      parks: this.parkCodes()
        .toSorted()
        .map((code) => ({ code, open: !this.closed.has(code), ...this.countPark(code) })),
    };
  }

  async setParkLayout(layout: ParkLayout): Promise<void> {
    this.layout = layout;
  }

  async setParkOpen(park: string, open: boolean): Promise<boolean> {
    if (!isParkCode(park)) return false;
    if (!open) {
      this.closed.add(park);
      return true;
    }
    this.closed.delete(park);
    const layout: ParkLayout = ISLAND_PARKS.some((p) => p.code === park) ? 'island' : 'province';
    const waiting = [...this.pets.values()]
      .filter((e) => this.isListed(e) && e.lanterns[layout] === null && parkIn(layout, e.pet.place) === park)
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const entry of waiting) this.syncLantern(entry);
    return true;
  }

  async getGrove(place: string, grove: number): Promise<Grove> {
    const lanterns = [...this.pets.values()]
      .filter((e) => this.lantern(e)?.park === place && this.lantern(e)?.grove === grove)
      .map((entry) => ({
        slug: entry.pet.slug,
        name: entry.pet.name,
        species: entry.pet.species,
        slot: this.lantern(entry)!.slot,
        photo: this.lanternPhoto(entry),
        born: entry.pet.born,
        passed: entry.pet.passed,
        bornYear: entry.pet.bornYear,
        passedYear: entry.pet.passedYear,
      }))
      .toSorted((a, b) => a.slot - b.slot);
    return { place, grove, lanterns };
  }

  async datesToday(place: string | null, limit: number): Promise<DatesTodayItem[]> {
    const today = manilaDay();
    const items: DatesTodayItem[] = [];
    for (const entry of this.pets.values()) {
      if (!this.isListed(entry) || (place && this.lantern(entry)?.park !== place)) continue;
      const kinds = datesOn(entry.pet, today);
      if (kinds.length === 0) continue;
      const { slug, name, species, place: petPlace } = entry.pet;
      items.push({ slug, name, species, place: petPlace, kinds, photo: this.lanternPhoto(entry) });
    }
    const rank = (item: DatesTodayItem) => DATE_KINDS.indexOf(item.kinds[0]!);
    return items.toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).slice(0, limit);
  }

  async search(query: string, limit: number): Promise<SearchResult[]> {
    const term = query.trim().toLowerCase();
    if (term.length < 2 || term.length > 40) return [];
    return [...this.pets.values()]
      .filter((e) => this.isListed(e))
      .filter((e) => e.pet.name.toLowerCase().includes(term) || (placeName(e.pet.place) ?? '').toLowerCase().includes(term))
      .map((entry) => ({
        slug: entry.pet.slug,
        name: entry.pet.name,
        species: entry.pet.species,
        place: entry.pet.place,
        photo: this.lanternPhoto(entry),
      }))
      .toSorted((a, b) => {
        const pa = a.name.toLowerCase().startsWith(term) ? 0 : 1;
        const pb = b.name.toLowerCase().startsWith(term) ? 0 : 1;
        return pa - pb || a.name.localeCompare(b.name);
      })
      .slice(0, limit);
  }

  async addLight(slug: string, visitor: string, user: string | null = null): Promise<LightResult | null> {
    const entry = this.open(slug, user);
    if (!entry) return null;
    const lit = this.firstThisHour(slug, visitor, 'light');
    if (lit) {
      entry.lights += 1;
      const day = manilaDay();
      entry.lightsByDay.set(day, (entry.lightsByDay.get(day) ?? 0) + 1);
    }
    return { lit, lights: entry.lights };
  }

  async addOffering(slug: string, kind: OfferingKind, visitor: string, user: string | null = null): Promise<OfferingResult | null> {
    const entry = this.open(slug, user);
    if (!entry) return null;
    const offered = this.firstThisHour(slug, visitor, kind);
    if (offered) entry[kind] += 1;
    return { offered, count: entry[kind] };
  }

  async addMessage(slug: string, message: NewMessage, visitor: string, user: string | null = null): Promise<StoredMessage | null> {
    const entry = this.open(slug, user);
    if (!entry) return null;
    const stored: MockMessage = {
      id: crypto.randomUUID(),
      name: message.name,
      text: message.text,
      createdAt: new Date().toISOString(),
      status: message.status,
      holdReason: message.status === 'held' ? message.holdReason : null,
      visitor,
      reporters: new Set(),
    };
    entry.messages.push(stored);
    const { id, name, text, createdAt } = stored;
    return { id, name, text, createdAt, status: message.status };
  }

  async addReport(
    slug: string,
    target: ReportTarget,
    targetId: string | null,
    reason: ReportReason,
    details: string | null,
    reporter: string,
    user: string | null = null,
  ): Promise<boolean> {
    const entry = this.open(slug, user);
    if (!entry) return false;
    let id: string;
    if (target === 'pet') {
      id = entry.id;
    } else if (target === 'photo') {
      if (!entry.photo || entry.photo.id !== targetId || entry.photo.status !== 'approved') return false;
      id = entry.photo.id;
    } else {
      const message = entry.messages.find((m) => m.id === targetId && (m.status === 'visible' || m.status === 'held'));
      if (!message) return false;
      id = message.id;
    }
    const again = this.reports.some((r) => r.status === 'open' && r.target === target && r.targetId === id && r.reporter === reporter);
    if (!again) {
      this.reports.push({
        id: crypto.randomUUID(),
        target,
        targetId: id,
        petId: entry.id,
        reason,
        details: details?.trim() || null,
        reporter,
        status: 'open',
        reviewer: null,
        createdAt: new Date().toISOString(),
        resolvedAt: null,
      });
    }
    if (target === 'photo') {
      // A reported photo is treated as sensitive until a moderator looks: blurred, out of the parks.
      entry.photo!.reported = true;
    }
    if (target === 'message') {
      const message = entry.messages.find((m) => m.id === id)!;
      message.reporters.add(reporter);
      if (message.reporters.size >= 3 && message.status === 'visible') {
        message.status = 'held';
        message.holdReason = 'reports';
      }
    }
    return true;
  }

  async logEvent(name: string, slug: string | null): Promise<void> {
    this.events.push({ name, slug, at: Date.now() });
    if (this.events.length > 1000) this.events.shift();
  }

  /** The first place left free in a park, or the next one, opening a new grove when the last is full. */
  protected takeSlot(park: string): { grove: number; slot: number } {
    const taken = new Set(
      [...this.pets.values()].flatMap(({ lanterns }) =>
        PARK_LAYOUTS.flatMap((layout) => {
          const hung = lanterns[layout];
          return hung?.park === park ? [hung.grove * GROVE_SIZE + hung.slot] : [];
        }),
      ),
    );
    const next = this.nextSlot.get(park) ?? { grove: 0, slot: 0 };
    const used = next.grove * GROVE_SIZE + next.slot;
    for (let at = 0; at < used; at++) {
      if (!taken.has(at)) return { grove: Math.floor(at / GROVE_SIZE), slot: at % GROVE_SIZE };
    }
    const fresh = next.slot >= GROVE_SIZE ? { grove: next.grove + 1, slot: 0 } : next;
    this.nextSlot.set(park, { grove: fresh.grove, slot: fresh.slot + 1 });
    return fresh;
  }

  /**
   * Like private.sync_lantern(): in each layout, a public, published pet hangs in its park,
   * keeping its slot unless it moves to another park; any other pet has no lantern. A closed
   * park hangs nothing new: the pet waits until it opens.
   */
  protected syncLantern(entry: MockPet): void {
    for (const layout of PARK_LAYOUTS) {
      const target = this.isListed(entry) ? parkIn(layout, entry.pet.place) : null;
      if (target === null) entry.lanterns[layout] = null;
      else if (entry.lanterns[layout]?.park !== target) {
        entry.lanterns[layout] = this.closed.has(target) ? null : { park: target, ...this.takeSlot(target) };
      }
    }
  }

  protected newPhoto(photo: NewPhoto): MockPhoto {
    return {
      ...photo,
      card: photo.sensitive ? null : photo.card,
      id: crypto.randomUUID(),
      reported: false,
      createdAt: new Date().toISOString(),
    };
  }

  async createMemorial(owner: string, draft: PetDraft, hold: boolean, photo: NewPhoto | null): Promise<MadeMemorial | 'daily_limit'> {
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const madeToday = [...this.pets.values()].filter((e) => e.owner === owner && e.createdAt > dayAgo);
    if (madeToday.length >= DAILY_LIMIT) return 'daily_limit';

    let slug = newSlug(draft.name);
    while (this.pets.has(slug)) slug = newSlug(draft.name);
    const status = hold ? 'pending' : 'published';
    const now = new Date().toISOString();
    const entry: MockPet = {
      id: crypto.randomUUID(),
      pet: { ...draft, markedDates: [...draft.markedDates], slug },
      owner,
      status,
      photo: photo && this.newPhoto(photo),
      lanterns: { province: null, island: null },
      createdAt: now,
      updatedAt: now,
      lights: 0,
      lightsByDay: new Map(),
      sampaguita: 0,
      favourite: 0,
      messages: [],
      family: [],
    };
    this.syncLantern(entry);
    this.pets.set(slug, entry);
    return { slug, status, photo: photo?.status ?? null };
  }

  async listPets(owner: string): Promise<OwnPet[]> {
    return [...this.pets.values()]
      .filter((entry) => this.isFamily(entry, owner))
      .toSorted((a, b) => Number(b.owner === owner) - Number(a.owner === owner) || b.createdAt.localeCompare(a.createdAt))
      .map((entry) => ({
        slug: entry.pet.slug,
        name: entry.pet.name,
        species: entry.pet.species,
        place: entry.pet.place,
        visibility: entry.pet.visibility,
        status: entry.status,
        role: entry.owner === owner ? ('owner' as const) : ('family' as const),
        photo: entry.photo && !entry.photo.sensitive ? entry.photo.small : null,
        park: this.lantern(entry)?.park ?? null,
        createdAt: entry.createdAt,
      }));
  }

  async updateMemorial(
    owner: string,
    slug: string,
    draft: PetDraft,
    hold: boolean,
    change: PhotoChange | null,
  ): Promise<(EditedMemorial & Purge) | 'not_found'> {
    const entry = this.pets.get(slug);
    if (!entry || entry.owner !== owner) return 'not_found';
    entry.pet = { ...entry.pet, ...draft, markedDates: [...draft.markedDates], slug };
    if (entry.status === 'published' && hold) entry.status = 'pending';
    else if (entry.status === 'pending' && !hold) entry.status = 'published';
    entry.updatedAt = new Date().toISOString();
    this.syncLantern(entry);

    const purge: string[] = [];
    const photo = entry.photo;
    if (change?.action === 'replace' || change?.action === 'remove') {
      if (photo) {
        purge.push(...photoKeys(photo));
        this.settleReports('photo', photo.id);
      }
      entry.photo = null;
      if (change.action === 'replace') {
        const { action: _action, ...replacement } = change;
        entry.photo = this.newPhoto(replacement);
      }
    } else if (change?.action === 'keep') {
      // A new card with no photo to go with it, or for a photo now sensitive, goes at once.
      if ((!photo || change.sensitive) && change.card) purge.push(change.card);
      if (photo) {
        if ((change.sensitive || 'card' in change) && photo.card) purge.push(photo.card);
        photo.sensitive = change.sensitive;
        photo.card = change.sensitive ? null : 'card' in change ? (change.card ?? null) : photo.card;
      }
    }
    return { slug, status: entry.status, photo: entry.photo?.status ?? null, purge };
  }

  async deleteMemorial(owner: string, slug: string): Promise<Purge | 'not_found'> {
    const entry = this.pets.get(slug);
    if (!entry || entry.owner !== owner) return 'not_found';
    this.pets.delete(slug);
    this.dropReminders(slug, null);
    for (let i = this.reports.length - 1; i >= 0; i--) {
      const report = this.reports[i]!;
      if (report.petId !== entry.id) continue;
      if (report.status === 'open') this.reports.splice(i, 1);
      else report.petId = null;
    }
    return { purge: entry.photo ? photoKeys(entry.photo) : [] };
  }

  async deleteAccount(user: string): Promise<Purge & { slugs: string[] }> {
    const slugs = [...this.pets.values()].filter((entry) => entry.owner === user).map((entry) => entry.pet.slug);
    const purge: string[] = [];
    for (const slug of slugs) {
      const gone = await this.deleteMemorial(user, slug);
      if (gone !== 'not_found') purge.push(...gone.purge);
    }
    for (const [slug, entry] of this.pets) {
      this.dropReminders(slug, user);
      entry.family = entry.family.filter((member) => member.user !== user);
    }
    return { purge, slugs };
  }

  async hideMessage(user: string, messageId: string): Promise<boolean> {
    for (const entry of this.pets.values()) {
      if (!this.isFamily(entry, user)) continue;
      const message = entry.messages.find((m) => m.id === messageId);
      if (message && (message.status === 'visible' || message.status === 'held')) {
        message.status = 'hidden';
        this.settleReports('message', message.id);
        return true;
      }
    }
    return false;
  }

  async exportFor(owner: string): Promise<ExportedPet[]> {
    return [...this.pets.values()]
      .filter((entry) => entry.owner === owner)
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(({ pet, status, photo, createdAt, updatedAt, messages, sampaguita, favourite, lightsByDay }) => ({
        slug: pet.slug,
        name: pet.name,
        species: pet.species,
        breed: pet.breed,
        sex: pet.sex,
        place: pet.place,
        born: pet.born,
        passed: pet.passed,
        bornYear: pet.bornYear,
        passedYear: pet.passedYear,
        adopted: pet.adopted,
        story: pet.story,
        favourite: pet.favourite,
        favouriteLabel: pet.favouriteLabel,
        deathWording: pet.deathWording,
        markedDates: pet.markedDates,
        visibility: pet.visibility,
        status,
        createdAt,
        updatedAt,
        photos: photo
          ? [{ small: photo.small, large: photo.large, card: photo.card, sensitive: photo.sensitive, status: photo.status, createdAt: photo.createdAt }]
          : [],
        messages: messages
          .filter((m) => m.status !== 'removed')
          .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map(({ name, text, status: messageStatus, createdAt: at }) => ({ name, text, status: messageStatus, createdAt: at })),
        offerings: { sampaguita, favourite },
        lights: [...lightsByDay].toSorted(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count })),
      }));
  }

  /** Open reports on one item, oldest first, and when the first came in. */
  protected openReports(target: ReportTarget, id: string): { since: string | null; reports: ReviewReport[] } {
    const open = this.reports
      .filter((r) => r.status === 'open' && r.target === target && r.targetId === id)
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
    return {
      since: open[0]?.createdAt ?? null,
      reports: open.map(({ reason, details, createdAt }) => ({ reason, details, createdAt })),
    };
  }

  async reviewQueue(): Promise<ReviewQueue> {
    const queue: ReviewQueue = { memorials: [], photos: [], messages: [] };
    const earliest = (a: string | null, b: string | null): string => [a, b].filter((x): x is string => x !== null).toSorted()[0]!;
    for (const entry of this.pets.values()) {
      if (entry.status === 'hidden') continue;
      const { pet } = entry;
      const reported = this.openReports('pet', entry.id);
      if (entry.status === 'pending' || reported.since) {
        queue.memorials.push({
          id: entry.id,
          slug: pet.slug,
          name: pet.name,
          species: pet.species,
          breed: pet.breed,
          place: pet.place,
          story: pet.story,
          favouriteLabel: pet.favouriteLabel,
          visibility: pet.visibility,
          photo: entry.photo && { small: entry.photo.small, large: entry.photo.large },
          held: entry.status === 'pending',
          since: earliest(entry.status === 'pending' ? entry.updatedAt : null, reported.since),
          reports: reported.reports,
        });
      }
      const photo = entry.photo;
      if (photo) {
        const photoReports = this.openReports('photo', photo.id);
        if (photo.status === 'pending' || photoReports.since) {
          queue.photos.push({
            id: photo.id,
            slug: pet.slug,
            name: pet.name,
            small: photo.small,
            large: photo.large,
            sensitive: photo.sensitive,
            held: photo.status === 'pending',
            since: earliest(photo.status === 'pending' ? photo.createdAt : null, photoReports.since),
            reports: photoReports.reports,
          });
        }
      }
      for (const message of entry.messages) {
        const messageReports = this.openReports('message', message.id);
        const held = message.status === 'held';
        if (held || (message.status === 'visible' && messageReports.since)) {
          queue.messages.push({
            id: message.id,
            slug: pet.slug,
            petName: pet.name,
            author: message.name,
            text: message.text,
            holdReason: message.holdReason,
            held,
            since: earliest(held ? message.createdAt : null, messageReports.since),
            reports: messageReports.reports,
          });
        }
      }
    }
    const oldestFirst = <T extends { since: string }>(items: T[]) =>
      items.toSorted((a, b) => a.since.localeCompare(b.since)).slice(0, QUEUE_LIMIT);
    return { memorials: oldestFirst(queue.memorials), photos: oldestFirst(queue.photos), messages: oldestFirst(queue.messages) };
  }

  async review(reviewer: string, target: ReportTarget, id: string, decision: ReviewDecision): Promise<Purge | 'not_found'> {
    if (decision === 'sensitive' && target !== 'photo') throw new Error('unknown decision');
    let entry: MockPet | undefined;
    let held = false;
    const purge: string[] = [];
    if (target === 'pet') {
      entry = this.byId(id);
      if (!entry || entry.status === 'hidden') return 'not_found';
      held = entry.status === 'pending';
      entry.status = decision === 'keep' ? 'published' : 'hidden';
      this.syncLantern(entry);
    } else if (target === 'photo') {
      entry = [...this.pets.values()].find((e) => e.photo?.id === id);
      const photo = entry?.photo;
      if (!entry || !photo) return 'not_found';
      held = photo.status === 'pending';
      if (decision === 'remove') {
        purge.push(...photoKeys(photo));
        entry.photo = null;
      } else {
        if (decision === 'sensitive' && photo.card) purge.push(photo.card);
        photo.status = 'approved';
        photo.reported = false;
        photo.sensitive ||= decision === 'sensitive';
        if (decision === 'sensitive') photo.card = null;
      }
    } else {
      entry = [...this.pets.values()].find((e) => e.messages.some((m) => m.id === id));
      const message = entry?.messages.find((m) => m.id === id);
      if (!entry || !message || (message.status !== 'visible' && message.status !== 'held')) return 'not_found';
      held = message.status === 'held' && message.holdReason !== 'reports';
      message.status = decision === 'keep' ? 'visible' : 'removed';
      if (decision === 'keep') message.holdReason = null;
    }

    const outcome = decision === 'remove' ? 'removed' : 'kept';
    const now = new Date().toISOString();
    for (const report of this.reports) {
      if (report.status !== 'open' || report.target !== target || report.targetId !== id) continue;
      Object.assign(report, { status: outcome, reviewer, resolvedAt: now });
    }
    if (held) {
      this.reports.push({
        id: crypto.randomUUID(),
        target,
        targetId: id,
        petId: entry.id,
        reason: 'other',
        details: 'held by screening',
        reporter: 'screening',
        status: outcome,
        reviewer,
        createdAt: now,
        resolvedAt: now,
      });
    }
    return { purge };
  }

  async familyFor(owner: string, slug: string): Promise<FamilyMember[] | null> {
    const entry = this.pets.get(slug);
    if (!entry || entry.owner !== owner) return null;
    return entry.family
      .toSorted((a, b) => a.invitedAt.localeCompare(b.invitedAt))
      .map((f) => ({
        id: f.id,
        email: f.email,
        joined: f.acceptedAt !== null,
        invitedAt: f.invitedAt,
        acceptedAt: f.acceptedAt,
        expiresAt: f.expiresAt,
      }));
  }

  /** The Worker turns away the owner's own address: this store doesn't know emails. */
  async inviteFamily(owner: string, slug: string, email: string, tokenHash: string, expiresAt: string): Promise<{ id: string } | { error: InviteError }> {
    const entry = this.pets.get(slug);
    if (!entry || entry.owner !== owner) return { error: 'not_found' };
    const address = email.toLowerCase();
    const now = new Date().toISOString();
    const existing = entry.family.find((f) => f.email === address);
    if (existing) {
      if (existing.acceptedAt) return { error: 'already_family' };
      Object.assign(existing, { tokenHash, expiresAt, invitedAt: now });
      return { id: existing.id };
    }
    if (entry.family.length >= FAMILY_LIMIT) return { error: 'limit' };
    const member: MockFamily = { id: crypto.randomUUID(), email: address, user: null, tokenHash, invitedAt: now, acceptedAt: null, expiresAt };
    entry.family.push(member);
    return { id: member.id };
  }

  async removeFamily(owner: string, member: string): Promise<boolean> {
    for (const entry of this.pets.values()) {
      if (entry.owner !== owner) continue;
      const index = entry.family.findIndex((f) => f.id === member);
      if (index >= 0) {
        const [gone] = entry.family.splice(index, 1);
        if (gone!.user) this.dropReminders(entry.pet.slug, gone!.user);
        return true;
      }
    }
    return false;
  }

  async leaveFamily(user: string, slug: string): Promise<boolean> {
    const entry = this.pets.get(slug);
    const index = entry ? entry.family.findIndex((f) => f.user === user) : -1;
    if (!entry || index < 0) return false;
    entry.family.splice(index, 1);
    this.dropReminders(slug, user);
    return true;
  }

  protected invitation(tokenHash: string): { entry: MockPet; member: MockFamily } | null {
    for (const entry of this.pets.values()) {
      const member = entry.family.find((f) => f.tokenHash === tokenHash);
      if (member) return { entry, member };
    }
    return null;
  }

  async inviteInfo(tokenHash: string): Promise<StoredInvite | null> {
    const found = this.invitation(tokenHash);
    if (!found) return null;
    const { entry, member } = found;
    return {
      slug: entry.pet.slug,
      name: entry.pet.name,
      species: entry.pet.species,
      email: member.email,
      joined: member.acceptedAt !== null,
      expired: member.acceptedAt === null && member.expiresAt < new Date().toISOString(),
    };
  }

  async acceptInvite(tokenHash: string, user: string, email: string): Promise<{ slug: string } | { error: AcceptError }> {
    const found = this.invitation(tokenHash);
    if (!found) return { error: 'not_found' };
    const { entry, member } = found;
    const slug = entry.pet.slug;
    if (member.acceptedAt) return member.user === user ? { slug } : { error: 'wrong_email' };
    if (member.expiresAt < new Date().toISOString()) return { error: 'expired' };
    if (member.email !== email.toLowerCase()) return { error: 'wrong_email' };
    if (entry.family.some((f) => f.user === user)) {
      entry.family.splice(entry.family.indexOf(member), 1);
      return { slug };
    }
    Object.assign(member, { user, acceptedAt: new Date().toISOString() });
    return { slug };
  }

  /** A memorial's reminders (user null) or one person's, when the memorial or their place in the family goes. */
  protected dropReminders(slug: string, user: string | null) {
    for (const [id, r] of this.reminders) if (r.slug === slug && (user === null || r.user === user)) this.reminders.delete(id);
  }

  protected reminderOf(slug: string, user: string): MockReminder | undefined {
    return [...this.reminders.values()].find((r) => r.slug === slug && r.user === user);
  }

  async reminderFor(user: string, slug: string): Promise<{ on: boolean } | null> {
    const entry = this.pets.get(slug);
    if (!entry || !this.isFamily(entry, user)) return null;
    return { on: this.reminderOf(slug, user) !== undefined };
  }

  async setReminder(user: { id: string; email: string }, slug: string, on: boolean, lang: 'en' | 'fil', consent: string): Promise<{ on: boolean } | null> {
    const entry = this.pets.get(slug);
    if (!entry || !this.isFamily(entry, user.id)) return null;
    const existing = this.reminderOf(slug, user.id);
    const now = new Date().toISOString();
    if (!on) {
      if (existing) this.reminders.delete(existing.id);
    } else if (existing) {
      Object.assign(existing, { lang, consentText: consent, consentedAt: now, email: user.email });
    } else {
      const id = crypto.randomUUID();
      this.reminders.set(id, { id, slug, user: user.id, email: user.email, lang, consentText: consent, consentedAt: now, createdAt: now, lastSentOn: null });
    }
    return { on };
  }

  async dueReminders(day: string, limit: number): Promise<DueReminder[]> {
    const due: DueReminder[] = [];
    for (const r of [...this.reminders.values()].toSorted((a, b) => a.id.localeCompare(b.id))) {
      const entry = this.pets.get(r.slug);
      if (!entry || entry.status !== 'published' || !this.isFamily(entry, r.user) || (r.lastSentOn !== null && r.lastSentOn >= day)) continue;
      const kinds = reminderKinds(entry.pet, day);
      if (kinds.length === 0) continue;
      due.push({ id: r.id, email: r.email, lang: r.lang, slug: r.slug, name: entry.pet.name, kinds });
      if (due.length >= Math.min(Math.max(limit, 1), 100)) break;
    }
    return due;
  }

  async markRemindersSent(ids: string[], day: string): Promise<number> {
    let count = 0;
    for (const id of ids) {
      const r = this.reminders.get(id);
      if (r && (r.lastSentOn === null || r.lastSentOn < day)) {
        r.lastSentOn = day;
        count++;
      }
    }
    return count;
  }

  async reminderInfo(id: string): Promise<{ slug: string; name: string } | null> {
    const r = this.reminders.get(id);
    const entry = r && this.pets.get(r.slug);
    return entry ? { slug: entry.pet.slug, name: entry.pet.name } : null;
  }

  async stopReminder(id: string): Promise<boolean> {
    return this.reminders.delete(id);
  }

  async remindersOf(user: string): Promise<ExportedReminder[]> {
    return [...this.reminders.values()]
      .filter((r) => r.user === user && this.pets.has(r.slug))
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((r) => ({
        memorial: r.slug,
        name: this.pets.get(r.slug)!.pet.name,
        channel: 'email' as const,
        language: r.lang,
        consentedAt: r.consentedAt,
        consentText: r.consentText,
        lastSentOn: r.lastSentOn,
      }));
  }
}
