-- =============================================================================
-- KomaNavi Batch 1: E2E Backend / DB / RPC / RLS Contract Fixes
-- Covers: QA-001, QA-002, QA-003, QA-004, QA-006, QA-009, QA-010, QA-011,
--         QA-014 (+ courses alias matching), QA-021
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. [QA-001] Restore images, embed_url, and flea_* columns on get_masked_board_posts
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
  order by p.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. [QA-002] Author DELETE / safe UPDATE RLS on posts & post_comments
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
  )
  with check (
    author_id = (select auth.uid())
    and university_id = (select public.current_user_university())
  );

create or replace function public.trg_guard_posts_author_update_fn()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
begin
  -- Block direct authenticated callers from escalating counters/ownership/moderation flags,
  -- while permitting SECURITY DEFINER RPCs, table triggers, and service_role/admin actions.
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
-- 3. [QA-003] Fix report_board_post_with_strike_v10 (public.posts, ip_hash, threshold=3, single strike)
-- -----------------------------------------------------------------------------
create or replace function public.handle_post_report_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reporter_created timestamptz;
  v_reporter_uni text;
  v_post_uni text;
  v_dup_ip boolean;
  v_total integer;
begin
  select created_at, university_id into v_reporter_created, v_reporter_uni
  from public.users where id = new.reporter_id;

  select university_id into v_post_uni
  from public.posts where id = new.post_id;

  if v_reporter_uni is distinct from v_post_uni then
    raise exception 'Cross-university report rejected';
  end if;

  select exists(
    select 1 from public.post_reports
    where post_id = new.post_id and ip_hash = new.ip_hash and id <> new.id and counted = true
  ) into v_dup_ip;

  if (v_reporter_created is not null and (now() - v_reporter_created) < interval '24 hours') or v_dup_ip then
    update public.post_reports set counted = false where id = new.id;
    return new;
  end if;

  select count(*)::integer into v_total
  from public.post_reports
  where post_id = new.post_id and counted = true;

  update public.posts
  set
    report_count = v_total,
    is_blinded = case when v_total >= 3 then true else is_blinded end,
    blinded_at = case when v_total >= 3 and blinded_at is null then now() else blinded_at end
  where id = new.post_id;

  return new;
end;
$$;

create or replace function public.trg_post_reports_auto_blind_fn()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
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
      when v_severe >= 2 or v_total >= 3 then true
      else is_blinded
    end,
    blinded_at = case
      when (v_severe >= 2 or v_total >= 3) and blinded_at is null then now()
      else blinded_at
    end
  where id = new.post_id;

  if v_severe >= 2 or v_total >= 3 then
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

  -- Increment strike count once only on initial blind transition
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
-- 4. [QA-004] Re-grant & harden SECURITY DEFINER RPCs
-- -----------------------------------------------------------------------------
-- 4a) upsert_my_profile: compute dynamic JST academic semester instead of hardcoded '2027-spring'
drop function if exists public.upsert_my_profile(text, text, text, text, smallint, boolean, boolean);
create or replace function public.upsert_my_profile(
  p_university_id text,
  p_nickname text,
  p_faculty text,
  p_grade text,
  p_doodle_no smallint default 1,
  p_location_sharing boolean default true,
  p_push_enabled boolean default true,
  p_semester text default null
)
returns public.users
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_hash text;
  v_doodle smallint := least(greatest(coalesce(p_doodle_no, 1), 1), 35);
  v_jst timestamp;
  v_year integer;
  v_month integer;
  v_acad_year integer;
  v_semester text;
  v_row public.users;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_jst := timezone('Asia/Tokyo', now());
  v_year := extract(year from v_jst)::integer;
  v_month := extract(month from v_jst)::integer;
  v_acad_year := case when v_month < 4 then v_year - 1 else v_year end;
  v_semester := coalesce(
    nullif(btrim(p_semester), ''),
    v_acad_year::text || '-' || case when v_month between 4 and 9 then 'spring' else 'fall' end
  );

  v_email := lower(trim(coalesce((select auth.jwt()) ->> 'email', v_uid::text)));
  v_hash := encode(extensions.digest(v_email, 'sha256'), 'hex');

  insert into public.users (
    id, university_id, email_hash, nickname, faculty, grade,
    doodle_no, location_sharing_enabled, push_enabled
  ) values (
    v_uid, p_university_id, v_hash, left(trim(p_nickname), 12),
    p_faculty, p_grade, v_doodle, p_location_sharing, p_push_enabled
  )
  on conflict (id) do update set
    university_id = excluded.university_id,
    nickname = excluded.nickname,
    faculty = excluded.faculty,
    grade = excluded.grade,
    doodle_no = excluded.doodle_no,
    location_sharing_enabled = excluded.location_sharing_enabled,
    push_enabled = excluded.push_enabled,
    updated_at = now()
  returning * into v_row;

  insert into public.timetable_plans (user_id, university_id, semester, plan_code, is_primary)
  values
    (v_uid, p_university_id, v_semester, 'A', true),
    (v_uid, p_university_id, v_semester, 'B', false),
    (v_uid, p_university_id, v_semester, 'C', false),
    (v_uid, p_university_id, v_semester, 'D', false)
  on conflict (user_id, semester, plan_code) do nothing;

  return v_row;
