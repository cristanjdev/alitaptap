-- Alitaptap: fixes for family-only interactions, reminder status filtering, edit slot
-- preservation, report visibility checks, and trigram search indexing.

-- ---------------------------------------------------------------------------------------
-- 1. Family-only memorials: owner and accepted family can light, offer and write messages;
--    visitors still cannot. Reports follow the same open_pet visibility rules.
-- ---------------------------------------------------------------------------------------

drop function public.add_light(text, text);
drop function public.add_offering(text, text, text);
drop function public.add_message(text, text, text, text, text, text);
drop function public.add_report(text, text, uuid, text, text, text);
drop function private.open_pet(text);

-- Pets a caller may interact with: published, and either public/unlisted or family-only
-- when the caller is the owner or an accepted family member.
create function private.open_pet(p_slug text, p_user uuid default null) returns uuid
language sql stable set search_path = '' as $$
  select id from public.pets
  where slug = p_slug
    and status = 'published'
    and (
      visibility in ('public', 'unlisted')
      or (visibility = 'family' and p_user is not null and private.is_family(id, p_user))
    )
$$;

create function public.add_light(p_slug text, p_visitor text, p_user uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_new integer;
  v_lights bigint;
begin
  perform private.check_visitor(p_visitor);
  v_pet := private.open_pet(p_slug, p_user);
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

create function public.add_offering(p_slug text, p_kind text, p_visitor text, p_user uuid default null) returns jsonb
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
  v_pet := private.open_pet(p_slug, p_user);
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

create function public.add_message(
  p_slug text, p_name text, p_body text, p_status text, p_hold_reason text, p_visitor text,
  p_user uuid default null)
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
  v_pet := private.open_pet(p_slug, p_user);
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

create function public.add_report(
  p_slug text, p_target text, p_target_id uuid, p_reason text, p_details text, p_reporter text,
  p_user uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_target uuid;
  v_reporters bigint;
begin
  perform private.check_visitor(p_reporter);
  v_pet := private.open_pet(p_slug, p_user);
  if v_pet is null then
    return null;
  end if;
  case p_target
    when 'pet' then
      v_target := v_pet;
    when 'photo' then
      select id into v_target from public.media
      where id = p_target_id and pet_id = v_pet and status = 'approved';
    when 'message' then
      select id into v_target from public.tributes
      where id = p_target_id and pet_id = v_pet and type = 'message' and status in ('visible', 'held');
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

-- ---------------------------------------------------------------------------------------
-- 2. Reminders: send only for published memorials (never pending, hidden or removed).
-- ---------------------------------------------------------------------------------------

create or replace function public.reminder_for(p_user uuid, p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', exists (
    select 1 from public.reminders r where r.pet_id = p.id and r.user_id = p_user and r.channel = 'email'))
  from public.pets p
  where p.slug = p_slug and p.status <> 'removed' and private.is_family(p.id, p_user);
$$;

create or replace function public.set_reminder(p_user uuid, p_slug text, p_on boolean, p_lang text, p_consent text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pet uuid;
begin
  select id into v_pet from public.pets where slug = p_slug and status <> 'removed';
  if v_pet is null or not private.is_family(v_pet, p_user) then
    return null;
  end if;
  if p_on then
    insert into public.reminders (pet_id, user_id, channel, lang, consent_text)
    values (v_pet, p_user, 'email', p_lang, p_consent)
    on conflict (pet_id, user_id, channel) do update
      set lang = excluded.lang, consent_text = excluded.consent_text, consented_at = now();
  else
    delete from public.reminders where pet_id = v_pet and user_id = p_user and channel = 'email';
  end if;
  return jsonb_build_object('on', p_on);
end
$$;

create or replace function public.due_reminders(p_day date, p_limit integer default 100) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row order by row->>'id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', r.id,
      'email', u.email,
      'lang', r.lang,
      'slug', p.slug,
      'name', p.name,
      'kinds', to_jsonb(private.reminder_kinds(p, p_day))
    ) as row
    from public.reminders r
    join public.pets p on p.id = r.pet_id
    join auth.users u on u.id = r.user_id
    where r.channel = 'email'
      and p.status = 'published'
      and (r.last_sent_on is null or r.last_sent_on < p_day)
      and u.email is not null
      and cardinality(private.reminder_kinds(p, p_day)) > 0
      and private.is_family(p.id, r.user_id)
    order by r.id
    limit least(greatest(p_limit, 1), 100)
  ) due;
$$;

-- ---------------------------------------------------------------------------------------
-- 3. update_memorial: take a published memorial pending BEFORE changing its place, so a
--    held edit that also changes place does not allocate and immediately abandon a slot.
-- ---------------------------------------------------------------------------------------

