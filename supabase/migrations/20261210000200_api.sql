-- Alitaptap: the functions the Worker calls through the REST API (/rest/v1/rpc/...).
--
-- Read functions (anon, authenticated) return JSON shaped like shared/types.ts. Photos come
-- back as storage keys; the Worker turns them into URLs.
--
-- Write functions run only as service_role, which only the Worker holds. The Worker has
-- already checked Turnstile, rate limits and screening; the functions still check every
-- rule that matters for safety (visibility, ownership, one light per visitor per hour), so
-- a bug in the Worker can't open them up.

-- ---------------------------------------------------------------------------------------
-- 1. Reads
-- ---------------------------------------------------------------------------------------

-- One memorial by its slug. Public and unlisted memorials open for anyone with the link;
-- family-only ones return {"private": true} unless the caller is the owner or family.
create function public.get_memorial(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p public.pets;
  v_family boolean;
begin
  select * into p from public.pets where slug = p_slug and status in ('published', 'pending');
  if not found then
    return null;
  end if;
  v_family := private.is_family(p.id);
  if p.status = 'pending' and not v_family then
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
    'place', p.place_code,
    'born', p.born,
    'passed', p.passed,
    'adopted', p.adopted,
    'story', p.story,
    'favourite', p.favourite,
    'favouriteLabel', p.favourite_label,
    'deathWording', p.death_wording,
    'markedDates', to_jsonb(p.marked_dates),
    'visibility', p.visibility,
    'photo', (
      select jsonb_build_object(
        'id', m.id, 'small', m.small_key, 'large', m.large_key,
        'sensitive', m.sensitive or m.reported)
      from public.media m
      where m.pet_id = p.id and m.status = 'approved'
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
    'isFamily', v_family);
end
$$;

create function public.get_park(p_place text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'place', pl.code,
    'groves', pl.groves,
    'lanterns', (
      select count(*) from public.pets p
      where p.park = pl.code and p.visibility = 'public' and p.status = 'published'))
  from public.places pl
  where pl.code = p_place
$$;

-- One grove's lanterns. The Worker caches this; in production it is also written to R2 as
-- a static file whenever the grove changes, so park visits cost no database reads.
create function public.get_grove(p_place text, p_grove integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'place', p_place,
    'grove', p_grove,
    'lanterns', coalesce(jsonb_agg(
      jsonb_build_object(
        'slug', p.slug, 'name', p.name, 'species', p.species, 'slot', p.slot,
        'photo', private.lantern_photo(p.id), 'born', p.born, 'passed', p.passed)
      order by p.slot), '[]'::jsonb))
  from public.pets p
  where p.park = p_place and p.grove = p_grove and p.visibility = 'public' and p.status = 'published'
$$;

-- Public pets whose family-chosen dates fall today in Manila time.
create function public.dates_today(p_place text default null, p_limit integer default 20)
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
      array['ninth_night', 'fortieth_day', 'first_year', 'birthday', 'adoption_day', 'undas'], kinds[1]),
      name
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', slug, 'name', name, 'species', species, 'place', place_code,
    'kinds', to_jsonb(kinds), 'photo', photo)), '[]'::jsonb)
  from picked
$$;

