-- Three additions to a pet's details, from families' feedback:
--   1. Boy or girl, if the family says. Only ever shown as a fact beside the kind.
--   2. A year alone for born and passed, when the family never knew the day (a rescue, or a
--      pet who died long ago). A full date always wins; a year gives no day to remember.
--   3. "Day they left": the passing day, every year from the second (the first is babang luksa).

alter table public.pets
  add column sex text check (sex in ('male', 'female')),
  add column born_year smallint check (born_year between 1980 and 2100),
  add column passed_year smallint check (passed_year between 1980 and 2100),
  add constraint pets_born_once check (born is null or born_year is null),
  add constraint pets_passed_once check (passed is null or passed_year is null);

alter table public.pets drop constraint pets_marked_dates_check;
alter table public.pets add constraint pets_marked_dates_check check (marked_dates <@ array[
  'ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'birthday', 'adoption_day', 'undas']::text[]);

-- Mirrors datesOn() in shared/dates.ts; tests/db.test.ts checks that they agree.
create or replace function private.memorial_date_kinds(born date, passed date, adopted date, marked text[], on_day date)
returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by ord), '{}'::text[])
  from unnest(array['ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'birthday', 'adoption_day', 'undas'])
    with ordinality as kinds (k, ord)
  where k = any (marked)
    and coalesce(case k
      when 'ninth_night' then passed + (9 - private.passing_day_number()) = on_day
      when 'fortieth_day' then passed + (40 - private.passing_day_number()) = on_day
      when 'first_year' then (passed + interval '1 year')::date = on_day
      -- The day they left, every year from the second: the first is babang luksa (first_year).
      when 'passing_day' then private.is_anniversary(passed, on_day)
        and extract(year from on_day) >= extract(year from passed) + 2
      when 'birthday' then private.is_anniversary(born, on_day)
      when 'adoption_day' then private.is_anniversary(adopted, on_day)
      when 'undas' then extract(month from on_day) = 11 and extract(day from on_day) in (1, 2)
    end, false)
$$;

create or replace function public.dates_today(p_place text default null, p_limit integer default 20)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with hits as (
    select p.slug, p.name, p.species, p.place_code, private.lantern_photo(p.id) as photo,
      private.memorial_date_kinds(p.born, p.passed, p.adopted, p.marked_dates, private.manila_today()) as kinds
    from public.pets p
    where p.visibility = 'public' and p.status = 'published' and cardinality(p.marked_dates) > 0
      and (p_place is null or p.park = p_place)
  ), picked as (
    select * from hits
    where cardinality(kinds) > 0
    order by array_position(
      array['ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'birthday', 'adoption_day', 'undas'], kinds[1]),
      name
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', slug, 'name', name, 'species', species, 'place', place_code,
    'kinds', to_jsonb(kinds), 'photo', photo)), '[]'::jsonb)
  from picked
$$;

-- The functions that write or read a pet's fields, as they stand, with the new fields added.

create or replace function public.create_pet(p_owner uuid, p_pet jsonb, p_hold boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
  v_slug text;
begin
  if p_owner is null or not exists (select 1 from auth.users where id = p_owner) then
    raise exception 'unknown owner' using errcode = '42501';
  end if;
  v_slug := private.new_slug(p_pet ->> 'name');
  insert into public.pets (
    slug, owner_id, name, species, breed, sex, place_code, born, passed, born_year, passed_year, adopted, story,
    favourite, favourite_label, death_wording, marked_dates, visibility, status)
  values (
    v_slug, p_owner, btrim(p_pet ->> 'name'), p_pet ->> 'species', nullif(p_pet ->> 'breed', ''),
    nullif(p_pet ->> 'sex', ''),
    nullif(p_pet ->> 'place', ''), (p_pet ->> 'born')::date, (p_pet ->> 'passed')::date,
    -- A year only when there is no date: the full date always wins.
    case when nullif(p_pet ->> 'born', '') is null then (p_pet ->> 'bornYear')::smallint end,
    case when nullif(p_pet ->> 'passed', '') is null then (p_pet ->> 'passedYear')::smallint end,
    (p_pet ->> 'adopted')::date, nullif(p_pet ->> 'story', ''), nullif(p_pet ->> 'favourite', ''),
    nullif(p_pet ->> 'favouriteLabel', ''), coalesce(p_pet ->> 'deathWording', 'passed_away'),
    private.marked_dates_from(p_pet -> 'markedDates'), coalesce(p_pet ->> 'visibility', 'public'),
    case when p_hold then 'pending' else 'published' end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end
$$;

create or replace function public.update_pet(p_owner uuid, p_slug text, p_changes jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_bad text;
begin
  select k into v_bad from jsonb_object_keys(p_changes) k
  where k not in (
    'name', 'species', 'breed', 'sex', 'place', 'born', 'passed', 'bornYear', 'passedYear', 'adopted', 'story', 'favourite',
    'favouriteLabel', 'deathWording', 'markedDates', 'visibility')
  limit 1;
  if v_bad is not null then
    raise exception 'field % cannot be changed', v_bad using errcode = '42501';
  end if;

  update public.pets set
    name = case when p_changes ? 'name' then btrim(p_changes ->> 'name') else name end,
    species = case when p_changes ? 'species' then p_changes ->> 'species' else species end,
    breed = case when p_changes ? 'breed' then nullif(p_changes ->> 'breed', '') else breed end,
    sex = case when p_changes ? 'sex' then nullif(p_changes ->> 'sex', '') else sex end,
    place_code = case when p_changes ? 'place' then nullif(p_changes ->> 'place', '') else place_code end,
    born = case when p_changes ? 'born' then (p_changes ->> 'born')::date else born end,
    passed = case when p_changes ? 'passed' then (p_changes ->> 'passed')::date else passed end,
    -- A year only when there is no date (new or kept): the full date always wins.
    born_year = case
      when (case when p_changes ? 'born' then (p_changes ->> 'born')::date else born end) is not null then null
      when p_changes ? 'bornYear' then (p_changes ->> 'bornYear')::smallint
      else born_year end,
    passed_year = case
      when (case when p_changes ? 'passed' then (p_changes ->> 'passed')::date else passed end) is not null then null
      when p_changes ? 'passedYear' then (p_changes ->> 'passedYear')::smallint
      else passed_year end,
    adopted = case when p_changes ? 'adopted' then (p_changes ->> 'adopted')::date else adopted end,
    story = case when p_changes ? 'story' then nullif(p_changes ->> 'story', '') else story end,
    favourite = case when p_changes ? 'favourite' then nullif(p_changes ->> 'favourite', '') else favourite end,
    favourite_label = case when p_changes ? 'favouriteLabel'
      then nullif(p_changes ->> 'favouriteLabel', '') else favourite_label end,
    death_wording = case when p_changes ? 'deathWording' then p_changes ->> 'deathWording' else death_wording end,
    marked_dates = case when p_changes ? 'markedDates'
      then private.marked_dates_from(p_changes -> 'markedDates') else marked_dates end,
    visibility = case when p_changes ? 'visibility' then p_changes ->> 'visibility' else visibility end
  where slug = p_slug and owner_id = p_owner and status <> 'removed';
  if not found then
    raise exception 'not the owner' using errcode = '42501';
  end if;
  return true;
end
$$;

create or replace function private.memorial_view(p_user uuid, p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p public.pets;
  v_family boolean;
begin
  select * into p from public.pets where slug = p_slug and status in ('published', 'pending', 'hidden');
  if not found then
    return null;
  end if;
  v_family := p_user is not null and (
    p.owner_id = p_user
    or exists (
      select 1 from public.family_members f
      where f.pet_id = p.id and f.user_id = p_user and f.accepted_at is not null));
  if p.status in ('pending', 'hidden') and not v_family then
    return null;
  end if;
  if p.visibility = 'family' and not v_family then
    return jsonb_build_object('private', true);
  end if;
  return jsonb_build_object(
    'slug', p.slug,
    'name', p.name,
    'species', p.species,
    'breed', p.breed,
    'sex', p.sex,
    'place', p.place_code,
    'born', p.born,
    'passed', p.passed,
    'bornYear', p.born_year,
    'passedYear', p.passed_year,
    'adopted', p.adopted,
    'story', p.story,
    'favourite', p.favourite,
    'favouriteLabel', p.favourite_label,
    'deathWording', p.death_wording,
    'markedDates', to_jsonb(p.marked_dates),
    'visibility', p.visibility,
    'photo', (
      select jsonb_build_object(
        'id', m.id, 'small', m.small_key, 'large', m.large_key, 'card', m.card_key,
        'sensitive', m.sensitive or m.reported, 'pending', m.status = 'pending')
        || case when v_family
          then jsonb_build_object('marked', m.sensitive, 'reported', m.reported)
          else '{}'::jsonb end
      from public.media m
      where m.pet_id = p.id
        and (m.status = 'approved' or (v_family and m.status = 'pending'))
      order by m.position
      limit 1),
    'counts', jsonb_build_object(
      'lights', (select coalesce(sum(c.count), 0) from public.light_counts c where c.pet_id = p.id),
      'sampaguita', (
        select count(*) from public.tributes t
        where t.pet_id = p.id and t.type = 'offering' and t.offering = 'sampaguita'),
      'favourite', (
        select count(*) from public.tributes t
        where t.pet_id = p.id and t.type = 'offering' and t.offering = 'favourite'),
      'messages', (
        select count(*) from public.tributes t
        where t.pet_id = p.id and t.type = 'message' and t.status = 'visible')),
    'messages', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', t.id, 'name', t.name, 'text', t.body, 'createdAt', t.created_at)
        order by t.created_at desc)
      from (
        select * from public.tributes t
        where t.pet_id = p.id and t.type = 'message' and t.status = 'visible'
        order by t.created_at desc
        limit 50) t), '[]'::jsonb),
    'lantern', case when p.park is not null
      then jsonb_build_object('place', p.park, 'grove', p.grove, 'slot', p.slot) end,
    'isFamily', v_family,
    'isOwner', p_user is not null and p.owner_id = p_user,
    'pending', p.status = 'pending',
    'hidden', p.status = 'hidden');
end
$$;

create or replace function public.export_for(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', p.slug,
      'name', p.name,
      'species', p.species,
      'breed', p.breed,
      'sex', p.sex,
      'place', p.place_code,
      'born', p.born,
      'passed', p.passed,
      'bornYear', p.born_year,
      'passedYear', p.passed_year,
      'adopted', p.adopted,
      'story', p.story,
      'favourite', p.favourite,
      'favouriteLabel', p.favourite_label,
      'deathWording', p.death_wording,
      'markedDates', to_jsonb(p.marked_dates),
      'visibility', p.visibility,
      'status', p.status,
      'createdAt', p.created_at,
      'updatedAt', p.updated_at,
      'photos', coalesce((
        select jsonb_agg(jsonb_build_object(
            'small', m.small_key, 'large', m.large_key, 'card', m.card_key,
            'sensitive', m.sensitive, 'status', m.status, 'createdAt', m.created_at)
          order by m.position)
        from public.media m where m.pet_id = p.id), '[]'::jsonb),
      'messages', coalesce((
        select jsonb_agg(jsonb_build_object(
            'name', t.name, 'text', t.body, 'status', t.status, 'createdAt', t.created_at)
          order by t.created_at)
        from public.tributes t
        where t.pet_id = p.id and t.type = 'message' and t.status <> 'removed'), '[]'::jsonb),
      'offerings', jsonb_build_object(
        'sampaguita', (
          select count(*) from public.tributes t where t.pet_id = p.id and t.offering = 'sampaguita'),
        'favourite', (
          select count(*) from public.tributes t where t.pet_id = p.id and t.offering = 'favourite')),
      'lights', coalesce((
        select jsonb_agg(jsonb_build_object('day', c.day, 'count', c.count) order by c.day)
        from public.light_counts c where c.pet_id = p.id), '[]'::jsonb))
    order by p.created_at), '[]'::jsonb)
  from public.pets p
  where p.owner_id = p_user
$$;

create or replace function public.get_grove(p_place text, p_grove integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'place', p_place,
    'grove', p_grove,
    'lanterns', coalesce(jsonb_agg(
      jsonb_build_object(
        'slug', p.slug, 'name', p.name, 'species', p.species, 'slot', p.slot,
        'photo', private.lantern_photo(p.id), 'born', p.born, 'passed', p.passed,
        'bornYear', p.born_year, 'passedYear', p.passed_year)
      order by p.slot), '[]'::jsonb))
  from public.pets p
  where p.park = p_place and p.grove = p_grove and p.visibility = 'public' and p.status = 'published'
$$;
