-- =============================================================================
-- KomaNavi Studio — Fast Per-University Course Counts RPC (v14)
-- Uses Index-Only Scan on `idx_courses_univ_year (university_id, academic_year)`
-- to replace 46 REST count queries (~45-75s) with 1 SQL call (<0.5s).
-- =============================================================================

create or replace function public.get_course_counts_by_univ_v14(p_year text default '2026')
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '30s'
as $$
declare
  v_result jsonb;
begin
  -- Guard against Supabase PostgREST 8s default timeout on cold cache / unvacuumed VM
  perform set_config('statement_timeout', '30000', true);

  select coalesce(
    jsonb_object_agg(
      sub.university_id,
      jsonb_build_object(
        'count', sub.cnt,
        'last_synced_at', null
      )
    ),
    '{}'::jsonb
  )
  into v_result
  from (
    select
      c.university_id,
      count(*)::bigint as cnt
    from public.courses c
    where c.academic_year = p_year
    group by c.university_id
  ) sub;

  return v_result;
end;
$$;

revoke all on function public.get_course_counts_by_univ_v14(text) from public;
revoke all on function public.get_course_counts_by_univ_v14(text) from anon;
revoke all on function public.get_course_counts_by_univ_v14(text) from authenticated;
grant execute on function public.get_course_counts_by_univ_v14(text) to service_role;
