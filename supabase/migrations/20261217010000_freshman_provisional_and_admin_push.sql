-- =============================================================================
-- KomaNavi 2026-12-17: 2027 Provisional Freshman Admission Verification,
--   Duplicate Exam Number Blocking, April .ac.jp Upgrade Enforcement,
--   72h/Immediate R2 Private Image Purge, and Admin Instant Push Helpers
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Extend public.users with provisional freshman verification columns
-- -----------------------------------------------------------------------------
alter table public.users
  add column if not exists verification_tier text not null default 'verified_student',
  add column if not exists provisional_intake_year integer default 2027,
  add column if not exists ac_jp_upgrade_deadline timestamptz default '2027-05-01T00:00:00+09:00'::timestamptz,
  add column if not exists provisional_status text not null default 'approved';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'users_verification_tier_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_verification_tier_check
      check (verification_tier in ('provisional_freshman', 'verified_student'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'users_provisional_status_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_provisional_status_check
      check (provisional_status in ('pending_review', 'approved', 'rejected', 'expired'));
  end if;
end $$;

create index if not exists idx_users_provisional_deadline
  on public.users (verification_tier, provisional_status, ac_jp_upgrade_deadline)
  where verification_tier = 'provisional_freshman';

-- Prevent direct authenticated/anon client tampering with verification columns
create or replace function public.trg_guard_users_verification_columns_fn()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
begin
  if current_user in ('authenticated', 'anon') and not v_is_admin then
    if new.verification_tier is distinct from old.verification_tier
      or new.provisional_intake_year is distinct from old.provisional_intake_year
      or new.ac_jp_upgrade_deadline is distinct from old.ac_jp_upgrade_deadline
      or new.provisional_status is distinct from old.provisional_status
    then
      raise exception 'USER_VERIFICATION_COLUMN_IMMUTABLE' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_users_verification_columns on public.users;
create trigger trg_guard_users_verification_columns
  before update on public.users
  for each row
  execute function public.trg_guard_users_verification_columns_fn();

-- -----------------------------------------------------------------------------
-- 2. Freshman admission verifications & duplicate exam number hash registry
--    (No plaintext exam numbers or personal names are persisted in DB)
-- -----------------------------------------------------------------------------
create table if not exists public.freshman_admission_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  university_id text not null,
  intake_year integer not null default 2027,
  r2_object_key text not null,
  exam_number_hmac text,
  ai_detected_university text,
  ai_detected_faculty text,
  ai_is_passed boolean not null default false,
  ai_tampering_risk text not null default 'medium'
    check (ai_tampering_risk in ('low', 'medium', 'high')),
  ai_confidence double precision not null default 0
    check (ai_confidence >= 0 and ai_confidence <= 100),
  ai_summary text,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'ai_rejected', 'approved', 'rejected')),
  reject_reason text,
  purge_enqueued_at timestamptz,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);

create index if not exists idx_freshman_verifications_status_created
  on public.freshman_admission_verifications (status, created_at desc);

create index if not exists idx_freshman_verifications_user_created
  on public.freshman_admission_verifications (user_id, created_at desc);

create index if not exists idx_freshman_verifications_unpurged
  on public.freshman_admission_verifications (created_at asc)
  where purge_enqueued_at is null and r2_object_key <> '';

alter table public.freshman_admission_verifications enable row level security;
revoke all on table public.freshman_admission_verifications from public, anon, authenticated;
grant select on table public.freshman_admission_verifications to authenticated;
grant all on table public.freshman_admission_verifications to service_role;

drop policy if exists "freshman_verifications_select_own_or_admin" on public.freshman_admission_verifications;
create policy "freshman_verifications_select_own_or_admin"
  on public.freshman_admission_verifications
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  );

-- Guarantee R2 object is enqueued for purge even if user deletes account before admin review
create or replace function public.trg_enqueue_freshman_r2_on_delete_fn()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.purge_enqueued_at is null and coalesce(btrim(old.r2_object_key), '') <> '' then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    values (old.user_id, old.r2_object_key, null, 'chat_private');
  end if;
  return old;
end;
$$;

drop trigger if exists trg_enqueue_freshman_r2_on_delete on public.freshman_admission_verifications;
create trigger trg_enqueue_freshman_r2_on_delete
  before delete on public.freshman_admission_verifications
  for each row
  execute function public.trg_enqueue_freshman_r2_on_delete_fn();

