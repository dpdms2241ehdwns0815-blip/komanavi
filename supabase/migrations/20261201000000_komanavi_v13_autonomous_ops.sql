-- =============================================================================
-- KomaNavi v13.10 FINAL — Autonomous Operations Single Idempotent Migration
-- File: supabase/migrations/20261201000000_komanavi_v13_autonomous_ops.sql
--
-- Guarantees:
--   1. Permanently prohibits `pgroonga` extension & `idx_courses_embedding_hnsw`
--      and enforces `ALTER TABLE public.courses SET (fillfactor = 90)`.
--   2. Idempotent schema creation/upgrade for all 6 autonomous ops tables +
--      expanded `course_ai_tips.status`, `courses` semester/category/is_cancelled,
--      and `crawl_health_logs.entry_fingerprint` / v13 statuses.
--   3. 7 atomic `_v13` management RPCs (`SECURITY DEFINER SET search_path = public`),
--      strictly locked down to `service_role` ONLY (`REVOKE ALL FROM PUBLIC, anon, authenticated`).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Permanent Storage/Index Guardrails & Table Fillfactor
-- -----------------------------------------------------------------------------
drop index if exists public.idx_courses_pgroonga_jp;
drop index if exists public.idx_courses_embedding_hnsw;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pgroonga') then
    execute 'drop extension if exists pgroonga cascade';
  end if;
exception when others then
  null;
end $$;

alter table public.courses set (fillfactor = 90);

alter table public.courses
  add column if not exists is_cancelled boolean not null default false;

-- Expand courses.semester check constraint to all 13 canonical values
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.courses'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%semester%'
  loop
    execute format('alter table public.courses drop constraint if exists %I', r.conname);
  end loop;
end $$;

alter table public.courses
  add constraint courses_semester_v13_check
  check (semester in (
    '春学期', '秋学期', '通年',
    'Sセメスター', 'Aセメスター',
    '前期', '後期', '集中',
    '第1クォーター', '第2クォーター', '第3クォーター', '第4クォーター',
    'その他'
  ));

-- Expand courses.category check constraint to all 8 canonical values
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.courses'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table public.courses drop constraint if exists %I', r.conname);
  end loop;
end $$;

alter table public.courses
  add constraint courses_category_v13_check
  check (category is null or category in (
    '教養', '外国語', '専門必修', '専門選択',
    'ゼミ・演習', '教職・資格', '自由', 'その他'
  ));

-- Expand course_ai_tips.status check constraint to ('pending', 'ready', 'stale', 'failed')
alter table public.course_ai_tips
  add column if not exists status text not null default 'ready';

do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.course_ai_tips'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.course_ai_tips drop constraint if exists %I', r.conname);
  end loop;
end $$;

alter table public.course_ai_tips
  add constraint course_ai_tips_status_v13_check
  check (status in ('pending', 'ready', 'stale', 'failed'));

-- Expand crawl_health_logs for Tier-1 entry_fingerprint & v13 status taxonomy
create table if not exists public.crawl_health_logs (
  id uuid primary key default gen_random_uuid(),
  university_id text not null,
  academic_year text not null default '2026',
  engine text,
  status text not null,
  crawled_count integer not null default 0,
  synced_count integer not null default 0,
  avg_detail_chars integer not null default 0,
  http_status integer,
  final_url text,
  error_summary text,
  body_snippet text,
  elapsed_sec numeric(8,2),
  runner_id text,
  entry_fingerprint text,
  created_at timestamptz not null default now()
);

alter table public.crawl_health_logs
  add column if not exists entry_fingerprint text;

do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.crawl_health_logs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.crawl_health_logs drop constraint if exists %I', r.conname);
  end loop;
end $$;

alter table public.crawl_health_logs
  add constraint crawl_health_logs_status_v13_check
  check (status in (
    'ok', 'failed', 'skipped', 'paused',
    'HEALTHY', 'UNCHANGED_SKIP', 'MAINTENANCE_DEFERRED',
    'YEAR_NOT_OPENED_YET', 'TRANSIENT', 'DRIFT_QUARANTINED',
    'AUTH_WALL_DETECTED', 'CIRCUIT_OPEN', 'BROKEN', 'DEFERRED_NEXT_RUN'
  ));

create index if not exists idx_crawl_health_logs_fingerprint
  on public.crawl_health_logs (university_id, created_at desc)
  where entry_fingerprint is not null;

-- -----------------------------------------------------------------------------
-- 1. Autonomous Ops Schema (6 Tables)
-- -----------------------------------------------------------------------------

