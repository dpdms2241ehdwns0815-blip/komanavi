-- =============================================================================
-- KomaNavi 2026-12-17: NSFW Image Moderation, 3-Report Auto-Blind across
-- Posts / Feeds / Campus Groups, and Admin Content Purge / Ban Policies
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Campus Groups: 3-Report Auto-Blind + `campus_group_reports`
-- -----------------------------------------------------------------------------
alter table public.campus_groups
  add column if not exists report_count integer not null default 0,
  add column if not exists is_blinded boolean not null default false,
  add column if not exists blinded_at timestamptz;

alter table public.campus_feed_posts
  add column if not exists report_count integer not null default 0,
  add column if not exists is_blinded boolean not null default false,
  add column if not exists blinded_at timestamptz;

create table if not exists public.campus_group_reports (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.campus_groups(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default 'community_report',
  created_at timestamptz not null default now(),
  unique (group_id, reporter_id)
);

create index if not exists idx_campus_group_reports_group
  on public.campus_group_reports (group_id, created_at desc);

alter table public.campus_group_reports enable row level security;

drop policy if exists "campus_group_reports_select_self_or_admin" on public.campus_group_reports;
create policy "campus_group_reports_select_self_or_admin"
  on public.campus_group_reports
  for select
  to authenticated
  using (
    reporter_id = (select auth.uid())
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  );

drop policy if exists "campus_group_reports_insert_own" on public.campus_group_reports;
create policy "campus_group_reports_insert_own"
  on public.campus_group_reports
  for insert
  to authenticated
  with check (reporter_id = (select auth.uid()));

grant select, insert on public.campus_group_reports to authenticated, service_role;

-- Update `list_campus_groups` so groups blinded at 3+ reports stay hidden to regular users
create or replace function public.list_campus_groups(p_group_id uuid default null)
returns setof jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(g) || jsonb_build_object(
    'host_name', coalesce(nullif(host_user.nickname, ''), host.display_name, 'キャンパスメンバー'),
    'host_score', greatest(1, least(100, 75 + coalesce(feedback.score, 0))),
    'rated_by_me', coalesce(feedback.rated, false),
    'member_names', coalesce(members.names, '[]'::jsonb),
    'joined', coalesce(members.joined, false),
    'checked_in', exists (
      select 1 from public.campus_group_messages m
      where m.group_id = g.id and m.sender_id = (select auth.uid()) and m.is_safety_checkin
    ),
    'last_message', latest_msg.msg,
    'extras', coalesce(g.extras, '{}'::jsonb)
  )
  from public.campus_groups g
  left join public.campus_group_members host on host.group_id = g.id and host.user_id = g.host_user_id
  left join public.users host_user on host_user.id = g.host_user_id
  left join lateral (
    select jsonb_agg(
      coalesce(nullif(u.nickname, ''), m.display_name)
      order by coalesce(nullif(u.nickname, ''), m.display_name), m.user_id
    ) as names,
      bool_or(m.user_id = (select auth.uid())) as joined
    from public.campus_group_members m
    left join public.users u on u.id = m.user_id
    where m.group_id = g.id and m.is_active
  ) members on true
  left join lateral (
    select sum(f.delta_celsius * 10)::int as score,
      bool_or(f.rater_id = (select auth.uid())) as rated
    from public.campus_manner_feedback f
    where f.group_id = g.id and f.target_user_id = g.host_user_id
  ) feedback on true
  left join lateral (
    select jsonb_build_object(
      'id', m.id,
      'sender_id', m.sender_id,
      'sender_name', m.sender_name,
      'body', m.body,
      'is_safety_checkin', m.is_safety_checkin,
      'created_at', m.created_at
    ) as msg
    from public.campus_group_messages m
    where m.group_id = g.id
    order by m.created_at desc, m.id desc
    limit 1
  ) latest_msg on true
  where (
    g.university_id = (select public.current_user_university())
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  )
    and (
      (coalesce(g.is_blinded, false) = false and coalesce(g.report_count, 0) < 3)
      or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
    )
    and (p_group_id is null or g.id = p_group_id)
  order by g.created_at desc, g.id desc
  limit 100;
$$;

revoke all on function public.list_campus_groups(uuid) from public, anon;
grant execute on function public.list_campus_groups(uuid) to authenticated, service_role;

-- RPC: Report a recruitment group (3+ unique reporters immediately auto-blinds)
create or replace function public.report_campus_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_master boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_uni text := public.current_user_university();
  v_count integer := 0;
  v_was_blinded boolean := false;
  v_now_blinded boolean := false;
  v_host_id uuid;
  v_strikes integer := 0;
begin
  if v_uid is null or (not v_is_master and v_uni is null) then
    raise exception 'GROUP_AUTH_REQUIRED';
  end if;

  select coalesce(g.is_blinded, false), g.host_user_id
    into v_was_blinded, v_host_id
    from public.campus_groups g
   where g.id = p_group_id
     and (g.university_id = v_uni or v_is_master)
   for update;

  if not found then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  insert into public.campus_group_reports (group_id, reporter_id)
  values (p_group_id, v_uid)
  on conflict (group_id, reporter_id) do nothing;

  select count(*)::integer into v_count
    from public.campus_group_reports
   where group_id = p_group_id;

  v_now_blinded := v_was_blinded or (v_count >= 3);

  update public.campus_groups
     set report_count = v_count,
         is_blinded = v_now_blinded,
         blinded_at = case
           when v_now_blinded and blinded_at is null then now()
           else blinded_at
         end
   where id = p_group_id;

  if v_now_blinded and not v_was_blinded and v_host_id is not null then
    update public.student_profiles
       set strike_count = coalesce(strike_count, 0) + 1,
           posting_restricted_until = case
             when coalesce(strike_count, 0) + 1 >= 3 then now() + interval '7 days'
             else posting_restricted_until
           end
     where user_id = v_host_id
     returning strike_count into v_strikes;

    insert into public.security_audit_logs (actor_id, event_type, target_type, target_id, metadata)
    values (
      v_uid,
      'post_auto_blinded',
      'campus_group',
      p_group_id::text,
      jsonb_build_object('total_reports', v_count)
    );
  end if;

  return jsonb_build_object(
    'report_count', v_count,
    'is_blinded', v_now_blinded,
    'author_strikes', coalesce(v_strikes, 0)
  );
end;
$$;

revoke all on function public.report_campus_group(uuid) from public, anon;
grant execute on function public.report_campus_group(uuid) to authenticated, service_role;

-- Re-affirm `report_campus_feed_post` so blinded_at + security_audit_logs are recorded at 3 reports
create or replace function public.report_campus_feed_post(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_master boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_uni text := public.current_user_university();
  v_count int := 0;
  v_was_blinded boolean := false;
  v_now_blinded boolean := false;
  v_author_id uuid;
  v_strikes int := 0;
begin
  if v_uid is null or (not v_is_master and v_uni is null) then
    raise exception 'FEED_AUTH_REQUIRED';
  end if;

  select coalesce(p.is_blinded, false), p.author_id
    into v_was_blinded, v_author_id
    from public.campus_feed_posts p
   where p.id = p_post_id
     and (p.university_id = v_uni or v_is_master)
   for update;

  if not found then
    raise exception 'FEED_POST_NOT_FOUND';
  end if;

  insert into public.campus_feed_reports (post_id, reporter_id)
  values (p_post_id, v_uid)
  on conflict do nothing;

  select count(*)::int into v_count
    from public.campus_feed_reports
   where post_id = p_post_id;

  v_now_blinded := v_was_blinded or (v_count >= 3);

  update public.campus_feed_posts
     set report_count = v_count,
         is_blinded = v_now_blinded,
         blinded_at = case
           when v_now_blinded and blinded_at is null then now()
           else blinded_at
         end
   where id = p_post_id;

  if v_now_blinded and not v_was_blinded and v_author_id is not null then
    update public.student_profiles
       set strike_count = coalesce(strike_count, 0) + 1,
           posting_restricted_until = case
             when coalesce(strike_count, 0) + 1 >= 3 then now() + interval '7 days'
             else posting_restricted_until
           end
     where user_id = v_author_id
     returning strike_count into v_strikes;

    insert into public.security_audit_logs (actor_id, event_type, target_type, target_id, metadata)
    values (
      v_uid,
      'post_auto_blinded',
      'campus_feed_post',
      p_post_id::text,
      jsonb_build_object('total_reports', v_count)
    );
  end if;

  return jsonb_build_object(
    'report_count', v_count,
    'is_blinded', v_now_blinded,
    'author_strikes', coalesce(v_strikes, 0)
  );
end;
$$;

revoke all on function public.report_campus_feed_post(uuid) from public, anon;
grant execute on function public.report_campus_feed_post(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Admin RLS Access for Feed & Groups Moderation (`/admin`)
-- -----------------------------------------------------------------------------
drop policy if exists "campus_feed_posts_admin_select" on public.campus_feed_posts;
create policy "campus_feed_posts_admin_select"
  on public.campus_feed_posts
  for select
  to authenticated
  using (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin');

drop policy if exists "campus_feed_posts_admin_update" on public.campus_feed_posts;
create policy "campus_feed_posts_admin_update"
  on public.campus_feed_posts
  for update
  to authenticated
  using (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin')
  with check (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin');

drop policy if exists "campus_feed_posts_admin_delete" on public.campus_feed_posts;
create policy "campus_feed_posts_admin_delete"
  on public.campus_feed_posts
  for delete
  to authenticated
  using (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin');

drop policy if exists "campus_groups_admin_select" on public.campus_groups;
create policy "campus_groups_admin_select"
  on public.campus_groups
  for select
  to authenticated
  using (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin');

drop policy if exists "campus_groups_admin_update" on public.campus_groups;
create policy "campus_groups_admin_update"
  on public.campus_groups
  for update
  to authenticated
  using (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin')
  with check (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin');

drop policy if exists "campus_groups_admin_delete" on public.campus_groups;
create policy "campus_groups_admin_delete"
  on public.campus_groups
  for delete
  to authenticated
  using (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin');

-- Allow `security_audit_logs` admin visibility and moderation audit event types
drop policy if exists "security_audit_admin_select" on public.security_audit_logs;
create policy "security_audit_admin_select"
  on public.security_audit_logs
  for select
  to authenticated
  using (coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin');

alter table public.security_audit_logs
  drop constraint if exists security_audit_logs_event_type_check;
alter table public.security_audit_logs
  add constraint security_audit_logs_event_type_check check (
    event_type in (
      'otp_sent',
      'otp_verified',
      'turnstile_rejected',
      'id_verified_and_purged',
      'safety_content_blocked',
      'nsfw_image_blocked',
      'report_submitted',
      'post_auto_blinded',
      'connection_quota_exceeded',
      'account_deleted',
      'admin_delete_content',
      'admin_ban_user'
    )
  );

commit;
