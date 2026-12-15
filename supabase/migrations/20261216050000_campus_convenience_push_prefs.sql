-- =============================================================================
-- KomaNavi 2026-12-16: Per-category Campus Convenience Push Notification Prefs
--   All 4 categories (cafeteria, academicCalendar, shuttle, campusLife) default ON
--   and can each be toggled off independently in user settings.
-- =============================================================================

begin;

alter table if exists public.push_tokens
  add column if not exists convenience_push_prefs jsonb not null
    default '{"cafeteria":true,"academicCalendar":true,"shuttle":true,"campusLife":true}'::jsonb;

commit;