-- Monotonic sequence for strictly increasing fencing tokens across lock lifecycles
create sequence if not exists public.crawl_fencing_token_seq
  start with 1
  increment by 1
  no minvalue
  no maxvalue
  cache 1;

-- 1-1) crawl_locks (compatible with both v13 `university_id` PK and legacy v10 `lock_key`)
create table if not exists public.crawl_locks (
  university_id text primary key,
  owner_id text not null,
  fencing_token bigint not null default 1,
  locked_until timestamptz not null,
  heartbeat_at timestamptz not null default now(),
  lock_key text,
  acquired_at timestamptz not null default now(),
  expires_at timestamptz,
  meta jsonb not null default '{}'::jsonb
);

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'crawl_locks' and column_name = 'university_id'
  ) then
    alter table public.crawl_locks add column university_id text;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'crawl_locks' and column_name = 'fencing_token'
  ) then
    alter table public.crawl_locks add column fencing_token bigint not null default 1;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'crawl_locks' and column_name = 'locked_until'
  ) then
    alter table public.crawl_locks add column locked_until timestamptz;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'crawl_locks' and column_name = 'lock_key'
  ) then
    alter table public.crawl_locks add column lock_key text;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'crawl_locks' and column_name = 'acquired_at'
  ) then
    alter table public.crawl_locks add column acquired_at timestamptz not null default now();
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'crawl_locks' and column_name = 'expires_at'
  ) then
    alter table public.crawl_locks add column expires_at timestamptz;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'crawl_locks' and column_name = 'meta'
  ) then
    alter table public.crawl_locks add column meta jsonb not null default '{}'::jsonb;
  end if;

  update public.crawl_locks
  set university_id = coalesce(university_id, lock_key),
      lock_key = coalesce(lock_key, university_id),
      locked_until = coalesce(locked_until, expires_at, now()),
      expires_at = coalesce(expires_at, locked_until, now())
  where university_id is null or lock_key is null or locked_until is null or expires_at is null;

  alter table public.crawl_locks alter column university_id set not null;
  alter table public.crawl_locks alter column locked_until set not null;
  alter table public.crawl_locks alter column heartbeat_at set not null;
end $$;

create unique index if not exists idx_crawl_locks_university_id_uq
  on public.crawl_locks (university_id);

create index if not exists idx_crawl_locks_locked_until
  on public.crawl_locks (locked_until);

create or replace function public.sync_crawl_locks_compat_trg()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.university_id := coalesce(new.university_id, new.lock_key);
  new.lock_key := coalesce(new.lock_key, new.university_id);
  new.locked_until := coalesce(new.locked_until, new.expires_at, now());
  new.expires_at := coalesce(new.expires_at, new.locked_until);
  new.heartbeat_at := coalesce(new.heartbeat_at, now());
  return new;
end;
$$;

drop trigger if exists trg_sync_crawl_locks_compat on public.crawl_locks;
create trigger trg_sync_crawl_locks_compat
  before insert or update on public.crawl_locks
  for each row execute function public.sync_crawl_locks_compat_trg();

-- 1-2) university_circuit_breakers
create table if not exists public.university_circuit_breakers (
  university_id text primary key,
  state text not null default 'CLOSED' check (state in ('CLOSED', 'OPEN', 'HALF_OPEN')),
  consecutive_failures int not null default 0,
  opened_until timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

-- 1-3) university_snapshot_checkpoints (keeps latest 2 generations per university)
create table if not exists public.university_snapshot_checkpoints (
  id bigserial primary key,
  university_id text not null,
  generation_no bigint not null,
  row_count int not null,
  snapshot_payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (university_id, generation_no)
);

create index if not exists idx_univ_snapshots_univ_gen
  on public.university_snapshot_checkpoints (university_id, generation_no desc);

-- 1-4) ai_healer_budget_ledger
create table if not exists public.ai_healer_budget_ledger (
  usage_date date primary key default current_date,
  daily_tokens_used bigint not null default 0,
  daily_cost_usd numeric(8,4) not null default 0,
  monthly_cost_usd numeric(8,4) not null default 0,
  heal_attempts int not null default 0,
  updated_at timestamptz not null default now()
);

