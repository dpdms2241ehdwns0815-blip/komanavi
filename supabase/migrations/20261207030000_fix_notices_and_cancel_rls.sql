-- =============================================================================
-- KomaNavi 2026-12-07: Fix Notices, Cancel Notices RLS/CHECK, & In-App Notifications
--   1) Allow 'academic' in university_cancel_notices.notice_type & add SELECT/Admin RLS + Realtime
--   2) Normalize legacy 'ritsumeikan' -> 'ritsumei' university_id in cancel notices
--   3) Enrich university_notices with course_title, source_url, campus_code, expires_at + Admin policy
--   4) Enrich in_app_notifications with target_tab, source_ref + Realtime publication
-- =============================================================================

begin;

-- 1. Normalize legacy ritsumeikan id if present
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'university_cancel_notices') then
    delete from public.university_cancel_notices a
    using public.university_cancel_notices b
    where a.university_id = 'ritsumeikan'
      and b.university_id = 'ritsumei'
      and a.course_title = b.course_title
      and a.target_date = b.target_date
      and coalesce(a.period, 0) = coalesce(b.period, 0);

    update public.university_cancel_notices
       set university_id = 'ritsumei'
     where university_id = 'ritsumeikan';
  end if;
end $$;

-- 2. Fix university_cancel_notices notice_type constraint + RLS policies + grants
alter table if exists public.university_cancel_notices
  drop constraint if exists university_cancel_notices_notice_type_check;

alter table if exists public.university_cancel_notices
  add constraint university_cancel_notices_notice_type_check
  check (notice_type in ('cancelled', 'makeup', 'room_change', 'academic'));

alter table if exists public.university_cancel_notices enable row level security;

drop policy if exists "Allow read university_cancel_notices" on public.university_cancel_notices;
create policy "Allow read university_cancel_notices"
  on public.university_cancel_notices
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Admin manage university_cancel_notices" on public.university_cancel_notices;
create policy "Admin manage university_cancel_notices"
  on public.university_cancel_notices
  for all
  to authenticated
  using (lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch')
  with check (lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch');

grant select on table public.university_cancel_notices to anon, authenticated;
grant insert, update, delete on table public.university_cancel_notices to authenticated;
grant all privileges on table public.university_cancel_notices to service_role;

-- 3. Enrich university_notices & grant Admin management
alter table if exists public.university_notices
  add column if not exists course_title text,
  add column if not exists source_url text,
  add column if not exists campus_code text,
  add column if not exists expires_at timestamptz;

create index if not exists idx_university_notices_uni_cat_pub
  on public.university_notices (university_id, category, published_at desc);

drop policy if exists "notices_same_uni_read" on public.university_notices;
create policy "notices_same_uni_read"
  on public.university_notices
  for select
  to authenticated
  using (
    university_id = public.current_user_university()
    or lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch'
  );

drop policy if exists "notices_admin_manage" on public.university_notices;
create policy "notices_admin_manage"
  on public.university_notices
  for all
  to authenticated
  using (lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch')
  with check (lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch');

grant select, insert, update, delete on table public.university_notices to authenticated;
grant all privileges on table public.university_notices to service_role;

-- 4. Ensure & enrich in_app_notifications + grants + unique dedup index
create table if not exists public.in_app_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'system',
  title text not null,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.in_app_notifications enable row level security;

drop policy if exists "Users read and update own notifications" on public.in_app_notifications;
create policy "Users read and update own notifications"
  on public.in_app_notifications
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table if exists public.in_app_notifications
  add column if not exists target_tab integer,
  add column if not exists source_ref text;

create index if not exists idx_in_app_notifications_user_created
  on public.in_app_notifications (user_id, created_at desc);

create unique index if not exists idx_in_app_notifications_user_source_ref
  on public.in_app_notifications (user_id, source_ref)
  where source_ref is not null;

grant select, insert, update, delete on table public.in_app_notifications to authenticated;
grant all privileges on table public.in_app_notifications to service_role;

-- 5. Persist course cancellation/makeup status on timetable_items
alter table if exists public.timetable_items
  add column if not exists course_status text not null default 'normal';

alter table if exists public.timetable_items
  drop constraint if exists timetable_items_course_status_check;

alter table if exists public.timetable_items
  add constraint timetable_items_course_status_check
  check (course_status in ('normal', 'cancelled', 'makeup'));

-- 6. Enable Supabase Realtime safely for notice & notification tables
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array['university_notices', 'university_cancel_notices', 'in_app_notifications'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      exception
        when duplicate_object then null;
        when undefined_object then null;
      end;
    end loop;
  end if;
end $$;

commit;
