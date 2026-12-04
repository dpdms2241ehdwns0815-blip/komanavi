-- =============================================================================
-- KomaNavi Phase A3: Japanese Legal Compliance (Non-Dating Campus Community),
-- Immutable Security Audit Logs, Server-Side Connection Quota RPC & Report Auto-Blind
--
-- Idempotent migration (safe to re-run). Targets ONLY verified schema tables.
-- Uses `(SELECT auth.uid())` InitPlan optimization throughout.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. KomaTomo Non-Dating Community Compliance Columns (`public.komatomo_profiles`)
-- -----------------------------------------------------------------------------
alter table public.komatomo_profiles
  add column if not exists campus_purpose_category text not null default 'campus_friend';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'komatomo_profiles_campus_purpose_chk'
      and conrelid = 'public.komatomo_profiles'::regclass
  ) then
    alter table public.komatomo_profiles
      add constraint komatomo_profiles_campus_purpose_chk
      check (
        campus_purpose_category in (
          'campus_friend',
          'seminar_research',
          'meal_cafe',
          'study_group',
          'circle_hobby',
          'free_slot'
        )
      );
  end if;
end $$;

alter table public.komatomo_profiles
  add column if not exists gender text;

alter table public.komatomo_profiles
  add column if not exists is_community_guideline_accepted boolean not null default false;

alter table public.komatomo_profiles
  add column if not exists guideline_accepted_at timestamptz;

alter table public.komatomo_profiles
  add column if not exists report_count integer not null default 0;

alter table public.komatomo_profiles
  add column if not exists is_suspended boolean not null default false;

-- Index active campus profiles by university & academic purpose (NEVER opposite-sex dating filter)
create index if not exists idx_komatomo_profiles_uni_purpose
  on public.komatomo_profiles (university_id, campus_purpose_category)
  where is_suspended = false;

-- -----------------------------------------------------------------------------
-- 2. Immutable Append-Only Security & Compliance Audit Logs (`public.security_audit_logs`)
-- -----------------------------------------------------------------------------
create table if not exists public.security_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (
    event_type in (
      'otp_sent',
      'otp_verified',
      'turnstile_rejected',
      'id_verified_and_purged',
      'safety_content_blocked',
      'report_submitted',
      'post_auto_blinded',
      'connection_quota_exceeded',
      'account_deleted'
    )
  ),
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  ip_hash text,
  created_at timestamptz not null default now()
);

create index if not exists idx_security_audit_actor_created
  on public.security_audit_logs (actor_id, created_at desc);

create index if not exists idx_security_audit_event_created
  on public.security_audit_logs (event_type, created_at desc);

alter table public.security_audit_logs enable row level security;

-- Users may inspect ONLY their own security audit trail; NO client INSERT/UPDATE/DELETE policies
drop policy if exists "security_audit_self_select" on public.security_audit_logs;
create policy "security_audit_self_select" on public.security_audit_logs
  for select using (actor_id = (select auth.uid()));

create or replace function public.log_security_audit_event(
  p_event_type text,
  p_target_type text default null,
  p_target_id text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_ip_hash text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.security_audit_logs (
    actor_id,
    event_type,
    target_type,
    target_id,
    metadata,
    ip_hash
  ) values (
    (select auth.uid()),
    p_event_type,
    p_target_type,
    p_target_id,
    coalesce(p_metadata, '{}'::jsonb),
    p_ip_hash
  )
  returning id into v_id;
  return v_id;
end;
$$;

grant execute on function public.log_security_audit_event(text, text, text, jsonb, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Server-Side Daily Non-Profit Connection Request Quota RPC (10/day JST)
-- -----------------------------------------------------------------------------
create or replace function public.check_connection_request_quota(
  p_daily_limit integer default 10
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := greatest(1, least(30, coalesce(p_daily_limit, 10)));
  v_jst_day_start timestamptz :=
    date_trunc('day', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  v_used integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object(
      'allowed', false,
      'used', 0,
      'remaining', 0,
      'limit', v_limit,
      'error', 'UNAUTHENTICATED'
    );
  end if;

  select count(*)::integer
  into v_used
  from public.komatomo_likes
  where from_user_id = v_uid
    and created_at >= v_jst_day_start;

  return jsonb_build_object(
    'allowed', v_used < v_limit,
    'used', v_used,
    'remaining', greatest(0, v_limit - v_used),
    'limit', v_limit
  );
end;
$$;

grant execute on function public.check_connection_request_quota(integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Structured Safety Report Categories & Auto-Blind Trigger (`post_reports`)
-- -----------------------------------------------------------------------------
alter table public.post_reports
  add column if not exists reason_category text not null default 'other';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'post_reports_reason_category_chk'
      and conrelid = 'public.post_reports'::regclass
  ) then
    alter table public.post_reports
      add constraint post_reports_reason_category_chk
      check (
        reason_category in (
          'dating_solicitation',
          'commercial_scam',
          'harassment',
          'copyright',
          'privacy',
          'spam',
          'other'
        )
      );
  end if;
end $$;

create or replace function public.trg_post_reports_auto_blind_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total integer := 0;
  v_severe integer := 0;
begin
  select
    count(*)::integer,
    count(*) filter (where reason_category in ('dating_solicitation', 'commercial_scam'))::integer
  into v_total, v_severe
  from public.post_reports
  where post_id = new.post_id;

  update public.posts
  set
    report_count = v_total,
    is_blinded = case
      when v_severe >= 2 or v_total >= 5 then true
      else is_blinded
    end
  where id = new.post_id;

  if v_severe >= 2 or v_total >= 5 then
    insert into public.security_audit_logs (actor_id, event_type, target_type, target_id, metadata)
    values (
      new.reporter_id,
      'post_auto_blinded',
      'post',
      new.post_id::text,
      jsonb_build_object('total_reports', v_total, 'severe_reports', v_severe)
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_post_reports_auto_blind on public.post_reports;
create trigger trg_post_reports_auto_blind
  after insert on public.post_reports
  for each row execute function public.trg_post_reports_auto_blind_fn();