-- 1-5) crawl_run_metrics
create table if not exists public.crawl_run_metrics (
  run_id text primary key,
  trigger_source text not null,
  healthy_count int not null,
  skipped_count int not null,
  deferred_count int not null,
  broken_count int not null,
  quarantined_count int not null,
  stale_tips_invalidated int not null default 0,
  gc_reclaimed_kb numeric(10,2) not null default 0,
  db_size_mb numeric(8,2) not null,
  runtime_sec int not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_crawl_run_metrics_created
  on public.crawl_run_metrics (created_at desc);

-- 1-6) alert_dedup_state
create table if not exists public.alert_dedup_state (
  alert_key text primary key,
  severity text not null,
  last_sent_at timestamptz not null,
  suppressed_count int not null default 0
);

-- Enable RLS across all 6 autonomous ops tables
alter table public.crawl_locks enable row level security;
alter table public.university_circuit_breakers enable row level security;
alter table public.university_snapshot_checkpoints enable row level security;
alter table public.ai_healer_budget_ledger enable row level security;
alter table public.crawl_run_metrics enable row level security;
alter table public.alert_dedup_state enable row level security;

-- -----------------------------------------------------------------------------
-- 2. Seven Core Atomic v13 RPCs
-- -----------------------------------------------------------------------------

