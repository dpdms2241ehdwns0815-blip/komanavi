-- =============================================================================
-- KomaNavi Phase A1: Hybrid Edge Media Assets + RLS (SELECT auth.uid()) InitPlan
-- Optimization + Verified Composite/Partial Indexes + Course Review Aggregates
--
-- Idempotent migration (safe to re-run). Targets ONLY verified schema tables/columns.
-- NEVER modifies desktop_crawler / raw archive buckets.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Hybrid R2 Media Assets Metadata Table (`public.media_assets`)
-- -----------------------------------------------------------------------------
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('avatar', 'board', 'chat', 'course_note')),
  mode text not null default 'standard' check (mode in ('standard', 'hd')),
  bucket_kind text not null check (bucket_kind in ('public', 'chat_private')),
  object_key text not null unique,
  thumb_key text,
  sha256 text not null check (char_length(sha256) = 64),
  bytes integer not null check (bytes > 0 and bytes <= 512000),
  width integer,
  height integer,
  status text not null default 'pending' check (status in ('pending', 'attached', 'deleted', 'purged')),
  thread_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_assets_avatar_no_hd check (not (purpose = 'avatar' and mode = 'hd')),
  constraint media_assets_avatar_byte_cap check (purpose <> 'avatar' or bytes <= 122880),
  constraint media_assets_standard_byte_cap check (mode <> 'standard' or bytes <= 204800)
);

-- Fast dedup lookup (same owner or public board/course_note)
create index if not exists idx_media_assets_dedup
  on public.media_assets (sha256, purpose, mode, owner_id)
  where status = 'attached';

-- Fast weekly cron sweep for orphan pending (>24h) and deleted objects
create index if not exists idx_media_assets_cleanup
  on public.media_assets (status, created_at asc)
  where status in ('pending', 'deleted');

-- Owner media management & chat thread lookup
create index if not exists idx_media_assets_owner_created
  on public.media_assets (owner_id, created_at desc);

create index if not exists idx_media_assets_thread
  on public.media_assets (thread_id, created_at desc)
  where thread_id is not null;

alter table public.media_assets enable row level security;

drop policy if exists "media_assets_owner_select" on public.media_assets;
create policy "media_assets_owner_select" on public.media_assets
  for select using (
    owner_id = (select auth.uid())
    or (bucket_kind = 'public' and status = 'attached')
  );

drop policy if exists "media_assets_owner_insert" on public.media_assets;
create policy "media_assets_owner_insert" on public.media_assets
  for insert with check (owner_id = (select auth.uid()));

drop policy if exists "media_assets_owner_update" on public.media_assets;
create policy "media_assets_owner_update" on public.media_assets
  for update using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "media_assets_owner_delete" on public.media_assets;
create policy "media_assets_owner_delete" on public.media_assets
  for delete using (owner_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. Optimize Helper Functions & RLS Policies to Use `(SELECT auth.uid())`
--    (Postgres InitPlan caches scalar subquery once per statement instead of per row)
-- -----------------------------------------------------------------------------
create or replace function public.current_user_university()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select university_id from public.users where id = (select auth.uid()) limit 1;
$$;

create or replace function public.is_chat_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.chat_members cm
    where cm.room_id = p_room_id
      and cm.user_id = (select auth.uid())
  );
$$;

-- public.users
drop policy if exists "users_same_uni_read" on public.users;
create policy "users_same_uni_read" on public.users
  for select using (
    university_id = (select public.current_user_university())
    or id = (select auth.uid())
  );

drop policy if exists "users_self_insert" on public.users;
create policy "users_self_insert" on public.users
  for insert with check (id = (select auth.uid()));

drop policy if exists "users_self_update" on public.users;
create policy "users_self_update" on public.users
  for update using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "users_self_delete" on public.users;
create policy "users_self_delete" on public.users
  for delete using (id = (select auth.uid()));

-- public.boards & board_favorites
drop policy if exists "boards_same_uni_read" on public.boards;
create policy "boards_same_uni_read" on public.boards
  for select using (university_id = (select public.current_user_university()));

drop policy if exists "boards_same_uni_create_minor" on public.boards;
create policy "boards_same_uni_create_minor" on public.boards
  for insert with check (
    university_id = (select public.current_user_university())
    and is_official = false
    and manager_user_id = (select auth.uid())
  );

drop policy if exists "board_favorites_self" on public.board_favorites;
create policy "board_favorites_self" on public.board_favorites
  for all using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- public.posts, post_likes, post_comments, post_reports
drop policy if exists "posts_same_uni_read" on public.posts;
create policy "posts_same_uni_read" on public.posts
  for select using (
    university_id = (select public.current_user_university())
    and is_blinded = false
  );

