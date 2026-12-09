-- =============================================================================
-- KomaNavi 2026-12-09: Hardened 30-Day Deletion Cooldown & QA/Admin Exemptions
--   1. Stores irreversible SHA-256 hashes of cooldown-exempt accounts (master
--      admin & designated general QA user) with zero plaintext email exposure.
--   2. Locks `public.deleted_account_cooldowns` to `service_role` + SECURITY
--      DEFINER RPCs so clients cannot bypass or clear their own cooldown.
--   3. Exposes `check_deletion_cooldown_v1(p_email_hash text)` for pre-OTP
--      cross-device checks and `admin_clear_deletion_cooldown_v1(p_email text)`
--      for authorized admin overrides in /admin.
--   4. Updates `delete_my_account_immediately_v10` to skip cooldown recording
--      for admins and exempted SHA-256 hashes.
-- =============================================================================

begin;

-- 1. Cooldown exemptions table (service_role only, SHA-256 hex digests only)
create table if not exists public.deletion_cooldown_exemptions (
  email_hash text primary key check (email_hash ~ '^[0-9a-f]{64}$'),
  role_label text not null check (role_label in ('admin_master', 'qa_student')),
  created_at timestamptz not null default now()
);

alter table public.deletion_cooldown_exemptions enable row level security;
revoke all on table public.deletion_cooldown_exemptions from public, anon, authenticated;
grant all on table public.deletion_cooldown_exemptions to service_role;

-- Seed designated master admin & general QA user SHA-256 digests (no plaintext PII)
insert into public.deletion_cooldown_exemptions (email_hash, role_label)
values
  ('29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02', 'admin_master'),
  ('aff53cd01d1745e73e069e814d82fe0072cbc5f8bae81f5388354459815f417c', 'qa_student'),
  ('44a90d2e2250d0839f9b9ab3ad897679c8da3e51cfdd7116470ee3081fa160a4', 'qa_student')
on conflict (email_hash) do update
  set role_label = excluded.role_label;

-- Ensure any stale cooldown records for exempted hashes are cleared
delete from public.deleted_account_cooldowns
where email_hash in (select email_hash from public.deletion_cooldown_exemptions);

-- 2. Lock down direct table access on deleted_account_cooldowns (prevents client self-clear/spoofing)
alter table public.deleted_account_cooldowns enable row level security;
revoke all on table public.deleted_account_cooldowns from public, anon, authenticated;
grant all on table public.deleted_account_cooldowns to service_role;

