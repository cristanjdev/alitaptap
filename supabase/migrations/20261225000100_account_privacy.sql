-- Alitaptap: two account changes.
--   1. Staff search finds an account by its whole email address or id, never by part of one.
--      Matching parts let anyone on staff work out a masked address letter by letter, without
--      the recorded "reveal" step.
--   2. People can delete their own account.

-- The same function as in 20261212000100_staff.sql, except for the email match.
create or replace function public.admin_accounts(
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
    where (q.term is null or lower(u.email) = q.term or u.id::text = q.term)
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

-- Everything the account made, and its links to other people's memorials. The Worker then
-- deletes the photo files and, through Supabase Auth, the sign-in itself. Safe to run again if
-- that last step fails. Reports that moderators already decided stay on record without the
-- memorial, as in public.delete_memorial().
create function public.delete_account(p_user uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_slugs text[];
  v_purge text[];
begin
  perform 1 from public.pets where owner_id = p_user for update;
  select coalesce(array_agg(slug), '{}') into v_slugs from public.pets where owner_id = p_user;
  select coalesce(array_agg(k), '{}') into v_purge
  from public.pets p join public.media m on m.pet_id = p.id, unnest(private.media_keys(m)) k
  where p.owner_id = p_user;
  delete from public.reports r using public.pets p
    where p.id = r.pet_id and p.owner_id = p_user and r.status = 'open';
  delete from public.pets where owner_id = p_user;
  delete from public.reminders where user_id = p_user;
  delete from public.family_members where user_id = p_user;
  return jsonb_build_object('purge', to_jsonb(v_purge), 'slugs', to_jsonb(v_slugs));
end
$$;

revoke execute on function public.delete_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_account(uuid) to service_role;
