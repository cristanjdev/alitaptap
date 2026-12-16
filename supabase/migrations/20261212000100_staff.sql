-- Alitaptap: the staff side (the admin app at admin.alitaptap.workers.dev).
--
-- Two roles, decided by the admin Worker from its secrets: superadmins see and manage
-- everything; moderators only work the review queue. Every function here is for
-- service_role only, takes the acting staff member as p_actor {id, email, role}, and
-- writes its audit row in the same transaction as the change, so no change goes unrecorded.
--
-- The audit log is append-only: no update, delete or truncate, by anyone.

-- ---------------------------------------------------------------------------------------
-- 1. Audit log, blocked accounts
-- ---------------------------------------------------------------------------------------

create table public.admin_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- Not a foreign key: the record outlives the staff member's account.
  actor_id uuid,
  actor_email text not null,
  actor_role text not null check (actor_role in ('superadmin', 'moderator')),
  action text not null check (action ~ '^[a-z]+(\.[a-z_]+)+$'),
  target_type text check (target_type in ('pet', 'photo', 'message', 'account', 'park', 'settings', 'staff')),
  target_id text,
  details jsonb not null default '{}'::jsonb
);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from anon, authenticated;
create index admin_audit_target_idx on public.admin_audit (target_type, target_id, id desc);
create index admin_audit_action_idx on public.admin_audit (action, id desc);

create function private.audit_is_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'the audit log cannot be changed' using errcode = '42501';
end
$$;

create trigger admin_audit_no_change before update or delete on public.admin_audit
  for each row execute function private.audit_is_append_only();
create trigger admin_audit_no_truncate before truncate on public.admin_audit
  for each statement execute function private.audit_is_append_only();

