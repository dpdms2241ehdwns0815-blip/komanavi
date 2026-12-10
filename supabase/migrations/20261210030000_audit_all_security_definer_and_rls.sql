begin;

-- Pin every SECURITY DEFINER function in public and remove inherited/public execution.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.prokind = 'f'
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.signature);
    execute format('revoke all on function %s from public, anon', f.signature);
  end loop;
end;
$$;

-- Keep the location TTL job singular across replays; skip cleanly when pg_cron is absent.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'komanavi-cleanup-expired-location-pings';

    perform cron.schedule(
      'komanavi-cleanup-expired-location-pings',
      '15 * * * *',
      'select public.cleanup_expired_location_pings()'
    );
  end if;
end;
$$;

commit;