drop policy if exists "posts_same_uni_insert" on public.posts;
create policy "posts_same_uni_insert" on public.posts
  for insert with check (
    university_id = (select public.current_user_university())
    and author_id = (select auth.uid())
  );

drop policy if exists "post_likes_same_uni" on public.post_likes;
create policy "post_likes_same_uni" on public.post_likes
  for all using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "post_comments_same_uni_read" on public.post_comments;
create policy "post_comments_same_uni_read" on public.post_comments
  for select using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.university_id = (select public.current_user_university())
        and p.is_blinded = false
    )
  );

drop policy if exists "post_comments_insert" on public.post_comments;
create policy "post_comments_insert" on public.post_comments
  for insert with check (
    author_id = (select auth.uid())
    and exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.university_id = (select public.current_user_university())
        and p.is_blinded = false
    )
  );

drop policy if exists "post_reports_self_read" on public.post_reports;
create policy "post_reports_self_read" on public.post_reports
  for select using (reporter_id = (select auth.uid()));

drop policy if exists "post_reports_insert_own" on public.post_reports;
create policy "post_reports_insert_own" on public.post_reports
  for insert with check (reporter_id = (select auth.uid()));

-- public.timetable_plans & timetable_items
drop policy if exists "timetable_plans_self" on public.timetable_plans;
create policy "timetable_plans_self" on public.timetable_plans
  for all using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "timetable_items_self" on public.timetable_items;
create policy "timetable_items_self" on public.timetable_items
  for all using (
    exists (
      select 1 from public.timetable_plans tp
      where tp.id = plan_id and tp.user_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.timetable_plans tp
      where tp.id = plan_id and tp.user_id = (select auth.uid())
    )
  );

-- public.course_reviews & user_graduation_targets
drop policy if exists "course_reviews_same_uni_read" on public.course_reviews;
create policy "course_reviews_same_uni_read" on public.course_reviews
  for select using (university_id = (select public.current_user_university()));

drop policy if exists "course_reviews_insert_own" on public.course_reviews;
create policy "course_reviews_insert_own" on public.course_reviews
  for insert with check (
    university_id = (select public.current_user_university())
    and author_id = (select auth.uid())
  );

drop policy if exists "graduation_targets_self" on public.user_graduation_targets;
create policy "graduation_targets_self" on public.user_graduation_targets
  for all using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- public.friendships, chat_members, messages
drop policy if exists "friendships_participant" on public.friendships;
create policy "friendships_participant" on public.friendships
  for all using ((select auth.uid()) in (user_a, user_b))
  with check ((select auth.uid()) in (user_a, user_b));

drop policy if exists "chat_members_self" on public.chat_members;
create policy "chat_members_self" on public.chat_members
  for select using (user_id = (select auth.uid()) or public.is_chat_member(room_id));

drop policy if exists "chat_members_self_insert" on public.chat_members;
create policy "chat_members_self_insert" on public.chat_members
  for insert with check (user_id = (select auth.uid()));

drop policy if exists "chat_members_self_update" on public.chat_members;
create policy "chat_members_self_update" on public.chat_members
  for update using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "messages_member_rw" on public.messages;
create policy "messages_member_rw" on public.messages
  for all using (public.is_chat_member(room_id))
  with check (sender_id = (select auth.uid()) and public.is_chat_member(room_id));

-- public.komatomo_profiles, komatomo_likes, komatomo_footprints
drop policy if exists "komatomo_profile_self" on public.komatomo_profiles;
create policy "komatomo_profile_self" on public.komatomo_profiles
  for all using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "komatomo_likes_self" on public.komatomo_likes;
create policy "komatomo_likes_self" on public.komatomo_likes
  for all using (from_user_id = (select auth.uid()) or to_user_id = (select auth.uid()))
  with check (from_user_id = (select auth.uid()));

drop policy if exists "komatomo_footprints_rw" on public.komatomo_footprints;
create policy "komatomo_footprints_rw" on public.komatomo_footprints
  for all using ((select auth.uid()) in (visitor_id, target_id))
  with check (visitor_id = (select auth.uid()));