create function private.audit(
  p_actor jsonb, p_action text, p_target_type text, p_target_id text, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_actor ->> 'email' is null or coalesce(p_actor ->> 'role', '') not in ('superadmin', 'moderator') then
    raise exception 'unknown staff member' using errcode = '42501';
  end if;
  insert into public.admin_audit (actor_id, actor_email, actor_role, action, target_type, target_id, details)
  values (
    nullif(p_actor ->> 'id', '')::uuid, lower(p_actor ->> 'email'), p_actor ->> 'role',
    p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end
$$;

-- An authenticator code works once: a code seen over someone's shoulder, or replayed from a
-- captured request, is refused within the minute it stays valid.
create table private.totp_used (
  email text not null,
  step bigint not null,
  used_at timestamptz not null default now(),
  primary key (email, step)
);

create function public.admin_claim_totp(p_email text, p_step bigint) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from private.totp_used where used_at < now() - interval '10 minutes';
  insert into private.totp_used (email, step) values (lower(p_email), p_step) on conflict do nothing;
  return found;
end
$$;

-- Superadmin-only functions check the role they are given, as a second lock behind the Worker.
create function private.require_superadmin(p_actor jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_actor ->> 'role' is distinct from 'superadmin' then
    raise exception 'superadmins only' using errcode = '42501';
  end if;
end
$$;

-- "a•••@gmail.com": enough to tell accounts apart, not enough to contact anyone.
create function private.mask_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select case when p_email is null or position('@' in p_email) = 0 then null
    else left(p_email, 1) || '•••' || substring(p_email from '@.*$') end
$$;

alter table public.profiles
  add column blocked_at timestamptz,
  add column blocked_reason text check (char_length(blocked_reason) <= 500);

create function private.is_blocked(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select blocked_at is not null from public.profiles where id = p_user), false)
$$;

-- For the public Worker: a blocked account cannot make, change or share memorials.
create function public.account_blocked(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_blocked(p_user)
$$;

-- The same rule in the database, should a call ever skip the Worker's check.
create function private.refuse_blocked_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_blocked(new.owner_id) then
    raise exception 'account blocked' using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger pets_refuse_blocked_owner before insert on public.pets
  for each row execute function private.refuse_blocked_owner();

-- ---------------------------------------------------------------------------------------
-- 2. Numbers
-- ---------------------------------------------------------------------------------------

-- Totals now, and per Manila day for the last p_days days (7 to 90).
create function public.admin_stats(p_days integer default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  with span as (
    select least(greatest(coalesce(p_days, 30), 7), 90) as n
  ), days as (
    select (private.manila_today() - g)::date as day
    from span, generate_series(0, (select n from span) - 1) g
  ), per_day as (
    select d.day,
      (select count(*) from public.pets p
        where (p.created_at at time zone 'Asia/Manila')::date = d.day and p.status <> 'removed') as memorials,
      (select count(*) from auth.users u where (u.created_at at time zone 'Asia/Manila')::date = d.day) as accounts,
      (select coalesce(sum(c.count), 0) from public.light_counts c where c.day = d.day) as lights,
      (select count(*) from public.tributes t
        where t.type = 'message' and (t.created_at at time zone 'Asia/Manila')::date = d.day) as messages,
      (select count(*) from public.events e
        where e.name in ('share_messenger', 'share_native', 'copy_link', 'qr_download')
          and (e.created_at at time zone 'Asia/Manila')::date = d.day) as shares
    from days d
  )
  select jsonb_build_object(
    'days', (select jsonb_agg(day order by day) from per_day),
    'series', jsonb_build_object(
      'memorials', (select jsonb_agg(memorials order by day) from per_day),
      'accounts', (select jsonb_agg(accounts order by day) from per_day),
      'lights', (select jsonb_agg(lights order by day) from per_day),
      'messages', (select jsonb_agg(messages order by day) from per_day),
      'shares', (select jsonb_agg(shares order by day) from per_day)),
    'totals', jsonb_build_object(
      'memorials', (select count(*) from public.pets where status <> 'removed'),
      'published', (select count(*) from public.pets where status = 'published'),
      'pending', (select count(*) from public.pets where status = 'pending'),
      'hidden', (select count(*) from public.pets where status = 'hidden'),
      'public', (select count(*) from public.pets where status = 'published' and visibility = 'public'),
      'unlisted', (select count(*) from public.pets where status = 'published' and visibility = 'unlisted'),
      'familyOnly', (select count(*) from public.pets where status = 'published' and visibility = 'family'),
      'accounts', (select count(*) from auth.users),
      'blocked', (select count(*) from public.profiles where blocked_at is not null),
      'lights', (select coalesce(sum(count), 0) from public.light_counts),
      'sampaguita', (select count(*) from public.tributes where type = 'offering' and offering = 'sampaguita'),
      'favourite', (select count(*) from public.tributes where type = 'offering' and offering = 'favourite'),
      'messages', (select count(*) from public.tributes where type = 'message' and status = 'visible'),
      'heldMessages', (select count(*) from public.tributes where type = 'message' and status = 'held'),
      'shares', (select count(*) from public.events
        where name in ('share_messenger', 'share_native', 'copy_link', 'qr_download')),
      'reminders', (select count(*) from public.reminders),
      'openReports', (select count(*) from public.reports where status = 'open'),
      'heldPhotos', (select count(*) from public.media where status = 'pending'),
      'parkLayout', private.park_layout(),
      'closedParks', (
        select count(*) from (
          select code from public.places where not open and private.park_layout() = 'province'
          union all
          select code from public.island_parks where not open and private.park_layout() = 'island') c)))
$$;

-- ---------------------------------------------------------------------------------------
-- 3. Memorials
-- ---------------------------------------------------------------------------------------

-- Newest first, a page at a time: pass the last item's createdAt and id to get the next.
create function public.admin_memorials(
  p_query text default null, p_status text default null, p_visibility text default null,
  p_place text default null, p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 50)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as (
    select nullif(lower(btrim(coalesce(p_query, ''))), '') as term,
      least(greatest(coalesce(p_limit, 50), 1), 100) as n
  ), page as (
    select p.*
    from public.pets p, q
    where p.status <> 'removed'
      and (p_status is null or p.status = p_status)
      and (p_visibility is null or p.visibility = p_visibility)
      and (p_place is null or p.place_code = p_place)
      and (q.term is null or strpos(lower(p.name), q.term) > 0 or p.slug = q.term)
      and (p_before_at is null or (p.created_at, p.id) < (p_before_at, p_before_id))
    order by p.created_at desc, p.id desc
    limit (select n + 1 from q)
  ), shown as (
    select * from page order by created_at desc, id desc limit (select n from q)
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'slug', s.slug, 'name', s.name, 'species', s.species, 'place', s.place_code,
        'status', s.status, 'visibility', s.visibility, 'createdAt', s.created_at,
        'owner', jsonb_build_object('id', s.owner_id, 'email', private.mask_email(u.email),
          'blocked', private.is_blocked(s.owner_id)),
        'photo', (select m.small_key from public.media m where m.pet_id = s.id order by m.position limit 1),
        'lights', (select coalesce(sum(c.count), 0) from public.light_counts c where c.pet_id = s.id),
        'messages', (select count(*) from public.tributes t where t.pet_id = s.id and t.type = 'message' and t.status = 'visible'),
        'openReports', (select count(*) from public.reports r where r.pet_id = s.id and r.status = 'open'))
        order by s.created_at desc, s.id desc)
      from shown s left join auth.users u on u.id = s.owner_id), '[]'::jsonb),
    'next', (
      select case when (select count(*) from page) > (select n from q)
        then (select jsonb_build_object('at', l.created_at, 'id', l.id)
              from shown l order by l.created_at, l.id limit 1) end))
