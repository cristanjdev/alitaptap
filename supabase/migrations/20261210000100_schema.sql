-- Alitaptap: tables, row-level security and grants.
--
-- Access model (the functions are in 20261210000200_api.sql):
--   * anon and authenticated never write to tables directly. Every visitor write (light,
--     offering, message, report) and every owner write goes through the Worker. It checks
--     Turnstile, rate limits and screening, then calls a function that only service_role may
--     run, and that function checks ownership again. The Worker never writes tables itself.
--   * anon reads public data only through functions, so unlisted and family-only memorials
--     can't be listed through the REST API; a slug opens one memorial at a time.
--   * authenticated may read their own profile, and the pets they own or are family of.
--   * Supabase grants every new table in public to anon and authenticated by default. This
--     migration revokes that and changes the default, so a future table stays closed until a
--     migration grants it on purpose.

create schema if not exists private;
revoke all on schema private from public;
-- Row-level security policies below call private.is_family() as the signed-in user.
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------------------

-- Provinces, Metro Manila cities and Pateros, plus "all-islands" and "abroad".
-- Filled by 20261210000300_places.sql, which `npm run db:generate` writes from shared/places.ts.
create table public.places (
  code text primary key check (code ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  island_group text not null check (island_group in ('luzon', 'visayas', 'mindanao', 'elsewhere')),
  kind text not null check (kind in ('province', 'city', 'municipality', 'special')),
  ncr boolean not null default false,
  -- Groves opened so far. The open grove is groves - 1; next_slot is its next free lantern.
  groves integer not null default 1 check (groves >= 1),
  next_slot integer not null default 0 check (next_slot between 0 and 150)
);

-- One row per account. Email and mobile number live in auth.users.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  language text not null default 'en' check (language in ('en', 'fil')),
  role text not null default 'member' check (role in ('member', 'moderator', 'admin')),
  created_at timestamptz not null default now()
);

create table public.pets (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$'),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  species text not null check (species in (
    'aspin', 'puspin', 'dog', 'cat', 'chicken', 'bird', 'fish', 'rabbit', 'hamster', 'duck', 'other')),
  breed text check (char_length(breed) <= 60),
  -- A province or Metro Manila city from the list, never an address.
  place_code text references public.places (code),
  born date,
  passed date,
  adopted date,
  story text check (char_length(story) <= 2000),
  favourite text check (favourite in ('biscuit', 'fish', 'ball', 'tsinelas', 'other')),
  favourite_label text check (char_length(favourite_label) <= 40),
  death_wording text not null default 'passed_away'
    check (death_wording in ('passed_away', 'rainbow_bridge', 'pumanaw')),
  -- The dates the family chose to mark. Labelled by day count, never by faith.
  marked_dates text[] not null default '{}' check (marked_dates <@ array[
    'ninth_night', 'fortieth_day', 'first_year', 'birthday', 'adoption_day', 'undas']::text[]),
  visibility text not null default 'public' check (visibility in ('public', 'unlisted', 'family')),
  -- pending: held by screening until a moderator looks. Only service_role changes status.
  status text not null default 'pending' check (status in ('pending', 'published', 'hidden', 'removed')),
  -- The lantern. Set by private.sync_lantern() for public, published pets only.
  park text references public.places (code),
  grove integer check (grove >= 0),
  slot integer check (slot between 0 and 149),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pets_born_before_passed check (born is null or passed is null or born <= passed),
  constraint pets_adopted_before_passed check (adopted is null or passed is null or adopted <= passed),
  constraint pets_lantern_all_or_nothing check (
    (park is null and grove is null and slot is null)
    or (park is not null and grove is not null and slot is not null)),
  constraint pets_lantern_unique unique (park, grove, slot)
);

create index pets_owner_idx on public.pets (owner_id);
create index pets_grove_idx on public.pets (park, grove) where park is not null;
create index pets_public_name_idx on public.pets (lower(name)) where visibility = 'public' and status = 'published';

-- Who may open a family-only memorial.
create table public.family_members (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  invited_by uuid references auth.users (id) on delete set null,
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (user_id is not null or email is not null),
  unique (pet_id, user_id)
);

create index family_members_user_idx on public.family_members (user_id);

