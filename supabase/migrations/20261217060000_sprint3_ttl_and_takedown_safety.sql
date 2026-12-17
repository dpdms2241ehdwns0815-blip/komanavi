-- Sprint 3: 30-day TTL cleanup completeness & moderation takedown evidence preservation
-- 1) Extends public.purge_expired_chat_messages(p_retention_days) to also purge expired
--    public.campus_group_messages older than cutoff.
-- 2) Preserves messages in any DM/circle room, KomaTomo thread, or campus group referenced
--    by public.content_takedown_reports.target_ref so moderation evidence is never purged.
-- 3) Strictly service_role executable (never exposed to anon/authenticated).

begin;

create or replace function public.purge_expired_chat_messages(p_retention_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer := greatest(7, coalesce(p_retention_days, 30));
  v_cutoff timestamptz := now() - make_interval(days => v_days);
  v_deleted_dm integer := 0;
  v_deleted_koma integer := 0;
  v_deleted_group integer := 0;
begin
  -- 1. Regular 1:1 DM & circle chat messages (excluding takedown-held rooms)
  with deleted_rows as (
    delete from public.messages m
    using public.chat_rooms r
    where m.room_id = r.id
      and r.room_type in ('dm', 'circle')
      and m.created_at < v_cutoff
      and not exists (
        select 1
        from public.content_takedown_reports ctr
        where ctr.target_ref is not null
          and ctr.target_ref like '%' || r.id::text || '%'
      )
    returning 1
  )
  select count(*)::integer into v_deleted_dm from deleted_rows;

  -- 2. KomaTomo 1:1 thread messages (excluding takedown-held threads)
  if to_regclass('public.komatomo_messages') is not null then
    execute $sql$
      with deleted_koma as (
        delete from public.komatomo_messages km
        where km.created_at < $1
          and not exists (
            select 1
            from public.content_takedown_reports ctr
            where ctr.target_ref is not null
              and ctr.target_ref like '%' || km.thread_id::text || '%'
          )
        returning 1
      )
      select count(*)::integer from deleted_koma
    $sql$
    into v_deleted_koma
    using v_cutoff;
  end if;

  -- 3. Campus group open chat messages (excluding takedown-held groups)
  if to_regclass('public.campus_group_messages') is not null then
    execute $sql$
      with deleted_group as (
        delete from public.campus_group_messages gm
        where gm.created_at < $1
          and not exists (
            select 1
            from public.content_takedown_reports ctr
            where ctr.target_ref is not null
              and ctr.target_ref like '%' || gm.group_id::text || '%'
          )
        returning 1
      )
      select count(*)::integer from deleted_group
    $sql$
    into v_deleted_group
    using v_cutoff;
  end if;

  return coalesce(v_deleted_dm, 0) + coalesce(v_deleted_koma, 0) + coalesce(v_deleted_group, 0);
end;
$$;

revoke all on function public.purge_expired_chat_messages(integer) from public, anon, authenticated;
grant execute on function public.purge_expired_chat_messages(integer) to service_role;

commit;