$$;

create function public.admin_memorial(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'slug', p.slug, 'name', p.name, 'species', p.species, 'breed', p.breed,
    'place', p.place_code, 'born', p.born, 'passed', p.passed, 'adopted', p.adopted, 'story', p.story,
    'status', p.status, 'visibility', p.visibility, 'createdAt', p.created_at, 'updatedAt', p.updated_at,
    'lantern', case when p.park is not null
      then jsonb_build_object('place', p.park, 'grove', p.grove, 'slot', p.slot) end,
    'owner', jsonb_build_object('id', p.owner_id, 'email', private.mask_email(u.email),
      'blocked', private.is_blocked(p.owner_id)),
    'photo', (
      select jsonb_build_object('id', m.id, 'small', m.small_key, 'large', m.large_key, 'status', m.status,
        'sensitive', m.sensitive, 'reported', m.reported)
      from public.media m where m.pet_id = p.id order by m.position limit 1),
    'counts', jsonb_build_object(
      'lights', (select coalesce(sum(c.count), 0) from public.light_counts c where c.pet_id = p.id),
      'sampaguita', (select count(*) from public.tributes t where t.pet_id = p.id and t.type = 'offering' and t.offering = 'sampaguita'),
      'favourite', (select count(*) from public.tributes t where t.pet_id = p.id and t.type = 'offering' and t.offering = 'favourite'),
      'messages', (select count(*) from public.tributes t where t.pet_id = p.id and t.type = 'message' and t.status = 'visible'),
      'family', (select count(*) from public.family_members f where f.pet_id = p.id and f.user_id is not null),
      'reminders', (select count(*) from public.reminders r where r.pet_id = p.id)),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'text', t.body, 'status', t.status,
        'holdReason', t.hold_reason, 'createdAt', t.created_at) order by t.created_at desc)
      from (select * from public.tributes t where t.pet_id = p.id and t.type = 'message'
            order by t.created_at desc limit 50) t), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'target', r.target_type, 'reason', r.reason,
        'details', r.details, 'status', r.status, 'createdAt', r.created_at) order by r.created_at desc)
      from (select * from public.reports r where r.pet_id = p.id order by r.created_at desc limit 50) r), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'actor', a.actor_email, 'action', a.action,
        'details', a.details) order by a.id desc)
      from (select * from public.admin_audit a where a.target_type = 'pet' and a.target_id = p.id::text
            order by a.id desc limit 20) a), '[]'::jsonb))
  from public.pets p left join auth.users u on u.id = p.owner_id
  where p.id = p_id and p.status <> 'removed'
$$;

