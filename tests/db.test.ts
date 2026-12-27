import { beforeAll, describe, expect, it } from 'vitest';
import { DEMO_OWNER, PLACES_FILE, SEED_FILE, placesSql, seedSql } from '../scripts/gen-sql.ts';
import { addDays, datesOn, fortiethDay, manilaDay } from '../shared/dates.ts';
import { SAMPLE_PETS } from '../shared/sample-data.ts';
import { DATE_KINDS, type DateKind, type Grove, type Memorial } from '../shared/types.ts';
import { createDb, readProjectFile, type TestDb } from './helpers/db.ts';

const slugOf = (name: string, place: string): string =>
  SAMPLE_PETS.find((p) => p.name === name && p.place === place)!.slug;

const BANTAY = slugOf('Bantay', 'cebu');
const UNLISTED = slugOf('Sir Bubbles', 'iloilo');
const FAMILY_ONLY = slugOf('Tagpi', 'pampanga');
const VISITOR_A = 'visitor-a-0123456789abcdef';
const VISITOR_B = 'visitor-b-0123456789abcdef';
const STRANGER = '00000000-0000-4000-8000-0000000000aa';

const denied = /permission denied/;

describe('generated SQL', () => {
  it('places migration matches shared/places.ts (run npm run db:generate)', () => {
    expect(readProjectFile(PLACES_FILE)).toBe(placesSql());
  });
  it('seed matches shared/sample-data.ts (run npm run db:generate)', () => {
    expect(readProjectFile(SEED_FILE)).toBe(seedSql());
  });
});

