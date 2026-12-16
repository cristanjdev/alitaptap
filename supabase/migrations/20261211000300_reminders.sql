-- Alitaptap: date reminders by email (plan: reminders table, "opt-in only, with proof of
-- consent"; phase 2, email first and SMS later).
--
-- The owner or a family member turns reminders on for a memorial, for themselves. They get
-- one email on each of the memorial's marked dates (the family chose those dates), sent by
-- the Worker each morning in Manila. Which dates are due is worked out on the day from the
-- pet's dates, with the same rules as "dates today", so changing a date needs no upkeep.
-- The address is read from auth.users at send time: no copy is kept here.

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  channel text not null default 'email' check (channel in ('email')),
  lang text not null default 'en' check (lang in ('en', 'fil')),
  -- Proof of consent: when, and the exact words the person agreed to.
  consented_at timestamptz not null default now(),
  consent_text text not null check (char_length(consent_text) between 1 and 500),
  -- Manila day of the last reminder sent: at most one email a day per reminder.
  last_sent_on date,
  created_at timestamptz not null default now(),
  unique (pet_id, user_id, channel)
);

create index reminders_user_idx on public.reminders (user_id);

alter table public.reminders enable row level security;
revoke all on public.reminders from anon, authenticated;

-- Whoever leaves the family, or is removed, stops getting its reminders.
create function private.drop_family_reminders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.user_id is not null then
    delete from public.reminders where pet_id = old.pet_id and user_id = old.user_id;
  end if;
  return old;
end
$$;

create trigger family_members_drop_reminders
  after delete on public.family_members
  for each row execute function private.drop_family_reminders();

-- The owner or an accepted family member: who may have reminders for a pet.
create function private.is_family(p_pet uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pets where id = p_pet and owner_id = p_user)
      or exists (select 1 from public.family_members
                 where pet_id = p_pet and user_id = p_user and accepted_at is not null);
$$;

-- The dates a reminder is for on a day. Undas is one reminder, on 1 November.
create function private.reminder_kinds(p_pet public.pets, p_day date) returns text[]
language sql immutable set search_path = '' as $$
  select array(
    select k from unnest(private.memorial_date_kinds(p_pet.born, p_pet.passed, p_pet.adopted, p_pet.marked_dates, p_day)) k
    where not (k = 'undas' and extract(day from p_day) = 2)
  );
$$;

-- {on} for the owner or family; null for anyone else.
create function public.reminder_for(p_user uuid, p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', exists (
    select 1 from public.reminders r where r.pet_id = p.id and r.user_id = p_user and r.channel = 'email'))
  from public.pets p
  where p.slug = p_slug and private.is_family(p.id, p_user);
$$;

-- Turns the caller's own email reminders on (recording consent) or off. Null if not family.
create function public.set_reminder(p_user uuid, p_slug text, p_on boolean, p_lang text, p_consent text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pet uuid;
begin
  select id into v_pet from public.pets where slug = p_slug;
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

-- The reminders to send on a Manila day, not yet sent that day, for people still in the family.
create function public.due_reminders(p_day date, p_limit integer default 100) returns jsonb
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
      and (r.last_sent_on is null or r.last_sent_on < p_day)
      and u.email is not null
      and cardinality(private.reminder_kinds(p, p_day)) > 0
      and private.is_family(p.id, r.user_id)
    order by r.id
    limit least(greatest(p_limit, 1), 100)
  ) due;
$$;

create function public.mark_reminders_sent(p_ids uuid[], p_day date) returns integer
language sql security definer set search_path = '' as $$
  with done as (
    update public.reminders set last_sent_on = p_day
    where id = any (p_ids) and (last_sent_on is null or last_sent_on < p_day)
    returning 1
  )
  select count(*)::integer from done;
$$;

-- For the stop link in each email (the Worker checks the link's signature first).
create function public.reminder_info(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', p.slug, 'name', p.name)
  from public.reminders r join public.pets p on p.id = r.pet_id
  where r.id = p_id;
$$;

create function public.stop_reminder(p_id uuid) returns boolean
language sql security definer set search_path = '' as $$
  with gone as (delete from public.reminders where id = p_id returning 1)
  select exists (select 1 from gone);
$$;

-- For "Download my data": every reminder the person turned on, with its consent.
create function public.reminders_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'memorial', p.slug,
    'name', p.name,
    'channel', r.channel,
    'language', r.lang,
    'consentedAt', r.consented_at,
    'consentText', r.consent_text,
    'lastSentOn', r.last_sent_on
  ) order by r.created_at), '[]'::jsonb)
  from public.reminders r join public.pets p on p.id = r.pet_id
  where r.user_id = p_user;
$$;

revoke execute on function private.drop_family_reminders() from public;
revoke execute on function private.is_family(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.reminder_kinds(public.pets, date) from public, anon, authenticated;

revoke execute on function public.reminder_for(uuid, text) from public, anon, authenticated;
revoke execute on function public.set_reminder(uuid, text, boolean, text, text) from public, anon, authenticated;
revoke execute on function public.due_reminders(date, integer) from public, anon, authenticated;
revoke execute on function public.mark_reminders_sent(uuid[], date) from public, anon, authenticated;
revoke execute on function public.reminder_info(uuid) from public, anon, authenticated;
revoke execute on function public.stop_reminder(uuid) from public, anon, authenticated;
revoke execute on function public.reminders_of(uuid) from public, anon, authenticated;

grant execute on function public.reminder_for(uuid, text) to service_role;
grant execute on function public.set_reminder(uuid, text, boolean, text, text) to service_role;
grant execute on function public.due_reminders(date, integer) to service_role;
grant execute on function public.mark_reminders_sent(uuid[], date) to service_role;
grant execute on function public.reminder_info(uuid) to service_role;
grant execute on function public.stop_reminder(uuid) to service_role;
grant execute on function public.reminders_of(uuid) to service_role;