-- Take down (hidden), restore or publish (published), or change who can see it.
create function public.admin_update_memorial(
  p_actor jsonb, p_id uuid, p_status text default null, p_visibility text default null, p_reason text default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet public.pets;
  v_after public.pets;
begin
  perform private.require_superadmin(p_actor);
  if p_status is not null and p_status not in ('published', 'hidden') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  if p_visibility is not null and p_visibility not in ('public', 'unlisted', 'family') then
    raise exception 'bad visibility' using errcode = '22023';
  end if;
  select * into v_pet from public.pets where id = p_id and status <> 'removed' for update;
  if not found then
    return null;
  end if;
  update public.pets set
    status = coalesce(p_status, status),
    visibility = coalesce(p_visibility, visibility)
  where id = p_id
  returning * into v_after;
  if p_status = 'hidden' and v_pet.status <> 'hidden' then
    update public.reports set status = 'removed', resolved_at = now(), reviewer_id = nullif(p_actor ->> 'id', '')::uuid
    where pet_id = p_id and target_type = 'pet' and status = 'open';
  end if;
  perform private.audit(p_actor, 'memorial.update', 'pet', p_id::text, jsonb_build_object(
    'slug', v_pet.slug, 'name', v_pet.name, 'reason', nullif(btrim(coalesce(p_reason, '')), ''),
    'before', jsonb_build_object('status', v_pet.status, 'visibility', v_pet.visibility),
    'after', jsonb_build_object('status', v_after.status, 'visibility', v_after.visibility)));
  return jsonb_build_object('status', v_after.status, 'visibility', v_after.visibility);
end
$$;

-- Deletes the memorial and everything on it; returns the photo files for the Worker to delete.
create function public.admin_delete_memorial(p_actor jsonb, p_id uuid, p_reason text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet public.pets;
  v_purge text[];
begin
  perform private.require_superadmin(p_actor);
  select * into v_pet from public.pets where id = p_id and status <> 'removed' for update;
  if not found then
    return null;
  end if;
  select coalesce(array_agg(k), '{}') into v_purge
  from public.media m, unnest(private.media_keys(m)) k
  where m.pet_id = p_id;
  delete from public.pets where id = p_id;
  perform private.audit(p_actor, 'memorial.delete', 'pet', p_id::text, jsonb_build_object(
    'slug', v_pet.slug, 'name', v_pet.name, 'owner', v_pet.owner_id,
    'reason', nullif(btrim(coalesce(p_reason, '')), ''), 'photoFiles', cardinality(v_purge)));
  return jsonb_build_object('purge', to_jsonb(v_purge));
end
$$;

-- ---------------------------------------------------------------------------------------
-- 4. Accounts
-- ---------------------------------------------------------------------------------------

-- Emails come back masked. The search matches the whole address, so knowing an address is
-- enough to find its account without seeing anyone else's.
create function public.admin_accounts(
  p_query text default null, p_blocked boolean default null,
  p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 50)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as (
    select nullif(lower(btrim(coalesce(p_query, ''))), '') as term,
      least(greatest(coalesce(p_limit, 50), 1), 100) as n
  ), page as (
    select u.id, u.email, u.created_at, u.last_sign_in_at, pr.blocked_at
    from auth.users u left join public.profiles pr on pr.id = u.id, q
    where (q.term is null or strpos(lower(u.email), q.term) > 0 or u.id::text = q.term)
      and (p_blocked is null or (pr.blocked_at is not null) = p_blocked)
      and (p_before_at is null or (u.created_at, u.id) < (p_before_at, p_before_id))
    order by u.created_at desc, u.id desc
    limit (select n + 1 from q)
  ), shown as (
    select * from page order by created_at desc, id desc limit (select n from q)
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'email', private.mask_email(s.email), 'createdAt', s.created_at,
        'lastSignInAt', s.last_sign_in_at, 'blocked', s.blocked_at is not null,
        'memorials', (select count(*) from public.pets p where p.owner_id = s.id and p.status <> 'removed'),
        'familyOf', (select count(*) from public.family_members f join public.pets p on p.id = f.pet_id
          where f.user_id = s.id and p.owner_id <> s.id))
        order by s.created_at desc, s.id desc)
      from shown s), '[]'::jsonb),
    'next', (
      select case when (select count(*) from page) > (select n from q)
        then (select jsonb_build_object('at', l.created_at, 'id', l.id)
              from shown l order by l.created_at, l.id limit 1) end))
$$;

create function public.admin_account(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', u.id, 'email', private.mask_email(u.email), 'createdAt', u.created_at,
    'lastSignInAt', u.last_sign_in_at,
    'blocked', case when pr.blocked_at is not null
      then jsonb_build_object('at', pr.blocked_at, 'reason', pr.blocked_reason) end,
    'memorials', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'slug', p.slug, 'name', p.name, 'species', p.species,
        'status', p.status, 'visibility', p.visibility, 'createdAt', p.created_at) order by p.created_at desc)
      from public.pets p where p.owner_id = u.id and p.status <> 'removed'), '[]'::jsonb),
    'familyOf', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'slug', p.slug, 'name', p.name,
        'joinedAt', f.accepted_at) order by f.accepted_at desc)
      from public.family_members f join public.pets p on p.id = f.pet_id
      where f.user_id = u.id and p.owner_id <> u.id), '[]'::jsonb),
    'reminders', (select count(*) from public.reminders r where r.user_id = u.id),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'actor', a.actor_email, 'action', a.action,
        'details', a.details) order by a.id desc)
      from (select * from public.admin_audit a where a.target_type = 'account' and a.target_id = u.id::text
            order by a.id desc limit 20) a), '[]'::jsonb))
  from auth.users u left join public.profiles pr on pr.id = u.id
  where u.id = p_id
