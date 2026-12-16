-- Alitaptap: making a memorial (plan: "Create a memorial").
--
-- Owners sign in through the Worker (worker/auth.ts), which keeps its own signed cookie, so
-- the database never sees an owner's token. The Worker calls these functions as service_role
-- and passes the owner's id, the same way update_pet and hide_message work.

-- The share card the browser draws when the memorial is saved (1200 x 630, sized for
-- Facebook and Messenger). It shows the photo, so it lives and dies with that photo's row:
-- visitors only ever get it while the photo is approved.
alter table public.media
  add column card_key text check (card_key ~ '^[A-Za-z0-9/_.-]{8,200}$');

-- The Worker makes every key ("p/<random uuid>/l.jpg"). The character check above still lets
-- through keys like "../x" or "/x", which would climb out of the photo folder once a key is
-- joined onto an address, so refuse those outright.
alter table public.media
  add constraint media_keys_plain check (
    small_key !~ '\.\.|^/|//'
    and large_key !~ '\.\.|^/|//'
    and (original_key is null or original_key !~ '\.\.|^/|//')
    and (card_key is null or card_key !~ '\.\.|^/|//'));

-- ---------------------------------------------------------------------------------------
-- 1. One memorial, as visitors or as its family see it
-- ---------------------------------------------------------------------------------------

-- Public and unlisted memorials open for anyone with the link; family-only and pending
-- ones only for the owner and accepted family, who also see a photo still awaiting review.
create function private.memorial_view(p_user uuid, p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p public.pets;
  v_family boolean;
begin
  select * into p from public.pets where slug = p_slug and status in ('published', 'pending');
  if not found then
    return null;
  end if;
  v_family := p_user is not null and (
    p.owner_id = p_user
    or exists (
      select 1 from public.family_members f
      where f.pet_id = p.id and f.user_id = p_user and f.accepted_at is not null));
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
        'id', m.id, 'small', m.small_key, 'large', m.large_key, 'card', m.card_key,
        'sensitive', m.sensitive or m.reported, 'pending', m.status = 'pending')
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
    'pending', p.status = 'pending');
end
$$;

-- Same answer as before for visitors; signed-in Supabase users are checked as themselves.
create or replace function public.get_memorial(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.memorial_view(auth.uid(), p_slug);
end
$$;

-- The Worker asks as a signed-in owner (or with p_user null, as a visitor).
create function public.get_memorial_for(p_user uuid, p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.memorial_view(p_user, p_slug);
end
$$;

-- ---------------------------------------------------------------------------------------
-- 2. Making one
-- ---------------------------------------------------------------------------------------

-- The memorial and its first photo in one transaction. The Worker has already checked the
-- draft, the image files and moderation: p_hold keeps the memorial for a moderator, and
-- the photo's status says whether automatic screening passed it. A held photo stays off
-- the page and out of the 3D world until approved; a sensitive one never enters the world.
-- p_photo: {"small": key, "large": key, "card": key or null, "sensitive": bool,
--           "status": "approved" | "pending"}.
create function public.create_memorial(p_owner uuid, p_pet jsonb, p_hold boolean, p_photo jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_made jsonb;
  v_photo text;
begin
  -- A brake on spam accounts. Ten a day is more than any family needs.
  if (select count(*) from public.pets
      where owner_id = p_owner and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('error', 'daily_limit');
  end if;

  v_made := public.create_pet(p_owner, p_pet, p_hold);

  if p_photo is not null and jsonb_typeof(p_photo) = 'object' then
    v_photo := case when p_photo ->> 'status' = 'approved' then 'approved' else 'pending' end;
    insert into public.media (pet_id, small_key, large_key, card_key, sensitive, status, position)
    values (
      (v_made ->> 'id')::uuid, p_photo ->> 'small', p_photo ->> 'large',
      nullif(p_photo ->> 'card', ''), coalesce((p_photo ->> 'sensitive')::boolean, false),
      v_photo, 0);
  end if;

  return jsonb_build_object(
    'slug', v_made ->> 'slug',
    'status', case when p_hold then 'pending' else 'published' end,
    'photo', v_photo);
end
$$;

-- "Your memorials": everything the owner made that a moderator hasn't removed. The thumbnail
-- skips sensitive photos, so the list never shows one unasked.
create function public.list_pets_for(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', p.slug,
      'name', p.name,
      'species', p.species,
      'place', p.place_code,
      'visibility', p.visibility,
      'status', p.status,
      'photo', (
        select m.small_key from public.media m
        where m.pet_id = p.id and m.status in ('approved', 'pending') and not m.sensitive
        order by m.position
        limit 1),
      'createdAt', p.created_at)
    order by p.created_at desc), '[]'::jsonb)
  from public.pets p
  where p.owner_id = p_user and p.status in ('published', 'pending', 'hidden')
$$;

-- ---------------------------------------------------------------------------------------
-- 3. Grants. New functions start out executable by everyone, so close them first.
-- ---------------------------------------------------------------------------------------

revoke execute on function private.memorial_view(uuid, text) from public;
revoke execute on function
  public.get_memorial_for(uuid, text),
  public.create_memorial(uuid, jsonb, boolean, jsonb),
  public.list_pets_for(uuid)
from public, anon, authenticated;

grant execute on function
  public.get_memorial_for(uuid, text),
  public.create_memorial(uuid, jsonb, boolean, jsonb),
  public.list_pets_for(uuid)
to service_role;