-- Name or place search over public pets only.
create function public.search_pets(p_query text, p_limit integer default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as (select lower(btrim(coalesce(p_query, ''))) as term),
  found as (
    select p.slug, p.name, p.species, p.place_code, private.lantern_photo(p.id) as photo,
      starts_with(lower(p.name), q.term) as prefix
    from public.pets p
    left join public.places pl on pl.code = p.place_code
    cross join q
    where p.visibility = 'public' and p.status = 'published'
      and char_length(q.term) between 2 and 40
      and (strpos(lower(p.name), q.term) > 0 or strpos(lower(coalesce(pl.name, '')), q.term) > 0)
    order by prefix desc, p.name
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', slug, 'name', name, 'species', species, 'place', place_code, 'photo', photo)), '[]'::jsonb)
  from found
$$;

-- ---------------------------------------------------------------------------------------
-- 2. Visitor writes (service_role only)
-- ---------------------------------------------------------------------------------------

-- Pets a visitor may light, offer to or write to: published, and public or unlisted.
create function private.open_pet(p_slug text) returns uuid
language sql stable set search_path = '' as $$
  select id from public.pets
  where slug = p_slug and status = 'published' and visibility in ('public', 'unlisted')
$$;

create function private.check_visitor(p_visitor text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_visitor is null or char_length(p_visitor) not between 16 and 128 then
    raise exception 'visitor id required' using errcode = '22023';
  end if;
end
$$;

-- One light per visitor session per pet per hour. Returns null when the pet can't be lit.
create function public.add_light(p_slug text, p_visitor text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_new integer;
  v_lights bigint;
begin
  perform private.check_visitor(p_visitor);
  v_pet := private.open_pet(p_slug);
  if v_pet is null then
    return null;
  end if;
  insert into private.visitor_actions (pet_id, visitor, action, hour)
  values (v_pet, p_visitor, 'light', date_trunc('hour', now()))
  on conflict do nothing;
  get diagnostics v_new = row_count;
  if v_new = 1 then
    insert into public.light_counts (pet_id, day, count)
    values (v_pet, private.manila_today(), 1)
    on conflict (pet_id, day) do update set count = public.light_counts.count + 1;
  end if;
  select coalesce(sum(count), 0) into v_lights from public.light_counts where pet_id = v_pet;
  return jsonb_build_object('lit', v_new = 1, 'lights', v_lights);
end
$$;

create function public.add_offering(p_slug text, p_kind text, p_visitor text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_new integer;
  v_count bigint;
begin
  perform private.check_visitor(p_visitor);
  if p_kind not in ('sampaguita', 'favourite') then
    raise exception 'unknown offering' using errcode = '22023';
  end if;
  v_pet := private.open_pet(p_slug);
  if v_pet is null then
    return null;
  end if;
  insert into private.visitor_actions (pet_id, visitor, action, hour)
  values (v_pet, p_visitor, p_kind, date_trunc('hour', now()))
  on conflict do nothing;
  get diagnostics v_new = row_count;
  if v_new = 1 then
    insert into public.tributes (pet_id, type, offering) values (v_pet, 'offering', p_kind);
  end if;
  select count(*) into v_count from public.tributes
  where pet_id = v_pet and type = 'offering' and offering = p_kind;
  return jsonb_build_object('offered', v_new = 1, 'count', v_count);
end
$$;

-- The Worker has already screened the text: p_status is 'visible', or 'held' for a moderator.
create function public.add_message(
  p_slug text, p_name text, p_body text, p_status text, p_hold_reason text, p_visitor text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_row public.tributes;
begin
  perform private.check_visitor(p_visitor);
  if p_status not in ('visible', 'held') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  if p_body is null or char_length(btrim(p_body)) = 0 then
    raise exception 'empty message' using errcode = '22023';
  end if;
  v_pet := private.open_pet(p_slug);
  if v_pet is null then
    return null;
  end if;
  insert into public.tributes (pet_id, type, name, body, status, hold_reason, visitor)
  values (v_pet, 'message', nullif(btrim(p_name), ''), p_body, p_status,
    case when p_status = 'held' then p_hold_reason end, p_visitor)
  returning * into v_row;
  return jsonb_build_object(
    'id', v_row.id, 'name', v_row.name, 'text', v_row.body,
    'status', v_row.status, 'createdAt', v_row.created_at);
end
$$;

-- A report on a memorial, its photo or one message. A reported photo leaves the 3D world
-- and shows blurred until reviewed; a message reported by three different visitors is held.
create function public.add_report(
  p_slug text, p_target text, p_target_id uuid, p_reason text, p_details text, p_reporter text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_target uuid;
  v_reporters bigint;
begin
  perform private.check_visitor(p_reporter);
  select id into v_pet from public.pets where slug = p_slug and status in ('published', 'pending');
  if v_pet is null then
    return null;
  end if;
  case p_target
    when 'pet' then
      v_target := v_pet;
    when 'photo' then
      select id into v_target from public.media where id = p_target_id and pet_id = v_pet;
    when 'message' then
      select id into v_target from public.tributes
      where id = p_target_id and pet_id = v_pet and type = 'message';
    else
      raise exception 'unknown report target' using errcode = '22023';
  end case;
  if v_target is null then
    return null;
  end if;

  insert into public.reports (target_type, target_id, pet_id, reason, details, reporter)
  values (p_target, v_target, v_pet, p_reason, nullif(btrim(p_details), ''), p_reporter)
  on conflict do nothing;

  if p_target = 'photo' then
    update public.media set reported = true where id = v_target;
  elsif p_target = 'message' then
    select count(distinct reporter) into v_reporters from public.reports
    where target_type = 'message' and target_id = v_target and status = 'open';
    if v_reporters >= 3 then
      update public.tributes set status = 'held', hold_reason = 'reports'
      where id = v_target and status = 'visible';
    end if;
  end if;
  return jsonb_build_object('ok', true);
end
$$;

create function public.log_event(p_name text, p_slug text, p_session text, p_details jsonb)
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.events (name, pet_id, session, details)
  values (p_name, (select id from public.pets where slug = p_slug), p_session, p_details);
end
$$;

-- ---------------------------------------------------------------------------------------
-- 3. Owner writes (service_role only; the Worker passes the verified user id)
-- ---------------------------------------------------------------------------------------

create function private.marked_dates_from(p jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array(select jsonb_array_elements_text(p)), '{}'::text[])
$$;

-- p_pet holds the fields an owner may set. status, slug, owner and the lantern are never
-- taken from it. p_hold keeps the memorial out of view until a moderator approves it.
create function public.create_pet(p_owner uuid, p_pet jsonb, p_hold boolean default false)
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
    slug, owner_id, name, species, breed, place_code, born, passed, adopted, story,
    favourite, favourite_label, death_wording, marked_dates, visibility, status)
  values (
    v_slug, p_owner, btrim(p_pet ->> 'name'), p_pet ->> 'species', nullif(p_pet ->> 'breed', ''),
    nullif(p_pet ->> 'place', ''), (p_pet ->> 'born')::date, (p_pet ->> 'passed')::date,
    (p_pet ->> 'adopted')::date, nullif(p_pet ->> 'story', ''), nullif(p_pet ->> 'favourite', ''),
    nullif(p_pet ->> 'favouriteLabel', ''), coalesce(p_pet ->> 'deathWording', 'passed_away'),
    private.marked_dates_from(p_pet -> 'markedDates'), coalesce(p_pet ->> 'visibility', 'public'),
    case when p_hold then 'pending' else 'published' end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end
$$;

-- Only the owner edits. Unknown or protected fields are an error, not silently ignored.
create function public.update_pet(p_owner uuid, p_slug text, p_changes jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_bad text;
begin
  select k into v_bad from jsonb_object_keys(p_changes) k
  where k not in (
    'name', 'species', 'breed', 'place', 'born', 'passed', 'adopted', 'story', 'favourite',
    'favouriteLabel', 'deathWording', 'markedDates', 'visibility')
  limit 1;
  if v_bad is not null then
    raise exception 'field % cannot be changed', v_bad using errcode = '42501';
  end if;

  update public.pets set
    name = case when p_changes ? 'name' then btrim(p_changes ->> 'name') else name end,
    species = case when p_changes ? 'species' then p_changes ->> 'species' else species end,
    breed = case when p_changes ? 'breed' then nullif(p_changes ->> 'breed', '') else breed end,
    place_code = case when p_changes ? 'place' then nullif(p_changes ->> 'place', '') else place_code end,
    born = case when p_changes ? 'born' then (p_changes ->> 'born')::date else born end,
    passed = case when p_changes ? 'passed' then (p_changes ->> 'passed')::date else passed end,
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

-- The owner or accepted family can hide any message on their pet's page at once.
create function public.hide_message(p_user uuid, p_message uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.tributes t set status = 'hidden'
  where t.id = p_message and t.type = 'message' and t.status in ('visible', 'held')
    and (
      exists (select 1 from public.pets p where p.id = t.pet_id and p.owner_id = p_user)
      or exists (
        select 1 from public.family_members f
        where f.pet_id = t.pet_id and f.user_id = p_user and f.accepted_at is not null));
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return true;
end
$$;

-- ---------------------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public;

grant execute on function
  public.get_memorial(text),
  public.get_park(text),
  public.get_grove(text, integer),
  public.dates_today(text, integer),
  public.search_pets(text, integer)
to anon, authenticated, service_role;

grant execute on function
  public.add_light(text, text),
  public.add_offering(text, text, text),
  public.add_message(text, text, text, text, text, text),
  public.add_report(text, text, uuid, text, text, text),
  public.log_event(text, text, text, jsonb),
  public.create_pet(uuid, jsonb, boolean),
  public.update_pet(uuid, text, jsonb),
  public.hide_message(uuid, uuid)
to service_role;

-- RLS policies call these as the signed-in user.
grant execute on function private.is_owner(uuid), private.is_family(uuid) to authenticated;