end;
$$;

revoke all on function public.upsert_my_profile(text, text, text, text, smallint, boolean, boolean, text) from public, anon;
grant execute on function public.upsert_my_profile(text, text, text, text, smallint, boolean, boolean, text) to authenticated, service_role;

-- 4b) sync_user_rank_exp: enforce caller auth.uid() match
create or replace function public.sync_user_rank_exp(
  p_user_id uuid,
  p_university_id text,
  p_exp_points integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or p_user_id is distinct from v_uid then
    raise exception 'FORBIDDEN_USER_MISMATCH' using errcode = '42501';
  end if;

  insert into public.user_rank_stats (user_id, university_id, exp_points, updated_at)
  values (v_uid, p_university_id, greatest(0, p_exp_points), now())
  on conflict (user_id) do update
  set university_id = excluded.university_id,
      exp_points = greatest(0, excluded.exp_points),
      updated_at = now();

  update public.users
  set exp_points = greatest(0, p_exp_points)
  where id = v_uid;
end;
$$;

revoke all on function public.sync_user_rank_exp(uuid, text, integer) from public, anon;
grant execute on function public.sync_user_rank_exp(uuid, text, integer) to authenticated, service_role;

-- 4c) consume_chat_media_view_v10: target public.messages & enforce chat_members participant check
alter table if exists public.messages
  add column if not exists max_views integer,
  add column if not exists view_count integer not null default 0;

