-- =============================================================================
-- KomaNavi v6 Stale Pending Lock Recovery Migration
-- Allows try_claim_ai_tip_generation to reclaim 'pending' locks older than
-- 90 seconds (e.g. after upstream API errors or function timeouts) and clears
-- any stale pending placeholder rows.
-- =============================================================================

create or replace function public.try_claim_ai_tip_generation(p_course_id uuid)
returns text
language plpgsql
security definer
as $$
declare
  v_existing_status text;
  v_last_synced timestamptz;
  v_lock_key bigint;
begin
  v_lock_key := ('x' || substr(replace(p_course_id::text, '-', ''), 1, 15))::bit(60)::bigint;
  if not pg_try_advisory_xact_lock(v_lock_key) then
    return 'locked';
  end if;

  select status, last_ai_synced_at
    into v_existing_status, v_last_synced
  from public.course_ai_tips
  where course_id = p_course_id;

  if v_existing_status = 'ready' then
    return 'ready';
  elsif v_existing_status = 'pending' and v_last_synced > now() - interval '90 seconds' then
    return 'pending';
  end if;

  insert into public.course_ai_tips (course_id, summary_jp, tags, ai_study_tips, status, last_ai_synced_at)
  values (p_course_id, '生成中...', array['#生成中','#待機','#KomaNavi','#AI'], '[]'::jsonb, 'pending', now())
  on conflict (course_id) do update
    set status = 'pending',
        last_ai_synced_at = now();

  return 'claimed';
end;
$$;

revoke all on function public.try_claim_ai_tip_generation(uuid) from public, anon, authenticated;
grant execute on function public.try_claim_ai_tip_generation(uuid) to service_role;

update public.course_ai_tips
set status = 'failed'
where status = 'pending'
  and summary_jp = '生成中...'
  and last_ai_synced_at < now() - interval '60 seconds';
