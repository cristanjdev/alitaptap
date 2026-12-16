-- "Pumanaw" is "passed away" in Filipino, not a different wording. The page now says
-- "Passed away" in English and "Pumanaw" in Filipino for the same choice, so the separate
-- 'pumanaw' value goes: memorials that chose it become 'passed_away', which Filipino pages
-- still show as "Pumanaw". The choices are now plain ('passed_away'), gentle
-- ('rainbow_bridge') and missing ('missing': "Never came home", for a pet who disappeared;
-- the passed date is then the day they were last seen).

-- Not an edit by the family: leave "last changed" as it was.
alter table public.pets disable trigger pets_touch_updated_at;
update public.pets set death_wording = 'passed_away' where death_wording = 'pumanaw';
alter table public.pets enable trigger pets_touch_updated_at;

alter table public.pets drop constraint if exists pets_death_wording_check;
alter table public.pets add constraint pets_death_wording_check
  check (death_wording in ('passed_away', 'rainbow_bridge', 'missing'));
