-- =============================================================================
-- KomaNavi 2026-12-14: Persist initial setup & account preferences across logout/login
--   Stores initial_setup_done, selected_campus, favorite_stations, favorite_lines,
--   notification preferences, and non-secret UI/planner preferences on public.users
--   so logging out and logging back in (same or new device) restores setup cleanly.
-- =============================================================================

begin;

alter table if exists public.users
  add column if not exists initial_setup_done boolean not null default false,
  add column if not exists selected_campus text,
  add column if not exists favorite_stations text[] not null default '{}',
  add column if not exists favorite_lines text[] not null default '{}',
  add column if not exists first_period_reminder boolean not null default true,
  add column if not exists academic_notice_push boolean not null default true,
  add column if not exists app_prefs jsonb not null default '{}'::jsonb;

-- Backfill existing configured accounts (already created timetable plans or transit favorites)
update public.users u
   set initial_setup_done = true
 where u.initial_setup_done = false
   and (
     exists (
       select 1
         from public.timetable_plans tp
        where tp.user_id = u.id
     )
     or exists (
       select 1
         from public.push_tokens pt
        where pt.user_id = u.id::text
          and (
            coalesce(array_length(pt.favorite_stations, 1), 0) > 0
            or coalesce(array_length(pt.favorite_lines, 1), 0) > 0
          )
     )
   );

commit;
