-- =============================================================================
-- KomaNavi 2026-12-22: Public Cafeteria & Campus Convenience Notice Reads + TTL
--   1. Allow anon (guest mode) and authenticated users to read public campus
--      convenience & transit notices (cafeteria, academic_calendar, shuttle,
--      campus_life, transit) from public.university_notices.
--   2. Refresh any expired cafeteria rows so menus stay visible immediately
--      until the next daily sync-campus-convenience run replaces them.
-- =============================================================================

begin;

grant select on public.university_notices to anon;

drop policy if exists "notices_public_convenience_read" on public.university_notices;
create policy "notices_public_convenience_read" on public.university_notices
  for select
  to anon, authenticated
  using (
    campus_code in ('cafeteria', 'academic_calendar', 'shuttle', 'campus_life')
    or category = 'transit'
  );

update public.university_notices
set expires_at = now() + interval '3 days'
where campus_code = 'cafeteria'
  and (expires_at is null or expires_at <= now());

commit;
