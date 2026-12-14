-- Close audit findings: claim-based admin authorization, row-level privacy,
-- and caller-context access for the profile discovery view.

do $$
declare
  p record;
  policy_text text;
begin
  -- Remove every public-schema policy that uses an email claim, auth.email(),
  -- or a literal email address as an authorization rule.
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
  loop
    policy_text := lower(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''));
    if (position('auth.jwt()' in policy_text) > 0 and position('email' in policy_text) > 0)
      or position('auth.email()' in policy_text) > 0
      or policy_text ~* '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}' then
      execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    end if;
  end loop;
end;
$$;

-- Remove the known historical policies explicitly as well, so this migration
-- also handles deployments where a policy expression was already rewritten.
do $$
begin
  if to_regclass('public.koma_id_verifications') is not null then
    drop policy if exists "Users read own id verifications" on public.koma_id_verifications;
  end if;
end $$;
drop policy if exists posts_same_uni_read on public.posts;
drop policy if exists post_comments_same_uni_read on public.post_comments;
drop policy if exists timetable_ocr_submissions_master_read on public.timetable_ocr_submissions;
drop policy if exists timetable_ocr_submissions_master_update on public.timetable_ocr_submissions;
drop policy if exists timetable_ocr_submissions_admin_read on public.timetable_ocr_submissions;
drop policy if exists timetable_ocr_submissions_admin_update on public.timetable_ocr_submissions;
drop policy if exists "Admin manage university_cancel_notices" on public.university_cancel_notices;
drop policy if exists notices_same_uni_read on public.university_notices;
drop policy if exists notices_admin_manage on public.university_notices;

-- Never expose full user, post, or comment rows for cross-user discovery.
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('users', 'posts', 'post_comments')
      and cmd in ('SELECT', 'ALL')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end;
$$;

create policy users_select_self_or_admin
  on public.users for select to authenticated
  using (
    id = (select auth.uid())
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy posts_select_self_or_admin
  on public.posts for select to authenticated
  using (
    author_id = (select auth.uid())
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy post_comments_select_self_or_admin
  on public.post_comments for select to authenticated
  using (
    author_id = (select auth.uid())
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

-- Restore owner access for ID verification status; keep administrative review
-- behind a server-issued app_metadata claim.
do $$
begin
  if to_regclass('public.koma_id_verifications') is not null then
    create policy "Users read own id verifications"
      on public.koma_id_verifications for select to authenticated
      using (
        user_id = (select auth.uid())
        or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
      );
  end if;
end $$;

create policy timetable_ocr_submissions_admin_read
  on public.timetable_ocr_submissions for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

create policy timetable_ocr_submissions_admin_update
  on public.timetable_ocr_submissions for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

create policy "Admin manage university_cancel_notices"
  on public.university_cancel_notices for all to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

create policy notices_same_uni_read
  on public.university_notices for select to authenticated
  using (
    university_id = (select public.current_user_university())
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy notices_admin_manage
  on public.university_notices for all to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- The view must not bypass the caller's table privileges. Keep its curated
-- discovery behavior available only through an authenticated, guarded RPC.
alter view public.v_komatomo_discovery set (security_invoker = true);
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