-- One-way HMAC-SHA256 exam number registry for duplicate-account prevention
create table if not exists public.admission_number_hashes (
  id uuid primary key default gen_random_uuid(),
  university_id text not null,
  intake_year integer not null default 2027,
  exam_number_hmac text not null,
  user_id uuid references auth.users(id) on delete set null,
  verification_id uuid references public.freshman_admission_verifications(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_admission_number_hashes_uni_year_hmac
  on public.admission_number_hashes (university_id, intake_year, exam_number_hmac);

alter table public.admission_number_hashes enable row level security;
revoke all on table public.admission_number_hashes from public, anon, authenticated;
grant all on table public.admission_number_hashes to service_role;

-- -----------------------------------------------------------------------------
-- 3. Admin Review RPC (immediate approval/rejection + immediate R2 purge queue)
--    + 72h stale auto-purge helper + deadline expiry helper
-- -----------------------------------------------------------------------------
create or replace function public.admin_review_freshman_admission(
  p_verification_id uuid,
  p_decision text,
  p_reject_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_is_service boolean := current_setting('role', true) = 'service_role';
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_reason text := nullif(btrim(coalesce(p_reject_reason, '')), '');
  v_rec public.freshman_admission_verifications;
  v_purge_enqueued boolean := false;
begin
  if not v_is_admin and not v_is_service then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;

  if v_decision not in ('approved', 'rejected') then
    raise exception 'INVALID_DECISION' using errcode = '22023';
  end if;

  select *
    into v_rec
    from public.freshman_admission_verifications
   where id = p_verification_id
     for update;

  if not found then
    raise exception 'VERIFICATION_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_rec.purge_enqueued_at is null and coalesce(btrim(v_rec.r2_object_key), '') <> '' then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    values (v_rec.user_id, v_rec.r2_object_key, null, 'chat_private');
    v_purge_enqueued := true;
  end if;

  update public.freshman_admission_verifications
     set status = v_decision,
         reject_reason = case when v_decision = 'rejected' then coalesce(v_reason, '書類の確認ができなかったため却下されました') else null end,
         reviewed_at = now(),
         reviewed_by = v_uid,
         purge_enqueued_at = coalesce(purge_enqueued_at, now())
   where id = v_rec.id;

  update public.users
     set provisional_status = case
           when verification_tier = 'verified_student' then 'approved'
           when v_decision = 'approved' then 'approved'
           else 'rejected'
         end,
         updated_at = now()
   where id = v_rec.user_id;

  -- Record audit event when audit table is present
  begin
    insert into public.security_audit_logs (event_type, target_type, target_id, actor_id, metadata)
    values (
      case when v_decision = 'approved' then 'freshman_admission_approved' else 'freshman_admission_rejected' end,
      'freshman_admission_verification',
      v_rec.id::text,
      v_uid,
      jsonb_build_object(
        'university_id', v_rec.university_id,
        'purge_enqueued', v_purge_enqueued
      )
    );
  exception when others then
    null;
  end;

  return jsonb_build_object(
    'ok', true,
    'verification_id', v_rec.id,
    'user_id', v_rec.user_id,
    'status', v_decision,
    'purge_enqueued', v_purge_enqueued,
    'r2_object_key', v_rec.r2_object_key
  );
end;
$$;

revoke all on function public.admin_review_freshman_admission(uuid, text, text) from public, anon;
grant execute on function public.admin_review_freshman_admission(uuid, text, text) to authenticated, service_role;

-- Enqueue unreviewed admission certificate images older than 72 hours for automatic purge
create or replace function public.enqueue_stale_freshman_admission_purges(
  p_older_than_hours integer default 72
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hours integer := greatest(1, coalesce(p_older_than_hours, 72));
  v_count integer := 0;
begin
  with stale as (
    select id, user_id, r2_object_key
      from public.freshman_admission_verifications
     where purge_enqueued_at is null
       and coalesce(btrim(r2_object_key), '') <> ''
       and created_at < now() - make_interval(hours => v_hours)
     for update skip locked
  ),
  enqueued as (
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    select user_id, r2_object_key, null, 'chat_private'
      from stale
    returning 1
  ),
  marked as (
    update public.freshman_admission_verifications f
       set purge_enqueued_at = now()
      from stale s
     where f.id = s.id
    returning 1
  )
  select count(*)::integer into v_count from marked;

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.enqueue_stale_freshman_admission_purges(integer) from public, anon, authenticated;
grant execute on function public.enqueue_stale_freshman_admission_purges(integer) to service_role;

-- Expire overdue provisional_freshman accounts after ac_jp_upgrade_deadline (2027-05-01T00:00:00+09:00)
create or replace function public.expire_overdue_provisional_freshmen()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := 0;
begin
  update public.users
     set provisional_status = 'expired',
         updated_at = now()
   where verification_tier = 'provisional_freshman'
     and provisional_status <> 'expired'
     and ac_jp_upgrade_deadline is not null
     and now() >= ac_jp_upgrade_deadline;

  get diagnostics v_count = row_count;
  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.expire_overdue_provisional_freshmen() from public, anon, authenticated;
grant execute on function public.expire_overdue_provisional_freshmen() to service_role;

-- -----------------------------------------------------------------------------
-- 4. Server Write Guards / RLS Helpers for Provisional Freshman Accounts
--    - Expired / Rejected provisional_freshman -> strictly read-only
--    - Course reviews & Flea Market listings -> verified_student (.ac.jp) only
-- -----------------------------------------------------------------------------
create or replace function public.is_user_write_allowed(p_uid uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_tier text;
  v_status text;
  v_deadline timestamptz;
begin
  if v_is_admin then
    return true;
  end if;
  if p_uid is null then
    return false;
  end if;

  select verification_tier, provisional_status, ac_jp_upgrade_deadline
    into v_tier, v_status, v_deadline
    from public.users
   where id = p_uid;

  if not found then
    return true;
  end if;

  if v_tier = 'provisional_freshman' then
    if v_status in ('rejected', 'expired') then
      return false;
    end if;
    if v_deadline is not null and now() >= v_deadline then
      return false;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.is_user_write_allowed(uuid) from public;
grant execute on function public.is_user_write_allowed(uuid) to authenticated, service_role;

create or replace function public.is_verified_student_user(p_uid uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_tier text;
begin
  if v_is_admin then
    return true;
  end if;
  if p_uid is null then
    return false;
  end if;

  select verification_tier
    into v_tier
    from public.users
   where id = p_uid;

  if not found then
    return false;
  end if;

  return coalesce(v_tier, 'verified_student') = 'verified_student';
end;
$$;

revoke all on function public.is_verified_student_user(uuid) from public;
grant execute on function public.is_verified_student_user(uuid) to authenticated, service_role;

-- Guard public.posts inserts (block expired provisional writes + block flea market for provisional)
create or replace function public.trg_guard_provisional_post_insert_fn()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := coalesce((select auth.uid()), new.author_id);
  v_board_name text;
begin
  if current_user in ('authenticated', 'anon') then
    if not public.is_user_write_allowed(v_uid) then
      raise exception 'PROVISIONAL_ACCOUNT_READ_ONLY' using errcode = '42501';
    end if;

    if new.board_id is not null then
      select name into v_board_name from public.boards where id = new.board_id;
      if coalesce(v_board_name, '') ~ '(フリマ|譲ります|譲渡)' and not public.is_verified_student_user(v_uid) then
        raise exception 'VERIFIED_STUDENT_REQUIRED_FOR_FLEA' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_provisional_post_insert on public.posts;
create trigger trg_guard_provisional_post_insert
  before insert on public.posts
  for each row
  execute function public.trg_guard_provisional_post_insert_fn();

-- Generic write guard trigger for expired/rejected provisional freshmen
create or replace function public.trg_guard_provisional_read_only_fn()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if current_user in ('authenticated', 'anon') and v_uid is not null then
    if not public.is_user_write_allowed(v_uid) then
      raise exception 'PROVISIONAL_ACCOUNT_READ_ONLY' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Verified-student-only guard trigger for course reviews
create or replace function public.trg_guard_verified_student_review_fn()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if current_user in ('authenticated', 'anon') and v_uid is not null then
    if not public.is_verified_student_user(v_uid) then
      raise exception 'VERIFIED_STUDENT_REQUIRED_FOR_REVIEW' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

do $$
declare
  v_tbl text;
begin
  foreach v_tbl in array array[
    'public.post_comments',
    'public.messages',
    'public.campus_feed_posts',
    'public.campus_groups',
    'public.campus_group_members',
    'public.komatomo_profiles'
  ] loop
    if to_regclass(v_tbl) is not null then
      execute format('drop trigger if exists trg_guard_provisional_read_only on %s', v_tbl);
      execute format(
        'create trigger trg_guard_provisional_read_only before insert on %s for each row execute function public.trg_guard_provisional_read_only_fn()',
        v_tbl
      );
    end if;
  end loop;

  foreach v_tbl in array array['public.user_reviews', 'public.course_reviews'] loop
    if to_regclass(v_tbl) is not null then
      execute format('drop trigger if exists trg_guard_verified_student_review on %s', v_tbl);
      execute format(
        'create trigger trg_guard_verified_student_review before insert on %s for each row execute function public.trg_guard_verified_student_review_fn()',
        v_tbl
      );
    end if;
  end loop;
end $$;

-- Enforce verified_student (.ac.jp) inside submit_verified_review_v10 RPC
create or replace function public.submit_verified_review_v10(
  p_course_id uuid,
  p_overall integer,
  p_easiness integer,
  p_fulfillment integer,
  p_workload integer,
  p_attendance text,
  p_exam_format text,
  p_comment text,
  p_author_label text default '在学生'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clean text := trim(coalesce(p_comment, ''));
  v_count integer := 0;
  v_claimed boolean := false;
  v_unlocked boolean := false;
  v_stock integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_verified_student_user(v_uid) then
    raise exception 'VERIFIED_STUDENT_REQUIRED_FOR_REVIEW' using errcode = '42501';
  end if;
  if char_length(v_clean) < 25 then
    raise exception 'Comment must be at least 25 characters';
  end if;
  if v_clean ~ '(.)\1{5,}' then
    raise exception 'Repeated spam characters are not allowed';
  end if;

  insert into public.user_reviews (
    id, course_id, user_id, overall, easiness, fulfillment,
    workload, attendance, exam_format, comment, author_label
  ) values (
    'ur_' || replace(gen_random_uuid()::text, '-', ''),
    p_course_id, v_uid, least(5, greatest(1, p_overall)), least(5, greatest(1, p_easiness)),
    least(5, greatest(1, p_fulfillment)), least(5, greatest(1, p_workload)),
    coalesce(nullif(trim(p_attendance), ''), '毎回確認'),
    coalesce(nullif(trim(p_exam_format), ''), '筆記・レポート'),
    v_clean, coalesce(nullif(trim(p_author_label), ''), '在学生')
  );

  select count(*)::integer into v_count from public.user_reviews where user_id = v_uid;
  select coalesce(review_reward_claimed, false), coalesce(paid_iine_stock, 0)
    into v_claimed, v_stock
    from public.student_profiles
   where user_id = v_uid
     for update;

  if not v_claimed and v_count >= 3 then
    v_unlocked := true;
    v_claimed := true;
    v_stock := v_stock + 10;

    update public.student_profiles
       set review_reward_claimed = true,
           paid_iine_stock = v_stock
     where user_id = v_uid;

    insert into public.iine_ticket_ledger (user_id, delta, reason)
    values (v_uid, 10, 'review_3_reward');
  end if;

  return jsonb_build_object(
    'review_count', v_count,
    'reward_unlocked', v_unlocked,
    'paid_iine_stock', v_stock
  );
end;
$$;

revoke all on function public.submit_verified_review_v10(uuid, integer, integer, integer, integer, text, text, text, text) from public, anon;
grant execute on function public.submit_verified_review_v10(uuid, integer, integer, integer, integer, text, text, text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Service-role helper to list admin user IDs for instant operational push
-- -----------------------------------------------------------------------------
create or replace function public.get_admin_push_user_ids()
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select u.id as user_id
    from auth.users u
   where coalesce(u.raw_app_meta_data->>'role', '') = 'admin';
$$;

revoke all on function public.get_admin_push_user_ids() from public, anon, authenticated;
grant execute on function public.get_admin_push_user_ids() to service_role;

-- Optional pg_cron schedule for 72h stale certificate purge & May 1 deadline expiry
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'komanavi_freshman_purge_and_expiry_hourly',
      '15 * * * *',
      $cron$select public.enqueue_stale_freshman_admission_purges(72); select public.expire_overdue_provisional_freshmen();$cron$
    );
  end if;
exception when others then
  null;
end $$;

commit;
