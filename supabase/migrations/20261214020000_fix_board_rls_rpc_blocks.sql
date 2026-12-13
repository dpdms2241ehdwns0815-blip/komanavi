-- =============================================================================
-- KomaNavi 2026-12-14: Consolidate Board RLS/RPC, Reporting, and User Blocks
--   1) Re-affirm get_masked_board_posts with media/embed/flea_* columns,
--      strict anonymous author masking, and server-side user_blocks filtering.
--   2) Re-affirm owner + admin DELETE/UPDATE RLS on posts & post_comments.
--   3) Re-affirm report_board_post_with_strike_v10 (public.posts, ip_hash, >=3).
--   4) Add owner RLS policies on user_blocks + block_post_author &
--      clear_my_user_blocks RPCs + purge poisoned '匿名' label rows.
--   5) Re-affirm EXECUTE grants on upsert_my_profile, sync_user_rank_exp, and
--      consume_chat_media_view_v10 for authenticated callers.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. get_masked_board_posts: restore media/embed/flea_* & enforce blocks
-- -----------------------------------------------------------------------------
drop function if exists public.get_masked_board_posts(text, uuid, timestamptz, integer);
create or replace function public.get_masked_board_posts(
  p_university_id text,
  p_board_id uuid default null,
  p_before_created_at timestamptz default null,
  p_limit integer default 30
)
returns table (
  id uuid,
  university_id text,
  board_id uuid,
  author_id uuid,
  is_mine boolean,
  is_anonymous boolean,
  author_nickname text,
  author_exp_points integer,
  title text,
  body text,
  images jsonb,
  embed_url text,
  flea_status text,
  flea_spot text,
  flea_lat double precision,
  flea_lng double precision,
  hashtags text[],
  circle_badge text,
  event_schedule jsonb,
  like_count integer,
  comment_count integer,
  report_count integer,
  is_blinded boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_user_uni text := (select public.current_user_university());
  v_safe_limit integer := greatest(1, least(50, coalesce(p_limit, 30)));
begin
  if v_uid is null or p_university_id is null then
    return;
  end if;
  if not v_is_admin and (v_user_uni is null or p_university_id <> v_user_uni) then
    return;
  end if;

  return query
  select
    p.id,
    p.university_id,
    p.board_id,
    case when p.is_anonymous then null else p.author_id end as author_id,
    (p.author_id = v_uid) as is_mine,
    p.is_anonymous,
    case when p.is_anonymous then null else u.nickname end as author_nickname,
    case when p.is_anonymous then null else coalesce(u.exp_points, 0) end as author_exp_points,
    p.title,
    p.body,
    coalesce(p.images, '[]'::jsonb) as images,
    p.embed_url,
    p.flea_status,
    p.flea_spot,
    p.flea_lat,
    p.flea_lng,
    p.hashtags,
    p.circle_badge,
    p.event_schedule,
    p.like_count,
    p.comment_count,
    p.report_count,
    p.is_blinded,
    p.created_at
  from public.posts p
  left join public.users u on u.id = p.author_id
  where p.university_id = p_university_id
    and p.is_blinded = false
    and (p_board_id is null or p.board_id = p_board_id)
    and (p_before_created_at is null or p.created_at < p_before_created_at)
    and not exists (
      select 1 from public.user_blocks ub
      where ub.blocker_id = v_uid
        and ub.blocked_user_id = p.author_id
    )
  order by p.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. posts & post_comments DELETE / UPDATE RLS (owner + admin)
-- -----------------------------------------------------------------------------
grant delete on table public.posts, public.post_comments to authenticated;
grant update on table public.posts to authenticated;

drop policy if exists "posts_delete_own" on public.posts;
create policy "posts_delete_own"
  on public.posts
  for delete
  to authenticated
  using (
    author_id = (select auth.uid())
    or ((select auth.jwt())->'app_metadata'->>'role') = 'admin'
  );

drop policy if exists "posts_update_own" on public.posts;
create policy "posts_update_own"
  on public.posts
  for update
  to authenticated
  using (
    author_id = (select auth.uid())
    or ((select auth.jwt())->'app_metadata'->>'role') = 'admin'
  )
  with check (
    (
      author_id = (select auth.uid())
      and university_id = (select public.current_user_university())
    )
    or ((select auth.jwt())->'app_metadata'->>'role') = 'admin'
  );

-- Re-affirm immutable column guard trigger on public.posts so direct owner UPDATEs
-- cannot tamper with author_id, report_count, is_blinded, or moderation/counter fields.
create or replace function public.trg_guard_posts_author_update_fn()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
begin
  if current_user in ('authenticated', 'anon') and not v_is_admin then
    if new.id is distinct from old.id
      or new.university_id is distinct from old.university_id
      or new.board_id is distinct from old.board_id
      or new.author_id is distinct from old.author_id
      or new.like_count is distinct from old.like_count
      or new.comment_count is distinct from old.comment_count
      or new.report_count is distinct from old.report_count
      or new.is_blinded is distinct from old.is_blinded
      or new.blinded_at is distinct from old.blinded_at
      or new.appeal_status is distinct from old.appeal_status
      or new.created_at is distinct from old.created_at
    then
      raise exception 'POST_IMMUTABLE_COLUMN_UPDATE' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_posts_author_update on public.posts;
create trigger trg_guard_posts_author_update
  before update on public.posts
  for each row execute function public.trg_guard_posts_author_update_fn();

drop policy if exists "post_comments_delete_own" on public.post_comments;
create policy "post_comments_delete_own"
  on public.post_comments
  for delete
  to authenticated
  using (
    author_id = (select auth.uid())
    or ((select auth.jwt())->'app_metadata'->>'role') = 'admin'
  );

-- -----------------------------------------------------------------------------
-- 3. report_board_post_with_strike_v10: public.posts + ip_hash + threshold = 3
-- -----------------------------------------------------------------------------
create or replace function public.report_board_post_with_strike_v10(
  p_post_id uuid,
  p_reporter_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reports integer := 0;
  v_blinded boolean := false;
  v_was_blinded boolean := false;
  v_now_blinded boolean := false;
  v_author_id uuid;
  v_strikes integer := 0;
  v_ip_hash text;
begin
  if v_uid is null or p_reporter_id is distinct from v_uid then
    raise exception 'REPORTER_MISMATCH';
  end if;

  select coalesce(p.is_blinded, false), p.author_id
    into v_was_blinded, v_author_id
    from public.posts p
   where p.id = p_post_id
     for update;
  if not found then
    raise exception 'POST_NOT_FOUND';
  end if;

  v_ip_hash := encode(extensions.digest(p_reporter_id::text || ':' || p_post_id::text, 'sha256'), 'hex');

  insert into public.post_reports (post_id, reporter_id, ip_hash, reason, reason_category)
  values (p_post_id, p_reporter_id, v_ip_hash, 'community_report', 'other')
  on conflict (post_id, reporter_id) do nothing;

  select count(*)::integer into v_reports
    from public.post_reports
   where post_id = p_post_id;

  v_blinded := v_reports >= 3;

  update public.posts
     set report_count = v_reports,
         is_blinded = (is_blinded or v_blinded),
         blinded_at = case
           when (is_blinded or v_blinded) and blinded_at is null then now()
           else blinded_at
         end
   where id = p_post_id
   returning author_id, is_blinded into v_author_id, v_now_blinded;

  if v_now_blinded and not v_was_blinded and v_author_id is not null then
    update public.student_profiles
       set strike_count = coalesce(strike_count, 0) + 1,
           posting_restricted_until = case
             when coalesce(strike_count, 0) + 1 >= 3 then now() + interval '7 days'
             else posting_restricted_until
           end
     where user_id = v_author_id
     returning strike_count into v_strikes;
  elsif v_author_id is not null then
    select coalesce(strike_count, 0) into v_strikes
      from public.student_profiles
     where user_id = v_author_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'report_count', v_reports,
    'is_blinded', v_now_blinded,
    'author_strikes', coalesce(v_strikes, 0)
  );
end;
$$;

revoke all on function public.report_board_post_with_strike_v10(uuid, uuid) from public, anon;
grant execute on function public.report_board_post_with_strike_v10(uuid, uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. user_blocks RLS policies, anonymous-safe post block RPC & clear RPC
-- -----------------------------------------------------------------------------
alter table public.user_blocks enable row level security;
grant select, insert, update, delete on table public.user_blocks to authenticated;

drop policy if exists "user_blocks_select_own" on public.user_blocks;
create policy "user_blocks_select_own"
  on public.user_blocks
  for select
  to authenticated
  using (blocker_id = (select auth.uid()));

drop policy if exists "user_blocks_insert_own" on public.user_blocks;
create policy "user_blocks_insert_own"
  on public.user_blocks
  for insert
  to authenticated
  with check (
    blocker_id = (select auth.uid())
    and (blocked_user_id is null or blocked_user_id <> (select auth.uid()))
    and nullif(btrim(blocked_label), '') is not null
    and btrim(blocked_label) <> '匿名'
  );

drop policy if exists "user_blocks_update_own" on public.user_blocks;
create policy "user_blocks_update_own"
  on public.user_blocks
  for update
  to authenticated
  using (blocker_id = (select auth.uid()))
  with check (
    blocker_id = (select auth.uid())
    and (blocked_user_id is null or blocked_user_id <> (select auth.uid()))
    and nullif(btrim(blocked_label), '') is not null
    and btrim(blocked_label) <> '匿名'
  );

drop policy if exists "user_blocks_delete_own" on public.user_blocks;
create policy "user_blocks_delete_own"
  on public.user_blocks
  for delete
  to authenticated
  using (blocker_id = (select auth.uid()));

-- Clean up legacy poisoned rows where literal '匿名' label was stored without UUID
delete from public.user_blocks
 where btrim(blocked_label) = '匿名'
   and blocked_user_id is null;

create or replace function public.block_post_author(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_user_uni text := (select public.current_user_university());
  v_author_id uuid;
  v_post_uni text;
  v_is_anon boolean;
  v_author_nick text;
  v_label text;
begin
  if v_uid is null or p_post_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select p.author_id, p.university_id, p.is_anonymous
    into v_author_id, v_post_uni, v_is_anon
    from public.posts p
   where p.id = p_post_id;

  if not found or v_author_id is null then
    raise exception 'POST_NOT_FOUND';
  end if;
  if not v_is_admin and (v_user_uni is null or v_post_uni <> v_user_uni) then
    raise exception 'FORBIDDEN_CROSS_UNIVERSITY' using errcode = '42501';
  end if;
  if v_author_id = v_uid then
    raise exception 'CANNOT_BLOCK_SELF';
  end if;

  if coalesce(v_is_anon, true) then
    v_label := 'anon_post:' || p_post_id::text;
  else
    select u.nickname into v_author_nick from public.users u where u.id = v_author_id;
    v_label := coalesce(nullif(btrim(v_author_nick), ''), v_author_id::text);
  end if;

  insert into public.user_blocks (blocker_id, university_id, blocked_label, blocked_user_id)
  values (v_uid, coalesce(v_post_uni, ''), v_label, v_author_id)
  on conflict (blocker_id, blocked_user_id) where blocked_user_id is not null
  do update set
    university_id = excluded.university_id,
    blocked_label = case
      when user_blocks.blocked_label like 'anon_post:%' then excluded.blocked_label
      else coalesce(nullif(btrim(user_blocks.blocked_label), ''), excluded.blocked_label)
    end;
end;
$$;

create or replace function public.clear_my_user_blocks()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  delete from public.user_blocks
   where blocker_id = v_uid;
end;
$$;

revoke all on function public.get_my_blocked_user_ids() from public, anon;
revoke all on function public.block_user(uuid, text, text) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;
revoke all on function public.block_post_author(uuid) from public, anon;
revoke all on function public.clear_my_user_blocks() from public, anon;

grant execute on function public.get_my_blocked_user_ids() to authenticated, service_role;
grant execute on function public.block_user(uuid, text, text) to authenticated, service_role;
grant execute on function public.unblock_user(uuid) to authenticated, service_role;
grant execute on function public.block_post_author(uuid) to authenticated, service_role;
grant execute on function public.clear_my_user_blocks() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Re-affirm EXECUTE grants for profile/rank/media-view RPCs
-- -----------------------------------------------------------------------------
grant execute on function public.upsert_my_profile(text, text, text, text, smallint, boolean, boolean, text) to authenticated, service_role;
grant execute on function public.sync_user_rank_exp(uuid, text, integer) to authenticated, service_role;
grant execute on function public.consume_chat_media_view_v10(uuid) to authenticated, service_role;

commit;
