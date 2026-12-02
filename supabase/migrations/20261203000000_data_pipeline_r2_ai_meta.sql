-- =============================================================================
-- KomaNavi Data Pipeline — R2 Private Raw Archive & AI Metadata Migration
-- File only (NOT applied to remote DB automatically; review before `db push`).
-- =============================================================================

-- 1. Add R2 raw archive pointer, SHA-256 diff hash, and AI generation metadata to `public.courses`
alter table public.courses
  add column if not exists raw_r2_key text,
  add column if not exists raw_content_hash text,
  add column if not exists ai_schema_version integer not null default 1,
  add column if not exists ai_model_used text,
  add column if not exists ai_generated_at timestamptz,
  add column if not exists ai_status text not null default 'pending';

comment on column public.courses.raw_r2_key is
  'Private Cloudflare R2 key in komanavi-raw-syllabi (raw_syllabi/{year}/{univ_id}/{course_id}.json.gz)';
comment on column public.courses.raw_content_hash is
  'Deterministic SHA-256 hash of canonical raw syllabus JSON for diff-only Upsert';
comment on column public.courses.ai_schema_version is
  'Monotonic schema version for R2-backed AI batch regeneration without re-crawling';
comment on column public.courses.ai_model_used is
  'Gemini model ID used for last AI generation (e.g. gemini-2.5-flash, gemini-3-flash-preview)';
comment on column public.courses.ai_generated_at is
  'UTC timestamp when course AI outputs were last generated';
comment on column public.courses.ai_status is
  'AI generation lifecycle status: pending | done | failed | skipped';

-- Idempotent check constraint for `courses.ai_status`
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.courses'::regclass
      and conname = 'courses_ai_status_check_v14'
  ) then
    alter table public.courses
      add constraint courses_ai_status_check_v14
      check (ai_status in ('pending', 'done', 'failed', 'skipped'));
  end if;
end $$;

-- 2. Partial indexes for fast pending/failed AI queue lookup and diff-hash comparison
create index if not exists idx_courses_ai_status_queue_v14
  on public.courses (university_id, academic_year, ai_schema_version)
  where ai_status in ('pending', 'failed');

create index if not exists idx_courses_raw_content_hash_v14
  on public.courses (university_id, academic_year, raw_content_hash)
  where raw_content_hash is not null;

-- 3. Read-only Supabase Storage usage RPC (`service_role` only, security definer)
create or replace function public.storage_usage_rpc_v14()
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_total_bytes bigint := 0;
  v_object_count bigint := 0;
begin
  select
    coalesce(sum(
      case
        when (metadata ->> 'size') ~ '^[0-9]+$' then (metadata ->> 'size')::bigint
        else 0
      end
    ), 0),
    count(*)
  into v_total_bytes, v_object_count
  from storage.objects;

  return jsonb_build_object(
    'total_bytes', v_total_bytes,
    'total_mb', round((v_total_bytes::numeric / 1048576.0), 2),
    'object_count', v_object_count
  );
end;
$$;

revoke all on function public.storage_usage_rpc_v14() from public;
revoke all on function public.storage_usage_rpc_v14() from anon;
revoke all on function public.storage_usage_rpc_v14() from authenticated;
grant execute on function public.storage_usage_rpc_v14() to service_role;
