-- Inviting family (plan: family_members, "who can open a family-only memorial").
--
-- The owner types a relative's email and gets a link to send them (by Messenger, say): the
-- site sends no email of its own. The link works only for someone signed in with that
-- email, for 14 days. Once joined, family open a family-only memorial, see it while it is
-- held or taken down, and hide messages; only the owner changes or deletes it.
--
-- The Worker makes each link's random token and keeps only its SHA-256 here, so the table
-- never holds a working link.

alter table public.family_members
  add column token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  add column expires_at timestamptz;

-- One invitation per email per pet. Emails are stored lowercase by the Worker.
create unique index family_members_pet_email on public.family_members (pet_id, email);

-- ---------------------------------------------------------------------------------------
-- 1. The owner's family list
-- ---------------------------------------------------------------------------------------

-- Null when p_owner does not own the memorial. Oldest invitation first.
create function public.family_for(p_owner uuid, p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p.id is null then null else coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'email', coalesce(f.email, u.email),
        'joined', f.accepted_at is not null,
        'invitedAt', f.invited_at,
        'acceptedAt', f.accepted_at,
        'expiresAt', f.expires_at)
      order by f.invited_at)
    from public.family_members f
    left join auth.users u on u.id = f.user_id
    where f.pet_id = p.id), '[]'::jsonb) end
  from (select null) one
  left join public.pets p on p.slug = p_slug and p.owner_id = p_owner and p.status <> 'removed'
$$;

-- A new invitation, or a fresh link for one not yet accepted (the old link stops working).
-- Returns {id} or {error}: not_found, self (the owner's own email), already_family, limit
-- (20 people per memorial).
create function public.invite_family(
  p_owner uuid, p_slug text, p_email text, p_token_hash text, p_expires timestamptz)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pet uuid;
  v_member public.family_members;
begin
  select id into v_pet from public.pets
  where slug = p_slug and owner_id = p_owner and status <> 'removed'
  for update;
  if v_pet is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  if exists (select 1 from auth.users u where u.id = p_owner and lower(u.email) = lower(p_email)) then
    return jsonb_build_object('error', 'self');
  end if;
  select * into v_member from public.family_members
  where pet_id = v_pet and email = lower(p_email);
  if v_member.id is not null then
    if v_member.accepted_at is not null then
      return jsonb_build_object('error', 'already_family');
    end if;
    update public.family_members
    set token_hash = p_token_hash, expires_at = p_expires, invited_at = now(), invited_by = p_owner
    where id = v_member.id;
    return jsonb_build_object('id', v_member.id);
  end if;
  if (select count(*) from public.family_members where pet_id = v_pet) >= 20 then
    return jsonb_build_object('error', 'limit');
  end if;
  insert into public.family_members (pet_id, email, invited_by, token_hash, expires_at)
  values (v_pet, lower(p_email), p_owner, p_token_hash, p_expires)
  returning * into v_member;
  return jsonb_build_object('id', v_member.id);
end
$$;

-- The owner removes someone, or cancels an invitation. False when it isn't theirs.
create function public.remove_family(p_owner uuid, p_member uuid) returns boolean
language sql volatile security definer set search_path = '' as $$
  with gone as (
    delete from public.family_members f
    using public.pets p
    where f.id = p_member and p.id = f.pet_id and p.owner_id = p_owner
    returning f.id)
  select exists (select 1 from gone)
$$;

-- A family member leaves a memorial. False when they weren't on it.
create function public.leave_family(p_user uuid, p_slug text) returns boolean
language sql volatile security definer set search_path = '' as $$
  with gone as (
    delete from public.family_members f
    using public.pets p
    where p.slug = p_slug and f.pet_id = p.id and f.user_id = p_user
    returning f.id)
  select exists (select 1 from gone)
$$;

-- ---------------------------------------------------------------------------------------
-- 2. Opening and accepting an invitation
-- ---------------------------------------------------------------------------------------

-- What the invitation page shows. Null for an unknown link. The email is the one the link
-- is for: the Worker shows it masked to anyone but its owner.
create function public.invite_info(p_token_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', p.slug,
    'name', p.name,
    'species', p.species,
    'email', f.email,
    'joined', f.accepted_at is not null,
    'expired', f.accepted_at is null and f.expires_at < now())
  from public.family_members f
  join public.pets p on p.id = f.pet_id and p.status <> 'removed'
  where f.token_hash = p_token_hash
$$;

-- Returns {slug} or {error}: not_found, expired, wrong_email. Accepting twice is fine.
create function public.accept_invite(p_token_hash text, p_user uuid, p_email text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_member public.family_members;
  v_slug text;
begin
  select f.* into v_member from public.family_members f
  join public.pets p on p.id = f.pet_id and p.status <> 'removed'
  where f.token_hash = p_token_hash
  for update of f;
  if v_member.id is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  select slug into v_slug from public.pets where id = v_member.pet_id;
  if v_member.accepted_at is not null then
    return case when v_member.user_id = p_user
      then jsonb_build_object('slug', v_slug)
      else jsonb_build_object('error', 'wrong_email') end;
  end if;
  if v_member.expires_at < now() then
    return jsonb_build_object('error', 'expired');
  end if;
  if v_member.email is distinct from lower(p_email) then
    return jsonb_build_object('error', 'wrong_email');
  end if;
  -- Already family by another invitation: this one is spent.
  if exists (select 1 from public.family_members where pet_id = v_member.pet_id and user_id = p_user) then
    delete from public.family_members where id = v_member.id;
    return jsonb_build_object('slug', v_slug);
  end if;
  update public.family_members set user_id = p_user, accepted_at = now() where id = v_member.id;
  return jsonb_build_object('slug', v_slug);
end
$$;

-- ---------------------------------------------------------------------------------------
-- 3. "Your memorials" lists the memorials you are family on too, after your own.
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
      'createdAt', p.created_at)
    order by p.owner_id = p_user desc, p.created_at desc), '[]'::jsonb)
  from public.pets p
  where p.status in ('published', 'pending', 'hidden')
    and (p.owner_id = p_user or exists (
      select 1 from public.family_members f
      where f.pet_id = p.id and f.user_id = p_user and f.accepted_at is not null))
$$;

-- ---------------------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------------------

revoke execute on function
  public.family_for(uuid, text),
  public.invite_family(uuid, text, text, text, timestamptz),
  public.remove_family(uuid, uuid),
  public.leave_family(uuid, text),
  public.invite_info(text),
  public.accept_invite(text, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.family_for(uuid, text),
  public.invite_family(uuid, text, text, text, timestamptz),
  public.remove_family(uuid, uuid),
  public.leave_family(uuid, text),
  public.invite_info(text),
  public.accept_invite(text, uuid, text)
to service_role;