create or replace function public.consume_chat_media_view_v10(
  p_message_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room_id uuid;
  v_max integer;
  v_cur integer;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select room_id, max_views, view_count
    into v_room_id, v_max, v_cur
    from public.messages
   where id = p_message_id
     for update;

  if not found then
    return jsonb_build_object('allowed', false, 'error', 'MESSAGE_NOT_FOUND');
  end if;

  if not exists (
    select 1 from public.chat_members cm
    where cm.room_id = v_room_id
      and cm.user_id = v_uid
  ) then
    raise exception 'FORBIDDEN_CHAT_MEDIA' using errcode = '42501';
  end if;

  if v_max is not null and coalesce(v_cur, 0) >= v_max then
    return jsonb_build_object('allowed', false, 'view_count', v_cur, 'max_views', v_max);
  end if;

  v_cur := coalesce(v_cur, 0) + 1;
  update public.messages
     set view_count = v_cur
   where id = p_message_id;

  return jsonb_build_object('allowed', true, 'view_count', v_cur, 'max_views', v_max);
end;
$$;

revoke all on function public.consume_chat_media_view_v10(uuid) from public, anon;
grant execute on function public.consume_chat_media_view_v10(uuid) to authenticated, service_role;

-- 4d) grant_paid_iine_stock_v10: strictly service_role only (RevenueCat webhook)
revoke all on function public.grant_paid_iine_stock_v10(uuid, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.grant_paid_iine_stock_v10(uuid, text, integer, text, text) to service_role;

-- -----------------------------------------------------------------------------
-- 5. [QA-006 / QA-011] Fix v_komatomo_discovery + get_komatomo_discovery_profiles
--    & list_campus_feed_posts bidirectional user_blocks filtering
-- -----------------------------------------------------------------------------
drop function if exists public.get_komatomo_discovery_profiles();
drop view if exists public.v_komatomo_discovery;

create view public.v_komatomo_discovery
with (security_invoker = true)
as
select
  kp.user_id,
  kp.university_id,
  u.nickname,
  u.faculty,
  u.grade,
  u.doodle_no,
  kp.photos,
  kp.qa_answers,
  kp.tags,
  case
    when coalesce((kp.specs->>'showGender')::boolean, false)
      then coalesce(nullif(btrim(kp.specs->>'gender'), ''), kp.gender)
    else null
  end as gender,
  coalesce((kp.specs->>'showGender')::boolean, false) as show_gender,
  coalesce(
    (
      select array_agg(slot)
      from jsonb_array_elements_text(
        case
          when jsonb_typeof(kp.specs->'freeSlots') = 'array' then kp.specs->'freeSlots'
          else '[]'::jsonb
        end
      ) as slots(slot)
    ),
    '{}'::text[]
  ) as free_slots,
  case
    when coalesce((kp.specs->>'showGender')::boolean, false)
      then coalesce(kp.specs, '{}'::jsonb)
    else coalesce(kp.specs, '{}'::jsonb) - 'gender'
  end as specs
from public.komatomo_profiles kp
join public.users u on u.id = kp.user_id
where kp.is_active = true
  and kp.university_id = public.current_user_university()
  and kp.user_id <> auth.uid()
  and jsonb_array_length(kp.photos) >= 1
  and not exists (
    select 1 from public.users me
    where me.id = auth.uid()
      and (kp.user_id = any(me.blocked_user_ids) or (u.faculty = me.faculty and u.grade = me.grade))
  )
  and not exists (
    select 1 from public.user_blocks ub
    where (ub.blocker_id = auth.uid() and ub.blocked_user_id = kp.user_id)
       or (ub.blocker_id = kp.user_id and ub.blocked_user_id = auth.uid())
  )
  and not exists (
    select 1 from public.friendships f
    where f.user_a = least(auth.uid(), kp.user_id)
      and f.user_b = greatest(auth.uid(), kp.user_id)
      and f.status in ('accepted', 'blocked')
  );

revoke all on public.v_komatomo_discovery from public, anon, authenticated;

create or replace function public.get_komatomo_discovery_profiles()
returns setof public.v_komatomo_discovery
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select d.*
  from public.v_komatomo_discovery d
  where (select auth.uid()) is not null
    and d.user_id <> (select auth.uid())
    and d.university_id = (select public.current_user_university());
$$;

revoke all on function public.get_komatomo_discovery_profiles() from public, anon;
grant execute on function public.get_komatomo_discovery_profiles() to authenticated, service_role;

create or replace function public.list_campus_feed_posts(p_limit int default 60)
returns setof jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'university_id', p.university_id,
    'author_id', p.author_id,
    'author_name', coalesce(nullif(u.nickname, ''), '在学生'),
    'author_faculty', coalesce(nullif(u.faculty, ''), '在学生'),
    'author_year', coalesce(u.grade, ''),
    'author_doodle_no', coalesce(u.doodle_no, 1),
    'author_avatar_url', null::text,
    'author_bio', ''::text,
    'category', p.category,
    'caption', p.caption,
    'photo_url', p.photo_url,
    'photo_urls', coalesce(p.photo_urls, '{}'::text[]),
    'filter_preset', coalesce(p.filter_preset, 'none'),
    'photo_scene', p.photo_scene,
    'spot_label', p.spot_label,
    'linked_group_id', p.linked_group_id,
    'linked_group_title', coalesce(g.title, p.linked_group_title),
    'tags', coalesce(p.tags, '{}'::text[]),
    'report_count', coalesce(p.report_count, 0),
    'created_at', p.created_at,
    'comments', coalesce(comments.list, '[]'::jsonb)
  )
  from public.campus_feed_posts p
  left join public.users u on u.id = p.author_id
  left join public.komatomo_profiles kp on kp.user_id = p.author_id
  left join public.campus_groups g on g.id = p.linked_group_id and g.university_id = p.university_id
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'author_name', c.author_name,
        'author_meta', c.author_meta,
        'text', c.body,
        'created_at', c.created_at
      )
      order by c.created_at asc, c.id asc
    ) as list
    from public.campus_feed_comments c
    where c.post_id = p.id
  ) comments on true
  where (
    p.university_id = (select public.current_user_university())
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  )
    and p.is_blinded = false
    and coalesce(p.report_count, 0) < 3
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = (select auth.uid()) and ub.blocked_user_id = p.author_id)
         or (ub.blocker_id = p.author_id and ub.blocked_user_id = (select auth.uid()))
    )
  order by p.created_at desc, p.id desc
  limit greatest(1, least(100, coalesce(p_limit, 60)));