-- Up to 5 photos per pet. The browser uploads a small and a large copy (no location data);
-- the original is kept private. Keys are random, never derived from the pet's name.
create table public.media (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  type text not null default 'photo' check (type in ('photo')),
  small_key text not null check (small_key ~ '^[A-Za-z0-9/_.-]{8,200}$'),
  large_key text not null check (large_key ~ '^[A-Za-z0-9/_.-]{8,200}$'),
  original_key text check (original_key ~ '^[A-Za-z0-9/_.-]{8,200}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  -- The owner ticked "sensitive photo": blurred on the page, never in the 3D world.
  sensitive boolean not null default false,
  -- A visitor reported it and nobody has reviewed it yet: treated as sensitive meanwhile.
  reported boolean not null default false,
  position smallint not null default 0 check (position between 0 and 4),
  created_at timestamptz not null default now(),
  unique (pet_id, position)
);

-- Offerings and messages. Lights go to light_counts instead, one row per pet per day.
create table public.tributes (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  type text not null check (type in ('offering', 'message')),
  offering text check (offering in ('sampaguita', 'favourite')),
  name text check (char_length(name) <= 40),
  body text check (char_length(body) <= 500),
  status text not null default 'visible' check (status in ('visible', 'held', 'hidden', 'removed')),
  hold_reason text check (char_length(hold_reason) <= 40),
  -- Keyed hash of the visitor's session (never an IP address), so moderators can remove a
  -- spammer's messages together.
  visitor text check (char_length(visitor) <= 128),
  created_at timestamptz not null default now(),
  check (
    (type = 'offering' and offering is not null and body is null)
    or (type = 'message' and offering is null and body is not null))
);

create index tributes_pet_idx on public.tributes (pet_id, type, status, created_at desc);

create table public.light_counts (
  pet_id uuid not null references public.pets (id) on delete cascade,
  day date not null,
  count integer not null default 0 check (count >= 0),
  primary key (pet_id, day)
);

-- Short-lived record that a visitor session already lit (or offered) this hour.
-- Purged after two days by private.purge_old_rows(). Not reachable through the API.
create table private.visitor_actions (
  pet_id uuid not null references public.pets (id) on delete cascade,
  visitor text not null check (char_length(visitor) between 16 and 128),
  action text not null check (action in ('light', 'sampaguita', 'favourite')),
  hour timestamptz not null,
  primary key (pet_id, visitor, action, hour)
);

create index visitor_actions_hour_idx on private.visitor_actions (hour);

-- Every report and its outcome, as the audit trail for takedowns. 24-hour review target.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('pet', 'photo', 'message')),
  target_id uuid not null,
  pet_id uuid not null references public.pets (id) on delete cascade,
  reason text not null check (reason in ('upsetting', 'spam', 'hurtful', 'false_info', 'other')),
  details text check (char_length(details) <= 500),
  reporter text check (char_length(reporter) <= 128),
  status text not null default 'open' check (status in ('open', 'kept', 'removed')),
  reviewer_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status = 'open') = (resolved_at is null))
);

create index reports_queue_idx on public.reports (status, created_at);
create unique index reports_one_open_per_reporter on public.reports (target_type, target_id, reporter)
  where status = 'open' and reporter is not null;

-- Low-volume product events (shares, memorials made, upgrades). Lights are counted in
-- light_counts, not logged here. Purged after 13 months.
create table public.events (
  id bigint generated always as identity primary key,
  name text not null check (name ~ '^[a-z][a-z0-9_]{1,39}$'),
  pet_id uuid references public.pets (id) on delete set null,
  session text check (char_length(session) <= 128),
  details jsonb check (details is null or pg_column_size(details) <= 2000),
  created_at timestamptz not null default now()
);

create index events_created_idx on public.events (created_at);

-- ---------------------------------------------------------------------------------------
-- 2. Helpers (private schema: not exposed through the REST API)
-- ---------------------------------------------------------------------------------------

create function private.manila_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Manila')::date
$$;

-- Keep in step with PASSING_DAY_NUMBER in shared/dates.ts: 1 counts the day of passing as
-- day 1, so the 9th night falls 8 days after passing.
create function private.passing_day_number() returns integer
language sql immutable set search_path = '' as $$
  select 1
$$;

create function private.is_leap_year(y integer) returns boolean
language sql immutable set search_path = '' as $$
  select (y % 4 = 0 and y % 100 <> 0) or y % 400 = 0
$$;

-- A later year's return of the same day. 29 February is remembered on 28 February in
-- common years.
create function private.is_anniversary(d date, on_day date) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    extract(year from on_day) > extract(year from d)
    and (
      (extract(month from d) = extract(month from on_day) and extract(day from d) = extract(day from on_day))
      or (extract(month from d) = 2 and extract(day from d) = 29
          and extract(month from on_day) = 2 and extract(day from on_day) = 28
          and not private.is_leap_year(extract(year from on_day)::integer))
    ), false)
$$;

-- Mirrors datesOn() in shared/dates.ts; tests/db.test.ts checks that they agree.
create function private.memorial_date_kinds(born date, passed date, adopted date, marked text[], on_day date)
returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by ord), '{}'::text[])
  from unnest(array['ninth_night', 'fortieth_day', 'first_year', 'birthday', 'adoption_day', 'undas'])
    with ordinality as kinds (k, ord)
  where k = any (marked)
    and coalesce(case k
      when 'ninth_night' then passed + (9 - private.passing_day_number()) = on_day
      when 'fortieth_day' then passed + (40 - private.passing_day_number()) = on_day
      when 'first_year' then (passed + interval '1 year')::date = on_day
      when 'birthday' then private.is_anniversary(born, on_day)
      when 'adoption_day' then private.is_anniversary(adopted, on_day)
      when 'undas' then extract(month from on_day) = 11 and extract(day from on_day) in (1, 2)
    end, false)