$$;

-- The full address, for contacting the owner. Every look is recorded, with the reason given.
create function public.admin_reveal_email(p_actor jsonb, p_id uuid, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text;
begin
  perform private.require_superadmin(p_actor);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  select email into v_email from auth.users where id = p_id;
  if not found then
    return null;
  end if;
  perform private.audit(p_actor, 'account.reveal_email', 'account', p_id::text,
    jsonb_build_object('reason', btrim(p_reason)));
  return jsonb_build_object('email', v_email);
end
$$;

create function public.admin_set_blocked(p_actor jsonb, p_id uuid, p_blocked boolean, p_reason text default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.require_superadmin(p_actor);
  if not exists (select 1 from auth.users where id = p_id) then
    return null;
  end if;
  insert into public.profiles (id) values (p_id) on conflict (id) do nothing;
  update public.profiles set
    blocked_at = case when p_blocked then coalesce(blocked_at, now()) end,
    blocked_reason = case when p_blocked then nullif(btrim(coalesce(p_reason, '')), '') end
  where id = p_id;
  perform private.audit(p_actor, case when p_blocked then 'account.block' else 'account.unblock' end,
    'account', p_id::text, jsonb_build_object('reason', nullif(btrim(coalesce(p_reason, '')), '')));
  return jsonb_build_object('blocked', p_blocked);
end
$$;

-- Deletes everything the account made. The Worker then deletes the sign-in account itself
-- through Supabase Auth, which removes the profile, family links and reminders with it.
create function public.admin_delete_account(p_actor jsonb, p_id uuid, p_reason text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text;
  v_pets integer;
  v_purge text[];
begin
  perform private.require_superadmin(p_actor);
  select email into v_email from auth.users where id = p_id;
  if not found then
    return null;
  end if;
  select coalesce(array_agg(k), '{}') into v_purge
  from public.pets p join public.media m on m.pet_id = p.id, unnest(private.media_keys(m)) k
  where p.owner_id = p_id;
  delete from public.pets where owner_id = p_id;
  get diagnostics v_pets = row_count;
  delete from public.reminders where user_id = p_id;
  delete from public.family_members where user_id = p_id;
  perform private.audit(p_actor, 'account.delete', 'account', p_id::text, jsonb_build_object(
    'email', private.mask_email(v_email), 'memorials', v_pets, 'photoFiles', cardinality(v_purge),
    'reason', nullif(btrim(coalesce(p_reason, '')), '')));
  return jsonb_build_object('purge', to_jsonb(v_purge), 'memorials', v_pets);
end
$$;

-- ---------------------------------------------------------------------------------------
-- 5. Review queue and parks, now recorded
-- ---------------------------------------------------------------------------------------

create function public.admin_review(p_actor jsonb, p_target text, p_id uuid, p_decision text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_pet text;
begin
  if coalesce(p_actor ->> 'role', '') not in ('superadmin', 'moderator') then
    raise exception 'staff only' using errcode = '42501';
  end if;
  v_pet := case p_target
    when 'pet' then p_id::text
    when 'photo' then (select pet_id::text from public.media where id = p_id)
    when 'message' then (select pet_id::text from public.tributes where id = p_id) end;
  v_result := public.review_item(nullif(p_actor ->> 'id', '')::uuid, p_target, p_id, p_decision);
  if v_result ? 'error' then
    return v_result;
  end if;
  perform private.audit(p_actor, 'review.' || p_decision,
    case p_target when 'pet' then 'pet' when 'photo' then 'photo' else 'message' end,
    p_id::text, jsonb_build_object('pet', v_pet));
  return v_result;
end
$$;

create function public.admin_set_park_layout(p_actor jsonb, p_layout text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_before text := private.park_layout();
  v_result jsonb;
begin
  perform private.require_superadmin(p_actor);
  v_result := public.set_park_layout(p_layout);
  perform private.audit(p_actor, 'parks.layout', 'settings', 'park_layout',
    jsonb_build_object('before', v_before, 'after', p_layout));
  return v_result;
end
$$;

create function public.admin_set_park_open(p_actor jsonb, p_park text, p_open boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.require_superadmin(p_actor);
  v_result := public.set_park_open(p_park, p_open);
  if v_result is not null then
    perform private.audit(p_actor, case when p_open then 'parks.open' else 'parks.close' end, 'park', p_park);
  end if;
  return v_result;
end
$$;

-- Sign-ins, sign-outs and other staff events with no change of their own.
create function public.admin_record(p_actor jsonb, p_action text, p_details jsonb default '{}'::jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_action not like 'staff.%' then
    raise exception 'only staff events' using errcode = '22023';
  end if;
  perform private.audit(p_actor, p_action, 'staff', p_actor ->> 'id', p_details);
end
$$;

-- Newest first; filter by action prefix ("account." or "review.") or by one target.
create function public.admin_audit_log(
  p_action text default null, p_target_type text default null, p_target_id text default null,
  p_before_id bigint default null, p_limit integer default 50)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with q as (select least(greatest(coalesce(p_limit, 50), 1), 200) as n),
  page as (
    select a.* from public.admin_audit a, q
    where (p_action is null or a.action like p_action || '%')
      and (p_target_type is null or a.target_type = p_target_type)
      and (p_target_id is null or a.target_id = p_target_id)
      and (p_before_id is null or a.id < p_before_id)
    order by a.id desc
    limit (select n + 1 from q)
  ), shown as (select * from page order by id desc limit (select n from q))
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'at', s.at, 'actor', s.actor_email, 'role', s.actor_role,
        'action', s.action, 'targetType', s.target_type, 'targetId', s.target_id, 'details', s.details)
        order by s.id desc)
      from shown s), '[]'::jsonb),
    'next', (select case when (select count(*) from page) > (select n from q) then (select min(id) from shown) end))
$$;

-- ---------------------------------------------------------------------------------------
-- 6. Grants: service_role only
-- ---------------------------------------------------------------------------------------

revoke execute on function
  private.audit(jsonb, text, text, text, jsonb),
  private.require_superadmin(jsonb),
  private.mask_email(text),
  private.is_blocked(uuid),
  public.account_blocked(uuid),
  public.admin_stats(integer),
  public.admin_memorials(text, text, text, text, timestamptz, uuid, integer),
  public.admin_memorial(uuid),
  public.admin_update_memorial(jsonb, uuid, text, text, text),
  public.admin_delete_memorial(jsonb, uuid, text),
  public.admin_accounts(text, boolean, timestamptz, uuid, integer),
  public.admin_account(uuid),
  public.admin_reveal_email(jsonb, uuid, text),
  public.admin_set_blocked(jsonb, uuid, boolean, text),
  public.admin_delete_account(jsonb, uuid, text),
  public.admin_review(jsonb, text, uuid, text),
  public.admin_set_park_layout(jsonb, text),
  public.admin_set_park_open(jsonb, text, boolean),
  public.admin_record(jsonb, text, jsonb),
  public.admin_audit_log(text, text, text, bigint, integer),
  public.admin_claim_totp(text, bigint)
from public, anon, authenticated;

grant execute on function
  public.account_blocked(uuid),
  public.admin_stats(integer),
  public.admin_memorials(text, text, text, text, timestamptz, uuid, integer),
  public.admin_memorial(uuid),
  public.admin_update_memorial(jsonb, uuid, text, text, text),
  public.admin_delete_memorial(jsonb, uuid, text),
  public.admin_accounts(text, boolean, timestamptz, uuid, integer),
  public.admin_account(uuid),
  public.admin_reveal_email(jsonb, uuid, text),
  public.admin_set_blocked(jsonb, uuid, boolean, text),
  public.admin_delete_account(jsonb, uuid, text),
  public.admin_review(jsonb, text, uuid, text),
  public.admin_set_park_layout(jsonb, text),
  public.admin_set_park_open(jsonb, text, boolean),
  public.admin_record(jsonb, text, jsonb),
  public.admin_audit_log(text, text, text, bigint, integer),
  public.admin_claim_totp(text, bigint)
to service_role;