$$;

revoke all on function public.list_campus_feed_posts(int) from public, anon;
grant execute on function public.list_campus_feed_posts(int) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. [QA-009] Reconcile content_takedown_reports -> canonical `target_ref` column
--    Note for Batch 2: Production DB is verified on `target_ref`. Never create `target`.
--    Batch 2 client updates (`src/lib/komanaviService.ts`) must insert `target_ref`
--    (and align `reporter_user_id` / `user_id` if needed).
-- -----------------------------------------------------------------------------
do $$
declare
  v_has_target boolean;
  v_has_target_ref boolean;
begin
  if to_regclass('public.content_takedown_reports') is null then
    return;
  end if;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'content_takedown_reports' and column_name = 'target'
  ) into v_has_target;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'content_takedown_reports' and column_name = 'target_ref'
  ) into v_has_target_ref;

  if not v_has_target_ref and v_has_target then
    alter table public.content_takedown_reports rename column target to target_ref;
  elsif v_has_target_ref and v_has_target then
    execute 'update public.content_takedown_reports set target_ref = coalesce(nullif(target_ref, ''''), target) where (target_ref is null or target_ref = '''') and target is not null';
    alter table public.content_takedown_reports drop column target;
  elsif not v_has_target_ref and not v_has_target then
    alter table public.content_takedown_reports add column target_ref text not null default '';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 7. [QA-010] Expand delete_my_account_immediately_v10 purge queue across all 5 buckets + user_blocks
-- -----------------------------------------------------------------------------
create or replace function public.delete_my_account_immediately_v10(p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_jwt_email text := lower(coalesce((select auth.jwt())->>'email', ''));
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_email text;
  v_hash text;
  v_is_exempt boolean := false;
begin
  if v_uid is null then raise exception 'Authentication required to delete account'; end if;
  v_email := coalesce(nullif(trim(v_jwt_email), ''), lower(trim(coalesce(p_email, ''))));
  if v_email <> '' then
    v_hash := encode(extensions.digest(v_email, 'sha256'), 'hex');
    select exists(select 1 from public.deletion_cooldown_exemptions e where e.email_hash = v_hash) into v_is_exempt;
  end if;
  if v_email <> '' and not v_is_admin and not v_is_exempt then
    insert into public.deleted_account_cooldowns (email_hash, deleted_at, recoverable_until, recovered_at)
    values (v_hash, now(), now() + interval '30 days', null)
    on conflict (email_hash) do update set deleted_at = now(), recoverable_until = now() + interval '30 days', recovered_at = null;
  elsif v_hash is not null then
    delete from public.deleted_account_cooldowns where email_hash = v_hash;
  end if;

  if to_regclass('public.media_assets') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    select ma.owner_id, ma.object_key, ma.thumb_key, ma.bucket_kind
    from public.media_assets ma
    where ma.owner_id = v_uid and ma.status in ('pending', 'attached', 'deleted');
  end if;

  if to_regclass('storage.objects') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type, storage_bucket)
    select v_uid, o.name, null, 'public', o.bucket_id
    from storage.objects o
    where o.bucket_id in ('koma-voice-intros', 'avatars', 'post-images', 'komatomo-photos', 'chat-media')
      and (o.owner = v_uid or split_part(o.name, '/', 1) = v_uid::text)
    on conflict do nothing;
  end if;

  delete from public.koma_footprints where viewer_user_id = v_uid or target_user_id = v_uid::text;
  if to_regclass('public.location_pings') is not null then delete from public.location_pings where user_id = v_uid::text; end if;
  if to_regclass('public.push_tokens') is not null then delete from public.push_tokens where user_id = v_uid::text; end if;
  if to_regclass('public.iap_receipts') is not null then delete from public.iap_receipts where user_id = v_uid::text; end if;
  if to_regclass('public.user_blocks') is not null then
    delete from public.user_blocks where blocker_id = v_uid or blocked_user_id = v_uid;
  end if;
  if to_regclass('public.status_note_reads') is not null then delete from public.status_note_reads where reader_id = v_uid; end if;
  if to_regclass('public.status_notes') is not null then delete from public.status_notes where user_id = v_uid; end if;
  if to_regclass('public.user_rank_stats') is not null then delete from public.user_rank_stats where user_id = v_uid; end if;
  if to_regclass('public.professor_style_votes') is not null then delete from public.professor_style_votes where voter_user_id = v_uid; end if;
  if to_regclass('public.board_favorites') is not null then delete from public.board_favorites where user_id = v_uid; end if;
  if to_regclass('public.komatomo_profiles') is not null then delete from public.komatomo_profiles where user_id = v_uid; end if;
  delete from public.student_profiles where user_id = v_uid;
  if to_regclass('public.users') is not null then delete from public.users where id = v_uid; end if;
  delete from auth.users where id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'purged', true,
    'cooldown_days', case when (v_is_admin or v_is_exempt) then 0 else 30 end,
    'exempt', (v_is_admin or v_is_exempt)
  );