-- public.komatomo_threads & komatomo_messages (guarded if table exists)
do $$
begin
  if to_regclass('public.komatomo_threads') is not null then
    drop policy if exists "komatomo_threads_participant_rw" on public.komatomo_threads;
    create policy "komatomo_threads_participant_rw" on public.komatomo_threads
      for all using ((select auth.uid()) in (user_a, user_b))
      with check ((select auth.uid()) in (user_a, user_b));
  end if;

  if to_regclass('public.komatomo_messages') is not null then
    drop policy if exists "komatomo_messages_participant_rw" on public.komatomo_messages;
    create policy "komatomo_messages_participant_rw" on public.komatomo_messages
      for all using (
        exists (
          select 1 from public.komatomo_threads t
          where t.id = thread_id and (select auth.uid()) in (t.user_a, t.user_b)
        )
      ) with check (
        sender_id = (select auth.uid())
        and exists (
          select 1 from public.komatomo_threads t
          where t.id = thread_id and (select auth.uid()) in (t.user_a, t.user_b)
        )
      );
  end if;

  if to_regclass('public.location_pings') is not null then
    drop policy if exists "location_pings_auth_read" on public.location_pings;
    create policy "location_pings_auth_read" on public.location_pings
      for select using (
        university_id = (select public.current_user_university())
        and is_sharing = true
        and expires_at > now()
      );

    drop policy if exists "location_pings_self_write" on public.location_pings;
    create policy "location_pings_self_write" on public.location_pings
      for all using (user_id = ((select auth.uid())::text))
      with check (user_id = ((select auth.uid())::text));
  end if;
end $$;

-- public.status_notes & status_note_reads
drop policy if exists "status_notes_uni_read" on public.status_notes;
create policy "status_notes_uni_read" on public.status_notes
  for select using (
    university_id = (select public.current_user_university())
    and expires_at > now()
  );

drop policy if exists "status_notes_self_write" on public.status_notes;
create policy "status_notes_self_write" on public.status_notes
  for all using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "status_note_reads_self" on public.status_note_reads;
create policy "status_note_reads_self" on public.status_note_reads
  for all using (reader_id = (select auth.uid()))
  with check (reader_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 3. Composite B-Tree & Partial Indexes on Verified Columns (Keyset Pagination)
-- -----------------------------------------------------------------------------
-- Board feed: keyset pagination `(university_id, created_at DESC)` filtering active non-blinded posts
create index if not exists idx_posts_uni_active_created
  on public.posts (university_id, created_at desc)
  where is_blinded = false;

create index if not exists idx_posts_uni_board_active_created
  on public.posts (university_id, board_id, created_at desc)
  where is_blinded = false;

create index if not exists idx_post_comments_post_created
  on public.post_comments (post_id, created_at asc);

create index if not exists idx_course_reviews_uni_course_created
  on public.course_reviews (university_id, course_id, created_at desc);

create index if not exists idx_messages_room_created_desc
  on public.messages (room_id, created_at desc);

create index if not exists idx_timetable_plans_user_sem
  on public.timetable_plans (user_id, semester);

create index if not exists idx_timetable_items_plan_slot
  on public.timetable_items (plan_id, day_of_week, period);

create index if not exists idx_komatomo_likes_target_created
  on public.komatomo_likes (to_user_id, created_at desc);

create index if not exists idx_komatomo_footprints_target_created
  on public.komatomo_footprints (target_id, visited_at desc);

do $$
begin
  if to_regclass('public.komatomo_messages') is not null then
    create index if not exists idx_komatomo_messages_thread_desc
      on public.komatomo_messages (thread_id, created_at desc);
  end if;

  if to_regclass('public.location_pings') is not null then
    create index if not exists idx_location_pings_active_campus
      on public.location_pings (university_id, campus_name, expires_at desc)
      where is_sharing = true;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Course Review Denormalized Aggregate Columns + Trigger (Avoid Full Scans)
-- -----------------------------------------------------------------------------
alter table public.courses add column if not exists review_count integer not null default 0;
alter table public.courses add column if not exists avg_overall numeric(3,2) not null default 0.00;
alter table public.courses add column if not exists avg_easiness numeric(3,2) not null default 0.00;

create or replace function public.refresh_course_review_aggregates(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_course_id is null then
    return;
  end if;

  update public.courses c
  set
    review_count = coalesce(agg.cnt, 0),
    avg_overall = coalesce(agg.avg_ov, 0.00),
    avg_easiness = coalesce(agg.avg_ea, 0.00)
  from (
    select
      count(*)::integer as cnt,
      round(avg(overall_rating)::numeric, 2) as avg_ov,
      round(avg(easiness_rating)::numeric, 2) as avg_ea
    from public.course_reviews
    where course_id = p_course_id
  ) agg
  where c.id = p_course_id;
end;
$$;

create or replace function public.trg_course_reviews_aggregate_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_course_review_aggregates(old.course_id);
    return old;
  elsif tg_op = 'UPDATE' then
    if old.course_id is distinct from new.course_id then
      perform public.refresh_course_review_aggregates(old.course_id);
    end if;
    perform public.refresh_course_review_aggregates(new.course_id);
    return new;
  else
    perform public.refresh_course_review_aggregates(new.course_id);
    return new;
  end if;
end;
$$;

drop trigger if exists trg_sync_course_review_aggregates on public.course_reviews;
create trigger trg_sync_course_review_aggregates
  after insert or update or delete on public.course_reviews
  for each row execute function public.trg_course_reviews_aggregate_fn();
