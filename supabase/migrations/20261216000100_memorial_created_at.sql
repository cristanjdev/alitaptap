-- Expose each memorial's creation timestamp (`createdAt`) in private.memorial_view
-- so the share card panel can show when the memorial was created in Alitaptap.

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
    'sex', p.sex,
    'place', p.place_code,
    'born', p.born,
    'passed', p.passed,
    'bornYear', p.born_year,
    'passedYear', p.passed_year,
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
    'hidden', p.status = 'hidden',
    'createdAt', p.created_at);
end
$$;
