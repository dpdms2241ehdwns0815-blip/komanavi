-- =============================================================================
-- KomaNavi 2026-12-09: Security Audit Remediation Migration
--   1. Lockdown `public.users` direct SELECT to row owner or admin claim only
--      (blocks `/rest/v1/users?select=email_hash,blocked_user_ids,...` exposure).
--   2. Expose `get_same_university_public_profiles(uuid[])` SECURITY DEFINER RPC
--      returning strictly non-sensitive public columns.
--   3. Add `public.media_purge_queue` (no FK cascade) + update
--      `delete_my_account_immediately_v10` to enqueue owned `media_assets`
--      BEFORE deleting `auth.users` so R2 objects are reliably purged.
-- =============================================================================

begin;

-- 1. Restrict direct SELECT on `public.users` to self or verified admin role
drop policy if exists "users_same_uni_read" on public.users;
create policy "users_same_uni_read" on public.users
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  );

-- 2. Controlled SECURITY DEFINER RPC for non-sensitive same-university public profiles
create or replace function public.get_same_university_public_profiles(
  p_user_ids uuid[] default null
)
returns table (
  id uuid,
  university_id text,
  nickname text,
  faculty text,
  grade text,
  doodle_no smallint,
  avatar_type text,
  custom_photo_key text,
  exp_points integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_user_uni text := public.current_user_university();
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
begin
  if v_uid is null then
    return;
  end if;
  if not v_is_admin and v_user_uni is null then
    return;
  end if;

  return query
  select
    u.id,
    u.university_id,
    u.nickname,
    u.faculty,
    u.grade,
    u.doodle_no,
    u.avatar_type,
    u.custom_photo_key,
    u.exp_points
  from public.users u
  where (v_is_admin or u.university_id = v_user_uni)
    and (p_user_ids is null or u.id = any(p_user_ids));
end;
$$;

revoke all on function public.get_same_university_public_profiles(uuid[]) from public, anon;
grant execute on function public.get_same_university_public_profiles(uuid[]) to authenticated, service_role;

-- 3. Persistent R2 Purge Queue (survives auth.users ON DELETE CASCADE)
create table if not exists public.media_purge_queue (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid,
  object_key text not null,
  thumb_key text,
  bucket_type text not null check (bucket_type in ('public', 'chat_private')),
  created_at timestamptz not null default now()
);

create index if not exists idx_media_purge_queue_created_at
  on public.media_purge_queue (created_at asc);

alter table public.media_purge_queue enable row level security;
revoke all on table public.media_purge_queue from public, anon, authenticated;
grant all on table public.media_purge_queue to service_role;

-- 4. Update immediate account deletion RPC to enqueue R2 media before cascade purge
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
begin
  if v_uid is null then
    raise exception 'Authentication required to delete account';
  end if;

  v_email := coalesce(nullif(trim(v_jwt_email), ''), lower(trim(coalesce(p_email, ''))));

  if v_email <> '' and not v_is_admin then
    v_hash := encode(digest(v_email, 'sha256'), 'hex');
    insert into public.deleted_account_cooldowns (email_hash, deleted_at, recoverable_until, recovered_at)
    values (v_hash, now(), now() + interval '30 days', null)
    on conflict (email_hash) do update
      set deleted_at = now(),
          recoverable_until = now() + interval '30 days',
          recovered_at = null;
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
    'cooldown_days', case when v_is_admin then 0 else 30 end
  );
end;
$$;

grant execute on function public.delete_my_account_immediately_v10(text) to authenticated;

commit;
