-- =============================================================================
-- KomaNavi v6 Role Grants & Additional Table RLS Migration
-- Preserves all existing v5/v6 migrations and grants required privileges
-- for service_role, authenticated, and anon on public tables & RPCs.
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;

-- 1. Service role full privileges for pipeline / Edge Functions / batch ops
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- 2. Public read privileges (enforced by RLS)
grant select on
  public.universities,
  public.faculties,
  public.campuses,
  public.professors,
  public.professor_aliases,
  public.courses,
  public.course_ai_tips,
  public.course_edges,
  public.course_enrollment_stats,
  public.campus_facilities,
  public.user_reviews
to anon, authenticated;

-- 3. Authenticated user write privileges (enforced by RLS)
grant insert on public.user_reviews to authenticated;
grant select, insert on public.student_profiles to authenticated;

-- 4. Enable RLS & public read policies on additional v6 tables
alter table public.professors enable row level security;
alter table public.professor_aliases enable row level security;
alter table public.course_edges enable row level security;
alter table public.course_enrollment_stats enable row level security;
alter table public.campus_facilities enable row level security;

drop policy if exists "public_read_professors" on public.professors;
create policy "public_read_professors" on public.professors for select using (true);

drop policy if exists "public_read_professor_aliases" on public.professor_aliases;
create policy "public_read_professor_aliases" on public.professor_aliases for select using (true);

drop policy if exists "public_read_course_edges" on public.course_edges;
create policy "public_read_course_edges" on public.course_edges for select using (true);

drop policy if exists "public_read_course_enrollment_stats" on public.course_enrollment_stats;
create policy "public_read_course_enrollment_stats" on public.course_enrollment_stats for select using (true);

drop policy if exists "public_read_campus_facilities" on public.campus_facilities;
create policy "public_read_campus_facilities" on public.campus_facilities for select using (true);

-- 5. RPC execute permissions
grant execute on function public.search_courses_hybrid_jp(text, text, vector, integer) to anon, authenticated, service_role;
grant execute on function public.find_empty_rooms(text, text, smallint, smallint) to anon, authenticated, service_role;
grant execute on function public.normalize_professor_name_jp(text) to anon, authenticated, service_role;

revoke all on function public.try_claim_ai_tip_generation(uuid) from public, anon, authenticated;
grant execute on function public.try_claim_ai_tip_generation(uuid) to service_role;

revoke all on function public.run_annual_april_reverification() from public, anon, authenticated;
grant execute on function public.run_annual_april_reverification() to service_role;
