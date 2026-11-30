-- =============================================================================
-- KomaNavi v11.0 [Phase A] — Security, Distributed Crawl Locks, DB Size RPC,
--                            Crawl Health Logs & Search RPC Hardening
-- Policy: pgroonga / hnsw indexes are PERMANENTLY PROHIBITED (500MB free-tier guard).
-- All management tables & RPCs are locked to service_role ONLY to prevent external DoS.
-- =============================================================================

-- Ensure prohibited heavy indexes are never lingering if created in earlier dev runs
drop index if exists public.idx_courses_pgroonga_jp;
drop index if exists public.idx_courses_embedding_hnsw;

-- -----------------------------------------------------------------------------
-- 1. Atomic Edge Function Rate Limiter (`edge_rate_limits` + `check_rate_limit_v10`)
-- -----------------------------------------------------------------------------
create table if not exists public.edge_rate_limits (
  rate_key text not null,
  window_bucket bigint not null,
  hit_count integer not null default 0,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (rate_key, window_bucket)
);

create index if not exists idx_edge_rate_limits_expires_at
  on public.edge_rate_limits (expires_at);

alter table public.edge_rate_limits enable row level security;

create or replace function public.check_rate_limit_v10(
  p_key text,
  p_max integer,
  p_window_sec integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_win integer := greatest(coalesce(p_window_sec, 60), 1);
  v_max integer := greatest(coalesce(p_max, 1), 1);
  v_now_epoch bigint := floor(extract(epoch from now()))::bigint;
  v_bucket bigint := v_now_epoch / v_win;
  v_expires timestamptz := to_timestamp((v_bucket + 1) * v_win);
  v_count integer;
  v_allowed boolean;
  v_retry_after integer;
begin
  -- 1% probabilistic cleanup of rows expired more than 24 hours ago
  if random() < 0.01 then
    delete from public.edge_rate_limits
    where expires_at < now() - interval '24 hours';
  end if;

  insert into public.edge_rate_limits (rate_key, window_bucket, hit_count, expires_at, updated_at)
  values (p_key, v_bucket, 1, v_expires, now())
  on conflict (rate_key, window_bucket) do update
    set hit_count = public.edge_rate_limits.hit_count + 1,
        updated_at = now()
  returning hit_count into v_count;

  v_allowed := (v_count <= v_max);
  v_retry_after := greatest(1, ((v_bucket + 1) * v_win - v_now_epoch)::integer);

  return jsonb_build_object(
    'allowed', v_allowed,
    'count', v_count,
    'limit', v_max,
    'remaining', greatest(0, v_max - v_count),
    'window_sec', v_win,
    'retry_after_sec', v_retry_after
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Distributed Crawl Locks (`crawl_locks` + acquire / renew / release RPCs)
--    Default 30-minute TTL (1800s) + 10-minute heartbeat renewal
-- -----------------------------------------------------------------------------
create table if not exists public.crawl_locks (
  lock_key text primary key,
  owner_id text not null,
  acquired_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  expires_at timestamptz not null,
  meta jsonb not null default '{}'::jsonb
);

create index if not exists idx_crawl_locks_expires_at
  on public.crawl_locks (expires_at);

alter table public.crawl_locks enable row level security;

create or replace function public.acquire_crawl_lock_v10(
  p_lock_key text,
  p_owner_id text,
  p_ttl_sec integer default 1800,
  p_meta jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl integer := greatest(coalesce(p_ttl_sec, 1800), 60);
  v_owner text;
  v_expires timestamptz;
begin
  insert into public.crawl_locks (lock_key, owner_id, acquired_at, heartbeat_at, expires_at, meta)
  values (
    p_lock_key,
    p_owner_id,
    now(),
    now(),
    now() + make_interval(secs => v_ttl),
    coalesce(p_meta, '{}'::jsonb)
  )
  on conflict (lock_key) do update
    set owner_id = excluded.owner_id,
        acquired_at = case
          when public.crawl_locks.owner_id = excluded.owner_id then public.crawl_locks.acquired_at
          else now()
        end,
        heartbeat_at = now(),
        expires_at = excluded.expires_at,
        meta = excluded.meta
    where public.crawl_locks.expires_at <= now()
       or public.crawl_locks.owner_id = excluded.owner_id
  returning owner_id, expires_at into v_owner, v_expires;

  if found then
    return jsonb_build_object(
      'acquired', true,
      'lock_key', p_lock_key,
      'owner_id', v_owner,
      'expires_at', v_expires
    );
  end if;

  select owner_id, expires_at into v_owner, v_expires
  from public.crawl_locks
  where lock_key = p_lock_key;

  return jsonb_build_object(
    'acquired', false,
    'lock_key', p_lock_key,
    'holder_owner_id', v_owner,
    'expires_at', v_expires
  );
end;
$$;

create or replace function public.renew_crawl_lock_v10(
  p_lock_key text,
  p_owner_id text,
  p_ttl_sec integer default 1800
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl integer := greatest(coalesce(p_ttl_sec, 1800), 60);
  v_expires timestamptz;
begin
  update public.crawl_locks
  set heartbeat_at = now(),
      expires_at = now() + make_interval(secs => v_ttl)
  where lock_key = p_lock_key
    and owner_id = p_owner_id
  returning expires_at into v_expires;

  return jsonb_build_object(
    'renewed', found,
    'lock_key', p_lock_key,
    'owner_id', p_owner_id,
    'expires_at', v_expires
  );
end;
$$;

create or replace function public.release_crawl_lock_v10(
  p_lock_key text,
  p_owner_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.crawl_locks
  where lock_key = p_lock_key
    and owner_id = p_owner_id;

  return jsonb_build_object(
    'released', found,
    'lock_key', p_lock_key,
    'owner_id', p_owner_id
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Actual Database Size RPC (`get_db_size_mb_v10`)
-- -----------------------------------------------------------------------------
create or replace function public.get_db_size_mb_v10()
returns double precision
language sql
stable
security definer
set search_path = public
as $$
  select round((pg_database_size(current_database()) / 1048576.0)::numeric, 2)::double precision;
$$;

-- -----------------------------------------------------------------------------
-- 4. Crawl Health Logs (`crawl_health_logs`) & OTP Lockout Columns
-- -----------------------------------------------------------------------------
create table if not exists public.crawl_health_logs (
  id uuid primary key default gen_random_uuid(),
  university_id text not null,
  academic_year text not null default '2026',
  engine text,
  status text not null check (status in ('ok', 'failed', 'skipped', 'paused')),
  crawled_count integer not null default 0,
  synced_count integer not null default 0,
  avg_detail_chars integer not null default 0,
  http_status integer,
  final_url text,
  error_summary text,
  body_snippet text,
  elapsed_sec numeric(8,2),
  runner_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_crawl_health_logs_univ_created
  on public.crawl_health_logs (university_id, created_at desc);

create index if not exists idx_crawl_health_logs_status_created
  on public.crawl_health_logs (status, created_at desc);

alter table public.crawl_health_logs enable row level security;

-- Ensure email_verification_codes exists and supports 5-attempt lockout
create table if not exists public.email_verification_codes (
  id uuid primary key default gen_random_uuid(),
  email_hash text not null,
  university_name text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.email_verification_codes
  add column if not exists failed_attempts integer not null default 0,
  add column if not exists locked_until timestamptz;

alter table public.email_verification_codes enable row level security;

-- -----------------------------------------------------------------------------
-- 5. Strict Least-Privilege Lockdown (REVOKE PUBLIC/anon/authenticated -> service_role ONLY)
-- -----------------------------------------------------------------------------
revoke all on table public.edge_rate_limits from public, anon, authenticated;
grant all on table public.edge_rate_limits to service_role;

revoke all on table public.crawl_locks from public, anon, authenticated;
grant all on table public.crawl_locks to service_role;

revoke all on table public.crawl_health_logs from public, anon, authenticated;
grant all on table public.crawl_health_logs to service_role;

revoke all on table public.email_verification_codes from public, anon, authenticated;
grant all on table public.email_verification_codes to service_role;

do $$
begin
  if to_regclass('public.ai_daily_usage') is not null then
    execute 'revoke all on table public.ai_daily_usage from public, anon, authenticated';
    execute 'grant all on table public.ai_daily_usage to service_role';
  end if;
end;
$$;

revoke all on function public.check_rate_limit_v10(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit_v10(text, integer, integer) to service_role;

revoke all on function public.acquire_crawl_lock_v10(text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.acquire_crawl_lock_v10(text, text, integer, jsonb) to service_role;

revoke all on function public.renew_crawl_lock_v10(text, text, integer) from public, anon, authenticated;
grant execute on function public.renew_crawl_lock_v10(text, text, integer) to service_role;

revoke all on function public.release_crawl_lock_v10(text, text) from public, anon, authenticated;
grant execute on function public.release_crawl_lock_v10(text, text) to service_role;

revoke all on function public.get_db_size_mb_v10() from public, anon, authenticated;
grant execute on function public.get_db_size_mb_v10() to service_role;

do $$
begin
  if to_regprocedure('public.consume_ai_daily_quota(text,text,integer)') is not null then
    execute 'revoke all on function public.consume_ai_daily_quota(text, text, integer) from public, anon, authenticated';
    execute 'grant execute on function public.consume_ai_daily_quota(text, text, integer) to service_role';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Hardened `search_courses_v9`: Escape `%`, `_`, `\` in p_keyword/p_campus + cap p_limit <= 100
-- -----------------------------------------------------------------------------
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
  p_sort_by text default 'rakutan', -- 'rakutan' | 'rating' | 'title'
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
    exists(select 1 from public.course_ai_tips t where t.course_id = c.id and t.status = 'ready') as has_ai_tips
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