-- 2-1) acquire_crawl_lock_v13
create or replace function public.acquire_crawl_lock_v13(
  p_univ_id text,
  p_owner_id text,
  p_ttl_sec int default 120
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl int := greatest(coalesce(p_ttl_sec, 120), 10);
  v_next_seq bigint;
  v_token bigint;
begin
  if p_univ_id is null or btrim(p_univ_id) = '' or p_owner_id is null or btrim(p_owner_id) = '' then
    return -1;
  end if;

  v_next_seq := nextval('public.crawl_fencing_token_seq');

  insert into public.crawl_locks (
    university_id,
    lock_key,
    owner_id,
    fencing_token,
    locked_until,
    expires_at,
    heartbeat_at,
    acquired_at
  )
  values (
    btrim(p_univ_id),
    btrim(p_univ_id),
    btrim(p_owner_id),
    v_next_seq,
    now() + make_interval(secs => v_ttl),
    now() + make_interval(secs => v_ttl),
    now(),
    now()
  )
  on conflict (university_id) do update
    set owner_id = excluded.owner_id,
        fencing_token = greatest(public.crawl_locks.fencing_token + 1, v_next_seq),
        locked_until = excluded.locked_until,
        expires_at = excluded.expires_at,
        heartbeat_at = now(),
        acquired_at = case
          when public.crawl_locks.owner_id = excluded.owner_id then public.crawl_locks.acquired_at
          else now()
        end
    where public.crawl_locks.locked_until < now()
       or public.crawl_locks.owner_id = excluded.owner_id
  returning fencing_token into v_token;

  if not found then
    return -1;
  end if;

  perform setval(
    'public.crawl_fencing_token_seq',
    greatest(currval('public.crawl_fencing_token_seq'), v_token),
    true
  );

  return v_token;
end;
$$;

-- 2-2) renew_crawl_lock_v13
create or replace function public.renew_crawl_lock_v13(
  p_univ_id text,
  p_owner_id text,
  p_fencing_token bigint,
  p_ttl_sec int default 120
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl int := greatest(coalesce(p_ttl_sec, 120), 10);
begin
  update public.crawl_locks
  set locked_until = now() + make_interval(secs => v_ttl),
      expires_at = now() + make_interval(secs => v_ttl),
      heartbeat_at = now()
  where university_id = btrim(p_univ_id)
    and owner_id = btrim(p_owner_id)
    and fencing_token = p_fencing_token
    and locked_until >= now();

  return found;
end;
$$;

-- 2-3) release_crawl_lock_v13
create or replace function public.release_crawl_lock_v13(
  p_univ_id text,
  p_owner_id text,
  p_fencing_token bigint
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.crawl_locks
  where university_id = btrim(p_univ_id)
    and owner_id = btrim(p_owner_id)
    and fencing_token = p_fencing_token;

  return found;
end;
$$;

-- 2-4) enforce_db_capacity_guard_v13
create or replace function public.enforce_db_capacity_guard_v13(
  p_operation_type text default 'NORMAL_CRAWL'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_op text := upper(coalesce(btrim(p_operation_type), 'NORMAL_CRAWL'));
  v_sim text := nullif(current_setting('komanavi.simulated_db_size_mb', true), '');
  v_size_mb numeric(8,2);
  v_stage int := 0;
  v_allowed boolean := true;
  v_incremental_only boolean := false;
  v_bypass boolean := v_op in ('DR_ROLLBACK', 'STORAGE_GC_CLEANUP', 'CAPACITY_PURGE');
  v_deleted_logs int := 0;
  v_deleted_snaps int := 0;
  v_deleted_rl int := 0;
begin
  if v_sim is not null then
    v_size_mb := round(v_sim::numeric, 2);
  else
    v_size_mb := round(public.get_db_size_mb_v10()::numeric, 2);
  end if;

  if v_size_mb >= 350.0 then
    v_stage := 1;

    delete from public.crawl_health_logs
    where created_at < now() - interval '30 days';
    get diagnostics v_deleted_logs = row_count;

    delete from public.edge_rate_limits
    where expires_at < now() - interval '24 hours';
    get diagnostics v_deleted_rl = row_count;

    with ranked as (
      select id,
             row_number() over (partition by university_id order by generation_no desc) as rn
      from public.university_snapshot_checkpoints
    )
    delete from public.university_snapshot_checkpoints s
    using ranked r
    where s.id = r.id
      and r.rn > 2;
    get diagnostics v_deleted_snaps = row_count;
  end if;

  if v_size_mb >= 470.0 then
    v_stage := 3;
    v_incremental_only := true;
    v_allowed := v_bypass;
  elsif v_size_mb >= 420.0 then
    v_stage := 2;
    v_incremental_only := true;
    if v_op = 'FULL_RECRAWL' and not v_bypass then
      v_allowed := false;
    else
      v_allowed := true;
    end if;
  end if;

  return jsonb_build_object(
    'stage', v_stage,
    'db_size_mb', v_size_mb,
    'operation_type', v_op,
    'allowed', v_allowed,
    'incremental_only', v_incremental_only,
    'bypass_emergency_lock', v_bypass,
    'purged_logs', v_deleted_logs,
    'purged_rate_limits', v_deleted_rl,
    'purged_snapshots', v_deleted_snaps
  );
end;
$$;

-- 2-5) promote_university_batch_v13
create or replace function public.promote_university_batch_v13(
  p_univ_id text,
  p_fencing_token bigint,
  p_records jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock_ok boolean;
  v_guard jsonb;
  v_next_gen bigint;
  v_snap_payload jsonb;
  v_snap_count int := 0;
  v_input_count int := 0;
  v_upserted_count int := 0;
  v_stale_count int := 0;
begin
  if p_univ_id is null or btrim(p_univ_id) = '' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_UNIV_ID');
  end if;

  -- Step 1: Verify active fencing token & DB capacity guard
  select exists(
    select 1
    from public.crawl_locks
    where university_id = btrim(p_univ_id)
      and fencing_token = p_fencing_token
      and locked_until >= now()
  ) into v_lock_ok;

  if not v_lock_ok then
    return jsonb_build_object(
      'ok', false,
      'code', 'STALE_FENCING_TOKEN',
      'university_id', p_univ_id,
      'fencing_token', p_fencing_token
    );
  end if;

  v_guard := public.enforce_db_capacity_guard_v13('NORMAL_CRAWL');
  if coalesce((v_guard->>'allowed')::boolean, false) is not true then
    return jsonb_build_object(
      'ok', false,
      'code', 'DB_CAPACITY_GUARD_BLOCKED',
      'capacity_guard', v_guard
    );
  end if;

  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_RECORDS_ARRAY');
  end if;
  v_input_count := jsonb_array_length(p_records);

  -- Step 2: Backup current university courses metadata to university_snapshot_checkpoints (keep <= 2 generations)
  select coalesce(jsonb_agg(row_to_json(c_sub)), '[]'::jsonb), count(*)
    into v_snap_payload, v_snap_count
  from (
    select
      id,
      university_id,
      academic_year,
      semester,
      course_code,
      title,
      faculty_name,
      campus_name,
      professor_name,
      day,
      period,
      room,
      credits,
      category,
      eval_breakdown,
      exam_info,
      attendance_policy,
      syllabus_url,
      syllabus_storage_path,
      syllabus_hash,
      structured_tags,
      is_cancelled
    from public.courses
    where university_id = btrim(p_univ_id)
    order by course_code asc
  ) c_sub;

  select coalesce(max(generation_no), 0) + 1
    into v_next_gen
  from public.university_snapshot_checkpoints
  where university_id = btrim(p_univ_id);

  insert into public.university_snapshot_checkpoints (
    university_id,
    generation_no,
    row_count,
    snapshot_payload,
    created_at
  )
  values (
    btrim(p_univ_id),
    v_next_gen,
    v_snap_count,
    v_snap_payload,
    now()
  );

  delete from public.university_snapshot_checkpoints
  where university_id = btrim(p_univ_id)
    and id not in (
      select id
      from public.university_snapshot_checkpoints
      where university_id = btrim(p_univ_id)
      order by generation_no desc
      limit 2
    );

  -- Step 3 & 4: Zero-NoOp-Write Upsert (IS DISTINCT FROM syllabus_hash) + Immediate stale AI tips invalidation
  with incoming as (
    select
      btrim(p_univ_id) as university_id,
      coalesce(nullif(btrim(r->>'academic_year'), ''), '2026') as academic_year,
      coalesce(nullif(btrim(r->>'semester'), ''), 'その他') as semester,
      btrim(r->>'course_code') as course_code,
      btrim(r->>'title') as title,
      nullif(btrim(r->>'faculty_name'), '') as faculty_name,
      nullif(btrim(r->>'campus_name'), '') as campus_name,
      nullif(btrim(r->>'professor_name'), '') as professor_name,
      case when r ? 'day' and r->>'day' is not null then (r->>'day')::smallint else null end as day,
      case when r ? 'period' and r->>'period' is not null then (r->>'period')::smallint else null end as period,
      coalesce(nullif(btrim(r->>'room'), ''), '公開シラバス準拠') as room,
      coalesce((r->>'credits')::numeric(3,1), 2.0) as credits,
      nullif(btrim(r->>'category'), '') as category,
      nullif(btrim(r->>'eval_breakdown'), '') as eval_breakdown,
      nullif(btrim(r->>'exam_info'), '') as exam_info,
      nullif(btrim(r->>'attendance_policy'), '') as attendance_policy,
      nullif(btrim(r->>'syllabus_url'), '') as syllabus_url,
      nullif(btrim(r->>'syllabus_storage_path'), '') as syllabus_storage_path,
      nullif(btrim(r->>'syllabus_hash'), '') as syllabus_hash,
      coalesce(r->'structured_tags', '{}'::jsonb) as structured_tags,
      coalesce((r->>'is_cancelled')::boolean, false) as is_cancelled
    from jsonb_array_elements(p_records) as r
    where btrim(coalesce(r->>'course_code', '')) <> ''
      and btrim(coalesce(r->>'title', '')) <> ''
  ),
  upserted as (
    insert into public.courses (
      university_id,
      academic_year,
      semester,
      course_code,
      title,
      faculty_name,
      campus_name,
      professor_name,
      day,
      period,
      room,
      credits,
      category,
      eval_breakdown,
      exam_info,
      attendance_policy,
      syllabus_url,
      raw_syllabus_text,
      syllabus_storage_path,
      syllabus_hash,
      structured_tags,
      is_cancelled,
      updated_at
    )
    select
      university_id,
      academic_year,
      semester,
      course_code,
      title,
      faculty_name,
      campus_name,
      professor_name,
      day,
      period,
      room,
      credits,
      category,
      eval_breakdown,
      exam_info,
      attendance_policy,
      syllabus_url,
      null,
      syllabus_storage_path,
      syllabus_hash,
      structured_tags,
      is_cancelled,
      now()
    from incoming
    on conflict (university_id, academic_year, course_code) do update
      set semester = excluded.semester,
          title = excluded.title,
          faculty_name = excluded.faculty_name,
          campus_name = excluded.campus_name,
          professor_name = excluded.professor_name,
          day = excluded.day,
          period = excluded.period,
          room = excluded.room,
          credits = excluded.credits,
          category = excluded.category,
          eval_breakdown = excluded.eval_breakdown,
          exam_info = excluded.exam_info,
          attendance_policy = excluded.attendance_policy,
          syllabus_url = excluded.syllabus_url,
          raw_syllabus_text = null,
          syllabus_storage_path = excluded.syllabus_storage_path,
          syllabus_hash = excluded.syllabus_hash,
          structured_tags = excluded.structured_tags,
          is_cancelled = excluded.is_cancelled,
          updated_at = now()
      where public.courses.syllabus_hash is distinct from excluded.syllabus_hash
    returning id
  ),
  invalidated as (
    update public.course_ai_tips t
    set status = 'stale',
        last_ai_synced_at = now()
    from upserted u
    where t.course_id = u.id
      and t.status in ('ready', 'pending')
    returning t.course_id
  )
  select
    (select count(*) from upserted),
    (select count(*) from invalidated)
  into v_upserted_count, v_stale_count;

  return jsonb_build_object(
    'ok', true,
    'university_id', btrim(p_univ_id),
    'fencing_token', p_fencing_token,
    'snapshot_generation', v_next_gen,
    'snapshot_backed_up_rows', v_snap_count,
    'input_count', v_input_count,
    'upserted_count', v_upserted_count,
    'noop_unchanged_count', greatest(0, v_input_count - v_upserted_count),
    'stale_tips_invalidated', v_stale_count,
    'capacity_guard', v_guard
  );
end;
$$;

-- 2-6) rollback_university_batch_v13
create or replace function public.rollback_university_batch_v13(
  p_univ_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_started timestamptz := clock_timestamp();
  v_guard jsonb;
  v_gen bigint;
  v_payload jsonb;
  v_restored int := 0;
  v_deleted int := 0;
  v_elapsed_ms int := 0;
begin
  -- Stage 3 capacity emergency lock is explicitly bypassed via DR_ROLLBACK
  v_guard := public.enforce_db_capacity_guard_v13('DR_ROLLBACK');

  select generation_no, snapshot_payload
    into v_gen, v_payload
  from public.university_snapshot_checkpoints
  where university_id = btrim(p_univ_id)
  order by generation_no desc
  limit 1;

  if v_gen is null or v_payload is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'NO_SNAPSHOT_CHECKPOINT',
      'university_id', p_univ_id
    );
  end if;

  if jsonb_array_length(v_payload) = 0 then
    delete from public.courses where university_id = btrim(p_univ_id);
    get diagnostics v_deleted = row_count;
  else
    delete from public.courses c
    where c.university_id = btrim(p_univ_id)
      and not exists (
        select 1
        from jsonb_array_elements(v_payload) s
        where s->>'academic_year' = c.academic_year
          and s->>'course_code' = c.course_code
      );
    get diagnostics v_deleted = row_count;

    with snap_rows as (
      select
        coalesce((r->>'id')::uuid, gen_random_uuid()) as id,
        btrim(p_univ_id) as university_id,
        coalesce(r->>'academic_year', '2026') as academic_year,
        coalesce(r->>'semester', 'その他') as semester,
        r->>'course_code' as course_code,
        r->>'title' as title,
        r->>'faculty_name' as faculty_name,
        r->>'campus_name' as campus_name,
        r->>'professor_name' as professor_name,
        case when r->>'day' is not null then (r->>'day')::smallint else null end as day,
        case when r->>'period' is not null then (r->>'period')::smallint else null end as period,
        coalesce(r->>'room', '公開シラバス準拠') as room,
        coalesce((r->>'credits')::numeric(3,1), 2.0) as credits,
        r->>'category' as category,
        r->>'eval_breakdown' as eval_breakdown,
        r->>'exam_info' as exam_info,
        r->>'attendance_policy' as attendance_policy,
        r->>'syllabus_url' as syllabus_url,
        r->>'syllabus_storage_path' as syllabus_storage_path,
        r->>'syllabus_hash' as syllabus_hash,
        coalesce(r->'structured_tags', '{}'::jsonb) as structured_tags,
        coalesce((r->>'is_cancelled')::boolean, false) as is_cancelled
      from jsonb_array_elements(v_payload) as r
    ),
    restored as (
      insert into public.courses (
        id,
        university_id,
        academic_year,
        semester,
        course_code,
        title,
        faculty_name,
        campus_name,
        professor_name,
        day,
        period,
        room,
        credits,
        category,
        eval_breakdown,
        exam_info,
        attendance_policy,
        syllabus_url,
        raw_syllabus_text,
        syllabus_storage_path,
        syllabus_hash,
        structured_tags,
        is_cancelled,
        updated_at
      )
      select
        id,
        university_id,
        academic_year,
        semester,
        course_code,
        title,
        faculty_name,
        campus_name,
        professor_name,
        day,
        period,
        room,
        credits,
        category,
        eval_breakdown,
        exam_info,
        attendance_policy,
        syllabus_url,
        null,
        syllabus_storage_path,
        syllabus_hash,
        structured_tags,
        is_cancelled,
        now()
      from snap_rows
      on conflict (university_id, academic_year, course_code) do update
        set semester = excluded.semester,
            title = excluded.title,
            faculty_name = excluded.faculty_name,
            campus_name = excluded.campus_name,
            professor_name = excluded.professor_name,
            day = excluded.day,
            period = excluded.period,
            room = excluded.room,
            credits = excluded.credits,
            category = excluded.category,
            eval_breakdown = excluded.eval_breakdown,
            exam_info = excluded.exam_info,
            attendance_policy = excluded.attendance_policy,
            syllabus_url = excluded.syllabus_url,
            raw_syllabus_text = null,
            syllabus_storage_path = excluded.syllabus_storage_path,
            syllabus_hash = excluded.syllabus_hash,
            structured_tags = excluded.structured_tags,
            is_cancelled = excluded.is_cancelled,
            updated_at = now()
      returning 1
    )
    select count(*) into v_restored from restored;
  end if;

  v_elapsed_ms := greatest(0, round(extract(epoch from (clock_timestamp() - v_started)) * 1000)::int);

  return jsonb_build_object(
    'ok', true,
    'university_id', btrim(p_univ_id),
    'restored_generation', v_gen,
    'restored_count', v_restored,
    'deleted_extra_rows', v_deleted,
    'elapsed_ms', v_elapsed_ms,
    'capacity_guard', v_guard
  );
