-- Alitaptap: two park layouts, and parks a moderator can close.
--
-- Province layout: one park per province or Metro Manila city, plus "all-islands" and "abroad".
-- Island layout: four parks, Luzon, Visayas, Mindanao, and "elsewhere" (abroad or no place).
--
-- Every public, published pet keeps a lantern in BOTH layouts at once (province_* and
-- island_*), so switching layouts is instant, reversible, and never moves anyone's lantern.
-- park/grove/slot stay what every read function uses: a copy of the active layout's lantern.
--
-- A closed park keeps its lanterns but takes no new ones. Pets that would hang there wait
-- (no lantern in that layout) and are hung, oldest first, when the park opens again.

-- ---------------------------------------------------------------------------------------
-- 1. Settings and the island parks
-- ---------------------------------------------------------------------------------------

create table public.site_settings (
  key text primary key check (key in ('park_layout')),
  value text not null,
  constraint site_settings_park_layout check (key <> 'park_layout' or value in ('province', 'island'))
);
alter table public.site_settings enable row level security;
insert into public.site_settings (key, value) values ('park_layout', 'province');

create function private.park_layout() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select value from public.site_settings where key = 'park_layout'), 'province')
$$;

create table public.island_parks (
  code text primary key check (code in ('luzon', 'visayas', 'mindanao', 'elsewhere')),
  name text not null,
  open boolean not null default true,
  groves integer not null default 1 check (groves >= 1),
  next_slot integer not null default 0 check (next_slot between 0 and 150)
);
alter table public.island_parks enable row level security;
insert into public.island_parks (code, name) values
  ('luzon', 'Luzon'),
  ('visayas', 'Visayas'),
  ('mindanao', 'Mindanao'),
  ('elsewhere', 'All islands & abroad');

alter table public.places add column open boolean not null default true;

-- The island park for a place: its island group, or "elsewhere" for abroad and no place.
create function private.island_park_of(p_place text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when island_group in ('luzon', 'visayas', 'mindanao') then island_group end
    from public.places where code = p_place), 'elsewhere')
$$;

-- ---------------------------------------------------------------------------------------
-- 2. A lantern per layout
-- ---------------------------------------------------------------------------------------

-- Moving lanterns around is not an edit by the family: updated_at ignores those columns.
create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_lantern constant text[] := array[
    'park', 'grove', 'slot', 'province_park', 'province_grove', 'province_slot',
    'island_park', 'island_grove', 'island_slot', 'updated_at'];
begin
  if (to_jsonb(new) - v_lantern) is distinct from (to_jsonb(old) - v_lantern) then
    new.updated_at := now();
  end if;
  return new;
end
$$;

drop trigger pets_sync_lantern on public.pets;

alter table public.pets
  -- park now holds an island park code too, so it can no longer point at places.
  drop constraint pets_park_fkey,
  add column province_park text references public.places (code),
  add column province_grove integer check (province_grove >= 0),
  add column province_slot integer check (province_slot between 0 and 149),
  add column island_park text references public.island_parks (code),
  add column island_grove integer check (island_grove >= 0),
  add column island_slot integer check (island_slot between 0 and 149),
  add constraint pets_province_lantern_all_or_nothing check (
    (province_park is null and province_grove is null and province_slot is null)
    or (province_park is not null and province_grove is not null and province_slot is not null)),
  add constraint pets_island_lantern_all_or_nothing check (
    (island_park is null and island_grove is null and island_slot is null)
    or (island_park is not null and island_grove is not null and island_slot is not null)),
  add constraint pets_province_lantern_unique unique (province_park, province_grove, province_slot),
  add constraint pets_island_lantern_unique unique (island_park, island_grove, island_slot);

-- Every lantern so far was hung in the province layout.
update public.pets set province_park = park, province_grove = grove, province_slot = slot
where park is not null;

-- Hangs a public, published pet in both layouts (or keeps its lanterns), takes the lanterns
-- down otherwise, and copies the active layout's lantern into park/grove/slot. Groves hold
-- 150 lanterns and the next opens when one fills; slots are never reused. A closed park
-- hangs nothing new: the pet waits without a lantern in that layout until it opens.
create or replace function private.sync_lantern() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_listed boolean := new.visibility = 'public' and new.status = 'published';
  v_target text;
  v_open boolean;
  v_groves integer;
  v_next integer;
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
      if v_next >= 150 then
        v_groves := v_groves + 1;
        v_next := 0;
      end if;
      update public.places set groves = v_groves, next_slot = v_next + 1 where code = v_target;
      new.province_park := v_target;
      new.province_grove := v_groves - 1;
      new.province_slot := v_next;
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
      if v_next >= 150 then
        v_groves := v_groves + 1;
        v_next := 0;
      end if;
      update public.island_parks set groves = v_groves, next_slot = v_next + 1 where code = v_target;
      new.island_park := v_target;
      new.island_grove := v_groves - 1;
      new.island_slot := v_next;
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

