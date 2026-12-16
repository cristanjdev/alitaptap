-- Alitaptap: owner tools and the review queue.
--
-- Plan: owners "can hide messages, export everything, or delete"; "deleted media is purged
-- from storage"; "every photo and message has a report button, and reports reach a review
-- queue with a 24-hour target"; reports are the "audit trail for every takedown".
--
-- As before, only the Worker calls these, as service_role, passing the signed-in user's id.
-- Functions that let go of photos return their storage keys as "purge", and the Worker
-- deletes the files once the database no longer points at them.

-- A memorial deleted by its owner takes its open reports with it, but a decision already
-- taken stays on record, without the link to the pet that is gone.
alter table public.reports alter column pet_id drop not null;
alter table public.reports drop constraint reports_pet_id_fkey;
alter table public.reports
  add constraint reports_pet_id_fkey foreign key (pet_id) references public.pets (id) on delete set null;

-- Every storage key a photo row holds.
create function private.media_keys(m public.media) returns text[]
language sql immutable set search_path = '' as $$
  select array_remove(array[m.small_key, m.large_key, m.original_key, m.card_key], null)
$$;

-- ---------------------------------------------------------------------------------------
-- 1. One memorial. Adds isOwner (only the owner edits or deletes) and lets the owner and
--    family still open a memorial a moderator took down ("hidden"), so they can see why
--    it is gone and change or delete it. The family also learn why a photo shows blurred:
--    "marked" sensitive by its owner (or a moderator), or "reported" and awaiting a look.
-- ---------------------------------------------------------------------------------------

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

-- The owner (or family) hides a message at once. Reports on it are settled, as removed with
-- no reviewer, so the queue never waits on something already gone.
create or replace function public.hide_message(p_user uuid, p_message uuid) returns boolean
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
  update public.reports set status = 'removed', resolved_at = now()
  where target_type = 'message' and target_id = p_message and status = 'open';
  return true;
end
$$;

-- ---------------------------------------------------------------------------------------
-- 2. Changing and deleting a memorial (the owner only)
-- ---------------------------------------------------------------------------------------