-- 3. Controlled SECURITY DEFINER RPC to check 30-day cooldown across any device
create or replace function public.check_deletion_cooldown_v1(
  p_email_hash text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hash text := lower(trim(coalesce(p_email_hash, '')));
  v_until timestamptz;
  v_days integer;
begin
  if v_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('blocked', false, 'exempt', false);
  end if;

  if exists (
    select 1
    from public.deletion_cooldown_exemptions e
    where e.email_hash = v_hash
  ) then
    return jsonb_build_object('blocked', false, 'exempt', true);
  end if;

  select c.recoverable_until
    into v_until
  from public.deleted_account_cooldowns c
  where c.email_hash = v_hash
    and c.recovered_at is null
    and c.recoverable_until > now()
  limit 1;

  if v_until is null then
    return jsonb_build_object('blocked', false, 'exempt', false);
  end if;

  v_days := greatest(1, ceil(extract(epoch from (v_until - now())) / 86400.0)::integer);
  return jsonb_build_object(
    'blocked', true,
    'exempt', false,
    'recoverable_until', v_until,
    'days_left', v_days
  );
end;
$$;

revoke all on function public.check_deletion_cooldown_v1(text) from public;
grant execute on function public.check_deletion_cooldown_v1(text) to anon, authenticated, service_role;

-- 4. Admin-only RPC to inspect / manually clear a user's 30-day deletion cooldown
create or replace function public.admin_clear_deletion_cooldown_v1(
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_clean text := lower(trim(coalesce(p_email, '')));
  v_hash text;
  v_deleted integer := 0;
begin
  if not v_is_admin then
    raise exception 'Admin privileges required';
  end if;
  if v_clean = '' or position('@' in v_clean) = 0 then
    return jsonb_build_object('ok', false, 'error', 'INVALID_EMAIL');
  end if;

  v_hash := encode(digest(v_clean, 'sha256'), 'hex');
  delete from public.deleted_account_cooldowns
  where email_hash = v_hash;
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('ok', true, 'cleared', v_deleted > 0);
end;
$$;

revoke all on function public.admin_clear_deletion_cooldown_v1(text) from public;
grant execute on function public.admin_clear_deletion_cooldown_v1(text) to authenticated, service_role;

-- 5. Update immediate account deletion RPC to honor exemption list
create or replace function public.delete_my_account_immediately_v10(p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_jwt_email text := lower(coalesce(auth.jwt()->>'email', ''));
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_email text;
  v_hash text;
  v_is_exempt boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required to delete account';
  end if;

  v_email := coalesce(nullif(trim(v_jwt_email), ''), lower(trim(coalesce(p_email, ''))));
  if v_email <> '' then
    v_hash := encode(digest(v_email, 'sha256'), 'hex');
    select exists(
      select 1 from public.deletion_cooldown_exemptions e where e.email_hash = v_hash
    ) into v_is_exempt;
  end if;

  if v_email <> '' and not v_is_admin and not v_is_exempt then
    insert into public.deleted_account_cooldowns (email_hash, deleted_at, recoverable_until, recovered_at)
    values (v_hash, now(), now() + interval '30 days', null)
    on conflict (email_hash) do update
      set deleted_at = now(),
          recoverable_until = now() + interval '30 days',
          recovered_at = null;
  elsif v_hash is not null then
    delete from public.deleted_account_cooldowns where email_hash = v_hash;
  end if;

  -- Enqueue all owned R2 objects BEFORE auth.users deletion cascades media_assets rows
  if to_regclass('public.media_assets') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    select ma.owner_id, ma.object_key, ma.thumb_key, ma.bucket_kind
    from public.media_assets ma
    where ma.owner_id = v_uid
      and ma.status in ('pending', 'attached', 'deleted');
  end if;

  delete from public.koma_id_verifications where user_id = v_uid;
  delete from public.koma_footprints where viewer_user_id = v_uid or target_user_id = v_uid::text;

  if to_regclass('public.location_pings') is not null then
    delete from public.location_pings where user_id = v_uid::text;
  end if;
  if to_regclass('public.push_tokens') is not null then
    delete from public.push_tokens where user_id = v_uid::text;
  end if;
  if to_regclass('public.iap_receipts') is not null then
    delete from public.iap_receipts where user_id = v_uid::text;
  end if;
  if to_regclass('public.user_blocks') is not null then
    delete from public.user_blocks where blocker_id = v_uid or blocked_id = v_uid;
  end if;
  if to_regclass('public.status_note_reads') is not null then
    delete from public.status_note_reads where reader_id = v_uid;
  end if;
  if to_regclass('public.status_notes') is not null then
    delete from public.status_notes where user_id = v_uid;
  end if;
  if to_regclass('public.user_rank_stats') is not null then
    delete from public.user_rank_stats where user_id = v_uid;
  end if;
  if to_regclass('public.professor_style_votes') is not null then
    delete from public.professor_style_votes where voter_user_id = v_uid;
  end if;
  if to_regclass('public.board_favorites') is not null then
    delete from public.board_favorites where user_id = v_uid;
  end if;
  if to_regclass('public.komatomo_profiles') is not null then
    delete from public.komatomo_profiles where user_id = v_uid;
  end if;
  delete from public.student_profiles where user_id = v_uid;
  if to_regclass('public.users') is not null then
    delete from public.users where id = v_uid;
  end if;

  delete from auth.users where id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'purged', true,
    'cooldown_days', case when (v_is_admin or v_is_exempt) then 0 else 30 end,
    'exempt', (v_is_admin or v_is_exempt)
  );
end;
$$;

grant execute on function public.delete_my_account_immediately_v10(text) to authenticated;

commit;
