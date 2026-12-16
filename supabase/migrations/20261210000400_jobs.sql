-- Alitaptap: housekeeping. Visitor-action rows only exist to stop double lights within the
-- hour, so they go after two days; product events go after 13 months.

create function private.purge_old_rows() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.visitor_actions where hour < now() - interval '2 days';
  delete from public.events where created_at < now() - interval '13 months';
end
$$;

revoke execute on function private.purge_old_rows() from public;

-- Hourly with pg_cron on Supabase. Skipped where pg_cron isn't available (local tests).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $job$select cron.schedule('alitaptap-purge', '17 * * * *', 'select private.purge_old_rows()')$job$;
  end if;
end
$$;
