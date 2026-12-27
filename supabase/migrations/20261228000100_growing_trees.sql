-- Alitaptap: trees that grow with the pets.
--
-- The site draws a tree only where a lantern hangs (slot s hangs on tree s % 50 of its grove),
-- so trees are counted from the pets, never stored. This migration
--   1. gives a place left free, by a deleted or hidden memorial, to the next pet;
--   2. counts trees and groves for the park pages and the admin app;
--   3. tells owners which park each of their pets hangs in.
-- No lantern moves.

-- ---------------------------------------------------------------------------------------
-- 1. Free places are used again
-- ---------------------------------------------------------------------------------------

-- The lowest place nobody has among the first p_used places of a park, or null when all are
-- taken. The caller holds the park's row, so nobody else is looking for one there.
create function private.free_place(p_island boolean, p_park text, p_used integer) returns integer
language sql volatile security definer set search_path = '' as $$
  select min(n.at)
  from generate_series(0, p_used - 1) as n(at)
  where case when p_island
    then not exists (select 1 from public.pets p
      where p.island_park = p_park and p.island_grove = n.at / 150 and p.island_slot = n.at % 150)
    else not exists (select 1 from public.pets p
      where p.province_park = p_park and p.province_grove = n.at / 150 and p.province_slot = n.at % 150)
  end
$$;

-- As before, except where a new lantern hangs: the first free place, and only when there is
-- none the next one, opening a new grove when the last is full. groves and next_slot say how
-- far a park has grown.
create or replace function private.sync_lantern() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_listed boolean := new.visibility = 'public' and new.status = 'published';
  v_target text;
  v_open boolean;
  v_groves integer;
  v_next integer;
  v_at integer;
begin
  -- Province layout.
  v_target := case when v_listed then coalesce(new.place_code, 'all-islands') end;
  if v_target is null then
    new.province_park := null;
    new.province_grove := null;
    new.province_slot := null;
  elsif new.province_park is distinct from v_target or new.province_slot is null then
    select open, groves, next_slot into v_open, v_groves, v_next
    from public.places where code = v_target for update;
    if not found then
      raise exception 'unknown park %', v_target;
    end if;
    if v_open then
      v_at := private.free_place(false, v_target, (v_groves - 1) * 150 + v_next);
      if v_at is null then
        v_at := (v_groves - 1) * 150 + v_next;
        update public.places set groves = v_at / 150 + 1, next_slot = v_at % 150 + 1 where code = v_target;
      end if;
      new.province_park := v_target;
      new.province_grove := v_at / 150;
      new.province_slot := v_at % 150;
    else
      new.province_park := null;
      new.province_grove := null;
      new.province_slot := null;
    end if;
  end if;

  -- Island layout.
  v_target := case when v_listed then private.island_park_of(new.place_code) end;
  if v_target is null then
    new.island_park := null;
    new.island_grove := null;
    new.island_slot := null;
  elsif new.island_park is distinct from v_target or new.island_slot is null then
    select open, groves, next_slot into v_open, v_groves, v_next
    from public.island_parks where code = v_target for update;
    if v_open then
      v_at := private.free_place(true, v_target, (v_groves - 1) * 150 + v_next);
      if v_at is null then
        v_at := (v_groves - 1) * 150 + v_next;
        update public.island_parks set groves = v_at / 150 + 1, next_slot = v_at % 150 + 1 where code = v_target;
      end if;
      new.island_park := v_target;
      new.island_grove := v_at / 150;
      new.island_slot := v_at % 150;
    else
      new.island_park := null;
      new.island_grove := null;
      new.island_slot := null;
    end if;
  end if;

  -- The lantern every page shows: the active layout's.
  if private.park_layout() = 'island' then
    new.park := new.island_park;
    new.grove := new.island_grove;
    new.slot := new.island_slot;
  else
    new.park := new.province_park;
    new.grove := new.province_grove;
    new.slot := new.province_slot;
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------------------
-- 2. Trees, counted from the pets
-- ---------------------------------------------------------------------------------------

create or replace function public.get_park(p_place text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with resolved as (
    select case when private.park_layout() = 'island' and exists (select 1 from public.places where code = p_place)
      then private.island_park_of(p_place) else p_place end as code
  ), park as (
    select ip.code, ip.groves, ip.open from public.island_parks ip where private.park_layout() = 'island'
    union all
    select pl.code, pl.groves, pl.open from public.places pl where private.park_layout() = 'province'
  )
  select jsonb_build_object(
    'place', k.code, 'groves', k.groves, 'open', k.open,
    'lanterns', count(p.id), 'trees', count(distinct (p.grove, p.slot % 50)) filter (where p.id is not null))
  from resolved r
  join park k on k.code = r.code
  left join public.pets p on p.park = k.code
  group by k.code, k.groves, k.open
$$;

create or replace function public.park_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  with counts as (
    select park, count(*) as lanterns, count(distinct (grove, slot % 50)) as trees
    from public.pets where park is not null group by park
  ), parks as (
    select ip.code, ip.open, ip.groves from public.island_parks ip where private.park_layout() = 'island'
    union all
    select pl.code, pl.open, pl.groves from public.places pl where private.park_layout() = 'province'
  )
  select jsonb_build_object(
    'layout', private.park_layout(),
    'parks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', p.code, 'open', p.open, 'groves', p.groves,
        'lanterns', coalesce(c.lanterns, 0), 'trees', coalesce(c.trees, 0)) order by p.code)
      from parks p left join counts c on c.park = p.code), '[]'::jsonb))
$$;

-- ---------------------------------------------------------------------------------------
-- 3. Owners' pets, with the park each hangs in now
-- ---------------------------------------------------------------------------------------

create or replace function public.list_pets_for(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', p.slug,
      'name', p.name,
      'species', p.species,
      'place', p.place_code,
      'visibility', p.visibility,
      'status', p.status,
      'role', case when p.owner_id = p_user then 'owner' else 'family' end,
      'photo', (
        select m.small_key from public.media m
        where m.pet_id = p.id and m.status in ('approved', 'pending') and not m.sensitive
        order by m.position
        limit 1),
      'park', p.park,
      'createdAt', p.created_at)
    order by p.owner_id = p_user desc, p.created_at desc), '[]'::jsonb)
  from public.pets p
  where p.status in ('published', 'pending', 'hidden')
    and (p.owner_id = p_user or exists (
      select 1 from public.family_members f
      where f.pet_id = p.id and f.user_id = p_user and f.accepted_at is not null))
$$;

revoke execute on function private.free_place(boolean, text, integer) from public, anon, authenticated;