describe('database', () => {
  let db: TestDb;

  beforeAll(async () => {
    db = await createDb({ seed: true });
    await db.addUser(STRANGER);
  });

  const rpc = <T>(role: 'anon' | 'service_role', sql: string, params: unknown[] = []) =>
    db.as(role, null, async () => (await db.one<{ r: T }>(`select ${sql} as r`, params)).r);

  describe('data', () => {
    it('has every place: 82 provinces, 16 Metro Manila cities, Pateros and 2 special parks', async () => {
      const counts = await db.rows<{ kind: string; n: number }>(
        'select kind, count(*)::int as n from public.places group by kind order by kind');
      expect(counts).toEqual([
        { kind: 'city', n: 16 },
        { kind: 'municipality', n: 1 },
        { kind: 'province', n: 82 },
        { kind: 'special', n: 2 },
      ]);
    });

    it('hangs the 50 Cebu sample pets in grove 0, slots 0 to 49, in order', async () => {
      const grove = await rpc<Grove>('anon', `public.get_grove('cebu', 0)`);
      expect(grove.lanterns).toHaveLength(50);
      expect(grove.lanterns.map((l) => l.slot)).toEqual([...Array(50).keys()]);
      expect(grove.lanterns[0]).toMatchObject({ slug: BANTAY, name: 'Bantay', species: 'aspin', photo: null });
    });

    it('has three death wordings; "pumanaw" is the Filipino for "passed away", not its own', async () => {
      await expect(db.rows(`update public.pets set death_wording = 'pumanaw' where slug = $1`, [BANTAY])).rejects.toThrow(/death_wording/);
      await db.rows(`update public.pets set death_wording = 'missing' where slug = $1`, [BANTAY]);
      await db.rows(`update public.pets set death_wording = 'rainbow_bridge' where slug = $1`, [BANTAY]);
      const used = await db.rows<{ w: string }>('select distinct death_wording as w from public.pets order by 1');
      expect(used.map((r) => r.w)).toEqual(['passed_away', 'rainbow_bridge']);
    });

    it('creates a profile for every new account', async () => {
      const profile = await db.one<{ language: string; role: string }>(
        'select language, role from public.profiles where id = $1', [STRANGER]);
      expect(profile).toEqual({ language: 'en', role: 'member' });
    });
  });

  describe('what anonymous visitors can reach', () => {
    const tables = [
      'pets', 'media', 'tributes', 'light_counts', 'reports', 'events', 'family_members', 'profiles', 'reminders',
      'site_settings', 'island_parks', 'admin_audit',
    ];

    it.each(tables)('cannot read public.%s directly', async (table) => {
      await expect(db.as('anon', null, () => db.rows(`select * from public.${table} limit 1`))).rejects.toThrow(denied);
    });

    it('can read the list of places', async () => {
      const row = await db.as('anon', null, () => db.one<{ n: number }>('select count(*)::int as n from public.places'));
      expect(row.n).toBe(101);
    });

    it('cannot insert lights, messages or reports directly', async () => {
      for (const sql of [
        `insert into public.light_counts (pet_id, day, count) select id, current_date, 999 from public.pets limit 1`,
        `insert into public.tributes (pet_id, type, body) select id, 'message', 'spam' from public.pets limit 1`,
        `insert into public.reports (target_type, target_id, pet_id, reason) values ('pet', gen_random_uuid(), gen_random_uuid(), 'spam')`,
      ]) {
        await expect(db.as('anon', null, () => db.rows(sql))).rejects.toThrow(denied);
      }
    });

    it('cannot reach the private schema', async () => {
      await expect(db.as('anon', null, () => db.rows('select * from private.visitor_actions'))).rejects.toThrow(denied);
    });

    it.each([
      [`public.add_light($1, '${VISITOR_A}')`],
      [`public.add_message($1, 'x', 'hello', 'visible', null, '${VISITOR_A}')`],
      [`public.add_report($1, 'pet', null, 'spam', null, '${VISITOR_A}')`],
      [`public.update_pet('${DEMO_OWNER}', $1, '{"name":"Hacked"}'::jsonb)`],
    ])('cannot call the write function %s', async (call) => {
      await expect(db.as('anon', null, () => db.rows(`select ${call}`, [BANTAY]))).rejects.toThrow(denied);
    });

    it('opens an unlisted memorial by its link, but never lists it', async () => {
      const memorial = await rpc<Memorial>('anon', 'public.get_memorial($1)', [UNLISTED]);
      expect(memorial).toMatchObject({ name: 'Sir Bubbles', visibility: 'unlisted', lantern: null });
      const search = await rpc<unknown[]>('anon', `public.search_pets('bubbles')`);
      expect(search).toEqual([]);
      // LIKE metacharacters are treated literally, never as wildcards.
      expect(await rpc<unknown[]>('anon', `public.search_pets('%%')`)).toEqual([]);
      expect(await rpc<unknown[]>('anon', `public.search_pets('__')`)).toEqual([]);
      const lanterns = await db.one<{ n: number }>(
        `select count(*)::int as n from public.pets where slug = $1 and park is not null`, [UNLISTED]);
      expect(lanterns.n).toBe(0);
    });

    it('sees only a "private" marker for a family-only memorial', async () => {
      expect(await rpc('anon', 'public.get_memorial($1)', [FAMILY_ONLY])).toEqual({ private: true });
      const asOwner = await db.as('authenticated', DEMO_OWNER, async () =>
        (await db.one<{ r: Memorial }>('select public.get_memorial($1) as r', [FAMILY_ONLY])).r);
      expect(asOwner).toMatchObject({ name: 'Tagpi', visibility: 'family', isFamily: true });
    });

    it('gets null for a slug that does not exist', async () => {
      expect(await rpc('anon', `public.get_memorial('no-such-pet')`)).toBeNull();
    });
  });

  describe('signed-in families', () => {
    it('see their own pets and nobody else sees them', async () => {
      const own = await db.as('authenticated', DEMO_OWNER, () =>
        db.one<{ n: number }>('select count(*)::int as n from public.pets'));
      expect(own.n).toBe(SAMPLE_PETS.length);
      const stranger = await db.as('authenticated', STRANGER, () =>
        db.one<{ n: number }>('select count(*)::int as n from public.pets'));
      expect(stranger.n).toBe(0);
    });

    it('cannot change a pet directly, including its approval status', async () => {
      await expect(db.as('authenticated', DEMO_OWNER, () =>
        db.rows(`update public.pets set status = 'published' where slug = $1`, [BANTAY]))).rejects.toThrow(denied);
    });

    it('can rename themselves but cannot make themselves admin', async () => {
      await db.as('authenticated', STRANGER, () =>
        db.rows(`update public.profiles set display_name = 'Ana' where id = $1`, [STRANGER]));
      await expect(db.as('authenticated', STRANGER, () =>
        db.rows(`update public.profiles set role = 'admin' where id = $1`, [STRANGER]))).rejects.toThrow(denied);
    });
  });

  describe('visitor writes through the Worker (service_role)', () => {
    it('counts one light per visitor per hour', async () => {
      const before = (await rpc<Memorial>('anon', 'public.get_memorial($1)', [BANTAY])).counts.lights;
      const first = await rpc<{ lit: boolean; lights: number }>('service_role', `public.add_light($1, '${VISITOR_A}')`, [BANTAY]);
      const again = await rpc<{ lit: boolean; lights: number }>('service_role', `public.add_light($1, '${VISITOR_A}')`, [BANTAY]);
      const other = await rpc<{ lit: boolean; lights: number }>('service_role', `public.add_light($1, '${VISITOR_B}')`, [BANTAY]);
      expect(first).toEqual({ lit: true, lights: before + 1 });
      expect(again).toEqual({ lit: false, lights: before + 1 });
      expect(other).toEqual({ lit: true, lights: before + 2 });
    });

    it('rejects a missing visitor id and family-only pets for strangers, but lets family interact', async () => {
      await expect(rpc('service_role', `public.add_light($1, 'short')`, [BANTAY])).rejects.toThrow(/visitor id/);
      expect(await rpc('service_role', `public.add_light($1, '${VISITOR_A}')`, [FAMILY_ONLY])).toBeNull();
      expect(await rpc('service_role', `public.add_light($1, '${VISITOR_A}', $2)`, [FAMILY_ONLY, STRANGER])).toBeNull();
      expect(await rpc('service_role', `public.add_report($1, 'pet', null, 'spam', null, '${VISITOR_A}')`, [FAMILY_ONLY])).toBeNull();
      expect(await rpc('service_role', `public.add_light($1, '${VISITOR_A}', $2)`, [FAMILY_ONLY, DEMO_OWNER])).toMatchObject({ lit: true });
      expect(await rpc('service_role', `public.add_offering($1, 'sampaguita', '${VISITOR_A}', $2)`, [FAMILY_ONLY, DEMO_OWNER])).toMatchObject({ offered: true });
      expect(await rpc('service_role', `public.add_message($1, 'Owner', 'Always in our hearts', 'visible', null, '${VISITOR_A}', $2)`, [FAMILY_ONLY, DEMO_OWNER]))
        .toMatchObject({ status: 'visible', text: 'Always in our hearts' });
    });

    it('counts one offering of each kind per visitor per hour', async () => {
      const a = await rpc<{ offered: boolean; count: number }>('service_role', `public.add_offering($1, 'sampaguita', '${VISITOR_A}')`, [BANTAY]);
      const b = await rpc<{ offered: boolean; count: number }>('service_role', `public.add_offering($1, 'sampaguita', '${VISITOR_A}')`, [BANTAY]);
      expect(a.offered).toBe(true);
      expect(b).toEqual({ offered: false, count: a.count });
      await expect(rpc('service_role', `public.add_offering($1, 'candle', '${VISITOR_A}')`, [BANTAY])).rejects.toThrow(/unknown offering/);
    });

    it('shows visible messages and keeps held ones off the page', async () => {
      const shown = await rpc<{ status: string }>('service_role',
        `public.add_message($1, 'Lito', 'Salamat sa lahat, Bantay.', 'visible', null, '${VISITOR_A}')`, [BANTAY]);
      const held = await rpc<{ status: string }>('service_role',
        `public.add_message($1, null, 'Something for a moderator', 'held', 'word_list', '${VISITOR_A}')`, [BANTAY]);
      expect(shown.status).toBe('visible');
      expect(held.status).toBe('held');
      const memorial = await rpc<Memorial>('anon', 'public.get_memorial($1)', [BANTAY]);
      const texts = memorial.messages.map((m) => m.text);
      expect(texts).toContain('Salamat sa lahat, Bantay.');
      expect(texts).not.toContain('Something for a moderator');
    });

    it('takes a reported photo out of the 3D world and blurs it on the page', async () => {
      const petId = (await db.one<{ id: string }>('select id from public.pets where slug = $1', [BANTAY])).id;
      const media = await db.one<{ id: string }>(
        `insert into public.media (pet_id, small_key, large_key, status) values ($1, 'p/abc12345/s.webp', 'p/abc12345/l.webp', 'approved') returning id`,
        [petId]);
      const lanternBefore = (await rpc<Grove>('anon', `public.get_grove('cebu', 0)`)).lanterns[0]!;
      expect(lanternBefore.photo).toBe('p/abc12345/s.webp');

      await rpc('service_role', `public.add_report($1, 'photo', $2, 'upsetting', null, '${VISITOR_A}')`, [BANTAY, media.id]);

      const lanternAfter = (await rpc<Grove>('anon', `public.get_grove('cebu', 0)`)).lanterns[0]!;
      expect(lanternAfter.photo).toBeNull();
      const memorial = await rpc<Memorial>('anon', 'public.get_memorial($1)', [BANTAY]);
      expect(memorial.photo).toMatchObject({ id: media.id, sensitive: true });
    });

    it('holds a message once three different visitors report it', async () => {
      const msg = await rpc<{ id: string }>('service_role',
        `public.add_message($1, null, 'Buy cheap stuff', 'visible', null, '${VISITOR_B}')`, [BANTAY]);
      const status = async () => (await db.one<{ status: string }>('select status from public.tributes where id = $1', [msg.id])).status;
      for (const reporter of [VISITOR_A, VISITOR_A, VISITOR_B]) {
        await rpc('service_role', `public.add_report($1, 'message', $2, 'spam', null, $3)`, [BANTAY, msg.id, reporter]);
      }
      expect(await status()).toBe('visible');
      await rpc('service_role', `public.add_report($1, 'message', $2, 'spam', null, $3)`, [BANTAY, msg.id, 'visitor-c-0123456789abcdef']);
      expect(await status()).toBe('held');
    });

    it('refuses a report whose target belongs to another pet', async () => {
      const other = SAMPLE_PETS.find((p) => p.name === 'Mingming')!.slug;
      const msg = await db.one<{ id: string }>(
        `select t.id from public.tributes t join public.pets p on p.id = t.pet_id where p.slug = $1 and t.type = 'message' limit 1`,
        [BANTAY]);
      expect(await rpc('service_role', `public.add_report($1, 'message', $2, 'spam', null, '${VISITOR_A}')`, [other, msg.id])).toBeNull();
    });
  });

  describe('owner writes through the Worker (service_role)', () => {
    it('lets only the owner edit, and never the status or the lantern', async () => {
      await expect(rpc('service_role', `public.update_pet($1, $2, '{"story":"x"}'::jsonb)`, [STRANGER, BANTAY]))
        .rejects.toThrow(/not the owner/);
      await expect(rpc('service_role', `public.update_pet($1, $2, '{"status":"published"}'::jsonb)`, [DEMO_OWNER, BANTAY]))
        .rejects.toThrow(/field status cannot be changed/);
      await expect(rpc('service_role', `public.update_pet($1, $2, '{"grove":3}'::jsonb)`, [DEMO_OWNER, BANTAY]))
        .rejects.toThrow(/field grove cannot be changed/);
      expect(await rpc('service_role', `public.update_pet($1, $2, '{"breed":"Aspin mix"}'::jsonb)`, [DEMO_OWNER, BANTAY])).toBe(true);
    });

    it('takes the lantern down when a pet goes unlisted, and gives its free place back when it returns', async () => {
      const slug = slugOf('Mingming', 'cebu');
      const lantern = () => db.one<{ park: string | null; slot: number | null }>(
        'select park, slot from public.pets where slug = $1', [slug]);
      const before = await lantern();
      expect(before.park).toBe('cebu');
      await rpc('service_role', `public.update_pet($1, $2, '{"visibility":"unlisted"}'::jsonb)`, [DEMO_OWNER, slug]);
      expect(await lantern()).toEqual({ park: null, slot: null });
      await rpc('service_role', `public.update_pet($1, $2, '{"visibility":"public"}'::jsonb)`, [DEMO_OWNER, slug]);
      expect(await lantern()).toEqual(before);
    });

    it('opens a new grove after 150 lanterns', async () => {
      for (let i = 0; i < 151; i++) {
        await rpc('service_role', `public.create_pet($1, $2::jsonb)`,
          [DEMO_OWNER, JSON.stringify({ name: `Pet ${i}`, species: 'aspin', place: 'batanes' })]);
      }
      const last = await db.one<{ grove: number; slot: number }>(
        `select grove, slot from public.pets where name = 'Pet 150' and place_code = 'batanes'`);
      expect(last).toEqual({ grove: 1, slot: 0 });
      expect(await rpc('anon', `public.get_park('batanes')`)).toEqual({ place: 'batanes', groves: 2, lanterns: 151, trees: 51, open: true });
    });

    it("gives a deleted pet's place to the next one, and only then grows the park", async () => {
      const place = (name: string) => db.one<{ grove: number; slot: number }>(
        `select grove, slot from public.pets where name = $1 and place_code = 'batanes'`, [name]);
      const add = (name: string) => rpc('service_role', `public.create_pet($1, $2::jsonb)`,
        [DEMO_OWNER, JSON.stringify({ name, species: 'aspin', place: 'batanes' })]);
      const kept = await place('Pet 60');
      await db.rows(`delete from public.pets where name in ('Pet 7', 'Pet 90') and place_code = 'batanes'`);
      // Tree 7 still has its second and third lanterns, so no tree is lost.
      expect(await rpc('anon', `public.get_park('batanes')`)).toMatchObject({ groves: 2, lanterns: 149, trees: 51 });

      for (const name of ['Kapalit', 'Kasunod', 'Sibol']) await add(name);
      expect(await place('Kapalit')).toEqual({ grove: 0, slot: 7 });
      expect(await place('Kasunod')).toEqual({ grove: 0, slot: 90 });
      expect(await place('Sibol')).toEqual({ grove: 1, slot: 1 });
      expect(await place('Pet 60')).toEqual(kept);
      expect(await rpc('anon', `public.get_park('batanes')`)).toMatchObject({ groves: 2, lanterns: 152, trees: 52 });
      const list = await rpc<{ parks: { code: string }[] }>('anon', 'public.park_list()');
      expect(list.parks.find((p) => p.code === 'batanes')).toEqual({ code: 'batanes', open: true, lanterns: 152, trees: 52, groves: 2 });

      // Its island park gives the same places away, on its own.
      const doubles = await db.one<{ n: number }>(`select count(*)::int as n from (
        select 1 from public.pets where island_park is not null group by island_park, island_grove, island_slot having count(*) > 1) d`);
      expect(doubles.n).toBe(0);
    });

    it('tells owners which park their pets hang in', async () => {
      const pets = await rpc<{ slug: string; park: string | null }[]>('service_role', 'public.list_pets_for($1)', [DEMO_OWNER]);
      expect(pets.find((p) => p.slug === BANTAY)!.park).toBe('cebu');
      expect(pets.find((p) => p.slug === UNLISTED)!.park).toBeNull();
    });

    it('hangs pets with no place in the "all islands" park, with an unguessable slug', async () => {
      const made = await rpc<{ slug: string }>('service_role', `public.create_pet($1, $2::jsonb)`,
        [DEMO_OWNER, JSON.stringify({ name: 'Niño Boy', species: 'dog' })]);
      expect(made.slug).toMatch(/^nino-boy-[a-z2-9]{8}$/);
      const pet = await db.one<{ park: string }>('select park from public.pets where slug = $1', [made.slug]);
      expect(pet.park).toBe('all-islands');
    });

    it('holds a memorial for a moderator when screening asks', async () => {
      const made = await rpc<{ slug: string }>('service_role', `public.create_pet($1, $2::jsonb, true)`,
        [DEMO_OWNER, JSON.stringify({ name: 'Held', species: 'cat', place: 'cebu' })]);
      expect(await rpc('anon', 'public.get_memorial($1)', [made.slug])).toBeNull();
      expect(await rpc('service_role', `public.add_report($1, 'pet', null, 'spam', null, '${VISITOR_A}')`, [made.slug])).toBeNull();
      const pet = await db.one<{ park: string | null }>('select park from public.pets where slug = $1', [made.slug]);
      expect(pet.park).toBeNull();
    });

    it('lets the family hide a message, and nobody else', async () => {
      const msg = await db.one<{ id: string }>(
        `select t.id from public.tributes t join public.pets p on p.id = t.pet_id where p.slug = $1 and t.type = 'message' and t.status = 'visible' limit 1`,
        [BANTAY]);
      await expect(rpc('service_role', 'public.hide_message($1, $2)', [STRANGER, msg.id])).rejects.toThrow(/not allowed/);
      expect(await rpc('service_role', 'public.hide_message($1, $2)', [DEMO_OWNER, msg.id])).toBe(true);
    });
  });

  describe('making a memorial (service_role, for a signed-in owner)', () => {
    const OWNER = '00000000-0000-4000-8000-0000000000b1';
    const photo = (status: 'approved' | 'pending', sensitive = false) => {
      const folder = `p/${crypto.randomUUID()}`;
      return { small: `${folder}/s.jpg`, large: `${folder}/l.jpg`, card: `${folder}/c.jpg`, sensitive, status };
    };
    const make = (pet: Record<string, unknown>, hold = false, media: unknown = null, owner = OWNER) =>
      rpc<{ slug: string; status: string; photo: string | null; error?: string }>(
        'service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)',
        [owner, JSON.stringify(pet), hold, media === null ? null : JSON.stringify(media)]);

    beforeAll(async () => {
      await db.addUser(OWNER);
    });

    it('saves the memorial and its photo together, and hangs the photo on the lantern', async () => {
      const media = photo('approved');
      const made = await make({ name: 'Kulot', species: 'aspin', place: 'abra' }, false, media);
      expect(made).toEqual({ slug: expect.stringMatching(/^kulot-[a-z2-9]{8}$/), status: 'published', photo: 'approved' });
      const memorial = await rpc<Memorial>('anon', 'public.get_memorial($1)', [made.slug]);
      expect(memorial.photo).toMatchObject({ small: media.small, large: media.large, card: media.card, sensitive: false, pending: false });
      expect(memorial).toMatchObject({ pending: false, isFamily: false, lantern: { place: 'abra', grove: 0, slot: 0 } });
      const grove = await rpc<Grove>('anon', `public.get_grove('abra', 0)`);
      expect(grove.lanterns).toEqual([expect.objectContaining({ slug: made.slug, photo: media.small })]);
    });

    it('shows a photo awaiting review to its owner only, and keeps it off the lantern', async () => {
      const media = photo('pending');
      const made = await make({ name: 'Ulan', species: 'cat', place: 'aklan' }, false, media);
      expect(made.photo).toBe('pending');
      expect((await rpc<Memorial>('anon', 'public.get_memorial($1)', [made.slug])).photo).toBeNull();
      expect((await rpc<Memorial>('service_role', 'public.get_memorial_for($1, $2)', [STRANGER, made.slug])).photo).toBeNull();
      const own = await rpc<Memorial>('service_role', 'public.get_memorial_for($1, $2)', [OWNER, made.slug]);
      expect(own).toMatchObject({ isFamily: true, photo: { large: media.large, pending: true } });
      const grove = await rpc<Grove>('anon', `public.get_grove('aklan', 0)`);
      expect(grove.lanterns.find((l) => l.slug === made.slug)?.photo).toBeNull();
    });

    it('holds a memorial for a moderator, visible to its owner alone', async () => {
      const made = await make({ name: 'Bruno', species: 'dog', place: 'albay' }, true);
      expect(made).toMatchObject({ status: 'pending', photo: null });
      expect(await rpc('anon', 'public.get_memorial($1)', [made.slug])).toBeNull();
      expect(await rpc('service_role', 'public.get_memorial_for($1, $2)', [STRANGER, made.slug])).toBeNull();
      expect(await rpc('service_role', 'public.get_memorial_for($1, $2)', [OWNER, made.slug]))
        .toMatchObject({ name: 'Bruno', pending: true, isFamily: true, lantern: null });
    });

    it('lists the owner\'s memorials, newest first, without sensitive thumbnails', async () => {
      const sensitive = photo('approved', true);
      const made = await make({ name: 'Snow', species: 'puspin', visibility: 'unlisted' }, false, sensitive);
      const list = await rpc<{ slug: string; status: string; photo: string | null; visibility: string }[]>(
        'service_role', 'public.list_pets_for($1)', [OWNER]);
      expect(list.map((p) => p.slug)[0]).toBe(made.slug);
      expect(list[0]).toMatchObject({ visibility: 'unlisted', status: 'published', photo: null });
      expect(list.map((p) => p.status)).toContain('pending');
      expect(await rpc('service_role', 'public.list_pets_for($1)', [STRANGER])).toEqual([]);
    });

    it('refuses photo keys that are not plain storage keys', async () => {
      await expect(make({ name: 'Bad', species: 'fish' }, false, { ...photo('approved'), large: '../../etc/passwd' }))
        .rejects.toThrow(/media_keys_plain/);
      const list = await rpc<{ name: string }[]>('service_role', 'public.list_pets_for($1)', [OWNER]);
      expect(list.map((p) => p.name)).not.toContain('Bad');
    });

    it('stops an account at ten memorials a day', async () => {
      const busy = await db.addUser('00000000-0000-4000-8000-0000000000b2');
      for (let i = 0; i < 10; i++) expect((await make({ name: `Fish ${i}`, species: 'fish' }, false, null, busy)).status).toBe('published');
      expect(await make({ name: 'Fish 10', species: 'fish' }, false, null, busy)).toEqual({ error: 'daily_limit' });
    });

    it.each([
      [`public.create_memorial('${DEMO_OWNER}', '{"name":"X","species":"dog"}'::jsonb, false, null)`],
      [`public.get_memorial_for('${DEMO_OWNER}', '${FAMILY_ONLY}')`],
      [`public.list_pets_for('${DEMO_OWNER}')`],
    ])('is closed to visitors: %s', async (call) => {
      await expect(db.as('anon', null, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
      await expect(db.as('authenticated', DEMO_OWNER, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
    });
  });

  describe('owner tools and the review queue (service_role)', () => {
    const OWNER = '00000000-0000-4000-8000-0000000000c1';
    const OTHER = '00000000-0000-4000-8000-0000000000c2';
    const REVIEWER = '00000000-0000-4000-8000-0000000000c3';
    const BASE = {
      name: 'Kulot', species: 'aspin', breed: null, place: 'abra', born: null, passed: null, adopted: null,
      story: null, favourite: null, favouriteLabel: null, deathWording: 'passed_away', markedDates: [],
      visibility: 'public',
    };
    type Made = { slug: string; status: string; photo: string | null };
    type Edited = Made & { purge: string[] };
    type Queue = {
      memorials: { id: string; slug: string; held: boolean; reports: unknown[] }[];
      photos: { id: string; slug: string; held: boolean; small: string }[];
      messages: { id: string; held: boolean; holdReason: string | null; text: string }[];
    };

    const keys = () => {
      const folder = `p/${crypto.randomUUID()}`;
      return { small: `${folder}/s.jpg`, large: `${folder}/l.jpg`, card: `${folder}/c.jpg` };
    };
    const json = (value: unknown) => (value === null ? null : JSON.stringify(value));
    const make = (pet: object = {}, hold = false, photo: unknown = null) =>
      rpc<Made>('service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)',
        [OWNER, JSON.stringify({ ...BASE, ...pet }), hold, json(photo)]);
    const edit = (slug: string, pet: object = {}, hold = false, photo: unknown = null, owner = OWNER) =>
      rpc<Edited>('service_role', 'public.update_memorial($1, $2, $3::jsonb, $4, $5::jsonb)',
        [owner, slug, JSON.stringify({ ...BASE, ...pet }), hold, json(photo)]);
    const view = (slug: string, user: string | null = null) =>
      rpc<Memorial | null>('service_role', 'public.get_memorial_for($1, $2)', [user, slug]);
    const petId = async (slug: string) => (await db.one<{ id: string }>('select id from public.pets where slug = $1', [slug])).id;
    const message = (slug: string, body: string, status = 'visible', reason: string | null = null) =>
      rpc<{ id: string }>('service_role', 'public.add_message($1, $2, $3, $4, $5, $6)', [slug, 'Tita', body, status, reason, VISITOR_A]);
    const report = (slug: string, target: string, id: string | null, reason: string, reporter: string, details: string | null = null) =>
      rpc('service_role', 'public.add_report($1, $2, $3, $4, $5, $6)', [slug, target, id, reason, details, reporter]);
    const decide = (target: string, id: string, decision: string) =>
      rpc<{ ok?: boolean; purge?: string[]; error?: string }>('service_role', 'public.review_item($1, $2, $3, $4)',
        [REVIEWER, target, id, decision]);

    beforeAll(async () => {
      for (const id of [OWNER, OTHER, REVIEWER]) await db.addUser(id);
    });

    it('keeps boy or girl when given, changes and clears it, and allows nothing else', async () => {
      // Its own owner, so the other tests here stay under the ten-a-day limit.
      const owner = '00000000-0000-4000-8000-0000000000c5';
      await db.addUser(owner);
      const create = (sex: unknown) => rpc<Made>('service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)',
        [owner, JSON.stringify({ ...BASE, sex }), false, null]);
      const made = await create('female');
      expect(await view(made.slug)).toMatchObject({ sex: 'female' });
      await edit(made.slug, { sex: 'male' }, false, null, owner);
      expect(await view(made.slug)).toMatchObject({ sex: 'male' });
      await edit(made.slug, { sex: null }, false, null, owner);
      expect(await view(made.slug)).toMatchObject({ sex: null });
      await expect(create('other')).rejects.toThrow(/sex/);
    });

    it('keeps a year alone for born and passed, and drops it when the full date arrives', async () => {
      const owner = '00000000-0000-4000-8000-0000000000c6';
      await db.addUser(owner);
      const made = await rpc<Made>('service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)',
        [owner, JSON.stringify({ ...BASE, born: null, passed: null, bornYear: 2012, passedYear: 2024 }), false, null]);
      expect(await view(made.slug)).toMatchObject({ born: null, passed: null, bornYear: 2012, passedYear: 2024 });
      const grove = await rpc<Grove>('anon', `public.get_grove('abra', 0)`);
      expect(grove.lanterns.find((l) => l.slug === made.slug)).toMatchObject({ bornYear: 2012, passedYear: 2024 });
      await edit(made.slug, { born: null, passed: '2024-06-01', bornYear: 2012, passedYear: 2024 }, false, null, owner);
      expect(await view(made.slug)).toMatchObject({ born: null, passed: '2024-06-01', bornYear: 2012, passedYear: null });
      await expect(db.rows(`update public.pets set born = '2012-01-01' where slug = $1`, [made.slug])).rejects.toThrow(/born_once/);
      await db.rows(`update public.pets set marked_dates = '{passing_day}' where slug = $1`, [made.slug]);
    });

    it('lets the owner change a memorial, and moves its lantern with the place', async () => {
      const made = await make();
      expect(await view(made.slug)).toMatchObject({ isOwner: false, isFamily: false, lantern: { place: 'abra' } });
      expect(await edit(made.slug, { name: 'Kulot Boy', place: 'batanes', story: 'Always by the gate.' }))
        .toEqual({ slug: made.slug, status: 'published', photo: null, purge: [] });
      expect(await view(made.slug, OWNER)).toMatchObject({
        name: 'Kulot Boy', story: 'Always by the gate.', isOwner: true, isFamily: true, hidden: false,
        lantern: { place: 'batanes' },
      });
      expect(await edit(made.slug, { name: 'Mine now' }, false, null, OTHER)).toEqual({ error: 'not_found' });
    });

    it('takes an edited memorial back for review when the new words need a look, and puts it up once they pass', async () => {
      const made = await make();
      // Changing place in the same edit that holds the memorial must not burn a slot in the target park.
      const beforeTarget = await db.one<{ next_slot: number }>(`select next_slot from public.places where code = 'aurora'`);
      expect((await edit(made.slug, { place: 'aurora', story: 'held words' }, true)).status).toBe('pending');
      expect((await db.one<{ next_slot: number }>(`select next_slot from public.places where code = 'aurora'`)).next_slot).toBe(beforeTarget.next_slot);
      expect(await view(made.slug)).toBeNull();
      expect(await view(made.slug, OWNER)).toMatchObject({ pending: true, lantern: null });
      expect((await edit(made.slug, { place: 'abra', story: 'kind words' })).status).toBe('published');
      expect(await view(made.slug)).toMatchObject({ pending: false, lantern: { place: 'abra' } });
    });

    it('replaces, re-marks and removes the photo, and names the files to delete', async () => {
      const first = keys();
      const made = await make({}, false, { ...first, sensitive: false, status: 'approved' });
      // The name changed, so a new share card replaces the old one.
      const card = keys().card;
      expect((await edit(made.slug, { name: 'Kulot II' }, false, { action: 'keep', sensitive: false, card })).purge)
        .toEqual([first.card]);
      expect((await view(made.slug))!.photo).toMatchObject({ small: first.small, card });
      // Marked sensitive: blurred, off the lantern, and no share card.
      expect((await edit(made.slug, {}, false, { action: 'keep', sensitive: true })).purge).toEqual([card]);
      expect((await view(made.slug))!.photo).toMatchObject({ sensitive: true, card: null });
      const grove = await rpc<Grove>('anon', `public.get_grove('abra', 0)`);
      expect(grove.lanterns.find((l) => l.slug === made.slug)!.photo).toBeNull();
      // A new photo that screening held: only the owner sees it, and the old files go.
      const second = keys();
      const replaced = await edit(made.slug, {}, false, { action: 'replace', ...second, sensitive: false, status: 'pending' });
      expect(replaced.photo).toBe('pending');
      expect(replaced.purge.toSorted()).toEqual([first.small, first.large].toSorted());
      expect((await view(made.slug))!.photo).toBeNull();
      expect((await view(made.slug, OWNER))!.photo).toMatchObject({ small: second.small, pending: true });
      const removed = await edit(made.slug, {}, false, { action: 'remove' });
      expect(removed.purge.toSorted()).toEqual([second.small, second.large, second.card].toSorted());
      expect((await view(made.slug, OWNER))!.photo).toBeNull();
      // A card with no photo to go with it is deleted again at once.
      const stray = keys().card;
      expect((await edit(made.slug, {}, false, { action: 'keep', sensitive: false, card: stray })).purge).toEqual([stray]);
      await expect(edit(made.slug, {}, false, { action: 'steal' })).rejects.toThrow(/unknown photo action/);
    });

    it('keeps a memorial a moderator took down out of view, for everyone but its family', async () => {
      const made = await make();
      expect(await decide('pet', await petId(made.slug), 'remove')).toEqual({ ok: true, purge: [] });
      expect(await view(made.slug)).toBeNull();
      expect(await view(made.slug, OWNER)).toMatchObject({ hidden: true, lantern: null });
      expect((await edit(made.slug, { story: 'Please put it back' })).status).toBe('hidden');
      const list = await rpc<{ slug: string; status: string }[]>('service_role', 'public.list_pets_for($1)', [OWNER]);
      expect(list.find((p) => p.slug === made.slug)!.status).toBe('hidden');
    });

    it('deletes a memorial for good, keeping only the record of decisions already taken', async () => {
      const photo = keys();
      const made = await make({}, false, { ...photo, sensitive: false, status: 'approved' });
      const id = await petId(made.slug);
      const msg = await message(made.slug, 'Rest well');
      await report(made.slug, 'message', msg.id, 'hurtful', VISITOR_A);
      await decide('message', msg.id, 'remove');
      await report(made.slug, 'pet', null, 'false_info', VISITOR_B);

      expect(await rpc('service_role', 'public.delete_memorial($1, $2)', [OTHER, made.slug])).toEqual({ error: 'not_found' });
      const deleted = await rpc<{ purge: string[] }>('service_role', 'public.delete_memorial($1, $2)', [OWNER, made.slug]);
      expect(deleted.purge.toSorted()).toEqual([photo.small, photo.large, photo.card].toSorted());
      expect(await view(made.slug, OWNER)).toBeNull();
      expect(await db.rows('select 1 from public.reports where target_id = $1', [id])).toEqual([]);
      expect(await db.rows('select status, pet_id from public.reports where target_id = $1', [msg.id]))
        .toEqual([{ status: 'removed', pet_id: null }]);
    });

    it('deletes an account: its memorials, photos, family links and reminders, and nothing of anyone else', async () => {
      const leaving = '00000000-0000-4000-8000-0000000000a7';
      const staying = '00000000-0000-4000-8000-0000000000a8';
      await db.addUser(leaving);
      await db.addUser(staying);
      const create = (owner: string, name: string, photo: object | null) =>
        rpc<Made>('service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)', [owner, JSON.stringify({ ...BASE, name }), false, photo && JSON.stringify(photo)]);
      const photo = keys();
      const mine = await create(leaving, 'Akin', { ...photo, sensitive: false, status: 'approved' });
      const second = await create(leaving, 'Akin Din', null);
      const theirs = await create(staying, 'Kanila', null);
      const theirId = await petId(theirs.slug);
      await db.rows('insert into public.family_members (pet_id, user_id, accepted_at) values ($1, $2, now())', [theirId, leaving]);
      await rpc('service_role', 'public.set_reminder($1, $2, true, $3, $4)', [leaving, theirs.slug, 'en', 'I agree']);
      await report(mine.slug, 'pet', null, 'false_info', VISITOR_B);
      const mineId = await petId(mine.slug);

      const gone = await rpc<{ purge: string[]; slugs: string[] }>('service_role', 'public.delete_account($1)', [leaving]);
      expect(gone.slugs.toSorted()).toEqual([mine.slug, second.slug].toSorted());
      expect(gone.purge.toSorted()).toEqual([photo.small, photo.large, photo.card].toSorted());
      expect(await view(mine.slug, leaving)).toBeNull();
      expect(await view(theirs.slug)).toMatchObject({ name: 'Kanila' });
      expect(await db.rows('select 1 from public.reports where target_id = $1', [mineId])).toEqual([]);
      expect(await db.rows('select 1 from public.family_members where user_id = $1', [leaving])).toEqual([]);
      expect(await db.rows('select 1 from public.reminders where user_id = $1', [leaving])).toEqual([]);
      // Again, as when removing the sign-in failed: nothing left, no error.
      expect(await rpc('service_role', 'public.delete_account($1)', [leaving])).toEqual({ purge: [], slugs: [] });
      await db.rows('delete from auth.users where id = $1', [leaving]);
    });

    it('exports everything the owner made, without visitor hashes or removed messages', async () => {
      const made = await make({ name: 'Export Me', story: 'Our first dog.' }, false, { ...keys(), sensitive: false, status: 'approved' });
      await message(made.slug, 'Miss you');
      const removed = await message(made.slug, 'Something cruel');
      await decide('message', removed.id, 'remove');
      await rpc('service_role', 'public.add_light($1, $2)', [made.slug, VISITOR_B]);
      const exported = await rpc<Record<string, unknown>[]>('service_role', 'public.export_for($1)', [OWNER]);
      const pet = exported.find((p) => p.slug === made.slug)!;
      expect(pet).toMatchObject({ name: 'Export Me', sex: null, story: 'Our first dog.', status: 'published', offerings: { sampaguita: 0, favourite: 0 } });
      expect(pet.messages).toEqual([expect.objectContaining({ name: 'Tita', text: 'Miss you', status: 'visible' })]);
      expect(pet.lights).toEqual([expect.objectContaining({ count: 1 })]);
      expect(pet.photos).toEqual([expect.objectContaining({ status: 'approved', sensitive: false })]);
      expect(JSON.stringify(exported)).not.toContain('visitor-');
      expect(await rpc('service_role', 'public.export_for($1)', [OTHER])).toEqual([]);
    });

    it('queues what screening held and what visitors reported, and records every decision', async () => {
      const held = await make({ name: 'Held Pet', story: 'held words' }, true);
      const photoKeys = keys();
      const withPhoto = await make({ name: 'Photo Pet' }, false, { ...photoKeys, sensitive: false, status: 'pending' });
      const open = await make({ name: 'Open Pet' });
      const msg = await message(open.slug, 'mean words', 'held', 'word_list');
      await report(open.slug, 'pet', null, 'false_info', VISITOR_B, 'Not a real pet');

      const queue = await rpc<Queue>('service_role', 'public.review_queue()');
      const heldItem = queue.memorials.find((m) => m.slug === held.slug)!;
      const reportedItem = queue.memorials.find((m) => m.slug === open.slug)!;
      const photoItem = queue.photos.find((p) => p.slug === withPhoto.slug)!;
      expect(heldItem).toMatchObject({ held: true, reports: [] });
      expect(reportedItem).toMatchObject({ held: false, reports: [{ reason: 'false_info', details: 'Not a real pet' }] });
      expect(photoItem).toMatchObject({ held: true, small: photoKeys.small });
      expect(queue.messages.find((m) => m.id === msg.id)).toMatchObject({ held: true, holdReason: 'word_list', text: 'mean words' });

      expect(await decide('pet', heldItem.id, 'keep')).toEqual({ ok: true, purge: [] });
      expect(await view(held.slug)).toMatchObject({ pending: false, lantern: { place: 'abra' } });
      expect(await decide('pet', reportedItem.id, 'keep')).toMatchObject({ ok: true });
      expect(await decide('message', msg.id, 'remove')).toMatchObject({ ok: true });
      expect(await decide('photo', photoItem.id, 'sensitive')).toEqual({ ok: true, purge: [photoKeys.card] });
      expect((await view(withPhoto.slug))!.photo).toMatchObject({ sensitive: true, card: null, pending: false });
      expect(await decide('message', msg.id, 'keep')).toEqual({ error: 'not_found' });
      await expect(decide('pet', heldItem.id, 'sensitive')).rejects.toThrow(/unknown decision/);

      const after = await rpc<Queue>('service_role', 'public.review_queue()');
      expect(after.memorials.map((m) => m.slug)).not.toContain(held.slug);
      expect(after.memorials.map((m) => m.slug)).not.toContain(open.slug);
      expect(after.photos.map((p) => p.slug)).not.toContain(withPhoto.slug);
      expect(after.messages.map((m) => m.id)).not.toContain(msg.id);

      const record = await db.rows(
        `select target_type, reporter, status, reviewer_id from public.reports
         where target_id in ($1, $2, $3, $4) order by target_type, reporter`,
        [heldItem.id, reportedItem.id, msg.id, photoItem.id]);
      expect(record).toEqual([
        { target_type: 'message', reporter: 'screening', status: 'removed', reviewer_id: REVIEWER },
        { target_type: 'pet', reporter: 'screening', status: 'kept', reviewer_id: REVIEWER },
        { target_type: 'pet', reporter: VISITOR_B, status: 'kept', reviewer_id: REVIEWER },
        { target_type: 'photo', reporter: 'screening', status: 'kept', reviewer_id: REVIEWER },
      ]);
    });

    it('removes a reported photo with its files', async () => {
      const photo = keys();
      const made = await make({}, false, { ...photo, sensitive: false, status: 'approved' });
      const { photo: shown } = (await view(made.slug))!;
      await report(made.slug, 'photo', shown!.id, 'upsetting', VISITOR_A);
      expect((await view(made.slug))!.photo).toMatchObject({ sensitive: true });
      const queued = (await rpc<Queue>('service_role', 'public.review_queue()')).photos.find((p) => p.id === shown!.id);
      expect(queued).toMatchObject({ held: false });
      const removed = await decide('photo', shown!.id, 'remove');
      expect(removed.purge!.toSorted()).toEqual([photo.small, photo.large, photo.card].toSorted());
      expect((await view(made.slug))!.photo).toBeNull();
    });

    it('tells the family why a photo is blurred, and settles reports on what the owner removes', async () => {
      const made = await make({}, false, { ...keys(), sensitive: false, status: 'approved' });
      const { photo: shown } = (await view(made.slug))!;
      expect(shown).not.toHaveProperty('marked');
      await report(made.slug, 'photo', shown!.id, 'upsetting', VISITOR_A);
      expect((await view(made.slug))!.photo).not.toHaveProperty('reported');
      expect((await view(made.slug, OWNER))!.photo).toMatchObject({ sensitive: true, marked: false, reported: true });

      // The owner swaps the photo: the report on the old one is settled, and leaves the queue.
      await edit(made.slug, {}, false, { action: 'replace', ...keys(), sensitive: false, status: 'approved' });
      const settled = await db.one<{ status: string; reviewer_id: string | null; resolved_at: string | null }>(
        'select status, reviewer_id, resolved_at from public.reports where target_id = $1', [shown!.id]);
      expect(settled).toMatchObject({ status: 'removed', reviewer_id: null });
      expect(settled.resolved_at).not.toBeNull();

      // The owner hides a reported message: same.
      const msg = await message(made.slug, 'Not kind');
      await report(made.slug, 'message', msg.id, 'hurtful', VISITOR_B);
      expect((await rpc<Queue>('service_role', 'public.review_queue()')).messages.map((m) => m.id)).toContain(msg.id);
      expect(await rpc('service_role', 'public.hide_message($1, $2)', [OWNER, msg.id])).toBe(true);
      expect((await db.one<{ status: string }>('select status from public.reports where target_id = $1', [msg.id])).status).toBe('removed');
      expect((await rpc<Queue>('service_role', 'public.review_queue()')).messages.map((m) => m.id)).not.toContain(msg.id);
    });

    it.each([
      [`public.update_memorial('${DEMO_OWNER}', '${BANTAY}', '{}'::jsonb, false, null)`],
      [`public.delete_memorial('${DEMO_OWNER}', '${BANTAY}')`],
      [`public.export_for('${DEMO_OWNER}')`],
      [`public.delete_account('${DEMO_OWNER}')`],
      ['public.review_queue()'],
      [`public.review_item('${DEMO_OWNER}', 'pet', '${STRANGER}', 'keep')`],
    ])('is closed to visitors: %s', async (call) => {
      await expect(db.as('anon', null, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
      await expect(db.as('authenticated', DEMO_OWNER, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
    });
  });

  describe('family (service_role)', () => {
    const OWNER = '00000000-0000-4000-8000-0000000000d1';
    const RELATIVE = '00000000-0000-4000-8000-0000000000d2';
    const STRANGER_D = '00000000-0000-4000-8000-0000000000d3';
    const PET = {
      name: 'Choco', species: 'dog', breed: null, place: 'iloilo', born: null, passed: null, adopted: null,
      story: 'Family only.', favourite: null, favouriteLabel: null, deathWording: 'passed_away', markedDates: [],
      visibility: 'family',
    };
    type Member = { id: string; email: string; joined: boolean };
    const hash = (n: number) => n.toString(16).padStart(64, 'a');
    const soon = () => new Date(Date.now() + 14 * 86_400_000).toISOString();
    const make = async () =>
      (await rpc<{ slug: string }>('service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)',
        [OWNER, JSON.stringify(PET), false, null])).slug;
    const invite = (slug: string, email: string, token: string, expires = soon(), owner = OWNER) =>
      rpc<{ id?: string; error?: string }>('service_role', 'public.invite_family($1, $2, $3, $4, $5)', [owner, slug, email, token, expires]);
    const family = (slug: string, owner = OWNER) => rpc<Member[] | null>('service_role', 'public.family_for($1, $2)', [owner, slug]);
    const accept = (token: string, user: string, email: string) =>
      rpc<{ slug?: string; error?: string }>('service_role', 'public.accept_invite($1, $2, $3)', [token, user, email]);
    const view = (slug: string, user: string | null) =>
      rpc<Memorial | { private: true } | null>('service_role', 'public.get_memorial_for($1, $2)', [user, slug]);

    beforeAll(async () => {
      await db.addUser(OWNER, 'owner-d1@example.com');
      await db.addUser(RELATIVE, 'tita@example.com');
      await db.addUser(STRANGER_D, 'stranger-d3@example.com');
    });

    it('lets the invited email join, and family then open a family-only memorial', async () => {
      const slug = await make();
      expect(await view(slug, RELATIVE)).toEqual({ private: true });
      const invited = await invite(slug, 'Tita@Example.com', hash(1));
      expect(invited.id).toBeTruthy();
      expect(await family(slug)).toMatchObject([{ email: 'tita@example.com', joined: false }]);
      expect(await family(slug, STRANGER_D)).toBeNull();
      expect(await rpc('service_role', 'public.invite_info($1)', [hash(1)]))
        .toMatchObject({ slug, name: 'Choco', email: 'tita@example.com', joined: false, expired: false });

      expect(await accept(hash(1), STRANGER_D, 'stranger-d3@example.com')).toEqual({ error: 'wrong_email' });
      expect(await accept(hash(1), RELATIVE, 'tita@example.com')).toEqual({ slug });
      expect(await accept(hash(1), RELATIVE, 'tita@example.com')).toEqual({ slug });
      expect(await accept(hash(1), STRANGER_D, 'tita@example.com')).toEqual({ error: 'wrong_email' });
      expect(await family(slug)).toMatchObject([{ email: 'tita@example.com', joined: true }]);

      expect(await view(slug, RELATIVE)).toMatchObject({ name: 'Choco', isFamily: true, isOwner: false });
      expect(await view(slug, STRANGER_D)).toEqual({ private: true });
      const listed = await rpc<{ slug: string; role: string }[]>('service_role', 'public.list_pets_for($1)', [RELATIVE]);
      expect(listed).toContainEqual(expect.objectContaining({ slug, role: 'family' }));
      expect((await rpc<{ role: string }[]>('service_role', 'public.list_pets_for($1)', [OWNER]))[0]!.role).toBe('owner');
      expect(await invite(slug, 'tita@example.com', hash(2))).toEqual({ error: 'already_family' });

      // Leaving, then the owner can invite again.
      expect(await rpc('service_role', 'public.leave_family($1, $2)', [RELATIVE, slug])).toBe(true);
      expect(await view(slug, RELATIVE)).toEqual({ private: true });
      expect(await rpc('service_role', 'public.leave_family($1, $2)', [RELATIVE, slug])).toBe(false);
    });

    it('turns away the owner, a full list, an old link and an expired one', async () => {
      const slug = await make();
      expect(await invite(slug, 'owner-d1@example.com', hash(10))).toEqual({ error: 'self' });
      expect(await invite(slug, 'x@example.com', hash(11), soon(), STRANGER_D)).toEqual({ error: 'not_found' });

      // A fresh link for the same email: the old one stops working.
      const first = await invite(slug, 'lola@example.com', hash(12));
      const again = await invite(slug, 'lola@example.com', hash(13));
      expect(again.id).toBe(first.id);
      expect(await rpc('service_role', 'public.invite_info($1)', [hash(12)])).toBeNull();
      expect(await accept(hash(12), RELATIVE, 'lola@example.com')).toEqual({ error: 'not_found' });

      const late = await invite(slug, 'late@example.com', hash(14), new Date(Date.now() - 1000).toISOString());
      expect(await rpc('service_role', 'public.invite_info($1)', [hash(14)])).toMatchObject({ expired: true });
      expect(await accept(hash(14), RELATIVE, 'late@example.com')).toEqual({ error: 'expired' });

      // The owner cancels; strangers can't.
      expect(await rpc('service_role', 'public.remove_family($1, $2)', [STRANGER_D, late.id])).toBe(false);
      expect(await rpc('service_role', 'public.remove_family($1, $2)', [OWNER, late.id])).toBe(true);

      // Lola waits; 19 more make 20, the most a memorial takes.
      for (let i = 0; i < 19; i++) expect((await invite(slug, `p${i}@example.com`, hash(100 + i))).id).toBeTruthy();
      expect(await invite(slug, 'one-too-many@example.com', hash(200))).toEqual({ error: 'limit' });
    });

    it('lets family hide messages, and goes with the memorial', async () => {
      const slug = await rpc<{ slug: string }>('service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)',
        [OWNER, JSON.stringify({ ...PET, visibility: 'public' }), false, null]).then((m) => m.slug);
      await invite(slug, 'tita@example.com', hash(300));
      await accept(hash(300), RELATIVE, 'tita@example.com');
      const msg = await rpc<{ id: string }>('service_role', 'public.add_message($1, $2, $3, $4, $5, $6)', [slug, 'X', 'Hmm', 'visible', null, VISITOR_A]);
      expect(await rpc('service_role', 'public.hide_message($1, $2)', [RELATIVE, msg.id])).toBe(true);
      await rpc('service_role', 'public.delete_memorial($1, $2)', [OWNER, slug]);
      expect(await db.rows('select 1 from public.family_members where token_hash = $1', [hash(300)])).toEqual([]);
    });

    it.each([
      [`public.family_for('${DEMO_OWNER}', '${BANTAY}')`],
      [`public.invite_family('${DEMO_OWNER}', '${BANTAY}', 'a@example.com', '${'b'.repeat(64)}', now())`],
      [`public.remove_family('${DEMO_OWNER}', '${STRANGER}')`],
      [`public.leave_family('${DEMO_OWNER}', '${BANTAY}')`],
      [`public.invite_info('${'b'.repeat(64)}')`],
      [`public.accept_invite('${'b'.repeat(64)}', '${DEMO_OWNER}', 'a@example.com')`],
    ])('is closed to visitors: %s', async (call) => {
      await expect(db.as('anon', null, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
      await expect(db.as('authenticated', DEMO_OWNER, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
    });
  });

  describe('reminders (service_role)', () => {
    const OWNER = '00000000-0000-4000-8000-0000000000e1';
    const KIN = '00000000-0000-4000-8000-0000000000e2';
    const OTHER = '00000000-0000-4000-8000-0000000000e3';
    const PASSED = '2026-10-01';
    const PET = {
      name: 'Kulot', species: 'cat', breed: null, place: 'iloilo', born: '2015-03-14', passed: PASSED, adopted: null,
      story: null, favourite: null, favouriteLabel: null, deathWording: 'passed_away',
      markedDates: ['fortieth_day', 'birthday', 'undas'], visibility: 'public',
    };
    type Due = { id: string; email: string; slug: string; name: string; kinds: string[]; lang: string };
    let slug = '';
    const set = (user: string, on: boolean, lang = 'en') =>
      rpc<{ on: boolean } | null>('service_role', 'public.set_reminder($1, $2, $3, $4, $5)', [user, slug, on, lang, 'Email me on Kulot’s dates.']);
    const due = async (day: string) =>
      (await rpc<Due[]>('service_role', 'public.due_reminders($1::date, $2)', [day, 100])).filter((d) => d.slug === slug);

    beforeAll(async () => {
      await db.addUser(OWNER, 'owner-e1@example.com');
      await db.addUser(KIN, 'kin-e2@example.com');
      await db.addUser(OTHER, 'other-e3@example.com');
      slug = (await rpc<{ slug: string }>('service_role', 'public.create_memorial($1, $2::jsonb, $3, $4::jsonb)',
        [OWNER, JSON.stringify(PET), false, null])).slug;
      await rpc('service_role', 'public.invite_family($1, $2, $3, $4, $5)', [OWNER, slug, 'kin-e2@example.com', 'e'.repeat(64), new Date(Date.now() + 86_400_000).toISOString()]);
      await rpc('service_role', 'public.accept_invite($1, $2, $3)', ['e'.repeat(64), KIN, 'kin-e2@example.com']);
    });

    it('lets only the owner and family turn reminders on, with proof of consent', async () => {
      expect(await set(OTHER, true)).toBeNull();
      expect(await rpc('service_role', 'public.reminder_for($1, $2)', [OTHER, slug])).toBeNull();
      expect(await rpc('service_role', 'public.reminder_for($1, $2)', [OWNER, slug])).toEqual({ on: false });
      expect(await set(OWNER, true)).toEqual({ on: true });
      expect(await set(OWNER, true)).toEqual({ on: true });
      expect(await set(KIN, true, 'fil')).toEqual({ on: true });
      expect(await rpc('service_role', 'public.reminder_for($1, $2)', [KIN, slug])).toEqual({ on: true });
      const [row] = await db.rows<{ consent_text: string; consented_at: string }>(
        'select consent_text, consented_at from public.reminders where user_id = $1', [OWNER]);
      expect(row).toMatchObject({ consent_text: 'Email me on Kulot’s dates.' });
      expect(row!.consented_at).toBeTruthy();
      expect(await rpc('service_role', 'public.reminders_of($1)', [KIN]))
        .toMatchObject([{ memorial: slug, channel: 'email', language: 'fil', consentText: 'Email me on Kulot’s dates.' }]);
    });

    it('sends once on each marked date, to the address the account has then', async () => {
      const fortieth = fortiethDay(PASSED);
      expect(await due(addDays(fortieth, -1))).toEqual([]);
      const today = await due(fortieth);
      expect(today.map((d) => d.email).toSorted()).toEqual(['kin-e2@example.com', 'owner-e1@example.com']);
      expect(today[0]).toMatchObject({ name: 'Kulot', kinds: ['fortieth_day'] });
      expect(await rpc('service_role', 'public.mark_reminders_sent($1::uuid[], $2::date)', [today.map((d) => d.id), fortieth])).toBe(2);
      expect(await due(fortieth)).toEqual([]);
      expect(await rpc('service_role', 'public.mark_reminders_sent($1::uuid[], $2::date)', [today.map((d) => d.id), fortieth])).toBe(0);

      // Birthdays come back every year; Undas is one reminder, on 1 November.
      expect((await due('2027-03-14'))[0]).toMatchObject({ kinds: ['birthday'] });
      expect((await due('2027-11-01'))[0]).toMatchObject({ kinds: ['undas'] });
      expect(await due('2027-11-02')).toEqual([]);

      await db.rows(`update auth.users set email = 'new-e1@example.com' where id = $1`, [OWNER]);
      expect((await due('2027-03-14')).map((d) => d.email)).toContain('new-e1@example.com');
    });

    it('stops for someone who leaves the family, and from the link in an email', async () => {
      await rpc('service_role', 'public.leave_family($1, $2)', [KIN, slug]);
      expect(await rpc('service_role', 'public.reminder_for($1, $2)', [KIN, slug])).toBeNull();
      expect(await db.rows('select 1 from public.reminders where user_id = $1', [KIN])).toEqual([]);

      const [mine] = await due('2027-03-14');
      expect(await rpc('service_role', 'public.reminder_info($1)', [mine!.id])).toEqual({ slug, name: 'Kulot' });
      expect(await rpc('service_role', 'public.stop_reminder($1)', [mine!.id])).toBe(true);
      expect(await rpc('service_role', 'public.stop_reminder($1)', [mine!.id])).toBe(false);
      expect(await rpc('service_role', 'public.reminder_info($1)', [mine!.id])).toBeNull();
      expect(await due('2027-03-14')).toEqual([]);

      // Moderator-hidden memorials do not trigger reminder emails.
      await set(OWNER, true);
      expect(await due('2027-03-14')).toHaveLength(1);
      const id = (await db.one<{ id: string }>('select id from public.pets where slug = $1', [slug])).id;
      await rpc('service_role', 'public.review_item($1, $2, $3, $4)', [OWNER, 'pet', id, 'remove']);
      expect(await due('2027-03-14')).toEqual([]);
    });

    it.each([
      [`public.reminder_for('${DEMO_OWNER}', '${BANTAY}')`],
      [`public.set_reminder('${DEMO_OWNER}', '${BANTAY}', true, 'en', 'x')`],
      [`public.due_reminders('2026-12-11', 10)`],
      [`public.mark_reminders_sent(array['${STRANGER}']::uuid[], '2026-12-11')`],
      [`public.reminder_info('${STRANGER}')`],
      [`public.stop_reminder('${STRANGER}')`],
      [`public.reminders_of('${DEMO_OWNER}')`],
    ])('is closed to visitors: %s', async (call) => {
      await expect(db.as('anon', null, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
      await expect(db.as('authenticated', DEMO_OWNER, () => db.rows(`select ${call}`))).rejects.toThrow(denied);
    });
  });

  describe('dates', () => {
    it('lists the sample dates that fall today', async () => {
      const today = await rpc<{ name: string; kinds: DateKind[] }[]>('anon', 'public.dates_today()');
      const byName = Object.fromEntries(today.map((d) => [d.name, d.kinds]));
      expect(byName['Bantay']).toEqual(['fortieth_day']);
      expect(byName['Mochi']).toEqual(['ninth_night']);
      expect(byName['Choco']).toEqual(['birthday']);
    });

    it('agrees with shared/dates.ts on hundreds of cases, leap days included', async () => {
      const today = manilaDay();
      const cases: { born: string; passed: string; adopted: string; day: string }[] = [];
      const anchors = ['2020-02-29', '2023-11-01', '2024-01-31', '2024-12-31', today];
      for (const anchor of anchors) {
        for (const offset of [0, 1, 7, 8, 9, 38, 39, 40, 365, 366, 730, 1461]) {
          cases.push({ born: addDays(anchor, -2000), passed: anchor, adopted: addDays(anchor, -1500), day: addDays(anchor, offset) });
        }
      }
      cases.push({ born: '2016-02-29', passed: '2024-02-29', adopted: '2016-02-29', day: '2025-02-28' });
      cases.push({ born: '2016-02-29', passed: '2024-02-29', adopted: '2016-02-29', day: '2028-02-29' });
      cases.push({ born: '2016-02-29', passed: '2024-02-29', adopted: '2016-02-29', day: '2028-02-28' });

      for (const c of cases) {
        const expected = datesOn({ born: c.born, passed: c.passed, adopted: c.adopted, markedDates: DATE_KINDS }, c.day);
        const row = await db.one<{ kinds: DateKind[] }>(
          'select private.memorial_date_kinds($1::date, $2::date, $3::date, $4::text[], $5::date) as kinds',
          [c.born, c.passed, c.adopted, DATE_KINDS, c.day]);
        expect({ ...c, kinds: row.kinds }).toEqual({ ...c, kinds: expected });
      }
    });
  });

  describe('park layouts and closed parks', () => {
    type Lanterns = {
      park: string | null; slot: number | null; province_park: string | null; province_slot: number | null;
      island_park: string | null; island_slot: number | null; updated_at: string;
    };
    const lanterns = (slug: string) => db.one<Lanterns>(
      'select park, slot, province_park, province_slot, island_park, island_slot, updated_at::text from public.pets where slug = $1', [slug]);
    const make = async (name: string, place: string | null) =>
      (await rpc<{ slug: string }>('service_role', `public.create_pet($1, $2::jsonb)`,
        [DEMO_OWNER, JSON.stringify({ name, species: 'aspin', ...(place ? { place } : {}) })])).slug;

    it('gave every public pet an island lantern too, and none to the others', async () => {
      expect(await lanterns(BANTAY)).toMatchObject({ park: 'cebu', province_park: 'cebu', island_park: 'visayas' });
      expect(await lanterns(UNLISTED)).toMatchObject({ park: null, province_park: null, island_park: null });
      const missing = await db.one<{ n: number }>(`select count(*)::int as n from public.pets
        where visibility = 'public' and status = 'published' and (province_park is null or island_park is null)`);
      expect(missing.n).toBe(0);
      const nowhere = await make('Layo', 'abroad');
      expect(await lanterns(nowhere)).toMatchObject({ province_park: 'abroad', island_park: 'elsewhere' });
    });

    it('switches layouts without moving anyone, and back again', async () => {
      const before = await lanterns(BANTAY);
      expect(await rpc('service_role', `public.set_park_layout('island')`)).toEqual({ layout: 'island' });

      expect(await lanterns(BANTAY)).toMatchObject({ park: 'visayas', slot: before.island_slot, updated_at: before.updated_at });
      expect(await rpc('anon', `public.get_park('cebu')`)).toMatchObject({ place: 'visayas', open: true });
      expect(await rpc('anon', `public.get_park('visayas')`)).toMatchObject({ place: 'visayas' });
      const grove = await rpc<Grove>('anon', `public.get_grove('visayas', 0)`);
      expect(grove.lanterns.map((l) => l.slug)).toContain(BANTAY);
      expect((await rpc<Memorial>('anon', 'public.get_memorial($1)', [BANTAY])).lantern).toMatchObject({ place: 'visayas' });
      const list = await rpc<{ layout: string; parks: { code: string }[] }>('anon', 'public.park_list()');
      expect(list.layout).toBe('island');
      expect(list.parks.map((p) => p.code)).toEqual(['elsewhere', 'luzon', 'mindanao', 'visayas']);

      // A new memorial hangs in both layouts while the island one shows.
      const fresh = await make('Isla', 'bohol');
      expect(await lanterns(fresh)).toMatchObject({ park: 'visayas', province_park: 'bohol', island_park: 'visayas' });

      expect(await rpc('service_role', `public.set_park_layout('province')`)).toEqual({ layout: 'province' });
      expect(await lanterns(BANTAY)).toMatchObject({ park: 'cebu', slot: before.province_slot, updated_at: before.updated_at });
      expect(await rpc('anon', `public.get_park('visayas')`)).toBeNull();
      expect((await rpc<{ parks: unknown[] }>('anon', 'public.park_list()')).parks).toHaveLength(101);
      await expect(rpc('service_role', `public.set_park_layout('galaxy')`)).rejects.toThrow(/unknown layout/);
    });

    it('keeps a closed park\'s lanterns, hangs nothing new there, and hangs the waiting pets when it opens', async () => {
      const early = await make('Una', 'siquijor');
      expect(await rpc('service_role', `public.set_park_open('siquijor', false)`)).toEqual({ code: 'siquijor', open: false });
      expect(await rpc('anon', `public.get_park('siquijor')`)).toMatchObject({ open: false, lanterns: 1 });

      const waiting = await make('Pangalawa', 'siquijor');
      const later = await make('Pangatlo', 'siquijor');
      expect(await lanterns(early)).toMatchObject({ park: 'siquijor', province_slot: 0 });
      // No lantern in the closed province park; the island park is open, so it hangs there.
      expect(await lanterns(waiting)).toMatchObject({ park: null, province_park: null, island_park: 'visayas' });
      expect((await rpc<Memorial>('anon', 'public.get_memorial($1)', [waiting])).lantern).toBeNull();

      expect(await rpc('service_role', `public.set_park_open('siquijor', true)`)).toEqual({ code: 'siquijor', open: true });
      expect(await lanterns(waiting)).toMatchObject({ park: 'siquijor', province_slot: 1 });
      expect(await lanterns(later)).toMatchObject({ park: 'siquijor', province_slot: 2 });

      // Island parks close the same way.
      await rpc('service_role', `public.set_park_open('mindanao', false)`);
      const south = await make('Timog', 'sulu');
      expect(await lanterns(south)).toMatchObject({ province_park: 'sulu', island_park: null });
      await rpc('service_role', `public.set_park_open('mindanao', true)`);
      expect(await lanterns(south)).toMatchObject({ island_park: 'mindanao' });

      expect(await rpc('service_role', `public.set_park_open('atlantis', false)`)).toBeNull();
    });

    it.each([
      `public.set_park_layout('island')`,
      `public.set_park_open('cebu', false)`,
    ])('is closed to visitors: %s', async (call) => {
      await expect(rpc('anon', call)).rejects.toThrow(denied);
    });
  });

  describe('staff functions (admin app)', () => {
    const SUPER = { id: '00000000-0000-4000-8000-0000000000c1', email: 'Boss@Example.com', role: 'superadmin' };
    const MOD = { id: '00000000-0000-4000-8000-0000000000c2', email: 'mod@example.com', role: 'moderator' };
    const OWNER = '00000000-0000-4000-8000-0000000000f3';
    const actor = (a: object) => JSON.stringify(a);
    const lastAudit = () => db.one<{ action: string; actor_email: string; actor_role: string; target_type: string; target_id: string; details: Record<string, unknown> }>(
      'select action, actor_email, actor_role, target_type, target_id, details from public.admin_audit order by id desc limit 1');

    beforeAll(async () => {
      await db.addUser(OWNER, 'owner.person@gmail.com');
    });

    it('keep an append-only activity log nobody can change or empty', async () => {
      await rpc('service_role', `public.admin_record($1::jsonb, 'staff.sign_in')`, [actor(SUPER)]);
      expect(await lastAudit()).toMatchObject({ action: 'staff.sign_in', actor_email: 'boss@example.com', actor_role: 'superadmin' });
      for (const sql of ['update public.admin_audit set action = $$staff.x$$', 'delete from public.admin_audit', 'truncate public.admin_audit']) {
        await expect(db.rows(sql)).rejects.toThrow(/cannot be changed/);
        await expect(db.as('service_role', null, () => db.rows(sql))).rejects.toThrow(/cannot be changed|permission denied/);
      }
      await expect(rpc('service_role', `public.admin_record($1::jsonb, 'memorial.delete')`, [actor(SUPER)])).rejects.toThrow(/only staff events/);
      await expect(rpc('service_role', `public.admin_record($1::jsonb, 'staff.sign_in')`, [actor({ email: 'x@example.com', role: 'owner' })])).rejects.toThrow(/unknown staff/);
    });

    it('count everything for the overview', async () => {
      const stats = await rpc<{ days: string[]; series: Record<string, number[]>; totals: Record<string, unknown> }>('service_role', 'public.admin_stats(7)');
      expect(stats.days).toHaveLength(7);
      expect(stats.days.at(-1)).toBe(manilaDay());
      expect(stats.series.memorials).toHaveLength(7);
      expect(stats.totals).toMatchObject({ parkLayout: 'province', closedParks: 0 });
      expect(stats.totals.memorials).toBeGreaterThanOrEqual(SAMPLE_PETS.length);
      expect((await rpc<{ days: string[] }>('service_role', 'public.admin_stats(500)')).days).toHaveLength(90);
    });

    it('page through memorials newest first, with owners masked', async () => {
      const made = (await rpc<{ slug: string }>('service_role', `public.create_pet($1, $2::jsonb)`,
        [OWNER, JSON.stringify({ name: 'Bago', species: 'aspin', place: 'cebu' })])).slug;
      type Rows = { items: { id: string; slug: string; owner: { email: string | null } }[]; next: { at: string; id: string } | null };
      const first = await rpc<Rows>('service_role', 'public.admin_memorials(p_limit => 20)');
      expect(first.items).toHaveLength(20);
      expect(first.items[0]).toMatchObject({ slug: made, owner: { email: 'o•••@gmail.com' } });
      const second = await rpc<Rows>('service_role', 'public.admin_memorials(p_before_at => $1::timestamptz, p_before_id => $2::uuid, p_limit => 20)',
        [first.next!.at, first.next!.id]);
      expect(second.items.map((i) => i.id)).not.toContain(first.items[0]!.id);
      const found = await rpc<Rows>('service_role', `public.admin_memorials(p_query => 'BAGO')`);
      expect(found.items.map((i) => i.slug)).toEqual([made]);
    });

    it('take memorials down and delete them for superadmins only, each recorded', async () => {
      const slug = (await rpc<{ slug: string }>('service_role', `public.create_pet($1, $2::jsonb)`,
        [OWNER, JSON.stringify({ name: 'Alis', species: 'aspin', place: 'cebu' })])).slug;
      const { id } = await db.one<{ id: string }>('select id from public.pets where slug = $1', [slug]);
      await expect(rpc('service_role', `public.admin_update_memorial($1::jsonb, $2::uuid, 'hidden')`, [actor(MOD), id])).rejects.toThrow(/superadmins only/);
      expect(await rpc('service_role', `public.admin_update_memorial($1::jsonb, $2::uuid, 'hidden', null, 'spam')`, [actor(SUPER), id]))
        .toEqual({ status: 'hidden', visibility: 'public' });
      expect(await lastAudit()).toMatchObject({ action: 'memorial.update', target_type: 'pet', target_id: id,
        details: { reason: 'spam', before: { status: 'published' }, after: { status: 'hidden' } } });
      expect(await rpc('anon', 'public.get_memorial($1)', [slug])).toBeNull();
      expect(await rpc('service_role', `public.admin_delete_memorial($1::jsonb, $2::uuid, 'gone')`, [actor(SUPER), id])).toEqual({ purge: [] });
      expect(await rpc('service_role', `public.admin_delete_memorial($1::jsonb, $2::uuid, 'gone')`, [actor(SUPER), id])).toBeNull();
      expect(await lastAudit()).toMatchObject({ action: 'memorial.delete', details: { name: 'Alis', reason: 'gone' } });
    });

    it('show accounts masked, reveal an address only with a recorded reason, and block', async () => {
      type Accounts = { items: { id: string; email: string; memorials: number }[] };
      const list = await rpc<Accounts>('service_role', `public.admin_accounts(p_query => 'owner.person@gmail.com')`);
      expect(list.items).toEqual([expect.objectContaining({ id: OWNER, email: 'o•••@gmail.com' })]);
      const find = async (query: string) => (await rpc<Accounts>('service_role', 'public.admin_accounts(p_query => $1)', [query])).items.map((a) => a.id);
      expect(await find(' Owner.Person@GMAIL.com ')).toEqual([OWNER]);
      expect(await find(OWNER)).toEqual([OWNER]);
      for (const part of ['owner.person', '@gmail.com', 'owner.person@gmail.co']) expect(await find(part)).toEqual([]);
      await expect(rpc('service_role', `public.admin_reveal_email($1::jsonb, $2::uuid, '')`, [actor(SUPER), OWNER])).rejects.toThrow(/reason/);
      expect(await rpc('service_role', `public.admin_reveal_email($1::jsonb, $2::uuid, 'reply')`, [actor(SUPER), OWNER])).toEqual({ email: 'owner.person@gmail.com' });
      expect(await lastAudit()).toMatchObject({ action: 'account.reveal_email', target_id: OWNER, details: { reason: 'reply' } });

      expect(await rpc('service_role', `public.admin_set_blocked($1::jsonb, $2::uuid, true, 'spam')`, [actor(SUPER), OWNER])).toEqual({ blocked: true });
      expect(await rpc('service_role', 'public.account_blocked($1)', [OWNER])).toBe(true);
      await expect(rpc('service_role', `public.create_pet($1, $2::jsonb)`, [OWNER, JSON.stringify({ name: 'Hindi', species: 'aspin' })]))
        .rejects.toThrow(/account blocked/);
      expect(await rpc('service_role', `public.admin_set_blocked($1::jsonb, $2::uuid, false)`, [actor(SUPER), OWNER])).toEqual({ blocked: false });
      expect(await rpc('service_role', 'public.account_blocked($1)', [OWNER])).toBe(false);
      expect(await rpc('service_role', `public.admin_set_blocked($1::jsonb, $2::uuid, true)`, [actor(SUPER), '00000000-0000-4000-8000-0000000000ff'])).toBeNull();
    });

    it('delete an account’s memorials, leaving the sign-in for Supabase Auth to remove', async () => {
      const gone = await db.addUser('00000000-0000-4000-8000-0000000000f4', 'leaving@example.com');
      await rpc('service_role', `public.create_pet($1, $2::jsonb)`, [gone, JSON.stringify({ name: 'Una', species: 'aspin' })]);
      await rpc('service_role', `public.create_pet($1, $2::jsonb)`, [gone, JSON.stringify({ name: 'Ikalawa', species: 'aspin' })]);
      expect(await rpc('service_role', `public.admin_delete_account($1::jsonb, $2::uuid, 'asked')`, [actor(SUPER), gone]))
        .toEqual({ purge: [], memorials: 2 });
      expect((await db.one<{ n: number }>('select count(*)::int as n from public.pets where owner_id = $1', [gone])).n).toBe(0);
      expect(await lastAudit()).toMatchObject({ action: 'account.delete', details: { email: 'l•••@example.com', memorials: 2 } });
    });

    it('record review decisions and park changes with the change itself', async () => {
      await expect(rpc('service_role', `public.admin_set_park_open($1::jsonb, 'siquijor', false)`, [actor(MOD)])).rejects.toThrow(/superadmins only/);
      expect(await rpc('service_role', `public.admin_set_park_open($1::jsonb, 'siquijor', false)`, [actor(SUPER)])).toBeTruthy();
      expect(await lastAudit()).toMatchObject({ action: 'parks.close', target_type: 'park', target_id: 'siquijor' });
      expect(await rpc('service_role', `public.admin_set_park_open($1::jsonb, 'atlantis', false)`, [actor(SUPER)])).toBeNull();
      await rpc('service_role', `public.admin_set_park_open($1::jsonb, 'siquijor', true)`, [actor(SUPER)]);
      await rpc('service_role', `public.admin_set_park_layout($1::jsonb, 'province')`, [actor(SUPER)]);
      expect(await lastAudit()).toMatchObject({ action: 'parks.layout', details: { before: 'province', after: 'province' } });

      const missing = await rpc('service_role', `public.admin_review($1::jsonb, 'pet', $2::uuid, 'keep')`, [actor(MOD), '00000000-0000-4000-8000-0000000000ff']);
      expect(missing).toEqual({ error: 'not_found' });
      expect(await lastAudit()).toMatchObject({ action: 'parks.layout' });
    });

    it('page through the log and filter it', async () => {
      type Log = { items: { id: number; action: string }[]; next: number | null };
      const page = await rpc<Log>('service_role', 'public.admin_audit_log(p_limit => 3)');
      expect(page.items).toHaveLength(3);
      const next = await rpc<Log>('service_role', 'public.admin_audit_log(p_before_id => $1::bigint, p_limit => 3)', [page.next]);
      expect(next.items[0]!.id).toBeLessThan(page.items[2]!.id);
      const accounts = await rpc<Log>('service_role', `public.admin_audit_log(p_action => 'account.')`);
      expect(accounts.items.every((i) => i.action.startsWith('account.'))).toBe(true);
    });

    it('accept an authenticator code once', async () => {
      expect(await rpc('service_role', `public.admin_claim_totp('Boss@example.com', 123)`)).toBe(true);
      expect(await rpc('service_role', `public.admin_claim_totp('boss@example.com', 123)`)).toBe(false);
      expect(await rpc('service_role', `public.admin_claim_totp('boss@example.com', 124)`)).toBe(true);
    });

    it.each([
      `public.admin_stats(30)`,
      `public.admin_memorials()`,
      `public.admin_accounts()`,
      `public.admin_audit_log()`,
      `public.admin_record('{"email":"a@b.c","role":"superadmin"}'::jsonb, 'staff.sign_in')`,
      `public.admin_claim_totp('a@b.c', 1)`,
      `public.account_blocked('00000000-0000-4000-8000-0000000000f3')`,
    ])('is closed to visitors: %s', async (call) => {
      await expect(rpc('anon', call)).rejects.toThrow(denied);
    });
  });
});