$$;

-- Security definer so that the policies below can call them without recursing into RLS.
create function private.is_owner(p_pet uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pets where id = p_pet and owner_id = auth.uid())
$$;

create function private.is_family(p_pet uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pets where id = p_pet and owner_id = auth.uid())
      or exists (
        select 1 from public.family_members
        where pet_id = p_pet and user_id = auth.uid() and accepted_at is not null)
$$;

-- The photo a lantern may show: approved, not sensitive, not awaiting review of a report.
-- Null means the 3D world draws the illustrated portrait instead.
create function private.lantern_photo(p_pet uuid) returns text
language sql stable set search_path = '' as $$
  select m.small_key from public.media m
  where m.pet_id = p_pet and m.status = 'approved' and not m.sensitive and not m.reported
  order by m.position
  limit 1
$$;

-- "bantay-k7m2q9xd": the name plus 8 characters from a strong random source, so an unlisted
-- memorial's link can't be guessed.
create function private.new_slug(p_name text) returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  base text;
  bytes bytea;
  suffix text;
  candidate text;
  i integer;
begin
  base := translate(lower(coalesce(p_name, '')), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc');
  base := btrim(regexp_replace(base, '[^a-z0-9]+', '-', 'g'), '-');
  base := btrim(left(base, 40), '-');
  if base = '' then
    base := 'pet';
  end if;
  loop
    bytes := uuid_send(gen_random_uuid());
    suffix := '';
    -- Bytes 6 and 8 carry the UUID version and variant bits, so skip them.
    foreach i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
      suffix := suffix || substr(alphabet, 1 + get_byte(bytes, i) % 31, 1);
    end loop;
    candidate := base || '-' || suffix;
    exit when not exists (select 1 from public.pets where slug = candidate);
  end loop;
  return candidate;
end
$$;

-- Hangs a public, published pet's lantern in its park (or "all-islands" when no place was
-- given) and takes it down otherwise. Groves hold 150 lanterns; the next one opens when the
-- open grove is full. Slots are never reused.
create function private.sync_lantern() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_park text;
  v_groves integer;
  v_next integer;
begin
  if new.visibility = 'public' and new.status = 'published' then
    v_park := coalesce(new.place_code, 'all-islands');
    if new.park is distinct from v_park or new.grove is null or new.slot is null then
      select groves, next_slot into v_groves, v_next from public.places where code = v_park for update;
      if not found then
        raise exception 'unknown park %', v_park;
      end if;
      if v_next >= 150 then
        v_groves := v_groves + 1;
        v_next := 0;
      end if;
      update public.places set groves = v_groves, next_slot = v_next + 1 where code = v_park;
      new.park := v_park;
      new.grove := v_groves - 1;
      new.slot := v_next;
    end if;
  else
    new.park := null;
    new.grove := null;
    new.slot := null;
  end if;
  return new;
end
$$;

create trigger pets_sync_lantern
  before insert or update of visibility, status, place_code, park, grove, slot on public.pets
  for each row execute function private.sync_lantern();

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end
$$;

create trigger pets_touch_updated_at before update on public.pets
  for each row execute function private.touch_updated_at();

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------------------
-- 3. Row-level security
-- ---------------------------------------------------------------------------------------

alter table public.places enable row level security;
alter table public.profiles enable row level security;
alter table public.pets enable row level security;
alter table public.family_members enable row level security;
alter table public.media enable row level security;
alter table public.tributes enable row level security;
alter table public.light_counts enable row level security;
alter table public.reports enable row level security;
alter table public.events enable row level security;
alter table private.visitor_actions enable row level security;

create policy "places are public" on public.places
  for select to anon, authenticated using (true);

create policy "read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

create policy "update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "family reads their pets" on public.pets
  for select to authenticated using (private.is_family(id));

create policy "family reads the family list" on public.family_members
  for select to authenticated using (user_id = (select auth.uid()) or private.is_owner(pet_id));

create policy "family reads photos" on public.media
  for select to authenticated using (private.is_family(pet_id));

-- Held messages wait for a moderator; the family doesn't see them until then.
create policy "family reads tributes" on public.tributes
  for select to authenticated using (status in ('visible', 'hidden') and private.is_family(pet_id));

create policy "family reads light counts" on public.light_counts
  for select to authenticated using (private.is_family(pet_id));

-- reports, events and visitor_actions have no policies: only the functions and
-- service_role reach them.

-- ---------------------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

revoke execute on all functions in schema private from public;
alter default privileges in schema private revoke execute on functions from public;

grant select on public.places to anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, language) on public.profiles to authenticated;
grant select on public.pets, public.family_members, public.media, public.tributes, public.light_counts
  to authenticated;
grant execute on function private.is_owner(uuid), private.is_family(uuid) to authenticated;