create or replace function public.update_memorial(
  p_owner uuid, p_slug text, p_pet jsonb, p_hold boolean, p_photo jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet public.pets;
  v_media public.media;
  v_status text;
  v_action text := p_photo ->> 'action';
  v_sensitive boolean;
  v_purge text[] := '{}';
begin
  if v_action is not null and v_action not in ('keep', 'replace', 'remove') then
    raise exception 'unknown photo action %', v_action using errcode = '22023';
  end if;
  select * into v_pet from public.pets
  where slug = p_slug and owner_id = p_owner and status <> 'removed'
  for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  v_status := case
    when v_pet.status = 'published' and p_hold then 'pending'
    when v_pet.status = 'pending' and not p_hold then 'published'
    else v_pet.status end;

  -- When moving published -> pending, clear the lantern first so a place change in the same
  -- edit does not burn a slot in the new park only to vacate it a line later.
  if v_status = 'pending' and v_pet.status = 'published' then
    update public.pets set status = v_status where id = v_pet.id;
  end if;

  perform public.update_pet(p_owner, p_slug, p_pet);

  if v_status = 'published' and v_pet.status = 'pending' then
    update public.pets set status = v_status where id = v_pet.id;
  end if;

  select * into v_media from public.media where pet_id = v_pet.id order by position limit 1;

  if v_action in ('replace', 'remove') then
    if v_media.id is not null then
      v_purge := v_purge || private.media_keys(v_media);
      delete from public.media where id = v_media.id;
      update public.reports set status = 'removed', resolved_at = now()
      where target_type = 'photo' and target_id = v_media.id and status = 'open';
    end if;
    v_media := null;
    if v_action = 'replace' then
      v_sensitive := coalesce((p_photo ->> 'sensitive')::boolean, false);
      insert into public.media (pet_id, small_key, large_key, card_key, sensitive, status, position)
      values (
        v_pet.id, p_photo ->> 'small', p_photo ->> 'large',
        case when v_sensitive then null else nullif(p_photo ->> 'card', '') end,
        v_sensitive, case when p_photo ->> 'status' = 'approved' then 'approved' else 'pending' end, 0)
      returning * into v_media;
    end if;
  elsif v_action = 'keep' then
    v_sensitive := coalesce((p_photo ->> 'sensitive')::boolean, v_media.sensitive, false);
    if (v_media.id is null or v_sensitive) and nullif(p_photo ->> 'card', '') is not null then
      v_purge := v_purge || (p_photo ->> 'card');
    end if;
    if v_media.id is not null then
      if (v_sensitive or p_photo ? 'card') and v_media.card_key is not null then
        v_purge := v_purge || v_media.card_key;
      end if;
      update public.media set
        sensitive = v_sensitive,
        card_key = case
          when v_sensitive then null
          when p_photo ? 'card' then nullif(p_photo ->> 'card', '')
          else card_key end
      where id = v_media.id
      returning * into v_media;
    end if;
  end if;

  return jsonb_build_object(
    'slug', v_pet.slug,
    'status', v_status,
    'photo', v_media.status,
    'purge', to_jsonb(v_purge));
end
$$;

-- ---------------------------------------------------------------------------------------
-- 4. Search: LIKE with escaped metacharacters + conditional pg_trgm GIN index for scale.
-- ---------------------------------------------------------------------------------------

create or replace function public.search_pets(p_query text, p_limit integer default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as (
    select
      lower(btrim(coalesce(p_query, ''))) as term,
      '%' || replace(replace(replace(lower(btrim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  ),
  found as (
    select p.slug, p.name, p.species, p.place_code, private.lantern_photo(p.id) as photo,
      starts_with(lower(p.name), q.term) as prefix
    from public.pets p
    left join public.places pl on pl.code = p.place_code
    cross join q
    where p.visibility = 'public' and p.status = 'published'
      and char_length(q.term) between 2 and 40
      and (lower(p.name) like q.pattern escape '\' or lower(coalesce(pl.name, '')) like q.pattern escape '\')
    order by prefix desc, p.name
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', slug, 'name', name, 'species', species, 'place', place_code, 'photo', photo)), '[]'::jsonb)
  from found
$$;

do $$
declare
  v_schema text;
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_trgm') then
    execute 'create extension if not exists pg_trgm';
    select n.nspname into v_schema
    from pg_opclass c
    join pg_namespace n on n.oid = c.opcnamespace
    where c.opcname = 'gin_trgm_ops'
    limit 1;
    if v_schema is not null then
      execute format(
        'create index if not exists pets_public_name_trgm_idx on public.pets using gin (lower(name) %I.gin_trgm_ops) where visibility = ''public'' and status = ''published''',
        v_schema
      );
    end if;
  end if;
end
$$;

-- ---------------------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------------------

revoke execute on function private.open_pet(text, uuid) from public, anon, authenticated;

revoke execute on function
  public.add_light(text, text, uuid),
  public.add_offering(text, text, text, uuid),
  public.add_message(text, text, text, text, text, text, uuid),
  public.add_report(text, text, uuid, text, text, text, uuid)
from public, anon, authenticated;

grant execute on function
  public.add_light(text, text, uuid),
  public.add_offering(text, text, text, uuid),
  public.add_message(text, text, text, text, text, text, uuid),
  public.add_report(text, text, uuid, text, text, text, uuid)
to service_role;