end;
$$;

-- 2-7) reserve_ai_healer_budget_v13
create or replace function public.reserve_ai_healer_budget_v13(
  p_est_tokens int,
  p_est_cost_usd numeric
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := current_date;
  v_daily_cost numeric(8,4);
  v_monthly_cost numeric(8,4);
begin
  if p_est_tokens is null or p_est_tokens <= 0 or p_est_tokens > 80000 then
    return false;
  end if;
  if p_est_cost_usd is null or p_est_cost_usd < 0 or p_est_cost_usd > 0.5000 then
    return false;
  end if;

  insert into public.ai_healer_budget_ledger (usage_date, daily_tokens_used, daily_cost_usd, monthly_cost_usd, heal_attempts)
  values (v_today, 0, 0, 0, 0)
  on conflict (usage_date) do nothing;

  -- Lock all ledger rows for the current calendar month (`SELECT ... FOR UPDATE`)
  perform 1
  from public.ai_healer_budget_ledger
  where date_trunc('month', usage_date) = date_trunc('month', v_today)
  for update;

  select daily_cost_usd
    into v_daily_cost
  from public.ai_healer_budget_ledger
  where usage_date = v_today
  for update;

  select coalesce(sum(daily_cost_usd), 0)
    into v_monthly_cost
  from public.ai_healer_budget_ledger
  where date_trunc('month', usage_date) = date_trunc('month', v_today);

  if (v_daily_cost + p_est_cost_usd) > 0.5000 then
    return false;
  end if;
  if (v_monthly_cost + p_est_cost_usd) > 5.0000 then
    return false;
  end if;

  update public.ai_healer_budget_ledger
  set daily_tokens_used = daily_tokens_used + p_est_tokens,
      daily_cost_usd = daily_cost_usd + p_est_cost_usd,
      monthly_cost_usd = v_monthly_cost + p_est_cost_usd,
      heal_attempts = heal_attempts + 1,
      updated_at = now()
  where usage_date = v_today;

  return true;
end;
$$;

-- Ensure search_courses_v9 checks `t.status = 'ready'` for `has_ai_tips` (stale tips return false)
create or replace function public.search_courses_v9(
  p_university_id text,
  p_year text default '2026',
  p_keyword text default null,
  p_semester text default null,
  p_day smallint default null,
  p_period smallint default null,
  p_campus text default null,
  p_category text default null,
  p_no_final_exam boolean default false,
  p_online_only boolean default false,
  p_min_rakutan int default 0,
  p_sort_by text default 'rakutan',
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  course_code text,
  title text,
  faculty_name text,
  campus_name text,
  professor_name text,
  semester text,
  day smallint,
  period smallint,
  room text,
  credits numeric,
  category text,
  eval_breakdown text,
  syllabus_url text,
  structured_tags jsonb,
  rakutan_score int,
  has_ai_tips boolean
)
language sql
stable
set search_path = public
as $$
  with escaped as (
    select
      case
        when p_keyword is null or btrim(p_keyword) = '' then null
        else replace(replace(replace(btrim(p_keyword), '\', '\\'), '%', '\%'), '_', '\_')
      end as kw,
      case
        when p_campus is null or btrim(p_campus) = '' then null
        else replace(replace(replace(btrim(p_campus), '\', '\\'), '%', '\%'), '_', '\_')
      end as camp
  )
  select
    c.id,
    c.course_code,
    c.title,
    c.faculty_name,
    c.campus_name,
    c.professor_name,
    c.semester,
    c.day,
    c.period,
    c.room,
    c.credits,
    c.category,
    c.eval_breakdown,
    c.syllabus_url,
    c.structured_tags,
    coalesce((c.structured_tags->>'rakutan_score')::int, 50) as rakutan_score,
    exists(
      select 1
      from public.course_ai_tips t
      where t.course_id = c.id
        and t.status = 'ready'
    ) as has_ai_tips
  from public.courses c
  cross join escaped e
  where c.university_id = p_university_id
    and c.academic_year = p_year
    and (p_semester is null or c.semester = p_semester)
    and (p_day is null or c.day = p_day)
    and (p_period is null or c.period = p_period)
    and (e.camp is null or c.campus_name ilike '%' || e.camp || '%' escape '\')
    and (p_category is null or c.category = p_category)
    and (not p_no_final_exam or coalesce((c.structured_tags->>'has_final_exam')::boolean, true) = false)
    and (not p_online_only or c.structured_tags->>'delivery_mode' = 'オンライン')
    and coalesce((c.structured_tags->>'rakutan_score')::int, 50) >= p_min_rakutan
    and (
      e.kw is null
      or c.title ilike '%' || e.kw || '%' escape '\'
      or coalesce(c.professor_name, '') ilike '%' || e.kw || '%' escape '\'
      or coalesce(c.faculty_name, '') ilike '%' || e.kw || '%' escape '\'
      or coalesce(c.room, '') ilike '%' || e.kw || '%' escape '\'
    )
  order by
    case when p_sort_by = 'rakutan' then coalesce((c.structured_tags->>'rakutan_score')::int, 50) end desc nulls last,
    case when p_sort_by = 'rating' then coalesce(c.overall_rating, 0) end desc,
    c.title asc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- -----------------------------------------------------------------------------
-- 3. Strict Least-Privilege Lockdown (`service_role` ONLY)
-- -----------------------------------------------------------------------------
revoke all on sequence public.crawl_fencing_token_seq from public, anon, authenticated;
grant usage, select, update on sequence public.crawl_fencing_token_seq to service_role;

revoke all on table public.crawl_locks from public, anon, authenticated;
grant all on table public.crawl_locks to service_role;

revoke all on table public.university_circuit_breakers from public, anon, authenticated;
grant all on table public.university_circuit_breakers to service_role;

revoke all on table public.university_snapshot_checkpoints from public, anon, authenticated;
grant all on table public.university_snapshot_checkpoints to service_role;

do $$
begin
  if to_regclass('public.university_snapshot_checkpoints_id_seq') is not null then
    execute 'revoke all on sequence public.university_snapshot_checkpoints_id_seq from public, anon, authenticated';
    execute 'grant usage, select on sequence public.university_snapshot_checkpoints_id_seq to service_role';
  end if;
end $$;

revoke all on table public.ai_healer_budget_ledger from public, anon, authenticated;
grant all on table public.ai_healer_budget_ledger to service_role;

revoke all on table public.crawl_run_metrics from public, anon, authenticated;
grant all on table public.crawl_run_metrics to service_role;

revoke all on table public.alert_dedup_state from public, anon, authenticated;
grant all on table public.alert_dedup_state to service_role;

revoke all on function public.sync_crawl_locks_compat_trg() from public, anon, authenticated;
grant execute on function public.sync_crawl_locks_compat_trg() to service_role;

revoke all on function public.acquire_crawl_lock_v13(text, text, int) from public, anon, authenticated;
grant execute on function public.acquire_crawl_lock_v13(text, text, int) to service_role;

revoke all on function public.renew_crawl_lock_v13(text, text, bigint, int) from public, anon, authenticated;
grant execute on function public.renew_crawl_lock_v13(text, text, bigint, int) to service_role;

revoke all on function public.release_crawl_lock_v13(text, text, bigint) from public, anon, authenticated;
grant execute on function public.release_crawl_lock_v13(text, text, bigint) to service_role;

revoke all on function public.enforce_db_capacity_guard_v13(text) from public, anon, authenticated;
grant execute on function public.enforce_db_capacity_guard_v13(text) to service_role;

revoke all on function public.promote_university_batch_v13(text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.promote_university_batch_v13(text, bigint, jsonb) to service_role;

revoke all on function public.rollback_university_batch_v13(text) from public, anon, authenticated;
grant execute on function public.rollback_university_batch_v13(text) to service_role;

revoke all on function public.reserve_ai_healer_budget_v13(int, numeric) from public, anon, authenticated;
grant execute on function public.reserve_ai_healer_budget_v13(int, numeric) to service_role;