create trigger pets_sync_lantern
  before insert or update of visibility, status, place_code, park, grove, slot,
    province_park, province_grove, province_slot, island_park, island_grove, island_slot
  on public.pets
  for each row execute function private.sync_lantern();

-- Hang every existing public pet in its island park, oldest first.
do $$
declare
  r record;
begin
  for r in
    select id from public.pets
    where visibility = 'public' and status = 'published'
    order by created_at, id
  loop
    update public.pets set island_park = null where id = r.id;
  end loop;
end
$$;

create index pets_province_grove_idx on public.pets (province_park, province_grove) where province_park is not null;
create index pets_island_grove_idx on public.pets (island_park, island_grove) where island_park is not null;

-- ---------------------------------------------------------------------------------------
-- 3. Reading parks
-- ---------------------------------------------------------------------------------------

-- One park of the active layout. A province park asked for while the island layout is on
-- answers with its island park, so old links still land somewhere; the caller sees the
-- different code and follows it. A park of the other layout otherwise does not exist.
create or replace function public.get_park(p_place text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with resolved as (
    select private.park_layout() as layout,
      case when private.park_layout() = 'island' and exists (select 1 from public.places where code = p_place)
        then private.island_park_of(p_place) else p_place end as code
  )
  select case r.layout
    when 'island' then (
      select jsonb_build_object(
        'place', ip.code, 'groves', ip.groves, 'open', ip.open,
        'lanterns', (select count(*) from public.pets p where p.park = ip.code))
      from public.island_parks ip where ip.code = r.code)
    else (
      select jsonb_build_object(
        'place', pl.code, 'groves', pl.groves, 'open', pl.open,
        'lanterns', (select count(*) from public.pets p where p.park = pl.code))
      from public.places pl where pl.code = r.code)
  end
  from resolved r
$$;

-- The active layout and its parks, with lantern counts: for the home page and moderators.
create function public.park_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  with counts as (
    select park, count(*) as n from public.pets where park is not null group by park
  ), parks as (
    select ip.code, ip.open from public.island_parks ip where private.park_layout() = 'island'
    union all
    select pl.code, pl.open from public.places pl where private.park_layout() = 'province'
  )
  select jsonb_build_object(
    'layout', private.park_layout(),
    'parks', coalesce((
      select jsonb_agg(jsonb_build_object('code', p.code, 'open', p.open, 'lanterns', coalesce(c.n, 0)) order by p.code)
      from parks p left join counts c on c.park = p.code), '[]'::jsonb))
$$;

-- ---------------------------------------------------------------------------------------
-- 4. Moderator switches (service_role only; the Worker checks the moderator)
-- ---------------------------------------------------------------------------------------

create function public.set_park_layout(p_layout text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_layout not in ('province', 'island') then
    raise exception 'unknown layout %', p_layout using errcode = '22023';
  end if;
  update public.site_settings set value = p_layout where key = 'park_layout';
  -- The trigger copies the now-active layout's lantern into park/grove/slot.
  update public.pets set park = park
  where province_park is not null or island_park is not null or park is not null;
  return jsonb_build_object('layout', p_layout);
end
$$;

-- Null when no park has that code. Opening hangs the pets that waited, oldest first.
create function public.set_park_open(p_park text, p_open boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_island boolean;
  r record;
begin
  if exists (select 1 from public.places where code = p_park) then
    v_island := false;
    update public.places set open = p_open where code = p_park;
  elsif exists (select 1 from public.island_parks where code = p_park) then
    v_island := true;
    update public.island_parks set open = p_open where code = p_park;
  else
    return null;
  end if;

  if p_open then
    for r in
      select id from public.pets
      where visibility = 'public' and status = 'published'
        and case when v_island
          then island_park is null and private.island_park_of(place_code) = p_park
          else province_park is null and coalesce(place_code, 'all-islands') = p_park end
      order by created_at, id
    loop
      update public.pets set place_code = place_code where id = r.id;
    end loop;
  end if;
  return jsonb_build_object('code', p_park, 'open', p_open);
end
$$;

-- ---------------------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------------------

revoke execute on function
  private.park_layout(),
  private.island_park_of(text),
  public.park_list(),
  public.set_park_layout(text),
  public.set_park_open(text, boolean)
from public, anon, authenticated;

grant execute on function public.park_list() to anon, authenticated, service_role;
grant execute on function public.set_park_layout(text), public.set_park_open(text, boolean) to service_role;