-- The owner's edit, checked by the Worker exactly like a new memorial: p_hold is screening's
-- verdict on the new words. Words that need a look take a published memorial back to
-- pending; once the words pass, a memorial that screening held goes up. A memorial a
-- moderator took down stays down, whatever the owner changes.
--
-- p_photo: null leaves the photo alone; otherwise
--   {"action": "keep", "sensitive": bool, "card": key}
--        card is a new share card's key; null drops the old card (the name or dates changed
--        and no new card could be drawn); leaving it out keeps the old one. A sensitive
--        photo never keeps a card.
--   {"action": "replace", "small", "large", "card", "sensitive", "status"}, as in create_memorial
--   {"action": "remove"}
-- Returns {slug, status, photo, purge} or {error: "not_found"}.
create function public.update_memorial(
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

  perform public.update_pet(p_owner, p_slug, p_pet);

  v_status := case
    when v_pet.status = 'published' and p_hold then 'pending'
    when v_pet.status = 'pending' and not p_hold then 'published'
    else v_pet.status end;
  if v_status <> v_pet.status then
    update public.pets set status = v_status where id = v_pet.id;
  end if;

  select * into v_media from public.media where pet_id = v_pet.id order by position limit 1;

  if v_action in ('replace', 'remove') then
    if v_media.id is not null then
      v_purge := v_purge || private.media_keys(v_media);
      delete from public.media where id = v_media.id;
      -- Reports on the old photo are settled: it is gone (by its owner: no reviewer).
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
    -- A new card with no photo to go with it, or for a photo now sensitive: nothing will
    -- point at its file, so it goes too.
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

-- Deleting is for good: the pet and everything hanging off it (photos, messages, offerings,
-- lights, family, open reports) goes at once, and the Worker deletes the photo files.
create function public.delete_memorial(p_owner uuid, p_slug text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_purge text[];
begin
  select id into v_pet from public.pets where slug = p_slug and owner_id = p_owner for update;
  if v_pet is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  select coalesce(array_agg(k), '{}') into v_purge
  from public.media m, unnest(private.media_keys(m)) k
  where m.pet_id = v_pet;
  delete from public.reports where pet_id = v_pet and status = 'open';
  delete from public.pets where id = v_pet;
  return jsonb_build_object('purge', to_jsonb(v_purge));
end
$$;

-- "Export everything": every memorial the user made, with all its fields, photo keys (the
-- Worker turns them into addresses), the messages (except those a moderator removed),
-- offerings and lights by day. Visitor hashes and report details stay out.
create function public.export_for(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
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

-- ---------------------------------------------------------------------------------------
-- 3. The review queue. The Worker lets in only reviewers who passed two-factor sign-in.
-- ---------------------------------------------------------------------------------------

-- What waits for a person, oldest first: memorials, photos and messages that screening held,
-- and anything visitors reported. "since" is when the wait began, for the 24-hour target.
create function public.review_queue() returns jsonb
language sql stable security definer set search_path = '' as $$
  with open_reports as (
    select r.target_type, r.target_id, min(r.created_at) as since,
      jsonb_agg(jsonb_build_object('reason', r.reason, 'details', r.details, 'createdAt', r.created_at)
        order by r.created_at) as reports
    from public.reports r
    where r.status = 'open'
    group by r.target_type, r.target_id
  )
  select jsonb_build_object(
    'memorials', coalesce((
      select jsonb_agg(q.item order by q.since) from (
        select least(case when p.status = 'pending' then p.updated_at end, r.since) as since,
          jsonb_build_object(
            'id', p.id, 'slug', p.slug, 'name', p.name, 'species', p.species, 'breed', p.breed,
            'place', p.place_code, 'story', p.story, 'favouriteLabel', p.favourite_label,
            'visibility', p.visibility,
            'photo', (
              select jsonb_build_object('small', m.small_key, 'large', m.large_key)
              from public.media m where m.pet_id = p.id order by m.position limit 1),
            'held', p.status = 'pending',
            'since', least(case when p.status = 'pending' then p.updated_at end, r.since),
            'reports', coalesce(r.reports, '[]'::jsonb)) as item
        from public.pets p
        left join open_reports r on r.target_type = 'pet' and r.target_id = p.id
        where p.status = 'pending' or (p.status = 'published' and r.target_id is not null)
        order by 1
        limit 100) q), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(q.item order by q.since) from (
        select least(case when m.status = 'pending' then m.created_at end, r.since) as since,
          jsonb_build_object(
            'id', m.id, 'slug', p.slug, 'name', p.name, 'small', m.small_key, 'large', m.large_key,
            'sensitive', m.sensitive,
            'held', m.status = 'pending',
            'since', least(case when m.status = 'pending' then m.created_at end, r.since),
            'reports', coalesce(r.reports, '[]'::jsonb)) as item
        from public.media m
        join public.pets p on p.id = m.pet_id
        left join open_reports r on r.target_type = 'photo' and r.target_id = m.id
        where p.status in ('published', 'pending') and (m.status = 'pending' or r.target_id is not null)
        order by 1
        limit 100) q), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(q.item order by q.since) from (
        select least(case when t.status = 'held' then t.created_at end, r.since) as since,
          jsonb_build_object(
            'id', t.id, 'slug', p.slug, 'petName', p.name, 'author', t.name, 'text', t.body,
            'holdReason', t.hold_reason,
            'held', t.status = 'held',
            'since', least(case when t.status = 'held' then t.created_at end, r.since),
            'reports', coalesce(r.reports, '[]'::jsonb)) as item
        from public.tributes t
        join public.pets p on p.id = t.pet_id
        left join open_reports r on r.target_type = 'message' and r.target_id = t.id
        where t.type = 'message' and p.status in ('published', 'pending')
          and (t.status = 'held' or (t.status = 'visible' and r.target_id is not null))
        order by 1
        limit 100) q), '[]'::jsonb))
$$;

-- One decision on one item.
--   keep:      it stays up. A held memorial or message goes up; a held photo is approved.
--   remove:    it comes down. A memorial is hidden (its owner still sees it), a message
--              removed, a photo deleted with its files.
--   sensitive: photos only. It stays, blurred, out of the parks and off the share card.
-- Open reports on the item close with the decision. A decision on something screening held
-- is written to reports too, so every takedown has its line there.
create function public.review_item(p_reviewer uuid, p_target text, p_id uuid, p_decision text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_held boolean := false;
  v_media public.media;
  v_purge text[] := '{}';
  v_outcome text := case when p_decision = 'remove' then 'removed' else 'kept' end;
begin
  if p_decision is null or p_decision not in ('keep', 'remove', 'sensitive')
     or (p_decision = 'sensitive' and p_target is distinct from 'photo') then
    raise exception 'unknown decision' using errcode = '22023';
  end if;

  if p_target = 'pet' then
    select id, status = 'pending' into v_pet, v_held from public.pets
    where id = p_id and status in ('pending', 'published')
    for update;
    if v_pet is null then
      return jsonb_build_object('error', 'not_found');
    end if;
    update public.pets set status = case when p_decision = 'keep' then 'published' else 'hidden' end
    where id = v_pet;
  elsif p_target = 'photo' then
    select * into v_media from public.media where id = p_id for update;
    if v_media.id is null then
      return jsonb_build_object('error', 'not_found');
    end if;
    v_pet := v_media.pet_id;
    v_held := v_media.status = 'pending';
    if p_decision = 'remove' then
      v_purge := private.media_keys(v_media);
      delete from public.media where id = v_media.id;
    else
      if p_decision = 'sensitive' and v_media.card_key is not null then
        v_purge := array[v_media.card_key];
      end if;
      update public.media set
        status = 'approved',
        reported = false,
        sensitive = sensitive or p_decision = 'sensitive',
        card_key = case when p_decision = 'sensitive' then null else card_key end
      where id = v_media.id;
    end if;
  elsif p_target = 'message' then
    select pet_id, status = 'held' and hold_reason is distinct from 'reports' into v_pet, v_held
    from public.tributes
    where id = p_id and type = 'message' and status in ('visible', 'held')
    for update;
    if v_pet is null then
      return jsonb_build_object('error', 'not_found');
    end if;
    update public.tributes set
      status = case when p_decision = 'keep' then 'visible' else 'removed' end,
      hold_reason = case when p_decision = 'keep' then null else hold_reason end
    where id = p_id;
  else
    raise exception 'unknown target' using errcode = '22023';
  end if;

  update public.reports set status = v_outcome, reviewer_id = p_reviewer, resolved_at = now()
  where target_type = p_target and target_id = p_id and status = 'open';

  if v_held then
    insert into public.reports (
      target_type, target_id, pet_id, reason, details, reporter, status, reviewer_id, resolved_at)
    values (p_target, p_id, v_pet, 'other', 'held by screening', 'screening', v_outcome, p_reviewer, now());
  end if;

  return jsonb_build_object('ok', true, 'purge', to_jsonb(v_purge));
end
$$;

-- ---------------------------------------------------------------------------------------
-- 4. Grants. New functions start out executable by everyone, so close them first.
-- ---------------------------------------------------------------------------------------

revoke execute on function private.media_keys(public.media) from public;
revoke execute on function
  public.update_memorial(uuid, text, jsonb, boolean, jsonb),
  public.delete_memorial(uuid, text),
  public.export_for(uuid),
  public.review_queue(),
  public.review_item(uuid, text, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.update_memorial(uuid, text, jsonb, boolean, jsonb),
  public.delete_memorial(uuid, text),
  public.export_for(uuid),
  public.review_queue(),
  public.review_item(uuid, text, uuid, text)
to service_role;