end;
$$;

revoke all on function public.delete_my_account_immediately_v10(text) from public, anon;
grant execute on function public.delete_my_account_immediately_v10(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. [QA-014 + Alias Fix] timetable_items period 1..14, metadata columns,
--    atomic replace_timetable_plan, and bidirectional aliases in search_courses_v9
-- -----------------------------------------------------------------------------
alter table public.timetable_items
  add column if not exists category text not null default '専門選択',
  add column if not exists pass_fail boolean not null default false,
  add column if not exists color_locked boolean not null default false;

do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.timetable_items'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* '\yperiod\y'
  loop
    execute format('alter table public.timetable_items drop constraint if exists %I', c.conname);
  end loop;
end $$;

alter table public.timetable_items
  add constraint timetable_items_period_check check (period between 1 and 14);

create or replace function public.replace_timetable_plan(p_plan_id uuid, p_courses jsonb)
returns table (id uuid, day_of_week integer, period integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.timetable_plans p
  where p.id = p_plan_id and p.user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'TIMETABLE_PLAN_NOT_FOUND' using errcode = '42501';
  end if;

  if jsonb_typeof(p_courses) is distinct from 'array' then
    raise exception 'TIMETABLE_INVALID_COURSES';
  end if;
  if jsonb_array_length(p_courses) > 84 or exists (
    select 1 from jsonb_populate_recordset(null::public.timetable_items, p_courses) as c
    where c.day_of_week is null or c.day_of_week not between 0 and 5
       or c.period is null or c.period not between 1 and 14
       or nullif(btrim(c.custom_title), '') is null
  ) then
    raise exception 'TIMETABLE_INVALID_COURSES';
  end if;
  if exists (
    select 1 from jsonb_populate_recordset(null::public.timetable_items, p_courses) as c
    group by c.day_of_week, c.period having count(*) > 1
  ) then
    raise exception 'TIMETABLE_DUPLICATE_SLOT';
  end if;

  delete from public.timetable_items t where t.plan_id = p_plan_id;

  return query
  insert into public.timetable_items as t
    (plan_id, day_of_week, period, custom_title, custom_room, custom_prof,
     credits, color_idx, target_grade, actual_grade, absences,
     category, pass_fail, color_locked)
  select
    p_plan_id,
    c.day_of_week,
    c.period,
    c.custom_title,
    coalesce(nullif(btrim(c.custom_room), ''), '未定'),
    coalesce(nullif(btrim(c.custom_prof), ''), '担当教員'),
    coalesce(c.credits, 2.0),
    coalesce(c.color_idx, 0),
    coalesce(nullif(btrim(c.target_grade), ''), 'A+'),
    c.actual_grade,
    coalesce(c.absences, 0),
    coalesce(nullif(btrim(c.category), ''), '専門選択'),
    coalesce(c.pass_fail, false),
    coalesce(c.color_locked, false)
  from jsonb_populate_recordset(null::public.timetable_items, p_courses) as c
  returning t.id, t.day_of_week::integer, t.period::integer;
end;
$$;

revoke all on function public.replace_timetable_plan(uuid, jsonb) from public;
grant execute on function public.replace_timetable_plan(uuid, jsonb) to authenticated;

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
  with params as (
    select
      case lower(btrim(coalesce(p_university_id, '')))
        when 'aoyama' then array['aoyama', 'aogaku']
        when 'aogaku' then array['aogaku', 'aoyama']
        when 'kwansei' then array['kwansei', 'kwangaku']
        when 'kwangaku' then array['kwangaku', 'kwansei']
        when 'ritsumeikan' then array['ritsumeikan', 'ritsumei']
        when 'ritsumei' then array['ritsumei', 'ritsumeikan']
        else array[btrim(coalesce(p_university_id, ''))]
      end as uni_ids,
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
  cross join params e
  where c.university_id = any(e.uni_ids)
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
-- 9. [QA-021] Exempt persistent clubs / continuous groups from 48h auto_archive_at expiry
-- -----------------------------------------------------------------------------
alter table public.campus_groups
  add column if not exists is_persistent boolean not null default false;

create or replace function public.mutate_campus_group(
  p_action text,
  p_group_id uuid,
  p_input jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_uni text := public.current_user_university();
  v_name text;
  v_gender text;
  v_host_gender text;
  v_group public.campus_groups;
  v_delta numeric;
  v_body text;
  v_cover text;
  v_is_member boolean;
  v_is_persistent boolean := false;
  v_is_expired boolean := false;
begin
  if v_user is null or (not v_is_master and v_uni is null) then
    raise exception 'GROUP_AUTH_REQUIRED';
  end if;
  select coalesce(nullif(nickname, ''), 'キャンパスメンバー') into v_name from public.users where id = v_user;
  v_uni := coalesce(v_uni, 'ritsumei');

  if p_action = 'create' then
    if not v_is_master and p_input->>'gender_policy' = 'same_gender' and not exists (
      select 1 from public.komatomo_profiles where user_id = v_user and gender in ('男性', '女性')
    ) then
      raise exception 'GROUP_GENDER_REQUIRED';
    end if;
    v_cover := nullif(trim(coalesce(p_input->>'cover_image_url', '')), '');
    if v_cover is not null and (char_length(v_cover) > 1000 or v_cover !~* '^https?://') then
      raise exception 'GROUP_INVALID_COVER';
    end if;

    v_is_persistent := coalesce(
      case when p_input ? 'is_persistent' then (p_input->>'is_persistent')::boolean else null end,
      case when p_input ? 'isPersistentClub' then (p_input->>'isPersistentClub')::boolean else null end,
      case when p_input ? 'auto_archive_hours' then ((p_input->>'auto_archive_hours')::integer = 0) else null end,
      (p_input->>'category') in ('趣味・サークル', 'スポーツ・運動', '留学・語学', 'プログラミング・制作', 'ゲーム・エンタメ', '音楽・アート')
    );

    insert into public.campus_groups
      (id, university_id, host_user_id, category, title, description, campus_spot, schedule_label,
       gender_policy, min_members, max_members, auto_archive_at, is_persistent, cover_image_url)
    values (
      p_group_id,
      v_uni,
      v_user,
      p_input->>'category',
      trim(p_input->>'title'),
      trim(p_input->>'description'),
      left(p_input->>'campus_spot', 100),
      left(p_input->>'schedule_label', 100),
      p_input->>'gender_policy',
      case when p_input->>'gender_policy' = 'same_gender' then 2 else 3 end,
      (p_input->>'max_members')::int,
      case when v_is_persistent then now() + interval '10 years' else now() + interval '48 hours' end,
      v_is_persistent,
      v_cover
    )
    on conflict (id) do nothing;
  end if;

  select * into v_group from public.campus_groups
  where id = p_group_id and (university_id = v_uni or v_is_master) for update;
  if not found or (p_action = 'create' and v_group.host_user_id <> v_user and not v_is_master) then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  v_is_expired := v_group.is_archived or (
    not coalesce(v_group.is_persistent, false)
    and coalesce((v_group.extras->>'isPersistentClub')::boolean, false) = false
    and v_group.category not in ('趣味・サークル', 'スポーツ・運動', '留学・語学', 'プログラミング・制作', 'ゲーム・エンタメ', '音楽・アート')
    and v_group.auto_archive_at <= now()
  );

  if p_action = 'update_cover' then
    if v_group.host_user_id <> v_user and not v_is_master then raise exception 'GROUP_HOST_ONLY'; end if;
    if not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    v_cover := nullif(trim(coalesce(p_input->>'cover_image_url', '')), '');
    if v_cover is not null and (char_length(v_cover) > 1000 or v_cover !~* '^https?://') then
      raise exception 'GROUP_INVALID_COVER';
    end if;
    update public.campus_groups set cover_image_url = v_cover where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'archive' then
    if v_group.host_user_id <> v_user and not v_is_master then raise exception 'GROUP_HOST_ONLY'; end if;
    update public.campus_groups set is_archived = true where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'update_extras' then
    v_is_member := exists (
      select 1 from public.campus_group_members where group_id = p_group_id and user_id = v_user and is_active
    );
    if not v_is_master and v_group.host_user_id <> v_user and not v_is_member then
      if not (p_input ? 'pendingRequests' and (p_input - 'pendingRequests') = '{}'::jsonb) then
        raise exception 'GROUP_JOIN_REQUIRED';
      end if;
    end if;
    update public.campus_groups
    set extras = coalesce(extras, '{}'::jsonb) || coalesce(p_input, '{}'::jsonb),
        is_persistent = case
          when p_input ? 'isPersistentClub' then coalesce((p_input->>'isPersistentClub')::boolean, false)
          when p_input ? 'is_persistent' then coalesce((p_input->>'is_persistent')::boolean, false)
          else is_persistent
        end,
        auto_archive_at = case
          when (p_input ? 'isPersistentClub' and coalesce((p_input->>'isPersistentClub')::boolean, false))
            or (p_input ? 'is_persistent' and coalesce((p_input->>'is_persistent')::boolean, false))
            then greatest(auto_archive_at, now() + interval '10 years')
          else auto_archive_at
        end
    where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'leave' then
    update public.campus_group_members set is_active = false where group_id = p_group_id and user_id = v_user;
    return p_group_id;
  end if;

  if p_action in ('create', 'join') then
    if exists (select 1 from public.campus_group_members where group_id = p_group_id and user_id = v_user and is_active) then
      return p_group_id;
    end if;
    if not v_is_master then
      if v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
      if v_group.gender_policy = 'same_gender' then
        select gender into v_gender from public.komatomo_profiles where user_id = v_user;
        select gender into v_host_gender from public.komatomo_profiles where user_id = v_group.host_user_id;
        if v_gender is null or v_gender not in ('男性', '女性') then raise exception 'GROUP_GENDER_REQUIRED'; end if;
        if v_gender is distinct from v_host_gender then raise exception 'GROUP_JOIN_FORBIDDEN'; end if;
      end if;
      if v_group.max_members > 0 and (
        select count(*) from public.campus_group_members where group_id = p_group_id and is_active
      ) >= v_group.max_members then raise exception 'GROUP_FULL'; end if;
    end if;
    insert into public.campus_group_members (group_id, user_id, display_name)
    values (p_group_id, v_user, v_name)
    on conflict (group_id, user_id) do update set is_active = true, display_name = excluded.display_name;
    return p_group_id;
  end if;

  if not v_is_master and not exists (
    select 1 from public.campus_group_members where group_id = p_group_id and user_id = v_user and is_active
  ) then
    raise exception 'GROUP_JOIN_REQUIRED';
  end if;

  if p_action = 'rate' then
    if not v_is_master and v_group.host_user_id = v_user then raise exception 'GROUP_SELF_RATING'; end if;
    v_delta := case p_input->>'feedback_code' when 'punctual' then 0.3 when 'friendly' then 0.2
      when 'focused' then 0.4 when 'noshow' then -1.5 end;
    if v_delta is null then raise exception 'GROUP_INVALID_FEEDBACK'; end if;
    insert into public.campus_manner_feedback (group_id, rater_id, target_user_id, feedback_code, delta_celsius)
    values (p_group_id, v_user, v_group.host_user_id, p_input->>'feedback_code', v_delta)
    on conflict (group_id, rater_id, target_user_id) do nothing;
  elsif p_action in ('send', 'check_in') then
    if not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    if p_action = 'check_in' and exists (
      select 1 from public.campus_group_messages where group_id = p_group_id and sender_id = v_user and is_safety_checkin
    ) then return p_group_id; end if;
    v_body := case when p_action = 'check_in' then v_name || 'さんが無事合流チェックインを完了しました。'
      else trim(p_input->>'body') end;
    insert into public.campus_group_messages (id, group_id, sender_id, sender_name, body, is_safety_checkin)
    values ((p_input->>'message_id')::uuid, p_group_id, v_user, v_name, v_body, p_action = 'check_in')
    on conflict (id) do nothing;
  else
    raise exception 'GROUP_INVALID_ACTION';
  end if;
  return p_group_id;
end;
$$;

revoke all on function public.mutate_campus_group(text, uuid, jsonb) from public, anon;
grant execute on function public.mutate_campus_group(text, uuid, jsonb) to authenticated, service_role;

commit;
